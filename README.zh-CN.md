<div align="center">

# GitTree

**基于 Tauri v2 + Rust + React 构建的高性能多仓库桌面 Git 客户端**

[English](README.md) | 简体中文

</div>

---

## 项目简介

**GitTree** 将**多仓库聚合看板**与**多标签页单仓库工作区**融为一体，专为同时维护数十个本地及远程仓库（GitHub、GitLab、Gitee 及企业自建 Git 服务）的开发者打造，解决传统 Git 客户端在多仓库场景下的卡顿、窗口割裂与强制账号登录痛点。

---

## 相比 SourceTree 的核心优势

SourceTree 擅长单仓库基础图形化操作，但在高频切换多个项目、全局状态追踪和现代桌面端体验上存在明显短板。GitTree 针对这些痛点做了深度重构与增强：

| 对比维度 | GitTree | SourceTree |
| :--- | :--- | :--- |
| **多仓库全局视图** | **首页项目聚合看板**：10 种左侧状态色条与可交互状态图例弹窗、全局搜索（`⌘F`）、状态筛选、彩色标签分类、按标签/目录/平台分组、卡片网格与列表切换、详情/精简密度切换与拖拽排序 | 仅提供扁平书签列表，跨仓库查看未提交/待推送/待拉取状态效率低 |
| **多仓库批量同步** | 底部 **Bulk Dock 批量操作坞**：支持多选仓库一键 **批量 Fetch**、**批量 Pull**（默认仅 Fast-Forward，开启默认 Rebase 时按 Rebase 拉取）、**批量 Push** 并逐仓反馈结果 | 只能逐个打开仓库操作 |
| **全局活跃度统计** | 内置 **Activity 仪表盘**：53 周 GitHub 风格提交热力图、连续提交天数、时段/星期分布、活跃仓库与提交者排行，支持点击提交直接跳转图谱定位 | 无此能力 |
| **多仓库读取性能** | **进程内直读 `git2` (libgit2)** + Tokio 并发线程池 + **跨平台实时文件监听 (`notify`)** 局部增量刷新，50+ 仓库避免子进程风暴 | 频繁拉起外部 `git` 子进程，仓库一多容易卡顿 |
| **零账号绑定** | **无需任何平台账号登录**。开箱即用，天然继承本机 SSH Agent、`.gitconfig`、GPG 签名与系统 Credential Helper | 安装/使用流程强绑定 Atlassian / Bitbucket 账号体系 |
| **迁移与备份** | 支持 **一键导入 SourceTree 书签与分组**（直接解析 macOS `NSKeyedArchiver` plist）以及 **JSON 备份导出/导入** | 换机或迁移需手动重新添加 |
| **个性化与现代体验** | 浅色 / 深色 / 跟随系统主题、**8 套支持实时预览的主题强调色**、`简体中文` / `English` 双语切换、独立终端与代码编辑器配置 | 界面陈旧，主题与交互定制能力有限 |
| **架构与资源占用** | **Tauri v2 + Rust** 原生系统 WebView，轻量低内存占用 | 体积与运行时包袱较重 |

---

## 核心功能一览

### 1. 首页多仓库聚合看板
- **10 种状态颜色条、交互式图例与 14 天脉搏图**：左侧颜色条与状态点直观区分 `已同步`、`有未提交改动`、`待推送`、`待拉取`、`需同步`、`已分叉`、`异常`、`已配置无上游`、`仅本地`、`未配置`，支持点击 **状态图例** 查看各状态计数并一键过滤；详情模式内置 14 天提交 **Sparkline 脉搏图** 与高速自定义悬浮提示。
- **关联 Worktree 与 Submodule 主卡折叠展示**：检测到仓库存在 Linked Worktree 或 `.gitmodules` 子模块时，主卡内直接呈现可折叠子条目，展示分支/子模块状态并支持一键打开独立工作区 Tab、编辑器或终端。
- **工作区健康体检与仓库信任机制**：一键扫描全量仓库，检测局部 `user.name/email` 与全局身份冲突、`.git` 目录膨胀（支持触发 `git gc`）、以及已合并或上游失效的陈旧分支并支持批量清理；新加入的仓库默认启用 **Repository Trust** 信任保护，显式信任后再允许执行本地命令或打开外部工具。
- **卡片快捷直达与全局命令面板（`⌘K`）**：点击卡片路径直接打开目录，一键呼出终端/编辑器/远程网页；支持 `⌘K` 模糊搜索快速跳转仓库、切换视图/主题或触发常用 Git 操作。
- **灵活筛选、排序与分组**：支持关键词搜索、状态过滤、多选自定义标签、星标收藏与归档切换；支持 5 种排序（自定义拖拽 / 收藏优先 / 最近提交 / 名称 / 改动数）、**详情 / 精简** 卡片密度与 **列表 / 网格** 视图切换；支持按 **标签**、**父目录** 或 **托管平台**（`GitHub` / `Gitee` / `GitLab` / `Custom` / `Local`）分组展示。
- **高效扫描与克隆**：递归目录扫描（自动剪枝 `node_modules`、`target`、`dist`、关联 worktree 及嵌套 `.git`），支持配置启动自动扫描新增仓库，支持输入远端地址一键 `Clone`。
- **底部批量操作坞**：选中多个项目后滑出批量工具栏，支持批量 `Fetch`、`Pull`（默认仅 Fast-Forward，开启默认 Rebase 时按 Rebase 拉取）与 `Push`（自动跳过存在未提交改动的仓库）。

### 2. 多标签页单仓库工作区
- **浏览器式多标签页**：首页看板固定在首个 Tab，双击卡片或打开 Worktree / Submodule 后开启独立 Tab（`⌘1~9` 切换、`⌘W` 关闭），各自隔离保存视图模式、选中提交与未提交草稿。
- **工作区变更、精细暂存与交互式冲突解决**：
  - 分离展示 **Staged** 与 **Unstaged（含 Untracked）** 文件，支持单选/批量 Stage、Unstage、Discard、添加 `.gitignore` 及删除文件。
  - **交互式冲突编辑器（Conflict Editor）**：支持逐块选择 `保留当前 / 采用传入 / 保留双方 / 手动编辑`、重新生成 `diff3` 冲突标记、上下跳转冲突块、处理删除冲突以及整文件 `ours / theirs` 兜底解决。
  - **Unified / Split 双栏 Diff**，支持 **Hunk 级与多行选区精准暂存 / 丢弃**、子模块指针变更摘要、自定义代码字号与大文件截断保护；支持 **单文件历史弹窗（File History）** 与 **交互式 Git Blame 视图**（代码年龄冷暖热力色条与点击跳转提交）。
  - 提交区支持 Summary + Description、`Amend` 修正提交以及 `Commit & Push`（`⌘Enter` 快捷提交），并配备 **推送安全护栏**（`--force-with-lease` 及受保护分支强推二次分支名确认）与 **Remote 远程仓库管理**（添加 / 重命名 / 修改地址 / 移除）。
- **提交历史、交互式变基与 Bisect 向导**：
  - 基于 `@tanstack/react-virtual` 虚拟滚动 + **SVG 分支轨道拓扑连线**，支持按提交信息、SHA、作者搜索，内置 **未提交改动快捷面板**，点击提交联动查看变更文件与 Diff。
  - **提交详情弹窗**：查看完整 40 位 SHA、可点击跳转的父级提交、作者几何头像与邮箱、含时区的完整提交日期、分支/Tag 引用及一键复制操作。
  - 完整历史操作：`Checkout`、新建分支/Tag、`Merge`（可选 `--no-ff`）、`Rebase`、**可视化 Interactive Rebase 编排器**（拖拽排序 + `Pick / Reword / Squash / Fixup / Drop` + 冲突 Continue/Abort）、`Cherry-pick`、`Revert`、`Reset`（`soft` / `mixed` / `hard`）。
  - **Git Bisect 图形化向导**：顶部引导条展示剩余步数与候选数，提供 `Good / Bad / Skip / Reset` 快捷操作并在提交图谱实时高亮 `BAD` / `GOOD` / `SKIP` / `BISECT` / `CULPRIT` 节点。
- **分支、标签、贮藏、Worktree、Submodule 与操作时光机**：
  - 按 `/` 层级树展示本地与远程分支、设置/取消上游追踪、轻量/附注 Tag 管理、Stash 保存/Diff 预览/Apply/Pop/Drop。
  - **Git Worktree 与 Submodule 管理**：侧边栏与弹窗统一管理 Worktree（创建、删除、清理并快速打开）与 Git Submodule（添加、更新、`--remote` 同步、移除及独立 Tab 打开）。
  - **Reflog 操作时光机与外露快捷 Undo**：解析 `git reflog` 轨迹并预览快照 Diff，支持创建救援分支 / Cherry-pick / Mixed Reset；检测到近期高危 `Reset` / `Rebase` / `Amend` 时，工具栏直接高亮 **撤回操作** 一键生成安全救援分支。

### 3. 单仓库洞察与全局活跃度分析
- **单仓库 `Insights` 洞察视图**（纯自研 SVG 图表，按 `90 天 / 1000 次提交` 窗口按需异步计算）：
  - **代码热点矩形树图（Hotspot Treemap）**：以面积映射体积、色彩映射修改频次，支持目录下钻并点击文件直达历史记录；
  - **代码归属与老化分析（Ownership & Code Age）**：目录级贡献者堆叠分布、`Bus Factor = 1` 单人高风险模块标注与文件活跃年龄分布；
  - **分支分歧雷达（Branch Divergence Radar）**：基于基准分支对比各活跃分支 Ahead/Behind 偏移与重叠改动预警，支持清理陈旧已合并分支；
  - **隐式耦合关系图（Temporal Coupling）**：挖掘同提交高共改频率文件对并绘制轻量共改网络图。
- **任意两点对比与本地 Changelog 生成**：对比任意两个分支/Tag/Commit 间的聚合 Diff，并按 Conventional Commits 自动归类生成 Markdown Release Notes。
- **全局 Workspace Activity 仪表盘**：53 周贡献点阵热力图、连续提交统计、24 小时/星期分布、活跃仓库与提交者排行，支持跨仓库提交时间线直跳图谱定位。

### 4. 丰富的设置中心
- **常规**：界面语言（`跟随系统` / `简体中文` / `English`）、外观主题（`系统` / `浅色` / `深色`）、**8 种主题强调色**（点击实时预览）、丢弃改动二次确认开关。
- **Git 与同步**：全局 Git 身份（`~/.gitconfig` 的 `user.name` 与 `user.email`）可视化编辑、本地状态刷新频率、独立后台自动 `Fetch` 频率、`Fetch --prune` 开关、Pull 默认模式（Merge vs Rebase）、**受保护分支** 规则（支持通配符如 `release/*`）及 Git 网络命令超时时间。
- **工具与目录**：分离配置跨平台 **默认终端**（macOS：`Terminal` / `iTerm2` / `Warp` / `Ghostty`；Windows：`Windows Terminal` / `PowerShell` / `Git Bash` / `CMD`；Linux：`GNOME Terminal` / `Konsole` / `Alacritty` / `Kitty` / `Warp` / `Ghostty`）与 **默认代码编辑器**（VS Code / Cursor / Zed / IntelliJ IDEA / 系统默认）、默认克隆目录、目录扫描深度（1~5 级）及启动自动扫描。
- **工作区与数据**：Diff 默认视图模式/字号/截断行数、Commit Graph 每页加载条数、**JSON 备份导出/导入**（保留收藏与标签）、以及 **运行环境诊断**（Git 版本、SSH Agent 状态、数据目录一键打开与敏感信息自动脱敏的 **诊断报告导出**）。

---

## 技术栈与工程结构

- **桌面容器**：[Tauri v2](https://v2.tauri.app/)（原生系统 WebView + 最小化权限白名单）
- **Rust 后端**：`tokio` + `git2`（进程内直读 `.git`）+ `notify`（跨平台实时文件监听：FSEvents / ReadDirectoryChangesW / inotify）+ 受控 `git` CLI 子进程（写操作与网络同步，含超时控制与凭证脱敏）
- **前端栈**：React 18、TypeScript、Tailwind CSS v4、Zustand、`@tanstack/react-virtual`、`i18next`、`lucide-react`

```text
GitTree/
├── .github/workflows/          # 跨平台 CI 检查与多端安装包云构建工作流
├── src/                        # React + TypeScript + Tailwind CSS v4 前端
│   ├── components/
│   │   ├── common/             # ConfirmDialog、CommandPalette (⌘K) 与高速 Tooltip
│   │   ├── dashboard/          # 看板、筛选栏、项目卡片、Sparkline、状态图例、子模块行、健康体检、批量坞、活跃度统计
│   │   ├── repo/               # 单仓库工作区、ConflictEditor、Diff/Hunk 暂存、Blame、Bisect、Insights、子模块与弹窗
│   │   ├── settings/           # 左侧分栏设置弹窗与各设置页签
│   │   └── layout/             # 顶部多仓库 Tab 栏
│   ├── stores/                 # Zustand 全局工作区与单仓库状态管理
│   └── i18n/                   # 强类型 zh-CN / en-US 国际化资源
└── src-tauri/                  # Tauri v2 Rust 后端
    └── src/
        ├── git/                # reader.rs (libgit2)、insights.rs、graph.rs、cli.rs、pool.rs
        ├── scanner.rs          # 自动剪枝目录扫描器
        ├── importer.rs         # SourceTree 书签与分组导入器
        ├── watcher.rs          # 防抖与 Worktree 隔离的跨平台文件监听器
        ├── store.rs            # 带 .bak 自动恢复的原子 JSON 存储
        └── commands.rs         # Tauri IPC 命令入口
```

---

## 常用快捷键

| 快捷键（macOS / Win·Linux） | 功能说明 |
| :--- | :--- |
| `⌘K` / `Ctrl+K` | 打开全局命令面板（仓库跳转 / Git 操作 / 设置切换） |
| `⌘R` / `Ctrl+R` | 刷新全部仓库状态 |
| `⌘N` / `Ctrl+N` | 添加 / 扫描 / 克隆仓库 |
| `⌘F` / `Ctrl+F` | 聚焦首页搜索框 |
| `⌘D` / `Ctrl+D` | 切换浅色 / 深色主题 |
| `⌘,` / `Ctrl+,` | 打开设置中心 |
| `⌘1` ~ `⌘9` | 按顺序切换顶部工作区标签页 |
| `⌘W` / `Ctrl+W` | 关闭当前仓库标签页 |
| `⌘A` / `Ctrl+A` | 看板视图下全选项目 |
| `⌘Enter` / `Ctrl+Enter` | 在提交框聚焦时快速提交 |
| `Esc` | 关闭当前弹窗或清空选择 |

---

## 本地开发与构建

### 环境要求
- **Node.js** 20+ 与 **npm**
- **Rust** 工具链（`rustup`、`cargo`）
- 本机已安装 **Git** 并加入 `PATH`
- 满足 [Tauri v2 系统依赖](https://v2.tauri.app/start/prerequisites/)（macOS 需安装 Xcode Command Line Tools）

### 启动开发环境

```bash
# 安装前端依赖
npm install

# 启动 Tauri 桌面端开发模式
npm run tauri dev
```

### 测试与打包发布

```bash
# 运行 Rust 格式检查、静态检查与全部单元测试（含 50 仓库并发读取基准测试）
cargo fmt --manifest-path src-tauri/Cargo.toml --check
cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings
cargo test --manifest-path src-tauri/Cargo.toml

# 前端类型检查、生产构建与单元测试
npm run build
npm test

# 打包桌面端安装包（.app / .dmg 等）
npm run tauri build
```

### 云端构建与自动发布（GitHub Actions）

项目已在 [`.github/workflows/`](.github/workflows) 内置跨平台云构建工作流：

- **自动 CI 检查（`ci.yml`）**：每次推送或 PR 至 `main` 时，自动在 `macos-latest`、`windows-latest`、`ubuntu-22.04` 上运行前端构建、`npm test`、`cargo fmt --check`、`cargo clippy` 与 `cargo test`。
- **全平台安装包构建（`release.yml`）**：支持一键打包 **macOS Apple Silicon (`.dmg`)**、**macOS Intel (`.dmg`)**、**Windows x64 (`.msi` / `-setup.exe`)** 与 **Ubuntu x64 (`.deb` / `.AppImage`)**：
  - **手动触发**：在 GitHub 仓库 **Actions → Build & Release Installers → Run workflow** 运行后，直接从 Artifacts 下载四端安装包。
  - **Tag 自动发版**：推送版本标签（如 `git tag v1.0.0 && git push origin v1.0.0`），构建完成后自动创建 Draft GitHub Release 并挂载全部安装包。
- **macOS 首次运行说明（Ad-Hoc 临时签名）**：由于未购买付费 Apple 开发者证书，macOS `.dmg` 默认启用 **Ad-Hoc 临时签名（`-`）**，避免系统直接误报“已损坏”。将 `GitTree.app` 拖入「应用程序」后首次打开请按以下方式放行一次：
  - **macOS 15 Sequoia 及以上**：先双击打开一次并在提示弹窗点「完成」，随后进入 **系统设置 → 隐私与安全性**，滑到底部点击 **「仍要打开」**。
  - **macOS 14 及更早版本**：在访达中对 `GitTree.app` **右键 → 打开**。
  - **终端命令行放行**：`xattr -cr /Applications/GitTree.app`。

---

## 开源协议

基于 [MIT License](LICENSE) 开源。
