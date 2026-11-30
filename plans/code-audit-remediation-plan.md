# GitTree 代码深度审计核验与修复计划

> **文档状态**：已完成全部 18 项缺陷修复与验证（Phase A ~ D 均已独立提交）  
> **目标目录**：`plans/code-audit-remediation-plan.md`  
> **核验结论**：用户提出的 **18 项审计问题经逐条核对源码后全部真实存在**，未发现误报；其中 Interactive Rebase 截断（第 12 项）在 `git rebase -i` 执行语义下还存在隐式丢失老提交的高危风险，应提级与前几项一同优先处理。

---

## 1. 逐项源码核验矩阵（18 / 18 确认存在）

### A. 会做错事的路径（12 项）

| 编号 | 问题概要 | 核验结论 | 实证源码位置 | 根因与实际危害 | 建议优先级 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **1** | 打开关联 Worktree 实际仍进入并操作主仓库；侧边栏无法直接切换进 Worktree | **确认存在** | [App.tsx](file:///Users/wang/Desktop/Coding/GitTree/src/App.tsx#L319-L368)<br>[RepoWorkspace.tsx](file:///Users/wang/Desktop/Coding/GitTree/src/components/repo/RepoWorkspace.tsx#L52-L62)<br>[RepoToolbar.tsx](file:///Users/wang/Desktop/Coding/GitTree/src/components/repo/RepoToolbar.tsx#L57-L66)<br>[RepoSidebar.tsx](file:///Users/wang/Desktop/Coding/GitTree/src/components/repo/RepoSidebar.tsx#L371) | `openWorktreeTab` 虽写入了 `tab.repoPath = worktree.path`，但 `App.tsx` 仅传 `project={activeProject}`；`RepoWorkspace` 用 `project.localPath` 覆盖 `currentRepoPath`，且 `RepoToolbar` 打开终端/编辑器也硬编码 `project.localPath`；`RepoSidebar` 点击 worktree 项仅打开管理弹窗。 | **P0** |
| **2** | Rebase / Cherry-pick 冲突时「我的版本」与「对方版本」方向相反 | **确认存在** | [cli.rs](file:///Users/wang/Desktop/Coding/GitTree/src-tauri/src/git/cli.rs#L790-L810) | `resolve_conflict` 固定按 `"ours" => "--ours"`、`"theirs" => "--theirs"` 执行。Git 在 `merge` 时 `--ours` 为当前分支，但在 `rebase` / `cherry-pick` / `revert` 时 HEAD 指向目标基准（上游），被重放的本地提交位于 Stage 3（`--theirs`），点击“使用我的版本”会反留上游而丢掉自己的改动。 | **P0** |
| **3** | 「全选」与 `⌘A` 选中全部仓库而非当前可见列表，批量操作误伤隐藏/已归档仓库 | **确认存在** | [App.tsx](file:///Users/wang/Desktop/Coding/GitTree/src/App.tsx#L229-L233)<br>[BulkDock.tsx](file:///Users/wang/Desktop/Coding/GitTree/src/components/dashboard/BulkDock.tsx#L97) | 两处均直接传 `projects.map((p) => p.id)`，绕过了 `Dashboard` 的搜索、状态、标签、收藏与归档过滤，导致后续批量 `Fetch / Pull / Push` 误操作不可见仓库和已归档仓库。 | **P0** |
| **4** | 批量暂存 `stageFiles` 不校验单文件结果，失败仍提示成功 | **确认存在** | [useRepoStore.ts](file:///Users/wang/Desktop/Coding/GitTree/src/stores/useRepoStore.ts#L1351-L1364) | 循环 `await tauriApi.gitStageFile(...)` 后丢弃返回值，未检查 `res.success`，只要命令没抛异常就一律 toast `stagedBatch`，而 `discardFiles` 同文件下方却做了逐个判断。 | **P1** |
| **5** | 暂存或取消暂存最后一个 Hunk 后，Diff 跳转到列表中其他文件 | **确认存在** | [useRepoStore.ts](file:///Users/wang/Desktop/Coding/GitTree/src/stores/useRepoStore.ts#L1265-L1280)<br>[useRepoStore.ts](file:///Users/wang/Desktop/Coding/GitTree/src/stores/useRepoStore.ts#L1421-L1450) | `loadRepoData` 按 `f.path === selectedFilePath && f.isStaged === selectedFileStaged` 精确匹配；整文件所有 hunk 移至另一侧后原侧条消失，未先回退匹配同路径的另一侧条目，直接选中了 `files[0]`。 | **P1** |
| **6** | 重命名文件的历史记录与 Ref 对比点击后无 Diff | **确认存在** | [cli.rs](file:///Users/wang/Desktop/Coding/GitTree/src-tauri/src/git/cli.rs#L815-L835)<br>[FileHistoryModal.tsx](file:///Users/wang/Desktop/Coding/GitTree/src/components/repo/dialogs/FileHistoryModal.tsx#L78)<br>[reader.rs](file:///Users/wang/Desktop/Coding/GitTree/src-tauri/src/git/reader.rs#L705-L707)<br>[insights.rs](file:///Users/wang/Desktop/Coding/GitTree/src-tauri/src/git/insights.rs#L548-L615) | `get_file_history` 用 `git log --follow` 追出了改名前提交，但弹窗和 `get_commit_file_diff` 只按当前 `filePath` 做 pathspec；同时 `compare_refs` 未开启 `find_similar` 且 `get_compare_file_diff` 仅传单个 `filePath`，无法覆盖改名旧路径。 | **P1** |
| **7** | 新分支勾选 `Commit & Push` 未设置上游导致提交成功但推送失败 | **确认存在** | [useRepoStore.ts](file:///Users/wang/Desktop/Coding/GitTree/src/stores/useRepoStore.ts#L1590-L1598) | `commitChanges` 成功后仅调用 `void doPush()`（`setUpstream` 默认 `false`），没有像 `PushModal` 那样检测 `!currentBranch?.upstream` 并自动携带 `setUpstream: true`。 | **P1** |
| **8** | 批量 Pull 不读 `defaultPullRebase`，且与 README 中「仅 Fast-Forward」不符 | **确认存在** | [useWorkspaceStore.ts](file:///Users/wang/Desktop/Coding/GitTree/src/stores/useWorkspaceStore.ts#L572-L600)<br>[README.zh-CN.md](file:///Users/wang/Desktop/Coding/GitTree/README.zh-CN.md#L26) | `runBulkPull` 调用 `tauriApi.gitPull(p.localPath)`（`rebase` 默认 `false`），既未读取 `settings.defaultPullRebase`，也未传 `--ff-only`，仅在前端跳过了 `uncommittedFiles > 0` 的仓库，存在发生意外分叉合并与与文档承诺不一致问题。 | **P1** |
| **9** | 后端 `compute_project_status` 漏判 `Ready`，导致卡片显示蓝色但归类/筛选按 `Synced` | **确认存在** | [pool.rs](file:///Users/wang/Desktop/Coding/GitTree/src-tauri/src/git/pool.rs#L480-L503)<br>[projectStatus.ts](file:///Users/wang/Desktop/Coding/GitTree/src/lib/projectStatus.ts#L86)<br>[FilterToolbar.tsx](file:///Users/wang/Desktop/Coding/GitTree/src/components/dashboard/FilterToolbar.tsx#L190-L199) | `compute_project_status` 在 `has_remote == true` 且无 ahead/behind/dirty 时直接返回 `Synced`，忽略了 `upstream.is_none()`；前端 `resolveProjectStatusStyle` 画成蓝色 `ready`，但 `FilterToolbar` 缺少 `ready` 选项，筛选「已同步」会混入蓝卡。 | **P1** |
| **10** | 活动时间线跳转至 15 秒内看过的仓库时，选中了提交但右侧文件与 Diff 为空 | **确认存在** | [useRepoStore.ts](file:///Users/wang/Desktop/Coding/GitTree/src/stores/useRepoStore.ts#L326-L393) | `focusProjectCommit` 清空了 `selectedCommitFiles` / `selectedCommitDiff`；若该仓会话 `lastFetchedAt <= 15s`，`setRepoPath` 不会触发 `loadRepoData` 也不会调用 `setSelectedCommitId(commitId)` 拉取文件列表与 Diff。 | **P1** |
| **11** | 保存 Stash 失败时无任何错误提示 | **确认存在** | [StashModal.tsx](file:///Users/wang/Desktop/Coding/GitTree/src/components/repo/dialogs/StashModal.tsx#L92-L109) | `handleSave` 只处理 `if (res.success)` 且只有 `try...finally` 没有 `else` 错误 toast 也没有 `catch`，失败时静默卡住。 | **P1** |
| **12** | 交互式变基静默只取 100 个提交，超长分支存在截断与隐式丢弃风险 | **确认存在** | [cli.rs](file:///Users/wang/Desktop/Coding/GitTree/src-tauri/src/git/cli.rs#L1507) | `get_rebase_commits` 硬编码 `revwalk.take(100)` 且返回模型未告知是否截断；若 `base..HEAD` 超过 100 个提交，生成 todo 时遗漏老提交，按 `git rebase -i` 机制未出现在 todo 中的提交极易在应用序列时被隐式丢弃。 | **P0** |

---

### B. 界面有但动作未闭环（3 项）

| 编号 | 问题概要 | 核验结论 | 实证源码位置 | 现状与需补齐内容 | 建议优先级 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **13** | 健康检查「上游已消失（goneUpstreamBranches）」仅展示无清理操作 | **确认存在** | [WorkspaceHygieneModal.tsx](file:///Users/wang/Desktop/Coding/GitTree/src/components/dashboard/WorkspaceHygieneModal.tsx#L373-L382) | 仅有橙色 badge 与分支名列表，无一键删除操作；因上游消失分支可能包含未合入本地提交，需单独提供带高危警告确认与变更对比展示的强制清理（`git branch -D`）能力。 | **P2** |
| **14** | Windows / Linux 默认终端设置不生效 | **确认存在** | [commands.rs](file:///Users/wang/Desktop/Coding/GitTree/src-tauri/src/commands.rs#L1284-L1305)<br>[SettingsTabs.tsx](file:///Users/wang/Desktop/Coding/GitTree/src/components/settings/SettingsTabs.tsx#L326-L336) | 非 macOS 分支写有 `let _ = app_pref;`，硬编码启动 `cmd` 或 `x-terminal-emulator`；前端则无论平台统一展示 macOS 的 `iTerm2` / `Warp` / `Ghostty` 选项。 | **P2** |
| **15** | 「撤回操作」新建并切换 `rescue/<sha>`，原分支仍停留在错误状态 | **确认存在** | [RepoToolbar.tsx](file:///Users/wang/Desktop/Coding/GitTree/src/components/repo/RepoToolbar.tsx#L76-L106)<br>[ReflogModal.tsx](file:///Users/wang/Desktop/Coding/GitTree/src/components/repo/dialogs/ReflogModal.tsx#L268-L282) | 当前确认弹窗已写明是“创建并切换到救援分支”，不会修改原分支指针；用户预期常包含“直接将原分支撤回 `HEAD@{1}`”。应提供明确的**双选项确认**（原地 Mixed/Keep 重置当前分支 vs 创建安全救援分支）。 | **P2** |

---

### C. 数据会偏但不损坏仓库（3 项）

| 编号 | 问题概要 | 核验结论 | 实证源码位置 | 偏差原因与改进点 | 建议优先级 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **16** | Sparkline 最多扫 500 次提交、Activity 最多扫 5000 次导致高产仓库偏低 | **确认存在** | [reader.rs](file:///Users/wang/Desktop/Coding/GitTree/src-tauri/src/git/reader.rs#L901)<br>[reader.rs](file:///Users/wang/Desktop/Coding/GitTree/src-tauri/src/git/reader.rs#L1121) | 两处均已有按时间早停条件（`secs < start_ts` / `commit_date < start_date`），但额外叠加了硬性 `take(500)` / `take(5000)` 数量截断，对日均百次提交的高频仓库或 Monorepo 会过早停止统计。 | **P3** |
| **17** | 活跃仓库排行近 30 天为 0 时进度条用 365 天值但数字仍显示 30 天的 `0` | **确认存在** | [ActivityDashboard.tsx](file:///Users/wang/Desktop/Coding/GitTree/src/components/dashboard/ActivityDashboard.tsx#L258-L261)<br>[ActivityDashboard.tsx](file:///Users/wang/Desktop/Coding/GitTree/src/components/dashboard/ActivityDashboard.tsx#L476-L510) | `count = repo.commitCount30d || repo.commitCount365d` 计算进度条宽度 `pct`，但左侧主数字显示的是 `repo.commitCount30d`（0 次），导致 0 次仓库出现很长进度条的视觉矛盾。 | **P3** |
| **18** | 时间线上历史提交旁的分支名显示的是当前仓库 HEAD 分支，而非提交当时的分支 | **确认存在** | [reader.rs](file:///Users/wang/Desktop/Coding/GitTree/src-tauri/src/git/reader.rs#L955) | `ProjectCommitEvent.branch` 直接赋值为 `stats.branch.clone()`（当前 HEAD 分支）。Git 提交本身不记录“创建时所在分支名”，若展示当前分支需显式语义标注（或仅在切换/筛选时标明为当前分支视角）避免误导。 | **P3** |

---

## 2. 分阶段修复方案与验收设计

> 遵循项目工程规范（`tauri-v2`、`rust-best-practices`、`rust-async-patterns`、`tailwind-design-system`、React/Zustand 规范），所有变更保持 `projects.json` / `settings.json` 向后兼容（Rust 使用 `#[serde(default)]`、TS 使用可选字段）。

### Phase A：高危操作正确性修复（P0 — 涉及问题 #1, #2, #12, #3）
1. **Worktree Tab 真实路径透传与侧边栏切换（#1）**
   - `App.tsx` 将完整 `activeTab`（或 `effectiveRepoPath = activeTab.repoPath || activeProject.localPath`）传入 `RepoWorkspace`。
   - `RepoWorkspace` 与 `RepoToolbar` 全部改用 `effectiveRepoPath`（包括 `setRepoPath(effectiveRepoPath)`、打开终端、打开编辑器），并在 `Project` 仅作为展示元信息与父仓索引。
   - `RepoSidebar.tsx` 的 `Worktrees` 列表项支持区分主动作（直接切入/打开对应 Worktree Tab）与辅助按钮（打开管理弹窗 / 编辑器 / 终端）。
2. **Rebase / Cherry-pick 冲突语义自动对齐（#2）**
   - `GitCli::resolve_conflict` 内部通过 `git2::Repository::state()` 判断当前是否处于 `Rebase*` / `CherryPick*` / `Revert*` 状态：
     - 普通 `Merge`：`"ours" => "--ours"`、`"theirs" => "--theirs"`；
     - `Rebase* / CherryPick* / Revert*`：自动反转（`"ours"` 代表用户正在重放的本地提交即 `--theirs`，`"theirs"` 代表上游目标即 `--ours`）。
   - 在 `cli.rs` 新增真实 rebase 冲突 + `resolve_conflict("ours")` 验证本地改动被保留的单元测试。
3. **Interactive Rebase 移除静默 100 条截断并防呆保护（#12）**
   - `get_rebase_commits` 取消无提示 `take(100)` 截断：默认完整收集 `base..HEAD`（并设安全保护上限如 `1000` 条；若超出上限直接返回明确错误提示用户选择更近的基准提交，防止生成残缺序列导致老提交被隐式丢弃）。
4. **看板全选与 `⌘A` 仅选当前过滤后可见仓库（#3）**
   - 提取纯函数 `filterDashboardProjects(projects, filterState)` 至 [dashboardView.ts](file:///Users/wang/Desktop/Coding/GitTree/src/lib/dashboardView.ts)，在 `Dashboard.tsx`、`BulkDock.tsx` 与 `App.tsx`（`⌘A`）三处统一复用。
   - 修改筛选条件导致原已选仓库不可见时（或执行 Bulk 操作前），仅针对当前筛选可见集合执行，防止误操作隐藏/已归档仓库。

### Phase B：工作区、提交、对比与状态一致性修复（P1 — 涉及问题 #4 ~ #11）
5. **批量 `stageFiles` 真实结果检查（#4）**
   - `useRepoStore.ts` 中 `stageFiles` 检查每次 `res.success`，汇总 `succeededCount` 与失败项 `failedErrors`，刷新状态后分别给出全成功、部分失败警告或失败错误提示。
6. **Hunk 暂存/撤回后稳定追踪同一文件 Diff（#5）**
   - `loadRepoData` 刷新工作区文件选中逻辑调整优先级：
     1. 精确匹配 `path === selectedFilePath && isStaged === selectedFileStaged`；
     2. 回退匹配 `path === selectedFilePath`（同文件在另一侧 Staged/Unstaged）；
     3. 若该文件彻底干净（已无任何改动），再选中列表第一项。
7. **重命名文件历史与 Ref 对比完整支持 Diff（#6）**
   - `GitCli::get_file_history` 解析 `--follow --name-status`（或返回结构体包含每次提交当时的 `commit_file_path`），`FileHistoryModal` 使用对应历史提交时的真实路径请求 Diff。
   - `GitInsights::compare_refs` 对 `diff_tree_to_tree` 启用 `diff.find_similar(Some(&mut DiffFindOptions::new().renames(true)))` 识别 `Renamed` 及 `old_path`；`get_commit_file_diff` 与 `get_compare_file_diff` 支持同时传入/匹配 `old_path` 与 `new_path`（开启 `find_similar`）。
8. **新分支 `Commit & Push` 自动 `-u` 设上游（#7）**
   - `commitChanges` 在执行 `pushAfterCommit` 时检查当前活跃分支是否有 `upstream`；无上游则自动调用 `doPush(undefined, currentBranch.name, true)`。
9. **批量 Pull 语义与设置/文档对齐（#8）**
   - 后端 `pull_with_timeout` 增加 `ff_only: bool` 参数（传 `--ff-only`）或与 `settings.defaultPullRebase` 结合：在 Bulk Dock 批量 Pull 中默认采用安全的 `--ff-only`（当配置 `defaultPullRebase` 时可在设置提示或遵循快速安全策略），同步更新提示文案与 `README` 描述确保代码与文档一致。
10. **补全 `ProjectStatus::Ready` 后端计算与看板筛选（#9）**
    - `pool.rs` 的 `compute_project_status` 在 `has_remote && upstream.is_none()` 且无改动时返回 `ProjectStatus::Ready`（补充单元测试）。
    - `FilterToolbar.tsx` 补齐 `ready` 状态筛选选项及中英文文案。
11. **活动时间线跳转近日仓库加载提交详情与 Diff（#10）**
    - `setRepoPath` 恢复或切换会话时，若 `restored.viewMode === 'history' && restored.selectedCommitId && restored.selectedCommitFiles.length === 0`，立即主动调用 `void get().setSelectedCommitId(restored.selectedCommitId)`。
12. **`StashModal` 保存失败明确提示与命令日志同步（#11）**
    - 为 `handleSave` 补充 `else { toast.error(...) }`、`catch` 错误提示，并将执行结果写入 `lastCmdResult`。

### Phase C：界面未闭环功能补齐（P2 — 涉及问题 #13, #14, #15）
13. **健康检查「上游已消失」分支清理能力（#13）**
    - `WorkspaceHygieneModal` 为 `goneUpstreamBranches` 增加独立的清理操作按钮（提示“上游已消失且可能包含未合入本地提交”，二次危险确认后执行 `gitDeleteBranch(..., force = true)` 并纳入同一套「变更前后对比」状态记录）。
14. **跨平台终端偏好真实生效与选项按平台收敛（#14）**
    - 后端提供当前平台标识或平台适配的终端启动列表：macOS（`Terminal` / `iTerm2` / `Warp` / `Ghostty` / `VS Code`）、Windows（`cmd` / `PowerShell` / `Windows Terminal (wt)` / `Git Bash` / `VS Code`）、Linux（`默认终端 x-terminal-emulator` / `gnome-terminal` / `konsole` / `alacritty` / `kitty` / `VS Code`）。
    - 前端 `SettingsTabs` 按运行平台渲染支持项，后端 `open_in_terminal` 根据 `app_pref` 实际拉起对应终端。
15. **「撤回操作」支持“原地回退当前分支”或“新建救援分支”双路径（#15）**
    - 在工具栏快捷 Undo 与 `ReflogModal` 中保留安全的救援分支创建选项，同时新增显式受保护的 **「将当前分支回退到操作前（`HEAD@{1}`）」** 动作（检查工作区干净 / 使用 `--keep` 并提示风险），清晰告知两者差异。

### Phase D：统计口径与可视化准确性修正（P3 — 涉及问题 #16, #17, #18）
16. **放宽 Sparkline / Activity 提交数截断并依赖时间边界早停（#16）**
    - `collect_repo_sparkline`（14 天）与 `collect_repo_activity`（365 天）去掉过低的 `500` / `5000` 硬截断（提高安全防呆上限如 `10_000` / `50_000`，主要依赖已有时间戳边界早停），保证高产仓库数据不失真。
17. **活跃仓库排行进度条与数字口径统一（#17）**
    - `ActivityDashboard` 排行项改为统一优先按 30 天统计宽度；若明确退化显示 365 天活跃度，主数值同步显示对应 365 天提交数并标注口径标签，消除“显示 0 次却画长条”的矛盾。
18. **全局时间线分支徽标语义准确化（#18）**
    - 在 `ActivityDashboard` 时间线每条提交旁将当前仓库 `HEAD` 分支标记与说明明确为当前仓库工作分支视角（如加 `HEAD:` 前缀或提示“仓库当前所在分支”），避免误读为“该历史提交创建时所在的分支”。

---

## 3. 准出验证标准（每阶段提交前必须全部满足）
1. `npm run build`（TypeScript 类型检查 + Vite 生产构建）退出码 `0`；
2. `cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings` 零警告；
3. `cargo test --manifest-path src-tauri/Cargo.toml` 全部既有与新增单元测试通过（含 `rebase` 冲突方向、工作树路径、过滤全选、`Ready` 状态与重命名 Diff 回归测试）；
4. 每个 Phase（或高危项）独立提交并确认工作区干净。

---

## 4. 修复提交与验证记录

- **Phase A（P0：#1, #2, #12, #3）**：提交 `241bc0a` — `fix(core): fix worktree tab path, rebase conflict ours/theirs, rebase cap, and filtered select-all`
- **Phase B（P1：#4 ~ #11）**：提交 `0854335` — `fix(workflow): fix batch stage checks, hunk diff focus, rename diffs, bulk pull, ready status, and stash toast`
- **Phase C（P2：#13 ~ #15）**：提交 `0d81c39` — `fix(ux): add gone-branch cleanup, cross-platform terminals, and in-place undo option`
- **Phase D（P3：#16 ~ #18）**：提交 `2408924` — `fix(analytics): raise revwalk limits, align top-repo bar metric, and clarify timeline branch label`
- **全量构建、静态检查与单元测试**：全部 4 个阶段均已通过 `npm run build`、`cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings` 与 `cargo test --manifest-path src-tauri/Cargo.toml`。
- **已知验证边界**：macOS 本机无法直接执行 Windows / Linux 实体终端拉起测试（#14），且桌面端实际交互点检需人工在 `npm run tauri dev` 窗口中走查。
