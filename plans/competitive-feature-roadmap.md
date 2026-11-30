# GitTree 竞争力补强路线图（Git 能力补齐 · 阅读体验 · 多仓库差异化 · 工程质量）

> **文档状态**：Phase 0、1.1、1.3、1.4、1.5 已实施（2026-11-30）；1.2 依赖 Phase 2 的语法高亮，排在其后  
> **执行审计（2026-11-30）**：按 1.4 的 SKILL 约束复核了以上阶段。已补齐：子模块不再默认放开 `file` 协议、子模块状态不计入被忽略文件、冲突保存只写入仍处于冲突的文本文件并保留文件权限、非 UTF-8 冲突按二进制处理、冲突块按行拼接、Git < 2.30 时提示无法附加 `--force-if-includes`、只有最近修订或变基过才建议强推、诊断导出把主目录写成 `~`、子模块的看板子行、侧栏全部操作、文件状态图标和指针变化摘要。`cargo fmt` 在本计划开始前就未通过，单独提交处理  
> **目标目录**：`plans/competitive-feature-roadmap.md`  
> **前置文档**：[feature-roadmap-ux-and-visualization.md](./feature-roadmap-ux-and-visualization.md)（Phase 1 ~ 4 已完成）、[code-audit-remediation-plan.md](./code-audit-remediation-plan.md)、[settings-enhancement-plan.md](./settings-enhancement-plan.md)  
> **关联核心模块**：[cli.rs](file:///Users/wang/Desktop/Coding/GitTree/src-tauri/src/git/cli.rs)、[reader.rs](file:///Users/wang/Desktop/Coding/GitTree/src-tauri/src/git/reader.rs)、[pool.rs](file:///Users/wang/Desktop/Coding/GitTree/src-tauri/src/git/pool.rs)、[commands.rs](file:///Users/wang/Desktop/Coding/GitTree/src-tauri/src/commands.rs)、[models.rs](file:///Users/wang/Desktop/Coding/GitTree/src-tauri/src/models.rs)、[scanner.rs](file:///Users/wang/Desktop/Coding/GitTree/src-tauri/src/scanner.rs)、[DiffViewer.tsx](file:///Users/wang/Desktop/Coding/GitTree/src/components/repo/DiffViewer.tsx)、[PushModal.tsx](file:///Users/wang/Desktop/Coding/GitTree/src/components/repo/dialogs/PushModal.tsx)、[RepoSidebar.tsx](file:///Users/wang/Desktop/Coding/GitTree/src/components/repo/RepoSidebar.tsx)、[BulkDock.tsx](file:///Users/wang/Desktop/Coding/GitTree/src/components/dashboard/BulkDock.tsx)、[useWorkspaceStore.ts](file:///Users/wang/Desktop/Coding/GitTree/src/stores/useWorkspaceStore.ts)、[useRepoStore.ts](file:///Users/wang/Desktop/Coding/GitTree/src/stores/useRepoStore.ts)

---

## 1. 背景与目标

GitTree 的多仓库看板、活跃度仪表盘和 Insights 可视化已经领先于同类工具。当前的主要短板有两类：

1. **日常 Git 操作的死路**：冲突只能整文件取舍、无法强推、远程只读、子模块与 LFS 不识别、贮藏只能整体保存。用户走到这些地方只能回终端，是最直接的流失点。
2. **产品质感与工程底座**：Diff 为纯文本无高亮；前端没有任何测试；CI 的 Clippy 未覆盖测试代码；没有版本更新提示与诊断导出。

本路线图的目标是：**先堵住死路，再提升阅读质感，然后放大多仓库独有优势，全程用测试兜底。**

### 1.1 现状核对（规划依据）

| 能力 | 当前实现 | 证据 |
| :--- | :--- | :--- |
| 冲突解决 | 仅整文件 `checkout --ours/--theirs` + `git add` | `GitCli::resolve_conflict`；`DiffViewer` 对 `conflicted` 状态禁用 Hunk 操作 |
| 推送 | `git push [-u] <remote> <branch>`，无强推选项 | `GitCli::push_with_timeout` |
| 远程 | 只读列表 | 仅 `get_remotes` 命令 |
| 批量 Pull / Push | 远程名硬编码为 `origin` | `useWorkspaceStore.runBulkPull` / `runBulkPush` |
| 批量选择 | 筛选变化后，已勾选但被隐藏的仓库仍会参与批量操作 | 上一轮验证遗留项 |
| 贮藏 | 只能整体 `stash push [-u]` | `GitCli::stash` |
| 子模块 / LFS | 无任何处理 | 全仓无 `submodule` / `lfs` 关键字 |
| Diff 展示 | 纯文本，无语法高亮、无词级 Diff、无忽略空白 | `DiffViewer` 直接渲染 `line.content` |
| 打开外部链接 | 无 opener / shell 插件 | `capabilities/default.json` 仅 `core` + `dialog` |
| 前端测试 | 无测试框架 | `package.json` 无 vitest / testing-library |
| CI | `cargo clippy -- -D warnings`（缺 `--all-targets`）+ `cargo test` + `npm run build` | `.github/workflows/ci.yml` |
| 发布 | Release 以草稿形式创建，应用内无更新检查 | `.github/workflows/release.yml` |

---

## 2. 决策记录（已与用户确认）

| # | 决策点 | 结论 |
| :--- | :--- | :--- |
| D1 | 冲突编辑器形态 | **分两步**：先做冲突块内联选择（保留当前 / 采用传入 / 两者都要）并支持手动编辑结果，之后再做三栏对比 |
| D2 | 强推策略 | **只提供 `--force-with-lease`**；`main` / `master` 等受保护分支需输入分支名二次确认；不提供裸 `--force` |
| D3 | 语法高亮库 | **Shiki**：按需懒加载语言、使用 JS 正则引擎（无 WASM），不进入首屏包 |
| D4 | 应用更新 | **只检查新版本**：读取 GitHub Releases，提示后跳转下载页；不接入 Tauri updater、不需要签名密钥 |
| D5 | AI 生成提交信息 | **不做**，保持纯 Git 工具定位 |
| D6 | 通知与菜单栏 | **系统通知 + 菜单栏图标**（汇总待拉取 / 待推送 / 有改动）；关闭窗口行为保持不变，不常驻后台 |
| D7 | 可选范围 | 全部纳入：通过本机 `gh` 读取 PR / CI 状态、子模块完整管理、端到端 UI 测试、跨仓库批量分支操作 |

---

## 3. 统一约束

沿用 [feature-roadmap-ux-and-visualization.md](./feature-roadmap-ux-and-visualization.md) 第 1.2 ~ 1.4 节的全部约束（零账号绑定、性能隔离、`serde(default)` 向后兼容、快捷键不冲突、安全降级、SKILL 工程规范、完成前强制验证）。本路线图额外要求：

1. **路径安全**：所有接收 `file_path` 的新命令，必须校验为仓库内相对路径（拒绝绝对路径与 `..` 逃逸），写文件采用「临时文件 + rename」原子写入。
2. **危险操作双保险**：强推、`git clean`、子模块移除、批量切换分支，必须先预览（dry-run 或预检清单），再确认执行；默认选项永远是更安全的那个。
3. **Git 版本降级**：依赖较新 Git 特性的功能（如 `--force-if-includes` 需 2.30+，`stash push --staged` 需 2.35+）必须基于 `GitCli::git_version()` 判断；版本不足时隐藏选项或回退，并在 UI 说明原因。
4. **外部进程隔离**：`gh`、`git grep`、`git lfs` 等外部调用一律带超时、走 `spawn_blocking` 并受 `Semaphore` 限流，严禁进入 `refresh_all_projects` / `auto_fetch_projects` 主链路。
5. **测试先行**：Phase 0 建立的前端测试框架是后续所有阶段的验收前提；新增的纯逻辑模块（冲突解析、词级 Diff、版本比较等）必须带单元测试。

---

## 4. 实施阶段总览

| 阶段 | 主题 | 内容 |
| :--- | :--- | :--- |
| **Phase 0** | 工程底座 | Vitest 单元测试、CI 门禁补齐、批量操作遗留缺陷修复、诊断导出 |
| **Phase 1** | 补齐 Git 死路 | 冲突编辑器（内联 → 三栏）、安全强推、远程管理、子模块完整管理、Git LFS、部分贮藏与清理 |
| **Phase 2** | 阅读体验 | Shiki 语法高亮、词级 Diff、忽略空白、图片 Diff、按提交浏览文件树 |
| **Phase 3** | 多仓库差异化 | 跨仓库代码搜索、跨仓库批量分支操作、系统通知与菜单栏、保存的视图预设、`gh` PR / CI 状态 |
| **Phase 4** | 产品化 | 新版本检查、端到端 UI 测试 |

依赖关系：Phase 0 必须最先完成；Phase 1 的冲突编辑器第二步（三栏）依赖 Phase 2 的 Shiki 高亮；Phase 3 的 `gh` 状态与 Phase 4 的版本检查共同依赖 `tauri-plugin-opener`（在先实施者中引入）。

---

## 5. Phase 0：工程底座

### 0.1 前端单元测试（Vitest）
- **依赖**：`vitest`、`jsdom`、`@testing-library/react`、`@testing-library/jest-dom`（均为 devDependencies）。
- **配置**：在 `vite.config.ts` 中增加 `test` 段（`environment: 'jsdom'`，`setupFiles` 中 mock `@tauri-apps/api/core` 的 `invoke` 与 `localStorage`）；`package.json` 增加 `"test": "vitest run"`。
- **首批覆盖**（都是近期频繁改动的纯逻辑）：
  - `src/lib/dashboardView.ts`：`filterProjects`、`sortProjects`、`readDashboardView` 的非法值容错、`reconcileRepoTabs`（项目被删、路径变更、worktree 标签）。
  - `src/lib/commitGraph.ts`：泳道分配、`buildDisplayGraphNodes` 插入未提交行。
  - `src/lib/settings.ts`：设置归一化与边界裁剪。
  - `src/lib/labels.ts`、`src/lib/format.ts`、`src/lib/treemap.ts`。
  - `ConfirmDialog`：勾选框默认不勾选、每次打开重置、确认时返回 `checked`。
- **验收**：`npm test` 全部通过，且已纳入 CI。

### 0.2 CI 门禁补齐
- `ci.yml` 的 Clippy 改为 `cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings`，与 SKILL 约定一致；先在本地修复因此暴露的测试代码警告。
- 在 `npm run build` 之后增加 `npm test` 步骤。

### 0.3 批量操作遗留缺陷
- **隐藏仓库仍被批量操作**：在 `useWorkspaceStore` 中，当筛选条件（状态、标签、搜索、收藏、归档）变化时，把 `selectedProjectIds` 与当前可见列表取交集；`BulkDock` 显示的数量随之同步。
- **远程名硬编码 `origin`**：批量 Pull / Push 与卡片快捷 Pull / Push 改为使用当前分支的上游远程（`GitStatus.upstream` 中 `/` 前的部分）；无上游时回退到 `get_remotes` 的第一个远程（已保证 `origin` 优先），仍无则跳过并给出原因。
- **验收**：新增单元测试覆盖「筛选后选择收敛」与「远程名推导」。

### 0.4 诊断信息导出
- **后端**：在 `GitCli::run_git_with_env` 中把最近 200 次调用写入进程内环形缓冲（`Mutex<VecDeque<GitCallRecord>>`，不跨 `.await` 持锁），记录：子命令与参数、耗时、退出码、stderr 前 500 字符。
  - 脱敏：URL 中的凭据（`https://user:token@host` → `https://***@host`）与 `-c http.extraHeader=...` 一类参数值必须替换。
- **命令**：`export_diagnostics(target_path: String)`，写出一个文本 / JSON 文件，包含应用版本、操作系统、`git --version`、设置（不含扫描目录以外的路径）、项目数量与状态分布、最近 Git 调用记录。
- **前端**：设置 → 诊断页增加「导出诊断信息」按钮。保存对话框由 Rust 命令通过已接入的 `tauri-plugin-dialog` 打开，与现有备份导出一致，前端不另引 dialog 的 JS 包。
- **验收**：Rust 单测覆盖脱敏规则；导出文件中不出现明文凭据。

---

## 6. Phase 1：补齐 Git 死路

### 1.1 冲突编辑器 · 第一步：冲突块内联选择（D1）
- **后端命令**：
  - `get_conflict_file(repo_path, file_path) -> ConflictFile`，返回：
    - `working`：工作区当前内容（含冲突标记）；
    - `oursLabel` / `theirsLabel`：根据 `repo.state()` 判断是否处于 rebase / cherry-pick / revert 回放状态，复用 `resolve_conflict` 中的 ours/theirs 互换逻辑，给出「当前分支 / 传入提交」等用户可读标签；
    - `conflictKind`：`content` / `deletedByUs` / `deletedByThem` / `bothAdded` / `binary`（通过 `repo.index().conflicts()` 的 ancestor / our / their 是否存在判断）；
    - `isBinary`：任一侧 blob 为二进制。
  - `save_conflict_resolution(repo_path, file_path, content, stage: bool)`：路径校验 → 原子写入 → 若 `stage` 为真，先校验内容中不含残留的 `<<<<<<<` / `>>>>>>>` 标记行，再 `git add`。
  - `checkout_conflict_style(repo_path, file_path, style: "diff3")`：执行 `git checkout --conflict=diff3 -- <file>`，用于重新生成带共同祖先段的冲突标记。**会覆盖该文件的手动编辑**，前端须先确认。不修改用户的 `merge.conflictStyle` 配置。
- **前端解析**：新增 `src/lib/conflictParser.ts`，把 `working` 解析成「普通文本段 + 冲突块」序列，支持 `<<<<<<<` / `|||||||`（diff3）/ `=======` / `>>>>>>>`，容忍 CRLF；格式无法识别时返回错误，UI 回退到整文件取舍。
- **交互**（`ConflictEditor.tsx`，在 `DiffViewer` 中对 `conflicted` 文件替换原展示）：
  - 每个冲突块提供：保留当前、采用传入、两者都要（当前在前）、两者都要（传入在前）、手动编辑（块内文本框）。
  - 顶部显示「剩余冲突数」，提供「上一个 / 下一个冲突」跳转，以及「全部采用当前 / 全部采用传入」。
  - 「标记为已解决」在全部块处理完之前禁用；保存后刷新文件状态。
  - `deletedByUs` / `deletedByThem`：显示「保留文件」（`git add`）或「删除文件」（`git rm`）两个按钮。
  - `binary`：保留现有整文件取舍。
- **验收**：`conflictParser` 单测覆盖普通冲突、diff3、多块、CRLF、嵌套标记的误判；Rust 单测构造真实 merge 冲突，验证 `get_conflict_file` 的 `conflictKind` 与回放状态下的标签互换；人工验证 merge 与 rebase 两种场景。

### 1.2 冲突编辑器 · 第二步：三栏对比（D1，依赖 Phase 2 的 Shiki）
- **后端**：`get_conflict_file` 增加 `base` / `ours` / `theirs` 三份完整内容（索引 stage 1 / 2 / 3 的 blob），单份超过 2 MB 时不返回并提示使用外部工具。
- **布局**：上方三栏（当前 / 共同祖先 / 传入），只读、语法高亮、按冲突块对齐并同步滚动；下方为结果区，沿用第一步的冲突块模型，每块可选择来源或手动编辑。不引入完整代码编辑器依赖。
- **入口**：第一步编辑器中提供「三栏对比」切换，选择结果在两种视图间共享。
- **验收**：在大文件（5000 行，20 个冲突块）下滚动和切换保持流畅；结果与第一步视图一致。

### 1.3 安全强推（D2）
- **后端**：`push_with_timeout` 增加 `force_with_lease: bool` 参数；命令 `git_push` 增加 `force_with_lease: Option<bool>`（缺省为 `false`，兼容旧调用）。
  - 参数为 `--force-with-lease`；Git ≥ 2.30 时追加 `--force-if-includes`。
  - **原因**：后台自动 Fetch 会更新远程跟踪分支，单独使用 `--force-with-lease` 时，「期望值」会被悄悄刷新为最新远程值，保护失效；`--force-if-includes` 额外要求本地确实包含过该远程提交，才能放行。
- **受保护分支**：`AppSettings` 新增 `protected_branches: Vec<String>`（`serde(default)`，默认 `["main", "master"]`，支持 `release/*` 通配）。设置页可编辑。
- **交互**：
  - `PushModal` 增加「强制推送（--force-with-lease）」勾选项，默认不勾选；勾选后显示风险说明。
  - 目标分支匹配受保护规则时，必须输入完整分支名才能确认。
  - 普通推送因 non-fast-forward 被拒且本地刚做过修订或变基时，在失败提示中给出「使用安全强推」入口（打开 `PushModal` 并预勾选）。
  - 批量 Push 不提供强推。
- **验收**：Rust 单测用本地裸仓库模拟「远程有他人新提交」，验证 lease 拒绝；验证受保护分支匹配规则。

### 1.4 远程管理
- **后端命令**（全部走 `GitCli`）：`git_remote_add(name, url)`、`git_remote_remove(name)`、`git_remote_rename(old, new)`、`git_remote_set_url(name, url)`。
  - 校验远程名：非空、不以 `-` 开头、不含空白与 `:?*[\\^~`、长度 ≤ 100；URL 非空且不以 `-` 开头（防参数注入）。
- **前端**：新增 `RemoteModal.tsx`，从侧边栏「远程」分组标题的菜单进入；列表展示名称与 URL，支持添加、改名、改 URL、删除（删除需确认）。提供「添加 upstream」快捷入口，名称预填 `upstream`。
- **联动**：变更后刷新 `remotes`、分支列表，并对当前项目执行 `refreshSingleProject`，更新卡片上的 `remoteUrl` / `remoteHost`。
- **验收**：Rust 单测覆盖增删改查和非法名称拒绝。

### 1.5 子模块完整管理（D7）
- **识别（低开销）**：`get_repo_status` 只检查仓库根目录是否存在 `.gitmodules`，写入 `GitStatus.has_submodules`（`serde(default)`），不在刷新链路中遍历子模块。
- **详情（按需）**：命令 `get_submodules(repo_path) -> Vec<SubmoduleInfo>`，基于 `git2::Repository::submodules()`，返回 name、path、url、branch、`headId` / `indexId` / `workdirId`，以及状态：未初始化、已初始化且干净、指向的提交与父仓库记录不一致、子模块内有未提交改动。
- **操作**（走 `GitCli`，超时沿用设置）：
  - 初始化并更新：`git submodule update --init --recursive`；
  - 同步 URL：`git submodule sync --recursive`；
  - 更新到远程最新：`git submodule update --remote [<path>]`；
  - 添加：`git submodule add <url> <path>`（路径校验同第 3 节）；
  - 移除：`git submodule deinit -f -- <path>` → `git rm -f -- <path>` → 删除 `.git/modules/<path>`。删除前先 canonicalize，并确认目标位于本仓库的 `.git/modules` 下。
- **看板**：带子模块的项目卡片底部增加可折叠的子条目（复用 worktree 子条目的样式），显示路径、状态，以及「打开」按钮。
- **工作区**：
  - 侧边栏新增「子模块」分组，支持上述操作和「在新标签打开」。
  - 子模块标签复用 worktree 标签机制：worktree 标签以 `wt:` 前缀作为 `WorkspaceTab.id`，子模块标签使用 `sm:<projectId>:<path>` 前缀；`reconcileRepoTabs` 对 `sm:` 标签同样保留其 `repoPath`，父项目被删除时关闭对应标签。
  - 文件状态中子模块条目显示专用图标；其 Diff 显示「子模块提交 `abc1234` → `def5678`」以及两端提交摘要，而不是原始的 `Subproject commit` 文本。
- **克隆**：克隆对话框增加「同时克隆子模块（--recurse-submodules）」选项，默认勾选。
- **验收**：Rust 单测创建父仓库 + 子模块，覆盖状态识别、update、移除后 `.git/modules` 清理；前端单测覆盖子模块标签的恢复与清理。

### 1.6 Git LFS 识别
- **检测**：`get_repo_status` 已读取工作区状态；额外检查 `.gitattributes` 是否含 `filter=lfs`，写入 `GitStatus.uses_lfs`（`serde(default)`）。`git lfs version` 是否可用在应用启动时检测一次并缓存。
- **Diff**：当 blob 内容以 `version https://git-lfs.github.com/spec/v1` 开头时，后端标记 `DiffFile.lfs_pointer`（oid、size），前端显示「LFS 文件」卡片：新旧 oid、大小变化，而不是指针文本。
- **体检**：工作区健康体检增加一项：仓库使用 LFS 但本机未安装 `git-lfs` 时给出警告和安装指引。
- **操作**：侧边栏菜单提供「拉取 LFS 文件」（`git lfs pull`），仅在已安装时显示。
- **验收**：Rust 单测用手写的指针文件验证识别逻辑（不依赖 CI 安装 git-lfs）。

### 1.7 部分贮藏与清理未追踪文件
- **部分贮藏**：
  - `GitCli::stash` 增加 `paths: Vec<String>` 与 `staged_only: bool`；有路径时使用 `git stash push -m <msg> -- <paths...>`。
  - `staged_only` 使用 `--staged`，仅在 Git ≥ 2.35 时提供。
  - 交互：`FileStatusView` 支持多选后右键「贮藏所选文件」；`StashModal` 增加「仅贮藏已暂存的改动」选项。
- **清理未追踪文件**：
  - `git_clean_preview(repo_path, include_ignored, paths)` 执行 `git clean -n -d [-x] -- <paths>` 并解析出待删除列表。
  - `git_clean(repo_path, include_ignored, paths)` 只删除预览中出现、且用户确认过的路径（显式 pathspec），不接受空路径列表。
  - 交互：右键菜单与工具栏更多菜单提供「清理未追踪文件」；确认弹窗列出待删文件，「包括被忽略的文件（-x）」使用已有的 `confirmDialogChoice` 勾选框，默认不勾选。
- **验收**：Rust 单测覆盖按路径贮藏后其余改动保留；clean 预览与执行结果一致；空列表被拒绝。

---

## 7. Phase 2：阅读体验

### 2.1 Shiki 语法高亮（D3）
- **依赖**：`shiki`，使用细粒度入口 `shiki/core` + `createJavaScriptRegexEngine`（不加载 WASM），语言与主题通过动态 `import('@shikijs/langs/xxx')` 按需加载。
- **执行位置**：在 Web Worker 中完成分词（`src/workers/highlight.worker.ts`），主线程只接收分词结果，避免大文件卡顿。
- **Diff 中的正确性**：逐行单独分词会丢失多行上下文（块注释、多行字符串）。做法是把每个 Hunk 拼成两段连续文本——旧侧（上下文行 + 删除行）和新侧（上下文行 + 新增行）——分别分词，再按行号映射回 Diff 行。
- **主题**：浅色 / 深色分别使用 `github-light` / `github-dark`，跟随应用主题切换；Diff 增删背景色保持现有语义 Token，不被高亮主题覆盖。
- **降级与限制**：
  - Diff 超过 `maxDiffLines`、单行超过 2000 字符、语言无法识别时，回退纯文本。
  - 结果按「文件路径 + 内容哈希」做 LRU 缓存（上限 50 个文件）。
  - 设置新增 `diffSyntaxHighlight`（默认开启）。
- **覆盖范围**：工作区 Diff、提交详情 Diff、Stash Diff、文件历史 Diff、Blame、2.5 的文件浏览，以及 1.2 的三栏冲突视图。
- **验收**：首屏包体积不增加（Shiki 只出现在异步 chunk）；5000 行 Diff 首次高亮在 Worker 中完成、滚动无掉帧；关闭开关后行为与现在完全一致。

### 2.2 词级 Diff
- **算法**：新增 `src/lib/wordDiff.ts`。按现有 `buildSplitRows` 的规则，把同一 Hunk 内相邻的删除行与新增行配对；对每一对按 `\w+|\s+|[^\w\s]` 分词，再做 LCS 求出变化片段。
- **阈值**：单行超过 500 字符，或两行相似度低于 40% 时不做词级标注（避免整行花屏）。
- **渲染**：变化片段使用更深的增删底色，与 Shiki token 合并渲染（按字符区间切分 token）。统一视图和分栏视图都支持。
- **验收**：单元测试覆盖改一个词、改标点、整行重写（不标注）、中文文本。

### 2.3 忽略空白
- **后端**：`get_file_diff`、提交 Diff、Stash Diff 命令增加 `whitespace: Option<String>`（`none` / `change` / `all` / `eol`），映射到 `DiffOptions::ignore_whitespace_change` / `ignore_whitespace` / `ignore_whitespace_eol`。
- **交互**：Diff 头部增加切换下拉，选择按会话记忆。
- **关键约束**：忽略空白时，生成的 Hunk 与真实文件不再一一对应，`git apply` 会失败。因此该模式下必须禁用 Hunk / 行级暂存与丢弃，并显示提示「忽略空白时不可按块暂存」。
- **验收**：Rust 单测验证仅缩进变化时，`change` 模式下 Diff 为空。

### 2.4 图片 Diff
- **后端**：`get_blob_base64(repo_path, revision, path, max_bytes)`。`revision` 支持 `HEAD`、`INDEX`、`WORKDIR` 和提交 ID；默认上限 10 MB，超出则返回提示。
- **前端**：对 `png` / `jpg` / `jpeg` / `gif` / `webp` / `svg`，在二进制提示的位置显示图片对比：并排、滑动分割、叠加透明度三种模式；同时显示尺寸与文件大小变化。SVG 只通过 `<img>` 的 data URL 渲染，不内联进 DOM。
- **验收**：新增、删除、修改三种状态都能正确显示；超限文件给出提示。

### 2.5 按提交浏览文件树
- **后端**：
  - `get_tree_entries(repo_path, revision, dir)`：按目录懒加载，返回名称、类型、大小。
  - `get_file_content_at(repo_path, revision, path, max_bytes)`：返回文本或二进制标记。
- **前端**：`CommitDetailsModal` 增加「浏览文件」标签页，左侧目录树、右侧带语法高亮的只读查看器；提供「文件历史」「Blame」「另存为」（`dialog.save` 后由后端写出 blob）。
- **验收**：在万级文件的仓库中，展开目录响应时间 < 200 ms。

---

## 8. Phase 3：多仓库差异化

### 3.1 跨仓库代码搜索
- **后端**：`search_across_repos(paths, query, options, on_result: Channel<RepoSearchResult>)`。
  - 对每个仓库执行 `git grep -n -I --no-color --column [-i] [-w] [-E|-F] -e <query> [<rev>] -- <pathspec>`。`-I` 跳过二进制文件；`-e` 防止查询词被当成参数。
  - 并发由新的 `search_semaphore`（容量 4）控制。每个仓库完成后立即通过 `tauri::ipc::Channel` 推送结果，不等全部结束。
  - 每个仓库最多 200 条、全局最多 2000 条结果，超出后标记已截断。
  - 取消：前端发起新搜索时递增代次；后端在仓库之间检查代次，过期则停止。
  - 可选搜索范围：工作区文件（默认）或某个引用（如 `HEAD`、`origin/main`）。
- **前端**：
  - 入口：看板工具栏「搜索代码」，以及 ⌘K 中「在所有仓库中搜索」。
  - 范围：默认为当前筛选后可见的仓库，可切换为「仅批量选中的仓库」。
  - 结果按仓库 → 文件分组，高亮命中片段。点击结果：在新标签打开该仓库并定位文件；或「在编辑器中打开到该行」（对支持的编辑器传 `--goto file:line`，不支持时只打开文件）。
- **验收**：30 个仓库并发搜索不阻塞看板刷新；取消后不再有旧结果回流。

### 3.2 跨仓库批量分支操作（D7）
- **BulkDock 新增**：「切换分支」「新建分支」「打标签」。
- **后端**：
  - `bulk_checkout(paths, branch, create_if_missing, start_point)`：
    - 预检：工作区有改动的仓库默认跳过，并说明原因；可勾选「自动贮藏后切换」（`stash push -u -m "GitTree bulk checkout"`）。
    - 本地已有该分支则直接切换；只有远程有则建立跟踪分支；都没有且勾选了 `create_if_missing` 时从 `start_point`（默认为当前分支）创建。
  - `bulk_create_tag(paths, name, message, push)`：创建附注标签，可选推送到各仓库的上游远程。
  - 以上均使用 `Semaphore`（容量 4）并发执行，每个仓库返回独立结果。
- **前端**：执行前显示预检清单（会切换 / 会跳过 / 会新建），确认后执行；结果复用现有的批量结果面板。
- **验收**：Rust 单测覆盖「有改动时跳过」「仅远程存在时建立跟踪」「自动贮藏」三种路径。

### 3.3 系统通知与菜单栏图标（D6）
- **依赖**：`tauri-plugin-notification`；`tauri` 启用 `tray-icon` 特性；`capabilities/default.json` 增加 `notification:default`。Linux 依赖的 appindicator 已在 CI 中安装。
- **通知**：
  - 在 `useWorkspaceStore.autoFetchProjects` 完成后，对比每个项目前后的 `behindCommits` 和 Fetch 失败状态。
  - 只对「本次新增落后」或「新出现 Fetch 失败」的项目通知；同一项目、同一落后数不重复通知。超过 3 个项目时合并为一条（「5 个仓库有远程更新」）。
  - 窗口处于前台时不弹系统通知，只更新应用内状态。
  - 设置新增 `notifyRemoteChanges`、`notifyFetchErrors`（默认开启）。
- **菜单栏图标**：
  - 在 `lib.rs` 的 `setup` 中用 `TrayIconBuilder` 创建。菜单包含：待拉取 N / 待推送 N / 有改动 N（只读汇总）、「打开 GitTree」「立即 Fetch 全部」「退出」。
  - 前端在每次刷新后调用 `update_tray_summary(behind, ahead, dirty)`，后端只负责更新菜单文字；macOS 额外用 `set_title` 显示落后数（如 `↓3`），Windows / Linux 更新 tooltip。
  - 关闭窗口时应用照常退出，不常驻后台。
  - 设置新增 `showTrayIcon`（默认开启），关闭后移除图标。
- **验收**：三个平台均能显示图标和菜单；自动 Fetch 发现新提交时，窗口在后台会收到一条通知、在前台不会收到。

### 3.4 保存的视图预设
- **存储**：`AppSettings` 新增 `dashboard_presets: Vec<DashboardPreset>`（`serde(default)`，最多 20 个），因此会随 JSON 备份一起导出与导入。预设内容复用 `DashboardViewPreference` 中的筛选、标签、收藏、归档、搜索、排序与分组字段。
- **交互**：`FilterToolbar` 增加「视图」下拉：保存当前筛选为预设、切换、重命名、删除；⌘K 中可直接切换预设。应用预设后仍然遵循 0.3 的选择收敛规则。
- **验收**：单元测试覆盖预设的读写、非法数据容错与应用后的筛选结果。

### 3.5 通过本机 `gh` 读取 PR / CI 状态（D7）
- **前提检测**：启动后按需执行一次 `gh --version` 与 `gh auth status`，缓存结果。未安装或未登录时功能整体隐藏，设置页给出说明。GitTree 不保存任何令牌。
- **适用范围**：只对 `RemoteHost::GitHub` 的项目生效；GitHub Enterprise 主机交给 `gh` 自己的多主机配置。
- **后端**：`get_pull_requests(repo_path)` 在仓库目录执行 `gh pr list --state open --limit 50 --json number,title,url,headRefName,isDraft,reviewDecision,statusCheckRollup`，超时 15 秒，由独立 `Semaphore`（容量 2）限流。
- **展示**：
  - 工作区：侧边栏分支旁显示 PR 编号与检查状态（通过 / 失败 / 进行中）；点击用系统浏览器打开 PR。
  - 看板：卡片显示当前分支的 PR 状态；为避免触发 API 限流，看板侧默认关闭（设置 `showPrStatusOnDashboard`），工作区侧默认开启。
  - 结果缓存 5 分钟，提供手动刷新。
- **外链**：引入 `tauri-plugin-opener`（权限仅允许 `https://` 链接），与 Phase 4 的版本检查共用。
- **验收**：`gh` 不存在、未登录、命令超时三种情况都静默降级，不弹错误；JSON 解析有 Rust 单测（使用固定样例输出）。

---

## 9. Phase 4：产品化

### 4.1 新版本检查（D4）
- **前提**：项目目前尚未配置 GitHub 远程。需要先确定发布仓库的 `owner/repo`，写入配置常量；并且 Release 不能停留在草稿状态（GitHub 的 `releases/latest` 接口不返回草稿）。发布流程改为：草稿检查无误后手动发布，或在 tag 推送时直接发布。
- **实现**：
  - 前端请求 `https://api.github.com/repos/<owner>/<repo>/releases/latest`（无需鉴权），用 `@tauri-apps/api/app` 的 `getVersion()` 获取当前版本。
  - 新增 `src/lib/semver.ts` 做版本比较，忽略预发布版本，除非当前版本本身就是预发布。
  - 启动时最多每 24 小时检查一次（时间戳存在 `localStorage`）；设置 → 关于页提供「检查更新」按钮。
  - 发现新版本时显示一次非打扰提示，包含版本号与更新说明摘要；「前往下载」通过 opener 打开 Release 页面；「跳过此版本」后不再提示该版本。
  - 设置新增 `checkForUpdates`（默认开启）。网络失败静默忽略。
- **验收**：`semver.ts` 单测覆盖常见版本格式；断网时无任何错误提示。

### 4.2 端到端 UI 测试（D7）
- **平台限制**：`tauri-driver` 只支持 Linux（WebKitWebDriver）和 Windows（Edge WebDriver），macOS 的 WKWebView 没有 WebDriver。因此 E2E 在 CI 的 Ubuntu 与 Windows 上运行，macOS 依赖单元测试与人工验证。
- **测试数据隔离**：`ProjectStore::default_store` 支持环境变量 `GITTREE_DATA_DIR` 覆盖数据目录，E2E 使用临时目录，不污染真实配置。
- **工具**：WebdriverIO + `tauri-driver`；测试前用脚本在临时目录生成若干 fixture 仓库（干净、有改动、有冲突、带子模块）。
- **首批场景**：
  1. 添加项目后看板出现卡片，状态筛选生效；
  2. 打开项目标签，暂存文件并提交；
  3. 重启应用后筛选与标签恢复；
  4. 冲突文件通过内联编辑器解决并标记已解决；
  5. 移除项目时默认不删除本地文件。
- **CI**：新增独立 job `e2e`（ubuntu-22.04 安装 `webkit2gtk-driver` 并使用 `xvfb-run`；windows-latest 使用匹配版本的 Edge WebDriver）。稳定运行两周后再设为必需检查。

---

## 10. 新增设置项汇总（均需 `serde(default)` 与前端默认值）

| 字段 | 默认值 | 所属功能 |
| :--- | :--- | :--- |
| `protectedBranches` | `["main", "master"]` | 1.3 安全强推 |
| `diffSyntaxHighlight` | `true` | 2.1 语法高亮 |
| `notifyRemoteChanges` | `true` | 3.3 通知 |
| `notifyFetchErrors` | `true` | 3.3 通知 |
| `showTrayIcon` | `true` | 3.3 菜单栏 |
| `dashboardPresets` | `[]` | 3.4 视图预设 |
| `showPrStatusOnDashboard` | `false` | 3.5 PR 状态 |
| `checkForUpdates` | `true` | 4.1 版本检查 |

## 11. 新增依赖汇总

| 依赖 | 位置 | 用途 |
| :--- | :--- | :--- |
| `vitest`、`jsdom`、`@testing-library/react`、`@testing-library/jest-dom` | npm dev | 0.1 单元测试 |
| `shiki` | npm | 2.1 语法高亮（异步 chunk） |
| `tauri-plugin-notification`（含 npm 包） | Cargo + npm | 3.3 系统通知 |
| `tauri` 的 `tray-icon` 特性 | Cargo | 3.3 菜单栏图标 |
| `tauri-plugin-opener`（含 npm 包） | Cargo + npm | 3.5 / 4.1 打开外部链接 |
| `@wdio/cli` 等 WebdriverIO 套件、`tauri-driver` | npm dev / CI | 4.2 端到端测试 |

## 12. 风险与对策

| 风险 | 对策 |
| :--- | :--- |
| 冲突标记解析与 Git 实际格式不一致（自定义 marker 长度、diff3 / zdiff3） | 解析器按标记前缀与长度容错；无法识别时回退整文件取舍，绝不写回部分解析的结果 |
| 后台 Fetch 让 `--force-with-lease` 失效 | 同时使用 `--force-if-includes`；Git 版本不足时在强推选项旁显示警告 |
| Shiki 高亮拖慢大 Diff | Worker 分词、行数与行长上限、LRU 缓存、设置开关 |
| `gh` 调用触发 GitHub API 限流 | 看板默认关闭、5 分钟缓存、限流 Semaphore、只查当前分支相关数据 |
| 子模块移除误删文件 | 删除 `.git/modules` 前 canonicalize 并校验前缀；全流程先 deinit 再 rm |
| 菜单栏图标在不同 Linux 桌面环境表现不一 | 图标可在设置中关闭；失败时只记录日志，不影响主窗口 |
| E2E 在 CI 上不稳定 | 独立 job、先不设为必需、fixture 仓库每次重建 |

## 13. 每阶段完成标准

每个阶段宣布完成前，必须全新运行并全部通过：

1. `npm run build`
2. `npm test`
3. `cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings`
4. `cargo test --manifest-path src-tauri/Cargo.toml`
5. 抽检既有核心链路：看板刷新与筛选、多标签切换与恢复、暂存 / 提交 / 推送、Hunk 暂存、提交图谱。

Phase 4 完成后，第 3 步与第 4 步之外再加上 E2E job 通过。
