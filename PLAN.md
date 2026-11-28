# GitTree 开发计划（已确认定稿）

> 状态：**已确认，可执行**
> 项目路径：`/Users/wang/Desktop/Coding/GitTree`
> 参考项目：`/Users/wang/Desktop/Coding/bitgit`（首页项目聚合与视图逻辑） + SourceTree（多 Tab 单仓库分支/标签/提交/远程管理交互）

---

## 1. 已确认的核心架构与产品决策

1. **技术栈与高性能引擎**：
   - **Tauri v2 + 纯 Rust Git 核心 + React / TypeScript / Tailwind CSS / Zustand**。
   - **彻底摒弃 Electron 与 Node Sidecar**：使用系统原生 WebView（macOS WKWebView），后端直连 Rust，无 Chromium 常驻进程，无 BitGit 中 `Node git-service` sidecar 的跨进程序列化开销。
   - **读写分离 Git 引擎**：
     - **高频读操作**（仓库状态、当前分支、ahead/behind、未提交文件数、本地/远程分支列表、Tag 列表、Stash 列表、Commit History、Diff 解析）：在 Rust 线程池内通过 `git2` (libgit2) / `gix` **进程内直接读取 `.git`**，零子进程创建开销。
     - **写与网络操作**（`fetch`、`pull`、`push`、含复杂认证或 Hook 的 `commit`/`merge`）：通过受控的 `git` CLI 子进程执行，天然继承用户本机 SSH Agent、`.gitconfig`、credential helper 与 GPG 签名能力。
2. **多窗口与视图组织**：
   - **顶部多标签页（Tab Bar）**：首页 `Projects` 聚合看板固定在首个不可关闭的 Tab；双击或点击进入仓库卡片时，在顶部新开该仓库的独立 Tab（类似 SourceTree / 浏览器），多仓库切换时各自保留独立的筛选、选中提交与 Diff 现场。
   - **首页灵活聚合**：复刻并增强参考截图（BitGit `Simple + Grid`）的看板体验，同时新增 **分组聚合视图（平铺 / 按 Label 分组 / 按本地目录分组）**，以及底部的批量操作坞（Bulk Dock）。
3. **首期（MVP）单仓库功能范围**：
   - **完整基础闭环**：
     - Workspace（工作区变更列表、Stage/Unstage/Discard、Unified/Split Diff 预览、Commit + Amend）
     - Commit Graph（虚拟滚动提交历史与多分支拓扑线）
     - Branches（本地/远程分支层级树、Checkout、新建、Merge、重命名、删除）
     - Tags（列表、创建轻量/附注 Tag、推送到远程、删除本地/远程 Tag）
     - Stashes（创建、查看 Diff、Apply/Pop/Drop）
     - Remotes（Fetch / Pull / Push / 进度与错误反馈）
4. **存储与导入策略**：
   - **独立本地存储**：使用本地 SQLite（`rusqlite`）或原子写入 JSON（带 `.bak` 自动恢复与校验，借鉴 BitGit `project_cache.rs` 的安全持久化机制），支持用户配置多个工作目录一键递归扫描导入（参考 BitGit `scanner.rs` 并增加 `.gitignore`/深度/`node_modules` 剪枝）。
   - **兼容 BitGit 导入**：提供可选「从 BitGit 导入」功能，读取 BitGit 的 `projects.json` 自动迁移项目路径、收藏、归档与 `labels` 分组标签（只读导入，不修改 BitGit 原数据）。

---

## 2. 开发规范与 Skill 强制约束

为保证多阶段实现不偏离架构与质量基线，每个 Phase 动手编码与交付验收前**必须**加载并遵守以下项目级与全局 Skill 约束：

### 2.1 已挂载 Skill 清单与适用边界

| 作用域 | Skill 名称 | 路径 | 约束覆盖范围 |
| :--- | :--- | :--- | :--- |
| 项目级 | `tauri-v2` | `.agents/skills/tauri-v2/SKILL.md` | Tauri v2 工程结构、`src-tauri/src/lib.rs` 命令注册（`generate_handler!`）、`capabilities/*.json` 权限白名单、IPC（`invoke` / `emit` / `Channel`）、状态管理与构建配置 |
| 项目级 | `rust-best-practices` | `.agents/skills/rust-best-practices/SKILL.md` | 惯用 Rust 写法（借用优先于无谓克隆）、`Result` 错误处理分层、Clippy 规范、性能意识与单元测试组织 |
| 项目级 | `rust-async-patterns` | `.agents/skills/rust-async-patterns/SKILL.md` | Tokio 异步模型、阻塞任务隔离（`spawn_blocking`）、信号量限流、Channel/Stream 流式进度与取消/超时控制 |
| 项目级 | `tailwind-design-system` | `.agents/skills/tailwind-design-system/SKILL.md` | **Tailwind CSS v4** CSS-first 配置（`@import "tailwindcss"`、`@theme`、`@custom-variant dark`）、Design Token、组件变体与无障碍/深色模式规范 |
| 全局级 | `vercel-react-best-practices` | `~/.agents/skills/vercel-react-best-practices/SKILL.md` | 消除异步请求瀑布流、按需懒加载重依赖（如 Diff/Graph 视图）、减少无效重渲染与列表性能 |
| 全局级 | `vercel-composition-patterns` | `~/.agents/skills/vercel-composition-patterns/SKILL.md` | 使用组件组合与显式变体替代布尔 Props 膨胀（适用于卡片、Toolbar、侧边栏、弹窗） |
| 全局级 | `frontend-design` | `~/.agents/skills/frontend-design/SKILL.md` | 高密度桌面工具信息层级、状态色彩对比度与交互反馈一致性 |
| 全局级 | `verification-before-completion` | `~/.agents/skills/verification-before-completion/SKILL.md` | **交付铁律**：任何完成/修复/通过声明前，必须实际运行编译、Lint 与测试命令并核对真实输出 |

### 2.2 关键技术硬性约束（执行防漏清单）

1. **Tauri v2 安全与 IPC 约束（`tauri-v2`）**：
   - 所有前端调用的系统能力（文件对话框、打开外部链接、终端/Finder 启动、FSEvents 事件等）必须在 `src-tauri/capabilities/default.json` 显式授权，禁止依赖未声明的默认放行。
   - 新增或修改 `#[tauri::command]` 后必须同步检查 `tauri::generate_handler![]` 注册与前端 `src/lib/tauri.ts` 类型签名一致。
   - 托管在 `tauri::State` 中的共享状态（如项目存储锁、Watcher 句柄）需严格保持线程安全（`Send + Sync`）并避免跨 `.await` 持有标准库 `std::sync::MutexGuard`。
2. **Rust 后端与并发约束（`rust-best-practices` + `rust-async-patterns`）**：
   - 生产代码路径禁止使用 `.unwrap()` / `.expect()` 导致线程或应用崩溃，统一返回结构化可序列化错误（`Result<T, AppError>`）；仅允许在 `#[cfg(test)]` 测试中使用。
   - `git2` 同步 IO 与 CPU 密集型图计算（`reader.rs`、`graph.rs`）**必须**放入 `tokio::task::spawn_blocking`，并通过 `tokio::sync::Semaphore` 限制并发度，严禁阻塞 Tokio 异步调度器。
   - CLI 子进程（`git` fetch/pull/push）必须设置明确超时、独立进程组清理与敏感凭证脱敏（禁止把含 token 的 URL 写入日志或回传前端）。
   - 每次修改 Rust 代码后必须运行 `cargo clippy --manifest-path src-tauri/Cargo.toml -- -D warnings`（或在允许范围内清零告警）与 `cargo test`。
3. **前端与 Tailwind v4 约束（`tailwind-design-system` + React Skills）**：
   - 使用 **Tailwind CSS v4** CSS-first 架构（通过 `@tailwindcss/vite` + `src/styles.css` 中的 `@import "tailwindcss"` 与 `@theme` 定义主题变量及 `@custom-variant dark`），**不创建 v3 风格的 `tailwind.config.js`**。
   - 复杂复合界面（如 `ProjectCard`、`FilterToolbar`、`RepoSidebar`、`DiffViewer`）遵循组件组合模式，避免大量布尔开关 props；长列表（仓库卡片大数量模式、Commit Graph、文件变更列表）使用虚拟滚动并做好 `React.memo`/选择器粒度控制，避免单仓库刷新引发全列表重绘。

---

## 3. 高性能架构设计（解决多仓库卡顿）

### 3.1 性能瓶颈针对性设计

| 痛点来源 | GitTree 解决方案 |
| :--- | :--- |
| 多仓库刷新触发 `git` 子进程风暴 | 使用 `git2` 在 Rust `tokio::task::spawn_blocking` + 信号量限流池（默认并发 6）进程内直读工作区状态与 refs，50~100 个仓库本地状态可在百毫秒级刷完 |
| 无变更仓库反复全量扫描 | 引入 `notify`（macOS FSEvents）监听已打开仓库与可见仓库的 `.git/HEAD`、`.git/index`、`.git/refs` 及工作区变化，防抖 300ms **按需局部刷新** |
| 单个慢仓库或断网拖垮全盘 | 本地状态与远程 `fetch` 彻底解耦：本地状态立即可见；`fetch` 后台静默队列执行，每个仓库独立超时隔离（如 20s）与错误展示，不阻塞其他仓库 |
| 大量卡片 / 长历史 / 大 Diff 卡死 UI | 引入 `@tanstack/react-virtual` 对首页超大规模列表、单仓库 Commit Graph（分页每次加载 300 条）、文件列表与长 Diff 文本实施虚拟滚动与大文件截断保护（如超过 1MB/5000 行提示按需展开） |

### 3.2 推荐项目目录结构

```text
GitTree/
├── PLAN.md
├── skills-lock.json              # 项目级 Skill 锁文件
├── .agents/skills/               # 项目级开发约束 Skill（tauri-v2 / rust / tailwind）
├── package.json
├── tsconfig.json
├── vite.config.ts                # 集成 @tailwindcss/vite (Tailwind CSS v4)
├── src/                          # React + TypeScript + Tailwind v4 前端
│   ├── main.tsx
│   ├── styles.css                # Tailwind v4 @import "tailwindcss" / @theme / dark variant
│   ├── App.tsx                   # 顶部全局 Tab 容器（Home Tab + 多个 Repo Tabs）
│   ├── stores/
│   │   ├── useWorkspaceStore.ts  # 全局 Tab、项目列表、筛选、分组、批量状态
│   │   └── useRepoStore.ts       # 按 repoId 隔离的单仓库 Tab 状态（分支/提交/Diff）
│   ├── types/
│   │   ├── project.ts            # 项目、标签、聚合视图、状态枚举
│   │   └── git.ts                # Branch, Tag, Commit, GraphNode, FileChange, Diff, Stash
│   ├── lib/
│   │   ├── labels.ts             # 标签归一化、颜色映射、标签统计（参考 BitGit）
│   │   ├── dashboardView.ts      # 视图偏好持久化（layout/density/groupBy）
│   │   └── tauri.ts              # 类型安全的 Tauri invoke 封装
│   └── components/
│       ├── layout/
│       │   └── TabBar.tsx        # 顶部多仓库 Tab 栏（支持拖拽/中键关闭/状态点）
│       ├── dashboard/            # 首页项目聚合模块（对标并增强截图）
│       │   ├── Dashboard.tsx
│       │   ├── FilterToolbar.tsx # 搜索/状态/Labels/Favorites/Archived/Sort/GroupBy/密度/布局
│       │   ├── ProjectCard.tsx   # 紧凑 Simple 卡片 & Detail 卡片
│       │   ├── ProjectGroup.tsx  # 按 Label / 目录分组折叠容器
│       │   ├── BulkDock.tsx      # 底部多选批量 Fetch/Pull/Push 坞与结果面板
│       │   ├── AddProjectModal.tsx
│       │   └── ImportBitGitModal.tsx
│       ├── repo/                 # SourceTree 风格单仓库工作区
│       │   ├── RepoWorkspace.tsx # 顶部工具栏 + 左栏 + 主工作区布局
│       │   ├── RepoToolbar.tsx   # Commit / Pull / Push / Fetch / Branch / Merge / Stash / Tag / Terminal
│       │   ├── RepoSidebar.tsx   # Workspace / Branches 树 / Remotes / Tags / Stashes
│       │   ├── FileStatusView.tsx# Unstaged ↔ Staged 双列表 + 提交框（含 Amend）
│       │   ├── CommitGraphView.tsx# 虚拟滚动 Commit 列表 + SVG 分支拓扑线 + 详情面板
│       │   ├── DiffViewer.tsx    # Unified / Split Diff 查看器 + 语法高亮
│       │   └── dialogs/          # Branch / Merge / Tag / Stash / Reset 确认弹窗
│       └── settings/
│           └── SettingsModal.tsx # 扫描目录、刷新/Fetch 频率、默认终端/编辑器、主题
└── src-tauri/                    # Tauri v2 Rust 后端
    ├── Cargo.toml
    ├── tauri.conf.json
    ├── capabilities/
    │   └── default.json          # Tauri v2 最小权限能力白名单
    └── src/
        ├── main.rs / lib.rs
        ├── models.rs             # 数据结构与 Label 校验规则
        ├── store.rs              # SQLite / 原子 JSON 存储与备份恢复
        ├── scanner.rs            # 高速目录扫描（跳过 node_modules/target/.git 内部）
        ├── importer.rs           # BitGit 配置只读解析与一键导入
        ├── watcher.rs            # FSEvents 监听与节流事件推送 (tauri emit)
        ├── git/
        │   ├── mod.rs
        │   ├── reader.rs         # 基于 git2 的只读高速查询（status/branches/tags/log/diff/stash）
        │   ├── graph.rs          # Commit Graph 拓扑通道分配算法
        │   ├── cli.rs            # 受控 git CLI 执行器（push/pull/fetch/merge/credential）
        │   └── pool.rs           # 并发刷新调度与超时隔离
        └── commands.rs           # Tauri IPC 命令暴露
```

---

## 4. 核心功能规格说明

### 4.1 首页聚合看板（参考 BitGit 截图并增强）

1. **顶部栏**：
   - 显示当前视图统计（如 `8 of 8 projects`）、视图切换（`Projects` | `Activity`）、主题切换（`⌘D`）、全局刷新（`⌘R`）、添加/扫描/克隆仓库（`⌘N`）、设置。
2. **筛选与聚合栏**：
   - 搜索框（`⌘F`）：匹配名称、路径、远程 URL、分支名、Labels。
   - 状态过滤：`All Status` / `Dirty (未提交)` / `Ahead (待推送)` / `Behind (待拉取)` / `Diverged` / `Clean` / `Local Only` / `Error`。
   - `Labels` 多选气泡 + `Favorites` 收藏切换 + `No Archived` / `With Archived`。
   - **分组模式 (`Group By`)**：`None（平铺）` | `By Label（按标签分组）` | `By Folder（按父目录分组）` | `By Host（按 GitHub/Gitee/GitLab/Local 分组）`。
   - 排序：`Favorites First` / `Recent Activity` / `Name (A-Z)` / `Pending Changes`。
   - 密度与布局：`Detail` | `Simple`，`List` | `Grid`（3 列响应卡片，还原截图视觉层次）。
3. **项目卡片（Simple 模式）**：
   - 左侧勾选框 + 状态点/异常红边提示（借鉴截图 `ProtoX` 异常红边与提示图标）。
   - 项目名 + 远程短址（如 `github.com/...`、`gitee.com/...`、`Local Only`）。
   - 右上角操作：星标收藏 `☆`、历史速览、单卡刷新 `↻`、更多菜单 `...`（打开目录/归档/编辑）、移除。
   - Labels 胶囊区：彩色标签（可点 `×` 移除）+ `+ Label` 内联输入（自动提示已有 Label Catalog）。
   - 本地路径 + 底部紧凑 Git 行：`当前分支` + `↑ahead` + `↓behind` + `uncommitted` + 右下 `>_` 在终端打开。
   - **交互**：单击打开菜单/打标；**双击卡片（或点击进入按钮）在顶部打开该仓库 Tab**。
4. **底部批量操作坞（Bulk Dock）**：
   - 选中 ≥ 1 个项目时滑出：支持 `Select All`、`Clear`、`Bulk Fetch`、`Bulk Pull (Fast-Forward Only)`、`Bulk Push (仅推送已提交且工作区干净的仓库)`，并给出逐仓库成功/跳过/失败结果明细。

### 4.2 单仓库管理工作区（SourceTree 核心能力）

1. **Workspace（File Status）**：
   - 分离展示 **Staged Changes** 与 **Unstaged Changes（含 Untracked）**。
   - 支持单文件/多选 Stage、Unstage、Discard（高危操作二次确认）、添加 `.gitignore`。
   - Diff 面板支持 Unified / Split 切换，显示新增/删除行数与二进制/大文件保护。
   - Commit 区域支持 Summary + Description、`Amend latest commit`、Commit 后自动 Push 选项。
2. **Branches & Commit Graph**：
   - 左侧按树形路径展开本地分支（如 `dev/*`、`feature/*`）与远程分支（`origin/*`）。
   - 支持新建分支（从当前 HEAD 或指定 Commit）、切换分支（工作区有冲突改动时清晰提示并阻止误覆盖）、合并分支（`--no-ff` 可选）、重命名与删除分支（未合并分支删除需二次确认）。
   - 中心 Commit Graph 采用**虚拟滚动 + SVG 拓扑连线**，清晰呈现分叉与合入路径，点击节点在下方展示 Commit 详情、变更文件列表与该提交的 Diff。
3. **Tags（标签管理）**：
   - 左侧列出全部 Tag（支持搜索过滤），支持创建轻量/附注标签（指定 Commit 或 HEAD）、推送单个/全部 Tag 到远程、删除本地/远程 Tag。
4. **Stashes（贮藏管理）**：
   - 支持 `Stash Changes`（含可选是否包含 untracked 文件）、查看 Stash 内的文件列表与 Diff、Apply / Pop / Drop。
5. **Fetch / Pull / Push**：
   - 工具栏一键操作及高级选项弹窗（选择 remote/branch、Pull 模式 Merge vs Rebase、Push tags 开关）。
   - 全程展示命令执行日志/进度与清晰错误回显（不吞掉 stderr，同时屏蔽 URL 中可能存在的敏感 token）。

---

## 5. 分阶段开发与验收计划

> **通用阶段门禁（每个 Phase 结束前必查）**：按 `verification-before-completion` 要求实跑构建与测试；按 `tauri-v2` 核对 `capabilities/*.json` 与 `generate_handler![]`；按 `rust-best-practices` / `rust-async-patterns` 跑 `cargo clippy` 并检查无阻塞异步与无生产 `unwrap()`；按 `tailwind-design-system` 与 React Skills 核对样式 Token、组合模式与渲染性能。

### Phase 1：工程初始化与 Rust Git 核心层
- **本阶段必读 Skill**：`tauri-v2`、`rust-best-practices`、`rust-async-patterns`、`tailwind-design-system`
- **目标**：搭建 Tauri v2 + React/TS/Tailwind v4 工程骨架，实现纯 Rust 高性能 Git 读取与 CLI 写执行引擎，以及持久化存储与扫描/导入。
- **核心任务**：
  1. 初始化 Tauri v2 + Vite + React + TypeScript + Tailwind v4（`@tailwindcss/vite` + CSS-first）+ Zustand 工程（`Cargo.toml` 引入 `git2`、`tokio`、`notify`、`serde`、`walkdir`、`dirs`、`anyhow`、`thiserror`），配置 `capabilities/default.json`。
  2. 实现 `store.rs`：项目列表、Labels、设置、工作目录配置的原子持久化与 `.bak` 容错恢复。
  3. 实现 `scanner.rs` 与 `importer.rs`：多目录并行扫描（跳过 `node_modules`、`target`、`dist`、`.git` 子目录）及 BitGit `projects.json` 只读导入。
  4. 实现 `git/reader.rs` & `git/pool.rs`：基于 `git2` 的批量并发状态读取（`spawn_blocking` + 信号量限流，读取分支、ahead/behind、dirty 统计、last commit 时间、remote URL 解析）。
  5. 实现 `git/cli.rs`：带超时控制、进程组清理、密钥脱敏的 `git` CLI 执行封装。
- **验收标准**：
  - `cargo clippy --manifest-path src-tauri/Cargo.toml -- -D warnings` 零告警。
  - `cargo test` 覆盖：Label 校验规则、存储损坏回退恢复、扫描剪枝、临时 Git 仓库 `reader.rs` 状态读取与 `cli.rs` 读写正确性。
  - 前端 `npm run build` 零类型错误。

### Phase 2：首页项目聚合看板（Dashboard）与多 Tab 框架
- **本阶段必读 Skill**：`tailwind-design-system`、`vercel-react-best-practices`、`vercel-composition-patterns`、`frontend-design`、`tauri-v2`
- **目标**：实现截图级视觉体验的高流畅度首页聚合看板与顶部多 Tab 容器。
- **核心任务**：
  1. 实现 `TabBar.tsx` 与 `useWorkspaceStore.ts`：固定 Home Tab，支持打开/切换/关闭多个仓库 Tab，保持状态不丢失。
  2. 实现 `FilterToolbar.tsx`：搜索(`⌘F`)、状态过滤、Labels 多选、Favorites、Archived、排序、**Group By 分组切换**、Detail/Simple & List/Grid 切换。
  3. 实现 `ProjectCard.tsx` & `ProjectGroup.tsx`：完整还原截图卡片布局（状态指示、远程外链、Labels 增删、紧凑 Git 状态行、终端打开 `>_`），支持 `@tanstack/react-virtual` 优化大列表渲染。
  4. 实现 `AddProjectModal.tsx`（添加本地 / Clone 远程 / 扫描目录 / 导入 BitGit）与 `BulkDock.tsx`（批量 Fetch / Pull / Push）。
  5. 接入 `watcher.rs`（FSEvents 局部变更自动刷新 + `tauri emit` 节流推送）。
- **验收标准**：
  - 在真机跑通 `tauri dev`：导入 30+ 本地真实仓库（含 BitGit 现有项目）验证首屏加载、筛选切换、滚动流畅度、Label 打标与批量 Fetch。

### Phase 3：单仓库 Workspace（File Status / Diff / Commit / Remote）
- **本阶段必读 Skill**：`vercel-composition-patterns`、`vercel-react-best-practices`、`tailwind-design-system`、`rust-best-practices`、`rust-async-patterns`
- **目标**：打通单个仓库的日常修改、对比、提交与远程同步完整流程。
- **核心任务**：
  1. 实现 `RepoWorkspace.tsx` + `RepoToolbar.tsx` + `RepoSidebar.tsx`。
  2. 实现 `FileStatusView.tsx`：Unstaged/Staged 双列表、单选/多选 Stage/Unstage/Discard、`.gitignore` 快捷忽略、Commit 表单（含 Amend 与 Commit & Push）。
  3. 实现 `DiffViewer.tsx`：支持 Unified / Split 对比视图、行号、语法高亮与大文件截断保护（重依赖按需懒加载）。
  4. 打通 `Fetch`、`Pull`（Fast-forward / Merge / Rebase 选项）、`Push`（含上游分支自动 `--set-upstream` 提示）与执行日志抽屉（使用 Tauri Channel 或事件流实时输出进度）。
- **验收标准**：
  - 在临时仓库及真实测试仓库验证：修改/新增/删除/重命名文件的 Stage、Unstage、Discard、Diff 展示、Commit、Amend、Push/Pull 均准确无误且自动同步更新首页卡片计数。

### Phase 4：分支、标签、Stash 与 Commit Graph
- **本阶段必读 Skill**：`rust-best-practices`、`vercel-react-best-practices`、`vercel-composition-patterns`、`tailwind-design-system`
- **目标**：补齐 SourceTree 核心的分支树、提交拓扑图、Tag 与 Stash 管理。
- **核心任务**：
  1. Rust 端实现 `git/graph.rs`：分批游标加载提交（如每次 300 条），计算父子拓扑通道（lane & edges）供前端直接渲染。
  2. 前端实现 `CommitGraphView.tsx`：虚拟滚动列表 + SVG 分支轨道连线 + 搜索跳转 + 提交详情与变更文件 Diff 联动。
  3. 实现分支全生命周期管理：按 `/` 层级树展示本地与远程分支、Checkout、Create Branch、Merge（含冲突检测与提示）、Rename、Delete。
  4. 实现 Tag 全生命周期管理：列表、创建（轻量/附注）、推送单个或全部 Tag、删除本地/远程 Tag。
  5. 实现 Stash 管理：Save、列表、Diff 预览、Apply / Pop / Drop。
- **验收标准**：
  - 验证多分支分叉/合并仓库的 Commit Graph 正确性、分支创建/切换/合并/删除、Tag 推拉、Stash Apply/Pop 全部通过集成测试与实机验收。

### Phase 5：性能压测、体验打磨与发布打包
- **本阶段必读 Skill**：`verification-before-completion`、`tauri-v2`、`rust-best-practices`
- **目标**：验证大规模仓库下的内存、CPU 与流畅度指标，完成生产构建。
- **核心任务**：
  1. 使用 50～100+ 仓库基准压测（冷启动耗时、内存占用、并发刷新响应、10,000+ 提交历史的 Graph 滚动帧率）。
  2. 补齐边界场景处理：Detached HEAD、空仓库（无首次 commit）、无远程关联、SSH 密钥密码/网络超时、合并冲突中断提示。
  3. 完善快捷键体系（`⌘F`、`⌘R`、`⌘1~9` 切 Tab、`⌘W` 关 Tab、`⌘Enter` 提交等）与 macOS `.app` / `.dmg` 打包测试。
- **验收标准**：
  - Rust 全量 `cargo clippy` + `cargo test`、前端 `npm run build` 与 `tauri build` 全部通过，且实测构建产物可正常启动运行；压测指标记录归档。
