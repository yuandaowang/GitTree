# GitTree 设置中心增强与完善实施计划

> **文档状态**：已完成（Phase 1~4 已实施并审计补齐）  
> **目标目录**：`plans/settings-enhancement-plan.md`  
> **关联文件**：`src/components/settings/SettingsModal.tsx`、`src/types/index.ts`、`src-tauri/src/models.rs`、`src-tauri/src/commands.rs`、`src-tauri/src/store.rs`

---

## 1. 背景与现状分析

### 1.1 当前实现盘点
目前 [SettingsModal.tsx](file:///Users/wang/Desktop/Coding/GitTree/src/components/settings/SettingsModal.tsx) 仅暴露了 `AppSettings`（[models.rs](file:///Users/wang/Desktop/Coding/GitTree/src-tauri/src/models.rs#L321-L342)、[index.ts](file:///Users/wang/Desktop/Coding/GitTree/src/types/index.ts#L152-L158)）中的 5 个基础字段：
- `language`：系统 / 简体中文 / English
- `theme`：系统 / 浅色 / 深色
- `defaultTerminal`：Terminal / iTerm2 / Warp / Ghostty / VS Code（编辑器与终端混用，且 Windows/Linux 端在 [commands.rs](file:///Users/wang/Desktop/Coding/GitTree/src-tauri/src/commands.rs#L781-L804) 尚未做分支处理）
- `refreshInterval`：`0 / 30 / 60 / 300` 秒（仅驱动 [App.tsx](file:///Users/wang/Desktop/Coding/GitTree/src/App.tsx#L91-L98) 定时调用 `refreshAllProjects`，**仅读本地 `.git`，不触发远端 `git fetch`**）
- `scanDirectories`：工作区扫描目录列表（扫描深度在 `SettingsModal.tsx` 硬编码为 `3`，且启动时不自动探测新仓库）

### 1.2 代码库内已存在的可配置硬编码点
1. **默认克隆目录**：[AddProjectModal.tsx](file:///Users/wang/Desktop/Coding/GitTree/src/components/dashboard/AddProjectModal.tsx#L53) 硬编码为 `'/Users/wang/Desktop/Coding'`，跨设备不可移植。
2. **Pull 默认策略**：[PullModal.tsx](file:///Users/wang/Desktop/Coding/GitTree/src/components/repo/dialogs/PullModal.tsx#L26) 每次打开默认 `rebase = false`，未记忆偏好。
3. **Fetch 参数固定**：[cli.rs](file:///Users/wang/Desktop/Coding/GitTree/src-tauri/src/git/cli.rs) 执行 `fetch` 时未支持配置 `--prune`。
4. **Diff 与 Commit Graph 常量写死**：
   - [DiffViewer.tsx](file:///Users/wang/Desktop/Coding/GitTree/src/components/repo/DiffViewer.tsx#L74) 默认视图固定 `'unified'`。
   - [reader.rs](file:///Users/wang/Desktop/Coding/GitTree/src-tauri/src/git/reader.rs#L12) 大文件截断阈值固定 `DEFAULT_MAX_DIFF_LINES = 3000`。
   - [tauri.ts](file:///Users/wang/Desktop/Coding/GitTree/src/lib/tauri.ts#L70) 与 [useRepoStore.ts](file:///Users/wang/Desktop/Coding/GitTree/src/stores/useRepoStore.ts#L419) 的 Commit Graph 单页加载条数固定 `300`。
5. **外部编辑与全局身份入口缺失**：仓库/文件菜单缺乏独立「在编辑器中打开」；无法在客户端内查看或修改 `git config --global user.name / user.email`；缺少配置导出导入及环境诊断信息。

### 1.3 明确非目标（Non-Goals）
- **不包含 GitHub / GitLab OAuth 登录与 Token 托管**：GitTree 定位为轻量高效的本地 Git 客户端，网络鉴权继续复用本机 SSH Agent、`.gitconfig` 与系统 Credential Helper。

---

## 2. 目标架构与数据模型设计

### 2.1 `AppSettings` 扩展结构（保持严格向后兼容）
在 [models.rs](file:///Users/wang/Desktop/Coding/GitTree/src-tauri/src/models.rs) 与 [index.ts](file:///Users/wang/Desktop/Coding/GitTree/src/types/index.ts) 同步扩展以下字段。**所有新增 Rust 字段必须标注 `#[serde(default = "...")]`**，确保存量 `settings.json` 反序列化零失败。

```ts
export interface AppSettings {
  // 1. 常规与外观
  language?: LanguagePreference;          // 'system' | 'zh-CN' | 'en-US'
  theme: 'light' | 'dark' | 'system';

  // 2. 外部工具与目录扫描
  defaultTerminal: string;                // 'default' | 'iterm' | 'warp' | 'ghostty'
  defaultEditor: string;                  // 'vscode' | 'cursor' | 'zed' | 'idea' | 'system'
  defaultCloneDir: string;                // 默认克隆目录（空字符串时回退系统主目录/Desktop）
  scanDirectories: string[];              // 自动扫描根目录
  scanDepth: number;                      // 1..=5，默认 3
  autoScanOnStartup: boolean;             // 启动时自动扫描上述目录中的新仓库，默认 false

  // 3. Git 同步与网络策略
  refreshInterval: number;                // 本地状态刷新间隔（秒），0 表示禁用，默认 60
  autoFetchInterval: number;              // 后台自动 Fetch 间隔（秒），0 表示禁用，默认 0
  fetchPrune: boolean;                    // Fetch 时是否自动 --prune，默认 true
  defaultPullRebase: boolean;             // Pull 弹窗默认是否勾选 --rebase，默认 false
  gitCommandTimeoutSecs: number;          // Git 网络命令超时时间（秒），默认 30

  // 4. 工作区、Diff 与安全确认
  defaultDiffMode: 'unified' | 'split';   // Diff 默认布局，默认 'unified'
  diffFontSize: number;                   // 11..=16，默认 12
  maxDiffLines: number;                   // 大 Diff 自动折叠阈值，默认 3000
  commitGraphPageSize: number;            // Commit Graph 单页条数（150/300/500），默认 300
  confirmBeforeDiscard: boolean;          // 丢弃工作区更改前二次确认，默认 true
}
```

### 2.2 Settings 弹窗 UI 分栏重构
将 [SettingsModal.tsx](file:///Users/wang/Desktop/Coding/GitTree/src/components/settings/SettingsModal.tsx) 从窄单列弹窗升级为 **左侧导航栏 + 右侧独立滚动内容区**（参考桌面端高密度工具风格，`max-w-3xl`，固定高度 `h-[560px]`，自适应暗色模式）：

| 导航 Tab | 包含配置项 |
| :--- | :--- |
| **常规** (`general`) | 界面语言、外观主题、高危操作二次确认开关（`confirmBeforeDiscard`） |
| **Git 与同步** (`git`) | 全局 Git 身份读写（`user.name` / `user.email`）、本地刷新频率、后台自动 Fetch 间隔、Fetch `--prune` 开关、默认 Pull 策略、Git 网络超时时间 |
| **工具与目录** (`tools`) | 默认终端、默认代码编辑器、默认克隆目录、工作区扫描目录管理、扫描深度（1~5）、启动自动扫描开关 |
| **工作区与数据** (`workspace`) | 默认 Diff 视图模式、Diff 字号、大 Diff 截断行数、Commit Graph 单页加载条数、配置/项目清单导入导出（JSON）、环境诊断信息（Git 版本 / 数据目录 + Finder 打开） |

底部固定操作栏保留：**恢复默认设置**（二次确认）、**取消**、**保存设置**（支持脏状态指示，提示是否有未保存修改）。

---

## 3. 分阶段实施路线（Phased Roadmap）

> **通用阶段门禁**：每完成一个 Phase，必须通过 `cargo clippy --manifest-path src-tauri/Cargo.toml -- -D warnings`、`cargo test --manifest-path src-tauri/Cargo.toml` 与 `npm run build`（`tsc && vite build`），并检查双语 i18n 文件（`zh-CN` / `en-US`）键值完整一致。

### Phase 1：设置数据模型升级与分栏 UI 骨架 + 目录/克隆偏好落地
- **目标**：完成 `AppSettings` 向前兼容扩展、分栏式 `SettingsModal` 重构，以及高优先级的扫描深度与默认克隆目录闭环。
- **核心任务**：
  1. 在 `src-tauri/src/models.rs` 与 `src/types/index.ts` 定义扩展后的 `AppSettings` 与默认值函数；新增 `test_settings_backcompat_all_new_fields` 单元测试验证旧 JSON 无损升级。
  2. 将 `SettingsModal.tsx` 重构为左侧 4 Tab 导航布局（抽离各 Tab 子组件避免单文件膨胀），同步完善 `src/i18n/locales/{zh-CN,en-US}/settings.json`。
  3. 在 `AddProjectModal.tsx` 的 Clone Tab 读取 `settings.defaultCloneDir` 作为初始目录（若未配置则提供合理回退，去除硬编码个人路径）。
  4. 将 `SettingsModal` 扫描与 `App.tsx` 启动扫描接入 `settings.scanDepth` 与 `settings.autoScanOnStartup`（注意启动自动扫描应在首屏渲染后异步静默执行，避免阻塞冷启动）。
- **验收标准**：
  - 旧版本 `settings.json` 可无报错加载并补全默认值。
  - `SettingsModal` 在亮/暗模式下 4 个 Tab 切换流畅、表单保存后持久化到 `settings.json`。
  - 修改 `defaultCloneDir`、`scanDepth` 后，`AddProjectModal` 与「立即全部扫描」行为同步生效。

### Phase 2：Git 同步策略、全局身份与超时控制
- **目标**：补齐后台自动 Fetch、Fetch `--prune`、Pull 默认策略、Git 网络超时及全局身份配置。
- **核心任务**：
  1. **后台自动 Fetch 调度器**：在 `App.tsx` / `useWorkspaceStore.ts` 中基于 `settings.autoFetchInterval` 建立独立定时器：
     - 仅对有远端且状态非 `not_configured` / `local_only` 的未归档仓库执行并发 `git fetch`。
     - 使用执行锁/防重入标记避免上一轮未结束时重复触发；复用后端并发度控制，单仓库失败静默记录错误状态，不弹 Toast 骚扰用户。
  2. **Fetch `--prune` 与超时透传**：
     - 扩展 `GitCli::fetch` 支持 `prune: bool` 参数，并在 `commands::git_fetch` 读取 `settings.fetch_prune`（或由参数显式覆盖）及 `settings.git_command_timeout_secs` 作为命令超时上限。
     - 同步检查 `git_pull`、`git_push`、`git_clone` 统一读取 `settings.git_command_timeout_secs`。
  3. **Pull 默认策略联动**：`PullModal.tsx` 初始化时读取 `settings.defaultPullRebase`。
  4. **全局 Git 身份读写**：
     - 在 `src-tauri/src/git/cli.rs` 与 `commands.rs` 新增 `get_global_git_identity` / `set_global_git_identity`（读取/写入 `git config --global user.name` 与 `user.email`，严格校验空值与非法控制字符，不拼接 shell 字符串）。
     - 在 `lib.rs` 注册新命令，在 `src/lib/tauri.ts` 补充类型封装，并在「Git 与同步」Tab 提供编辑与一键保存反馈。
- **验收标准**：
  - `fetchPrune = true` 时执行 `git fetch` 实际携带 `--prune`。
  - `PullModal` 初始状态跟随 `defaultPullRebase`。
  - 在设置页修改全局 `user.name` / `user.email` 后，命令行 `git config --global --list` 验证一致。

### Phase 3：外部编辑器解耦、Diff / Graph 偏好与安全确认
- **目标**：分离终端与编辑器配置，让 Diff、Graph 与安全确认全部可配置。
- **核心任务**：
  1. **终端与编辑器解耦**：
     - 将历史 `defaultTerminal = 'vscode'` 在反序列化或前端映射时平滑兼容，新设置拆分为 `defaultTerminal`（Terminal / iTerm2 / Warp / Ghostty）与 `defaultEditor`（VS Code / Cursor / Zed / IntelliJ IDEA / System Default）。
     - 新增 `open_in_editor(path)` 命令（macOS 使用 `open -a`，Windows/Linux 提供对应 CLI 兜底并在 `commands.rs` 补全跨平台分支），并在 `ProjectCard` 更多菜单及 `RepoToolbar` / `FileContextMenu` 提供「在编辑器中打开」入口。
  2. **Diff 与 Graph 偏好接入**：
     - `DiffViewer.tsx` 初始 `diffMode` 读取 `settings.defaultDiffMode`，字号读取 `settings.diffFontSize`。
     - `get_file_diff` / `get_commit_file_diff` 传入或后端默认读取 `settings.maxDiffLines`（替代硬编码 `3000`）。
     - `useRepoStore.ts` 中 `getCommitGraph` 的分页条数读取 `settings.commitGraphPageSize`。
  3. **安全确认开关**：
     - `FileStatusView.tsx` 丢弃变更时读取 `settings.confirmBeforeDiscard`（默认始终开启确认，仅当用户显式关闭时跳过单文件 Discard 确认；批量/危险 Reset 等仍保持强制确认）。
- **验收标准**：
  - 切换 `defaultEditor` 后可通过菜单直接用指定编辑器打开仓库目录。
  - 修改 `defaultDiffMode`、`diffFontSize`、`maxDiffLines`、`commitGraphPageSize` 后，重新进入仓库 Tab 立即按新配置渲染。

### Phase 4：数据备份导入导出、环境诊断与全量验收
- **目标**：提供完整的配置迁移备份与基础环境排查能力，完成全量回归验收。
- **核心任务**：
  1. **配置与仓库清单备份（JSON）**：
     - 后端在 `store.rs` / `commands.rs` 新增 `export_workspace_bundle`（导出 `settings` + `projects`，含收藏、归档与 `labels`）与 `import_workspace_bundle`（按 `local_path` 去重合并或覆盖选择，校验 JSON Schema 与 Label 合法性，写入前自动保留 `.bak`）。
     - 使用 `tauri_plugin_dialog` 的文件保存/打开对话框（需核对 `src-tauri/capabilities/default.json` 权限声明）。
  2. **环境诊断面板**：
     - 新增 `get_diagnostics_info` 命令，返回：`git --version` 输出、是否存在 `SSH_AUTH_SOCK`、应用数据目录路径（`ProjectStore` 目录）、当前托管仓库数。
     - 前端「工作区与数据」Tab 展示只读诊断信息，并提供「打开配置目录」按钮（复用 `open_in_finder`）。
  3. **全量质量门禁与打包检查**：
     - 运行全量 Rust 单元测试、Clippy 零告警检查、TypeScript 类型检查与 Vite 生产构建。
     - 实机启动 `tauri dev` 验证亮色/暗色模式、中英文切换、所有设置项持久化与生效链路。
- **验收标准**：
  - 导出的 JSON 备份文件可在清空或新建环境下完整恢复项目列表、标签及偏好设置。
  - `cargo clippy --manifest-path src-tauri/Cargo.toml -- -D warnings` 零告警，`cargo test` 全部通过，`npm run build` 零错误。

---

## 4. 技术风险与安全护栏

1. **后台自动 Fetch 的性能与网络隔离**：
   - 大量仓库（50+）同时开启自动 Fetch 时，必须使用独立的并发限制（建议最多 `3~4` 并发，低于本地状态刷新的 `6` 并发），并设定单仓库超时（`gitCommandTimeoutSecs`），防止网络拥塞影响前台手动操作。
2. **`git config --global` 与路径安全**：
   - 所有命令执行必须使用 `Command::new("git").args([...])` 参数数组传参，严禁通过 `sh -c` 拼接用户输入；读取外部文件导入备份时需校验字段长度、路径合法性及标签格式（复用 `normalize_labels`）。
3. **Tauri v2 权限最小化**：
   - 若引入保存文件/选择文件弹窗（用于导入导出 JSON），须同步核对 `src-tauri/capabilities/default.json` 与 `src-tauri/src/lib.rs` 的 `generate_handler![]`，确保声明完整且不过度授权。
4. **向后兼容测试覆盖**：
   - 任何新增到 `AppSettings` 的字段都必须在 Rust 端配 `#[serde(default = "...")]` 与测试用旧版 JSON 反序列化断言，防止用户升级版本后已有配置丢失。
