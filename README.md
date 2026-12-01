<div align="center">

# GitTree

**A high-performance, multi-repository desktop Git client built with Tauri v2, Rust, and React.**

English | [简体中文](README.zh-CN.md)

</div>

---

## Overview

**GitTree** combines a **multi-repository aggregation dashboard** with a **multi-tab single-repository workspace**. Designed for developers managing dozens of local and remote repositories simultaneously (GitHub, GitLab, Gitee, and self-hosted Git servers), GitTree eliminates slow UI freezes, fragmented window management, and mandatory cloud account logins.

---

## Why GitTree Over SourceTree?

While SourceTree pioneered visual single-repo Git workflows, managing many repositories in modern daily development exposes several pain points that GitTree directly solves:

| Capability | GitTree | SourceTree |
| :--- | :--- | :--- |
| **Multi-Repo Overview** | **Full Project Dashboard** with 10-tone status color bars & clickable Status Legend, search (`⌘F`), status filters, color-coded labels, grouping (by Label / Folder / Host), Grid & List views, Detail / Simple density, and drag-to-reorder cards | Basic bookmark sidebar/list; checking dirty/ahead/behind status across many repos is slow and fragmented |
| **Batch Sync Operations** | **Bulk Dock** for multi-select **Bulk Fetch**, **Bulk Pull** (Fast-Forward Only by default, or Rebase when that pull preference is on), and **Bulk Push** with per-repo result breakdown | One repository at a time |
| **Workspace Activity Analytics** | Built-in **Activity Dashboard** with 53-week commit heatmap, streaks, top repos/authors, and a cross-repo timeline that jumps straight to a commit in Graph | Not available |
| **Multi-Repo Read Performance** | **In-process `git2` (libgit2)** on a bounded Tokio thread pool + **cross-platform real-time file watcher (`notify`)** partial refresh—avoids child-process storms across 50+ repos | Spawns external `git` processes heavily; prone to sluggishness with large repo collections |
| **Account Requirement** | **Zero account lock-in.** Works offline out of the box and inherits your local SSH Agent, `.gitconfig`, GPG, and system Credential Helper | Historically pushes Atlassian / Bitbucket account setup during onboarding |
| **Migration & Backup** | Built-in **SourceTree bookmark/group importer** (`NSKeyedArchiver` plist) and **JSON workspace backup export/import** | Manual setup when migrating machines |
| **Personalization** | Light / Dark / System mode, **8 live-preview Theme Accent Colors**, `English` / `简体中文` i18n, custom external Terminal & Code Editor launchers | Limited legacy UI customization |
| **Runtime Footprint** | Native OS WebView (**Tauri v2** + **Rust** backend), lightweight memory footprint | Heavy native/legacy wrapper footprint |

---

## Core Features

### 1. Project Aggregation Dashboard
- **10-State Visual Status Strip, Status Legend & 14-Day Sparklines**: Instant left border & branch dot cues for `Synced`, `Dirty`, `Needs Push`, `Needs Pull`, `Needs Sync`, `Diverged`, `Error`, `Ready`, `Local Only`, and `Not Configured`, a clickable **Status Legend** modal with live counts and click-to-filter, plus per-card 14-day commit pulse sparklines in Detail view and instant hover tooltips.
- **Collapsible Linked Worktree & Submodule Rows**: Repositories with linked Git worktrees or `.gitmodules` submodules display expandable sub-lists directly inside the card showing branch/status cues and one-click actions to open a dedicated Workspace tab, Editor, or Terminal.
- **Workspace Hygiene Scan & Repository Trust**: Audit all tracked repositories for local vs. global `user.name`/`user.email` mismatches, oversized `.git` directories (with one-click `git gc`), and merged/gone branches with batch cleanup; newly discovered repositories enforce an explicit **Trust** guard before running local Git commands or external tools.
- **Quick Card Actions & Command Palette (`⌘K`)**: Open the local folder, terminal, editor, or remote URL straight from any card, or press `⌘K` to jump across repos, trigger Git actions, or toggle settings.
- **Smart Filtering, Sorting & Grouping**: Filter by status, multi-select custom labels, favorites, or archived state; sort by custom drag-order, favorites, latest activity, name, or dirty count; switch **Detail / Simple** density and **Grid / List** layout; and group by **Label**, **Parent Folder**, or **Remote Host** (`GitHub`, `Gitee`, `GitLab`, `Custom`, `Local`).
- **Workspace Auto-Discovery**: Recursive directory scanner (pruning `node_modules`, `target`, `dist`, linked worktrees, and nested `.git`), optional startup auto-scan, and direct `git clone` support.
- **Bulk Action Dock**: Select multiple repositories to run batch `Fetch`, `Pull` (Fast-Forward Only by default, or Rebase when that pull preference is on), or `Push` (automatically skipping dirty repos on push) with itemized success/failure feedback.

### 2. Multi-Tab Single-Repository Workspace
- **Persistent Browser-Style Tabs**: Fixed Home tab + independent repository, worktree, or submodule tabs (`⌘1~9` to switch, `⌘W` to close) preserving each workspace's view mode, commit draft, and diff selection.
- **Workspace, Diff, Hunk / Line Staging & Interactive Conflict Editor**:
  - Split **Unstaged** (including untracked) & **Staged** file lists with batch Stage/Unstage/Discard, `.gitignore` rules, and disk deletion.
  - **Interactive Conflict Editor**: Resolve merge/rebase conflicts block-by-block (`Current`, `Incoming`, `Both`, or inline `Manual Edit`), regenerate markers with `diff3`, jump between conflicts, resolve delete-vs-modify conflicts, or fall back to whole-file `ours` / `theirs`.
  - **Unified / Split Diff** viewer with **Hunk-level & selected multi-line Stage/Unstage/Discard**, submodule pointer diff summaries, configurable font size, large-diff protection, **File History** timeline modal, and **Interactive Git Blame** (commit age heatmap & click-to-jump in Graph).
  - Commit editor with Summary + Description, `Amend latest commit`, and `Commit & Push` (`⌘Enter`), plus **Push Guardrails** (`--force-with-lease` with Git-version-aware `--force-if-includes`, and branch-name confirmation for protected branches) and **Remote Management** (`Add / Rename / Edit URL / Remove`).
- **Commit Graph, Interactive Rebase & Visual Bisect**:
  - Virtualized commit list (`@tanstack/react-virtual`) with **SVG branch topology lanes**, search by message/SHA/author, an integrated **Uncommitted Changes** quick-action panel, and file-level commit diff inspection.
  - **Commit Details Modal**: Inspect full 40-char SHA, clickable parent commits, deterministic author identicon & email, timezone-aware timestamp, pointing refs, and one-click copy actions.
  - History & rewrite operations: **Checkout**, **Create Branch/Tag**, **Merge (`--no-ff` optional)**, **Rebase**, **Visual Interactive Rebase Builder** (drag-reorder + `Pick / Reword / Squash / Fixup / Drop` + conflict Continue/Abort), **Cherry-pick**, **Revert**, and **Reset** (`soft` / `mixed` / `hard`).
  - **Visual Git Bisect Wizard**: Persistent binary-search bar showing estimated remaining steps and candidate count, `Good / Bad / Skip / Reset` controls, and live Commit Graph highlights (`BAD`, `GOOD`, `SKIP`, `BISECT`, `CULPRIT`).
- **Branches, Tags, Stashes, Worktrees, Submodules & Reflog Time Machine**:
  - Hierarchical `/` branch trees, upstream tracking management, lightweight/annotated tags, and stash save/diff/apply/pop/drop.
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
- **Git & Sync**: Global `user.name` / `user.email` (`~/.gitconfig`) editor, local status polling interval, independent background auto-fetch schedule, `--prune` toggle, default Pull mode (`Merge` vs `Rebase`), **Protected Branches** rules (glob support), and Git network command timeout.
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
| `⌘W` / `Ctrl+W` | Close active repository tab |
| `⌘A` / `Ctrl+A` | Select all projects on Dashboard |
| `⌘Enter` / `Ctrl+Enter` | Commit staged changes (when focused in commit box) |
| `Esc` | Close active dialog or clear selection |

---

## Getting Started

### Prerequisites
- **Node.js** 20+ and **npm**
- **Rust** toolchain (`rustup`, `cargo`)
- **Git** installed and available in `PATH`
- System dependencies required by [Tauri v2](https://v2.tauri.app/start/prerequisites/) (Xcode Command Line Tools on macOS)

### Development

```bash
# Install frontend dependencies
npm install

# Run the desktop app in development mode
npm run tauri dev
```

### Build & Verification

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

### Cloud Builds & Releases (GitHub Actions)

GitTree ships with cross-platform workflows in [`.github/workflows/`](.github/workflows):

- **Automated CI (`ci.yml`)**: Runs `npm run build`, `npm test`, `cargo fmt --check`, `cargo clippy --all-targets -- -D warnings`, and `cargo test` on `macos-latest`, `windows-latest`, and `ubuntu-22.04` for every push/PR to `main`.
- **Multi-Platform Installer Build (`release.yml`)**: Builds native installers for **macOS Apple Silicon (`.dmg`)**, **macOS Intel (`.dmg`)**, **Windows x64 (`.msi` & `-setup.exe`)**, and **Ubuntu x64 (`.deb` & `.AppImage`)**:
  - **Manual build**: Trigger **Actions → Build & Release Installers → Run workflow** to download installers from Workflow Artifacts.
  - **Tag release**: Push a version tag (e.g., `git tag v1.0.0 && git push origin v1.0.0`) to automatically create a Draft GitHub Release with all installers attached.
- **macOS Gatekeeper Note (Ad-Hoc Signed)**: Without a paid Apple Developer ID certificate, macOS `.dmg` releases use **ad-hoc signing (`-`)** so they are not flagged as damaged. On first launch after dragging `GitTree.app` to `/Applications`:
  - **macOS 15 Sequoia+**: Double-click `GitTree` once, click **Done**, then open **System Settings → Privacy & Security** and click **Open Anyway**.
  - **macOS 14 and earlier**: Right-click `GitTree.app` → **Open**.
  - **Terminal alternative**: `xattr -cr /Applications/GitTree.app`.

---

## License

Released under the [MIT License](LICENSE).
