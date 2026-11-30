# GitTree 进阶体验与数据可视化功能调研规划

> **文档状态**：Phase 1 ~ Phase 4-4 已实施完成（2.6 历史演化 2D 动画暂缓跳过）  
> **目标目录**：`plans/feature-roadmap-ux-and-visualization.md`  
> **关联基础模块**：[ActivityDashboard.tsx](file:///Users/wang/Desktop/Coding/GitTree/src/components/dashboard/ActivityDashboard.tsx)、[Dashboard.tsx](file:///Users/wang/Desktop/Coding/GitTree/src/components/dashboard/Dashboard.tsx)、[RepoWorkspace.tsx](file:///Users/wang/Desktop/Coding/GitTree/src/components/repo/RepoWorkspace.tsx)、[CommitGraphView.tsx](file:///Users/wang/Desktop/Coding/GitTree/src/components/repo/CommitGraphView.tsx)、[DiffViewer.tsx](file:///Users/wang/Desktop/Coding/GitTree/src/components/repo/DiffViewer.tsx)、[reader.rs](file:///Users/wang/Desktop/Coding/GitTree/src-tauri/src/git/reader.rs)、[cli.rs](file:///Users/wang/Desktop/Coding/GitTree/src-tauri/src/git/cli.rs)

---

## 1. 调研背景与产品定位约束

### 1.1 当前已具备的核心基础
GitTree 已完成多仓库聚合看板、全局活跃度仪表盘（53 周贡献热力图、24 小时/星期分布、活跃仓库与提交者排行、跨仓时间线跳转）、多标签页单仓库工作区（Staging、Unified/Split Diff、Commit Graph 虚拟滚动拓扑、Branch/Tag/Stash 管理、单文件历史）以及设置与诊断体系。

### 1.2 核心定位约束（设计准则）
- **零账号绑定 / 纯本地优先**：不引入 GitHub/GitLab OAuth 强制登录，所有可视化与交互分析均应基于本地 `.git` 历史与受控 `git` CLI，保持开箱即用。
- **性能优先**：充分利用 Rust 进程内直读 `git2` + `tokio` 并发池的优势；对大仓库的全历史遍历操作必须设定时间/提交条数窗口或支持异步取消，避免阻塞 UI 或后台刷新池。
- **差异化聚焦**：围绕 **「多仓库全局掌控感」**、**「AI 编程时代并行工作流」** 与 **「代码历史可视化洞察」** 三个高感知维度扩展。

### 1.3 非侵入与基础功能零回归约束（Mandatory Safeguards）
所有新增特性必须满足以下隔离与兼容要求，**绝不影响现有基础功能**：
1. **数据存储与模型向后兼容**：
   - 涉及 [models.rs](file:///Users/wang/Desktop/Coding/GitTree/src-tauri/src/models.rs)、[store.rs](file:///Users/wang/Desktop/Coding/GitTree/src-tauri/src/store.rs) 与 [src/types/index.ts](file:///Users/wang/Desktop/Coding/GitTree/src/types/index.ts) 的新增字段，Rust 侧必须标注 `#[serde(default = "...")]`，前端必须设为可选字段并提供安全默认值，确保已有 `projects.json` / `settings.json` 及导出的备份 JSON 无痛加载。
   - 不得破坏 `store.rs` 的原子写入与 `.bak` 自动恢复链路。
2. **后台刷新与主链路 I/O 隔离**：
   - Sparkline、Treemap、Ownership、Hygiene 等分析型任务必须走**独立的 Tauri IPC 命令与按需触发/后台低优先级并发池**，严禁混入或拖慢 `refresh_all_projects`、`auto_fetch_projects`、FSEvents 文件监听（[watcher.rs](file:///Users/wang/Desktop/Coding/GitTree/src-tauri/src/watcher.rs)）及日常 `get_status_files` / `get_commit_graph` 响应速度。
3. **单仓与看板既有交互零破坏**：
   - 保持现有看板筛选/分组/拖拽排序/Bulk Dock 批量操作、多 Tab 切换与隔离状态、工作区 Staging/Unstage/Discard/Amend/Commit & Push、Unified/Split Diff 与大文件截断保护、Commit Graph 拓扑与右键菜单的原有行为与布局完整不变。
   - **快捷键不冲突**：新增全局命令面板（如 `⌘K`）等快捷键不得覆盖已有的 `⌘R`、`⌘N`、`⌘F`、`⌘D`、`⌘,`、`⌘1~9`、`⌘W`、`⌘A`、`⌘Enter`、`Esc`。
   - **安全降级**：如 Hunk/行级 `git apply`、Worktree 或 Reflog 操作遇到特殊仓库状态失败时，必须保留工作区/暂存区原貌并返回清晰错误提示，可随时回退到原有整文件操作或常规流程。
   - **增量功能开关（Progressive Disclosure）**：重分析视图（如 `Insights`）默认仅在用户显式切入或展开时计算，未启用新功能时运行时零额外开销。

### 1.4 开发 SKILL 工程约束（Skill-Driven Engineering Rules）
后续任何阶段落地实施时，必须严格遵守项目锁定的开发 SKILL（见 [skills-lock.json](file:///Users/wang/Desktop/Coding/GitTree/skills-lock.json)）及配套前端/验证规范：

| 所属 SKILL | 强制工程约束 |
| :--- | :--- |
| **`tauri-v2`**<br>([SKILL.md](file:///Users/wang/Desktop/Coding/GitTree/.agents/skills/tauri-v2/SKILL.md)) | 1. 新增 `#[tauri::command]` 必须注册至 `lib.rs` 的 `tauri::generate_handler![]`，`main.rs` 保持精简透传。<br>2. `async` 命令参数一律使用拥有所有权类型（`String`、`Vec<T>` 等），禁止借用类型（`&str`）；返回值统一为 `Result<T, String/E>`。<br>3. 共享状态使用精确类型的 `State<'_, T>`；涉及新系统能力或插件权限必须在 `src-tauri/capabilities/default.json` 最小化声明，禁止硬编码路径。<br>4. 前端统一通过 `@tauri-apps/api/core` 的 `invoke`（经 [src/lib/tauri.ts](file:///Users/wang/Desktop/Coding/GitTree/src/lib/tauri.ts) 封装）通信。 |
| **`rust-best-practices`**<br>([SKILL.md](file:///Users/wang/Desktop/Coding/GitTree/.agents/skills/rust-best-practices/SKILL.md)) | 1. 生产代码严禁 `unwrap()` / `expect()` / `panic!`，错误统一使用 `?` 传播（`thiserror` / `anyhow`）。<br>2. 内部函数优先接收 `&str` / `&[T]` / `Cow<'_, T>`，避免循环内无意义 `.clone()` 与过早 `.collect()`。<br>3. 公开 API 编写 `///` 文档注释，非显而易见的边界处理用 `//` 说明设计意图。<br>4. 新增 Rust 逻辑必须配套描述性单元测试，并保持 `cargo clippy --all-targets -- -D warnings` 零警告。 |
| **`rust-async-patterns`**<br>([SKILL.md](file:///Users/wang/Desktop/Coding/GitTree/.agents/skills/rust-async-patterns/SKILL.md)) | 1. 严禁在 async 函数中使用 `std::thread::sleep` 或直接执行阻塞型 `git2` 重遍历（必须使用 `tokio::task::spawn_blocking` / 并发工作池）。<br>2. 严禁跨越 `.await` 持有锁，避免死锁与刷新卡顿。<br>3. 并发批处理必须通过 `Semaphore` / `JoinSet` 限流（禁止无界 `tokio::spawn`），长耗时分析任务应支持取消机制（如 `CancellationToken` 或任务代次校验）。 |
| **`tailwind-design-system`**<br>([SKILL.md](file:///Users/wang/Desktop/Coding/GitTree/.agents/skills/tailwind-design-system/SKILL.md)) | 1. 遵循 Tailwind CSS v4 CSS-first 架构与 [styles.css](file:///Users/wang/Desktop/Coding/GitTree/src/styles.css) 既有语义 Token（`@custom-variant dark` 及 `--color-teal-*` 8 套动态强调色映射），确保浅色/深色模式与全部强调色自动适配。<br>2. 不引入与现有体系冲突的额外 CSS 框架或硬编码主色调，保证焦点环（focus ring）与键盘无障碍可用性。 |
| **React 性能与组合规范**<br>(`vercel-react-best-practices` / `vercel-composition-patterns`) | 1. 独立数据请求并行发起（`Promise.all`），重型可视化面板（如 `Insights` / Treemap）按需加载/条件渲染，不增加首屏体积。<br>2. Zustand 状态消费使用 `useShallow` 或精细选择器，避免组件内联定义子组件与大列表无关重渲染。<br>3. 新建复杂交互容器（抽屉、命令面板、洞察视图）优先使用组件组合与显式变体，避免布尔 props 爆炸（遵循项目现有 React 18 API）。<br>4. 所有新增 UI 文案必须同步补齐 `src/i18n/locales/zh-CN/` 与 `en-US/` 强类型国际化资源。 |
| **完成前强制验证**<br>(`verification-before-completion`) | 坚持 **Evidence before claims**：每次宣布阶段完成前，必须新鲜运行并全部通过前端构建、Clippy 静态检查与后端单元测试，同时抽检既有核心链路无回归。 |

---

## 2. 图表与数据可视化功能规划

### 2.1 看板卡片迷你脉搏图（Repo Card Sparkline）
- **展示位置**：首页项目卡片（[ProjectCard.tsx](file:///Users/wang/Desktop/Coding/GitTree/src/components/dashboard/ProjectCard.tsx)）底部或列表行尾。
- **视觉设计**：极简 SVG 折线/柱状脉搏，呈现最近 14 天或 30 天每日提交活跃度，并辅以冷热态标识（活跃迭代 vs 长期休眠）。
- **技术实现思路**：
  - 在 `reader.rs` 刷新仓库状态或汇总活动数据时，轻量统计单仓近 14 天每日桶计数并缓存于内存状态，避免卡片重渲染时重复遍历。

### 2.2 单仓库「洞察（Insights）」视图：代码热点矩形树图（Code Hotspot Treemap）
- **展示位置**：单仓库工作区新增与「文件状态」「提交图谱」并列的 `Insights` 视图模式（[RepoWorkspace.tsx](file:///Users/wang/Desktop/Coding/GitTree/src/components/repo/RepoWorkspace.tsx)、[RepoSidebar.tsx](file:///Users/wang/Desktop/Coding/GitTree/src/components/repo/RepoSidebar.tsx)）。
- **视觉设计**：
  - 使用矩形树图（Treemap）或旭日图（Sunburst）展示仓库目录树。
  - **区块面积** = 文件体积 / 行数；**区块颜色深浅** = 选定窗口期（如近 30 / 90 天）内的修改频次（Code Churn）。
  - 支持下钻进入子目录，点击具体文件方块可直接打开已有的 `FileHistoryModal` 查看该文件演进历史。
- **风险与对策**：超大仓库遍历全历史 `diff_tree_to_tree` 耗时较高，后端需限制默认统计窗口（如最近 500~1000 个 Commit 或 90 天内）并使用单仓库缓存。

### 2.3 代码归属与老化分析（Ownership、Bus Factor & Code Age）
- **展示位置**：单仓库 `Insights` 视图子面板。
- **视觉设计**：
  - **目录贡献者分布堆叠条形图**：按一级/二级目录聚合主要提交者占比，标出仅由单人维护的高风险模块（`Bus Factor = 1`）。
  - **代码老化分布（Code Age）**：统计仓库文件按最后修改时间划分的区间分布（本周 / 近 1 月 / 近半年 / 一年以上），辅助评估模块活跃度与历史包袱。

### 2.4 分支分歧雷达与清理视图（Branch Divergence Radar）
- **展示位置**：单仓库 `Insights` 视图或独立分支管理抽屉。
- **视觉设计**：
  - 以基准分支（如 `main` / `master`）为轴，横向气泡条展示各活跃本地/远程分支的 `Ahead / Behind` 偏移量、最近活动时间及重合修改文件预警（提示潜在合并冲突）。
  - 一键筛选并批量清理「已完全合并到主干且超 N 天未动」的陈旧本地分支（Stale Branches）。

### 2.5 隐式耦合关系图（Temporal Coupling / Co-change Graph）
- **展示位置**：单仓库 `Insights` 视图进阶分析面板。
- **视觉设计**：
  - 挖掘提交历史中「经常在同一次 Commit 内成对修改」的文件组合（排除超大规模格式化提交如修改文件数 > 50 的噪音 Commit），通过关联矩阵或轻量网络图呈现隐藏的模块耦合关系。

### 2.6 历史演化播放动画（2D Repo Evolution Replay，极客彩蛋向）
- **展示位置**：单仓库 `Insights` 视图「回放」模式。
- **视觉设计**：基于 Canvas 2D 按时间轴轻量化播放目录树节点的生长、文件修改闪烁与贡献者轨迹，适合个人复盘或项目展示。

---

## 3. 体验与工作流创新规划

### 3.1 Git Worktree 一等公民管理（适配并行开发与 AI Agent 工作流）
- **场景痛点**：同时开发多个特性分支、紧急修复热补丁，或使用多个 AI 编码助手并行改动同一仓库时，传统 `stash + checkout` 切换上下文成本高。
- **交互设计**：
  - 在 [RepoSidebar.tsx](file:///Users/wang/Desktop/Coding/GitTree/src/components/repo/RepoSidebar.tsx) 新增 `Worktrees` 节点：展示当前仓库关联的所有 Worktree 路径、所在分支及脏状态，支持可视化新建、删除、一键用配置的编辑器/终端打开。
  - 在首页多仓库看板中，识别关联到同一主仓的 Worktree，支持以**主卡下折叠子条目**形态呈现，避免看板卡片冗余膨胀。
- **技术注意**：需同步改造目录扫描器（[scanner.rs](file:///Users/wang/Desktop/Coding/GitTree/src-tauri/src/scanner.rs)）和文件监听器（[watcher.rs](file:///Users/wang/Desktop/Coding/GitTree/src-tauri/src/watcher.rs)），正确处理 Worktree 目录中 `.git` 为指向主仓 `gitdir` 的文本文件而非目录的情况。

### 3.2 Reflog 可视化“时光机”与安全撤回（Time Machine / Undo）
- **场景痛点**：执行 `reset --hard`、错误 `rebase` 或误删分支后，命令行 `git reflog` 信息晦涩、恢复成本高。
- **交互设计**：
  - 增加「操作时光机」抽屉，将 `git reflog` 解析为可读事件流（`Reset`、`Rebase`、`Checkout`、`Commit --amend`），支持查看对应快照的文件变动并一键创建恢复分支或 `Cherry-pick` 救回悬空提交（Dangling Commits）。
  - 在工作区工具栏提供显式 **Undo 上一步危险操作** 入口，提升操作安全感。

### 3.3 Diff 块级 / 行级精准暂存（Hunk & Line Staging）与 Blame 视图
- **现状基础**：[reader.rs](file:///Users/wang/Desktop/Coding/GitTree/src-tauri/src/git/reader.rs) 已完整解析 `DiffHunk` 与逐行 `DiffLine`，但 [DiffViewer.tsx](file:///Users/wang/Desktop/Coding/GitTree/src/components/repo/DiffViewer.tsx) 暂为只读展示。
- **交互设计**：
  - **Hunk / Line 暂存与丢弃**：每个 Hunk 头部提供 `Stage Hunk` / `Discard Hunk` 按钮，支持选中连续多行后仅暂存选中行（在 Rust 侧构造精确 patch 并通过 `git apply --cached` / `git apply -R` 应用）。
  - **交互式 Git Blame**：文件浏览时可切换 Blame 模式，在行号旁渲染冷暖时间色条与作者标签，悬浮预览 Commit 摘要，点击直达 Commit Graph 对应节点。

### 3.4 全局命令面板（Command Palette `⌘K`）
- **交互设计**：按 `⌘K`（Windows/Linux 为 `Ctrl+K`）呼出键盘流快捷面板，支持模糊匹配：
  - 跨仓库快速跳转打开 Tab / 在编辑器或终端打开指定项目；
  - 触发当前仓库高频操作（新建分支、Stash、切换视图模式、执行 Fetch/Pull/Push）；
  - 搜索并切换设置项（主题、强调色、语言）。

### 3.5 任意两点对比与本地 Changelog / Release Notes 生成
- **交互设计**：
  - 允许在 Commit Graph 或分支/标签列表多选两个节点（如 `v0.1.0` 与 `HEAD`），在右侧展示区间内的聚合文件 Diff 与提交清单。
  - 提供**本地 Release Notes 生成器**：按 Conventional Commits 前缀（`feat`、`fix`、`perf`、`refactor` 等）自动分类汇总，支持一键复制 Markdown 文本，完全离线运行。

### 3.6 跨仓库工作区“健康体检”（Workspace Hygiene）
- **交互设计**：发挥 GitTree 多仓库聚合优势，提供一键扫描报告：
  - **身份一致性检查**：检测哪些仓库的局部 `user.name` / `user.email` 与全局配置不一致（防止公司仓库误用个人邮箱提交）；
  - **仓库体积与冗余检查**：定位 `.git` 目录体积异常（提示运行 `git gc`）或存在大体积历史 Blob 的仓库；
  - **分支/上游卫生检查**：汇总孤立无上游追踪、或已合并且长期未清理的分支，支持勾选批量整理。

### 3.7 可视化交互式变基（Interactive Rebase Builder）与 Bisect 向导
- **交互设计**：
  - **可视化 Rebase**：选中多条本地未推送提交，通过拖拽调整顺序与下拉标注 `Pick / Squash / Fixup / Reword / Drop`，预览最终提交链后交由脚本化 `GIT_SEQUENCE_EDITOR` 执行。
  - **Git Bisect 向导**：二分排查 Bug 引入提交的引导条，展示当前二分进度、剩余步数预估及 `Good / Bad / Skip` 按钮，并在图谱上实时收缩高亮候选区间。

---

## 4. 建议分期实施路线与准出门禁（供后续立项选择）

| 阶段 | 建议包含特性 | 核心收益 | 预估技术复杂度与回归隔离点 |
| :--- | :--- | :--- | :--- |
| **Phase 1：高频手感补齐** | Hunk / 行级暂存与丢弃、全局命令面板（`⌘K`）、工作区健康体检（邮箱与分支检查） | 显著提升日常单仓提交手感与多仓管理效率，对现有架构改动可控 | 中（保持 `DiffViewer` 既有 Unified/Split 与大文件截断不受影响；局部 patch 构造与 CRLF 需单测覆盖） |
| **Phase 2：现代工作流差异化** | Git Worktree 一等公民管理、Reflog 时光机与安全撤回 | 精准命中 AI 并行开发痛点与误操作兜底刚需，形成鲜明产品差异化 | 中高（`scanner.rs` / `watcher.rs` 识别 `.git` 文件型 Worktree 时须确保原有普通仓库扫描零回归） |
| **Phase 3：视觉与洞察升维** | 看板卡片 Sparkline、单仓库 `Insights`（热点 Treemap、归属/老化图、分支分歧雷达）、两点对比 & Changelog | 拉开视觉质感与数据分析深度，增强项目复盘与架构洞察能力 | 中高（Rust 侧异步窗口裁剪、限流与缓存，严禁拖慢 `refresh_all_projects` 与现有看板帧率） |
| **Phase 4：进阶极客能力** | 隐式耦合图、交互式 Blame、可视化 Interactive Rebase、Bisect 向导、演化回放动画 | 覆盖高阶 Git 场景与极客传播卖点，完善客户端终局形态 | 高（独立视图/弹窗隔离状态机与冲突流程，建议按需拆分子计划立项） |

### 4.1 每阶段准出验收标准（Definition of Done）
1. **自动化检查全绿**：
   - `npm run build`（TypeScript 类型检查 + Vite 生产构建退出码 0）；
   - `cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings`（零警告）；
   - `cargo test --manifest-path src-tauri/Cargo.toml`（既有全部单元测试 + 本阶段新增单元测试全部通过）。
2. **既有基础功能回归清单核验**：
   - 多仓库看板加载/刷新/搜索筛选/Bulk Dock 批量操作正常；
   - 单仓库 Tab 切换、Staging/Commit/Amend/Commit & Push、Commit Graph、Branch/Tag/Stash 与设置持久化无异常；
   - 浅色/深色模式、8 套强调色与 `zh-CN` / `en-US` 双语切换完整适配。

---

## 5. 技术决策与实施落地记录

### 5.1 已确认设计决策
1. **分期推进顺序**：已依次完成 Phase 1（P0-1）、Phase 2（P0-2）、Phase 3（P1）及 Phase 4（P2 第 1~4 项）；`2.6 历史演化 2D 回放动画` 暂缓不做。
2. **大仓库计算边界**：`Insights` 默认采用最近 `90 天 / 1000 次 Commit` 分析窗口并配合单仓库按需计算，避免阻塞首页刷新与主链路响应。
3. **图表渲染选型**：不引入外部重型图表库，全部基于自研可控 SVG + Tailwind CSS v4 语义 Token 实现，自动适配浅/深色模式与 8 套强调色。

### 5.2 阶段落地索引
- **Phase 1（`13547cf`）**：Hunk / 行级暂存与丢弃、全局命令面板（`⌘K`）、跨仓库工作区健康体检（局部身份一致性、`.git` 体积与 `git gc`、已合并/上游失效分支清理）。
- **Phase 2（`11647a3`）**：Git Worktree 侧边栏与管理弹窗、扫描器跳过关联 worktree、Reflog 时光机抽屉；后续补齐 `watcher.rs` 关联 worktree 事件隔离与降噪（`2b2159a`）、首页主卡 Worktree 折叠子条目（`14edf5e`）与工具栏快捷 `Undo` 按钮（`f1c6419`）。
- **Phase 3（`86c2579`）**：看板卡片 14 天 Sparkline、单仓库 `Insights`（热点 Treemap、目录归属 / Bus Factor / Code Age、分支分歧雷达与陈旧分支清理）、任意两点对比与本地 Changelog 生成。
- **Phase 4（`ba38a37` / `8acdbc1` / `bec035b` / `b057982`）**：隐式耦合共改网络图、交互式 Git Blame 热力视图、可视化 Interactive Rebase 编排器（含冲突继续/中止）、Git Bisect 图形化向导与提交图谱高亮。
