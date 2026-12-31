<div align="center">

<img src="public/logo.png" alt="GitTree Logo" width="88" />

# GitTree

**Managing 20+ Git repos in SourceTree? Stop the freezes.**
**GitTree is built for multi-repo workflows — local-first, zero account lock-in, powered by Tauri v2, Rust (`libgit2`), and React.**

[English](README.md) | [简体中文](README.zh-CN.md)

<p>
  <a href="https://github.com/yuandaowang/GitTree/stargazers">
    <img src="https://img.shields.io/github/stars/yuandaowang/GitTree?style=for-the-badge&logo=github&label=Star%20GitTree&color=0d9488" alt="GitHub Stars" />
  </a>
  <a href="https://github.com/yuandaowang/GitTree/releases/latest">
    <img src="https://img.shields.io/github/v/release/yuandaowang/GitTree?style=for-the-badge&color=2563eb" alt="Latest Release" />
  </a>
  <a href="https://github.com/yuandaowang/GitTree/actions/workflows/ci.yml">
    <img src="https://img.shields.io/github/actions/workflow/status/yuandaowang/GitTree/ci.yml?branch=main&style=for-the-badge&label=CI" alt="CI Status" />
  </a>
  <img src="https://img.shields.io/badge/platform-macOS%20%7C%20Windows%20%7C%20Linux-475569?style=for-the-badge" alt="Platforms" />
  <a href="LICENSE">
    <img src="https://img.shields.io/github/license/yuandaowang/GitTree?style=for-the-badge&color=16a34a" alt="MIT License" />
  </a>
</p>

<p>
  <a href="https://github.com/yuandaowang/GitTree/releases/latest"><strong>Download v1.2.1</strong></a>
  &nbsp;·&nbsp;
  <a href="#why-gittree-over-sourcetree">Why GitTree over SourceTree?</a>
  &nbsp;·&nbsp;
  <a href="#core-features">Features</a>
  &nbsp;·&nbsp;
  <a href="#getting-started">Getting Started</a>
</p>

</div>

---

<div align="center">

<img src="docs/assets/dashboard.png" alt="GitTree Multi-Repository Aggregation Dashboard" width="100%" />

*See 10+ to 50+ repositories at a glance: 10-state color strips, ahead/behind & dirty counters, 14-day commit sparklines, worktree rows, and pinned workspace tabs.*

</div>

### See It in Action

> Select multiple repos to **Bulk Fetch / Pull / Push** from the bottom dock, track cross-repo momentum in the **53-week Activity Heatmap**, jump into a repo tab with **SVG Commit Graph + Split Hunk Diff**, or press `⌘K` / `Ctrl+K` to navigate anywhere without touching the mouse.

<div align="center">
  <img src="docs/assets/demo.gif" alt="GitTree Multi-Repo Workflow Demo" width="100%" />
</div>

---

## Why GitTree Over SourceTree?

While SourceTree pioneered visual single-repo Git workflows, juggling dozens of microservices, libraries, and worktrees exposes daily bottlenecks that GitTree is engineered to eliminate:

| Capability | GitTree | SourceTree |
| :--- | :--- | :--- |
| **Multi-Repo Overview** | **Full Project Dashboard** with 10-tone status color bars & clickable Status Legend, instant search (`⌘F`), status filters, color-coded labels, grouping (by Label / Folder / Host), Grid & List views, Detail / Simple density, and drag-to-reorder cards | Basic bookmark sidebar/list; checking dirty/ahead/behind status across 20+ repos is slow and fragmented |
| **Batch Sync Operations** | **Bulk Dock** for multi-select **Bulk Fetch**, **Bulk Pull** (Fast-Forward Only by default, or Rebase when enabled), and **Bulk Push** with itemized per-repo results | One repository at a time |
| **Multi-Repo Read Performance** | **In-process `git2` (`libgit2`)** on a bounded Tokio thread pool + **cross-platform file watcher (`notify`)** partial refresh—no child-process storms across 50+ repos | Spawns external `git` processes heavily; prone to UI freezes on large repo collections |
| **Workspace Activity Analytics** | Built-in **Activity Dashboard** with 53-week commit heatmap, streaks, top repos/authors, and a cross-repo timeline that jumps straight to a commit in Graph | Not available |
| **Account Requirement** | **Zero account lock-in.** Works offline out of the box and inherits your local SSH Agent, `.gitconfig`, GPG, and system Credential Helper | Historically pushes Atlassian / Bitbucket account setup during onboarding |
| **Migration & Backup** | Built-in **SourceTree bookmark/group importer** (`NSKeyedArchiver` plist) + recursive folder scanner + **JSON workspace backup export/import** | Manual setup when migrating machines |
| **Personalization** | Light / Dark / System mode, **8 live-preview Theme Accent Colors**, `English` / `简体中文` i18n, custom external Terminal & Code Editor launchers | Limited legacy UI customization |
| **Runtime Footprint** | Native OS WebView (**Tauri v2** + **Rust** backend), lightweight memory footprint across macOS, Windows & Linux | Heavy legacy wrapper footprint (no official Linux support) |

> **Switching from SourceTree?** Open **+ Add Project → Import from SourceTree** on macOS to migrate your existing bookmarks and folder groups in one click—or scan your entire workspace directory automatically.

---

## Core Features

### 1. Project Aggregation Dashboard
- **10-State Visual Status Strip, Status Legend & 14-Day Sparklines**: Instant left border & branch dot cues for `Synced`, `Dirty`, `Needs Push`, `Needs Pull`, `Needs Sync`, `Diverged`, `Error`, `Ready`, `Local Only`, and `Not Configured`, a clickable **Status Legend** modal with live counts and click-to-filter, plus per-card 14-day commit pulse sparklines in Detail view and instant hover tooltips.
- **Collapsible Linked Worktree & Submodule Rows**: Repositories with linked Git worktrees or `.gitmodules` submodules display expandable sub-lists directly inside the card showing branch/status cues and one-click actions to open a dedicated Workspace tab, Editor, or Terminal.
- **Workspace Health Check**. Search by repository name or path and review local identity overrides, `.git` size and branch status. Running `git gc`, restoring global identity or cleaning branches updates only that repository in place. Expand failed commands to copy their output.
  - Hover over **Scanned Repos** to see how many ordinary folders were skipped. Missing or inaccessible paths and damaged Git metadata still appear in the findings. Once a folder becomes a repository, the next scan includes it.
  - Choose **More actions → Check integrity** on one repository. The action appears directly on the card after object-related GC failures. You can cancel the check, expand its report or copy it.
  - This on-demand, read-only check uses `git fsck --full --no-dangling` with network fetching disabled. Git handles promised objects in partial clones. GitTree separately lists local pack files without matching `.idx` files. It does not repair or delete files.
  - Select local branches merged into the displayed base. GitTree rechecks branch tips and worktrees before using `git branch -d` and skips protected branches. For missing upstreams, review the commit or open the linked worktree using the branch.
  - Newly discovered repositories require explicit **Trust** before maintenance or opening external tools.
- **Quick Card Actions & Command Palette (`⌘K` / `Ctrl+K`)**: Open the local folder, terminal, editor, or remote URL straight from any card, or press `⌘K` to jump across repos, trigger Git actions, or toggle settings.
  - Click **↑** to confirm a push to the tracked branch, **↓** to pull from it, or the changed-file count to open the working changes view. Pull checks the remote even when the incoming count is zero. A clean working tree also offers rebase. Card pushes never force-update a branch.
- **Smart Filtering, Sorting & Grouping**: Filter by status, multi-select custom labels, favorites, or archived state; sort by custom drag-order, favorites, latest activity, name, or dirty count; switch **Detail / Simple** density and **Grid / List** layout; and group by **Label**, **Parent Folder**, or **Remote Host** (`GitHub`, `Gitee`, `GitLab`, `Custom`, `Local`).
- **Workspace Auto-Discovery** supports recursive scans, optional startup scans, and direct `git clone`. Scans skip folders such as `node_modules`, `target`, and `dist`. You can include linked worktrees.
  - During a manual scan, choose **Show details** to see which repositories failed to open and which folders could not be scanned. Retry a single path after fixing it without losing your other selections. **Local Repo** checks only the selected folder.
  - If Git blocks access due to ownership, check the owner first. Only consider adding the path to Git’s `safe.directory` if you trust the repository. This affects other Git tools and is independent of GitTree’s trust settings. GitTree does not change your Git configuration automatically.
- **Bulk Action Dock**: Select multiple repositories to run batch `Fetch`, `Pull` (Fast-Forward Only by default, or Rebase when that pull preference is on), or `Push` (automatically skipping dirty repos on push) with itemized success/failure feedback.
- **Git tasks**. Open the task menu in the tab bar to monitor pushes, pulls, fetches, clones and submodule transfers. If Git goes quiet, you can keep waiting or cancel. After an interrupted single-branch push, GitTree checks the remote commit when the target is unambiguous. Use **Check again** to verify without pushing again.

### 2. Multi-Tab Single-Repository Workspace

- **Multiple remotes**. Manual and bulk fetch update all remotes. Right-click a remote in the sidebar to fetch just that remote. Background fetch prefers the tracked remote. Pull defaults to the tracked branch and offers a searchable branch field and fast-forward only, merge, and rebase strategies.
  - When local changes block a pull, review the affected files in the dialog. You can inspect a diff or confirm the stash scope and retry. Restore the saved changes manually from Stashes when ready.
  - Git may skip files marked `skip-worktree` or `assume-unchanged` when stashing. Open the local file, then confirm clearing its flag to review changes in File Status. Clearing a flag preserves the file and leaves the retry up to you.
- **Persistent Browser-Style Tabs**: Fixed Home tab + independent repository, worktree, or submodule tabs (`⌘1~9` to switch, `⌘W` to close, right-click context menu to pin or bulk-close) preserving each workspace's view mode, commit draft, and diff selection.
- **Workspace, Diff, Hunk / Line Staging & Interactive Conflict Editor**:
  - Split **Unstaged** (including untracked) & **Staged** file lists with batch Stage/Unstage/Discard, `.gitignore` rules, and disk deletion.
  - Expand **Files with index flags** to filter by path, `skip-worktree`, or `assume-unchanged`. Click the × on a flag and confirm to clear it. A flagged file may have no edits.
  - Right-click a modified tracked file with no staged edits to set an index flag. Git status and stash may miss these changes, and flags do not guarantee that a pull will preserve the file. In sparse checkouts use `git sparse-checkout` to manage paths.
  - **Interactive Conflict Editor**: Resolve merge/rebase conflicts block-by-block (`Current`, `Incoming`, `Both`, or inline `Manual Edit`), regenerate markers with `diff3`, jump between conflicts, resolve delete-vs-modify conflicts, or fall back to whole-file `ours` / `theirs`.
  - **Unified / Split Diff** viewer with **Hunk-level & selected multi-line Stage/Unstage/Discard**, submodule pointer diff summaries, configurable font size, large-diff protection, **File History** timeline modal, and **Interactive Git Blame** (commit age heatmap & click-to-jump in Graph).
  - **Image diffs** show PNG, JPEG, GIF, WebP, AVIF, BMP, ICO, and SVG side by side in the working tree, staging area, commit history, and branch comparisons. SVG also offers a source diff. Each preview supports up to 10 MiB.
  - Commit editor with Summary + Description, `Amend latest commit`, and `Commit & Push` (`⌘Enter`), plus **Push Guardrails** (`--force-with-lease` with Git-version-aware `--force-if-includes`, and branch-name confirmation for protected branches) and **Remote Management** (`Add / Rename / Edit URL / Remove`).
- **Commit Graph, Interactive Rebase & Visual Bisect**:
  - Virtualized commit list (`@tanstack/react-virtual`) with **SVG branch topology lanes**, search by message/SHA/author, an integrated **Uncommitted Changes** quick-action panel, and file-level commit diff inspection.
  - **Commit Details Modal**: Inspect full 40-char SHA, clickable parent commits, deterministic author identicon & email, timezone-aware timestamp, pointing refs, and one-click copy actions.
  - History & rewrite operations: **Checkout**, **Create Branch/Tag**, **Merge (`--no-ff` optional)**, **Rebase**, **Visual Interactive Rebase Builder** (drag-reorder + `Pick / Reword / Squash / Fixup / Drop` + conflict Continue/Abort), **Cherry-pick**, **Revert**, and **Reset** (`soft` / `mixed` / `keep` / `hard`).
  - **Reset to a remote branch** by right-clicking it and reviewing the comparison. By default, GitTree saves a local backup branch and uses `reset --keep`. The backup includes committed work only. Keep and Hard stop and identify the path if a target entry could overwrite an untracked file, including an ignored file. When the local reflog shows a rewritten upstream, the project card and Pull dialog offer a review of local commits against the old upstream. Bulk Pull and Push skip those repositories.
  - **Visual Git Bisect Wizard**: Persistent binary-search bar showing estimated remaining steps and candidate count, `Good / Bad / Skip / Reset` controls, and live Commit Graph highlights (`BAD`, `GOOD`, `SKIP`, `BISECT`, `CULPRIT`).
- **Branches, Tags, Stashes, Worktrees, Submodules & Reflog Time Machine**:
  - Hierarchical `/` branch trees, upstream tracking management, lightweight/annotated tags, and stash save/diff/apply/pop/drop. Stash previews include any saved untracked files.
  - **Git Worktree & Submodule Management**: Create, inspect, remove, prune, and launch parallel worktrees, or add, update (`--remote`), sync, remove, and open Git submodules in dedicated tabs from the sidebar.
  - **Reflog Time Machine & Toolbar Quick Undo**: Inspect `HEAD` history snapshots with file diffs, create rescue branches, cherry-pick lost commits, or trigger the toolbar **Undo** button whenever a recent reset/rebase/amend is detected.

### 3. Single-Repo Insights & Global Activity Analytics
- **Single-Repo `Insights` View** (custom dependency-free SVG charts, computed on-demand over a `90d / 1000 commits` window):
  - **Code Hotspot Treemap**: Size by file volume and heat by churn frequency, with directory drill-down and click-to-open file history;
  - **Ownership, Bus Factor & Code Age**: Directory contributor breakdown highlighting single-owner (`Bus Factor = 1`) modules plus repository age distribution;
  - **Branch Divergence Radar**: Visual Ahead/Behind offsets against base branch, overlapping-file conflict warnings, and stale branch cleanup;
  - **Temporal Coupling Graph**: Discover co-changed file pairs across commits rendered as an interactive SVG network graph.
- **Ref Compare & Local Changelog Generator**: Compare any two branches, tags, or commits with aggregated diffs and offline Conventional-Commits Markdown Release Notes generation.
- **Workspace Activity Dashboard**: 53-week contribution heatmap, commit streaks, hourly/weekday distribution, top active repos/authors, and a clickable cross-repo timeline.

### 4. Rich Settings & Developer Ergonomics
- **General**: Interface language (`System` / `English` / `简体中文`), Appearance (`System` / `Light` / `Dark`), **8 Theme Accent Colors** with live preview, and discard confirmation toggle.
- **Git & Sync**: Global `user.name` / `user.email` (`~/.gitconfig`) editor, local status polling interval, independent background auto-fetch schedule, `--prune` toggle, default Pull mode (fast-forward only or rebase), **Protected Branches** rules (glob support), and Git network command timeout.
- **Tools & Directories**: Separate **Default Terminal** (`Terminal`, `iTerm2`, `Warp`, `Ghostty` on macOS; `Windows Terminal`, `PowerShell`, `Git Bash`, `CMD` on Windows; `GNOME Terminal`, `Konsole`, `Alacritty`, `Kitty`, `Warp`, `Ghostty` on Linux) and **Default Code Editor** (`VS Code`, `Cursor`, `Zed`, `IntelliJ IDEA`, `System Default`), default clone path, scan depth (`1–5`), and startup scan.
- **Workspace & Data**: Default Diff mode/font size/truncation threshold, Commit Graph page size, **JSON Backup Export/Import** (preserving favorites & labels), and **Environment Diagnostics** (`git --version`, `SSH_AUTH_SOCK`, data directory, and secret-redacted **Diagnostics JSON Export**).

---

## Tech Stack & Architecture

- **Desktop Shell**: [Tauri v2](https://v2.tauri.app/) (Native OS WebView + minimal capability permissions)
- **Backend**: Rust + `tokio` + `git2` (in-process `.git` reads) + `notify` (cross-platform file watcher: FSEvents / ReadDirectoryChangesW / inotify) + controlled `git` CLI subprocesses (writes & network sync with timeout & secret redaction)
- **Frontend**: React 18, TypeScript, Tailwind CSS v4 (CSS-first tokens), Zustand, `@tanstack/react-virtual`, `i18next`, `lucide-react`

```text
GitTree/
├── .github/workflows/          # Cross-platform CI checks & installer release workflows
├── docs/assets/                # Product screenshots & workflow demo GIF
├── src/                        # React + TypeScript + Tailwind CSS v4 frontend
│   ├── components/
│   │   ├── common/             # ConfirmDialog, CommandPalette (⌘K) & instant Portal Tooltip
│   │   ├── dashboard/          # ProjectCard, Sparkline, StatusLegend, HygieneModal, SubmoduleRows, BulkDock, Activity
│   │   ├── repo/               # RepoWorkspace, ConflictEditor, Diff/Hunk staging, Blame, Bisect, Insights, Submodules & dialogs/
│   │   ├── settings/           # Tabbed SettingsModal & SettingsTabs
│   │   └── layout/             # Multi-tab TabBar
│   ├── stores/                 # Zustand workspace & per-repo session stores
│   └── i18n/                   # Typed en-US & zh-CN localization resources
└── src-tauri/                  # Tauri v2 Rust backend
    └── src/
        ├── git/                # reader.rs, insights.rs, graph.rs, cli.rs, pool.rs
        ├── scanner.rs          # Pruned directory repository scanner
        ├── importer.rs         # SourceTree bookmark & group importer
        ├── watcher.rs          # Debounced & worktree-isolated cross-platform file watcher
        ├── store.rs            # Atomic JSON persistence with .bak recovery
        └── commands.rs         # Tauri IPC command handlers
```

---

## Keyboard Shortcuts

| Shortcut (macOS / Win·Linux) | Action |
| :--- | :--- |
| `⌘K` / `Ctrl+K` | Open Command Palette (jump repos / Git actions / settings) |
| `⌘R` / `Ctrl+R` | Refresh all repositories |
| `⌘N` / `Ctrl+N` | Add / Scan / Clone repository |
| `⌘F` / `Ctrl+F` | Focus repository search |
| `⌘D` / `Ctrl+D` | Toggle Light / Dark theme |
| `⌘,` / `Ctrl+,` | Open Settings |
| `⌘1` ~ `⌘9` | Switch workspace tab by position |
| `⌘W` / `Ctrl+W` | Close active repository tab, or hide window to background on Home |
| `⌘A` / `Ctrl+A` | Select all projects on Dashboard |
| `⌘Enter` / `Ctrl+Enter` | Commit staged changes (when focused in commit box) |
| `Esc` | Close active dialog or clear selection |

---

## Getting Started

### Install Prebuilt Binaries

Download native installers for **macOS (Apple Silicon & Intel `.dmg`)**, **Windows (`.msi` / `.exe`)**, and **Linux (`.deb` / `.AppImage`)** from the [Latest GitHub Release](https://github.com/yuandaowang/GitTree/releases/latest).

> **macOS Gatekeeper Note (Ad-Hoc Signed)**: Without a paid Apple Developer ID certificate, macOS `.dmg` releases use **ad-hoc signing (`-`)**. On first launch after dragging `GitTree.app` to `/Applications`:
> - **macOS 15 Sequoia+**: Double-click `GitTree`, click **Done**, then open **System Settings → Privacy & Security** and click **Open Anyway**.
> - **macOS 14 and earlier**: Right-click `GitTree.app` → **Open**.
> - **Terminal alternative**: `xattr -cr /Applications/GitTree.app`.

### Build from Source

#### Prerequisites
- **Node.js** 20+ and **npm**
- **Rust** toolchain (`rustup`, `cargo`)
- **Git** installed and available in `PATH`
- System dependencies required by [Tauri v2](https://v2.tauri.app/start/prerequisites/) (Xcode Command Line Tools on macOS)

#### Development

```bash
# Install frontend dependencies
npm install

# Run the desktop app in development mode
npm run tauri dev
```

#### Build & Verification

```bash
# Run Rust formatting check, linter, and tests (including 50-repo in-process benchmark)
cargo fmt --manifest-path src-tauri/Cargo.toml --check
cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings
cargo test --manifest-path src-tauri/Cargo.toml

# Typecheck, build frontend assets, and run frontend unit tests
npm run build
npm test

# Build production desktop installer (.app / .dmg / etc.)
npm run tauri build
```

#### Cloud Builds & Releases (GitHub Actions)

GitTree ships with cross-platform workflows in [`.github/workflows/`](.github/workflows):

- **Automated CI (`ci.yml`)**: Runs `npm run build`, `npm test`, `cargo fmt --check`, `cargo clippy --all-targets -- -D warnings`, and `cargo test` on `macos-latest`, `windows-latest`, and `ubuntu-22.04` for every push/PR to `main`.
- **Multi-Platform Installer Build (`release.yml`)**: Builds native installers for **macOS Apple Silicon (`.dmg`)**, **macOS Intel (`.dmg`)**, **Windows x64 (`.msi` & `-setup.exe`)**, and **Ubuntu x64 (`.deb` & `.AppImage`)** on version tag push (`v*`) or manual `workflow_dispatch`.
- **In-app updates**: With [update signing](docs/signed-updates.md) enabled, the release workflow publishes the update manifest alongside the installers on GitHub Releases.

---

## Code Signing & Privacy

- **Code Signing Policy**: See [CODE_SIGNING_POLICY.md](CODE_SIGNING_POLICY.md).
  - Free code signing provided by [SignPath.io](https://signpath.io), certificate by [SignPath Foundation](https://signpath.org).
- **Privacy Policy**: See [PRIVACY.md](PRIVACY.md). GitTree is 100% local-first and collects no telemetry or user data.

## License

Released under the [MIT License](LICENSE).

<div align="center">
  <br />
  <p>If GitTree saves you from SourceTree freezes and tab chaos, consider giving it a ⭐!</p>
  <a href="https://github.com/yuandaowang/GitTree/stargazers">
    <img src="https://img.shields.io/github/stars/yuandaowang/GitTree?style=social" alt="Star GitTree on GitHub" />
  </a>
</div>
