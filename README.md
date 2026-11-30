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
| **Multi-Repo Overview** | **Full Project Dashboard** with 10-tone status color bars, search (`⌘F`), status filters, color-coded labels, grouping (by Label / Folder / Host), Grid & List views, and drag-to-reorder cards | Basic bookmark sidebar/list; checking dirty/ahead/behind status across many repos is slow and fragmented |
| **Batch Sync Operations** | **Bulk Dock** for multi-select **Bulk Fetch**, **Bulk Pull (Fast-Forward Only)**, and **Bulk Push** with per-repo result breakdown | One repository at a time |
| **Workspace Activity Analytics** | Built-in **Activity Dashboard** with 53-week commit heatmap, streaks, top repos/authors, and a cross-repo timeline that jumps straight to a commit in Graph | Not available |
| **Multi-Repo Read Performance** | **In-process `git2` (libgit2)** on a bounded Tokio thread pool + **macOS FSEvents (`notify`)** partial refresh—avoids child-process storms across 50+ repos | Spawns external `git` processes heavily; prone to sluggishness with large repo collections |
| **Account Requirement** | **Zero account lock-in.** Works offline out of the box and inherits your local SSH Agent, `.gitconfig`, GPG, and system Credential Helper | Historically pushes Atlassian / Bitbucket account setup during onboarding |
| **Migration & Backup** | Built-in **SourceTree bookmark/group importer** (`NSKeyedArchiver` plist), **BitGit importer**, and **JSON workspace backup export/import** | Manual setup when migrating machines |
| **Personalization** | Light / Dark / System mode, **8 live-preview Theme Accent Colors**, `English` / `简体中文` i18n, custom external Terminal & Code Editor launchers | Limited legacy UI customization |
| **Runtime Footprint** | Native OS WebView (**Tauri v2** + **Rust** backend), lightweight memory footprint | Heavy native/legacy wrapper footprint |

---

## Core Features

### 1. Project Aggregation Dashboard
- **10-State Visual Status Strip**: Instant left border & branch dot cues for `Synced`, `Dirty`, `Needs Push`, `Needs Pull`, `Needs Sync`, `Diverged`, `Error`, `Ready`, `Local Only`, and `Not Configured`.
- **Smart Filtering & Grouping**: Filter by status, multi-select custom labels, favorites, or archived state; group by **Label**, **Parent Folder**, or **Remote Host** (`GitHub`, `Gitee`, `GitLab`, `Custom`, `Local`).
- **Workspace Auto-Discovery**: Recursive directory scanner (pruning `node_modules`, `target`, `dist`, and nested `.git`), optional startup auto-scan, and direct `git clone` support.
- **Bulk Action Dock**: Select multiple repositories to run batch `Fetch`, `Pull (FF-only)`, or `Push` (automatically skipping dirty repos on push) with itemized success/failure feedback.

### 2. Multi-Tab Single-Repository Workspace
- **Persistent Browser-Style Tabs**: Fixed Home tab + independent repository tabs (`⌘1~9` to switch, `⌘W` to close) that preserve each repo's active view, commit draft, and diff selection.
- **Workspace & Diff Viewer**:
  - Split **Unstaged** (including untracked) & **Staged** file lists with batch Stage/Unstage/Discard, `.gitignore` rules, conflict resolution (`ours` / `theirs`), and disk deletion.
  - **Unified / Split Diff** viewer with configurable font size and large-diff truncation guard (load full file on demand).
  - Commit editor with Summary + Description, `Amend latest commit`, and `Commit & Push` (`⌘Enter`).
- **Commit Graph & History**:
  - Virtualized commit list (`@tanstack/react-virtual`) with **SVG branch topology lanes**, search by message/SHA/author, and file-level commit diff inspection.
  - Context-menu operations: **Checkout**, **Create Branch/Tag**, **Merge (`--no-ff` optional)**, **Rebase**, **Cherry-pick**, **Revert**, and **Reset** (`soft` / `mixed` / `hard`).
- **Branches, Tags & Stashes**: Hierarchical `/` branch trees (local & remote), upstream tracking management, lightweight/annotated tags (push/delete local & remote), and stash save/diff/apply/pop/drop.

### 3. Workspace Activity Insights
- **53-Week Contribution Heatmap** across all tracked repositories.
- **Commit Streaks, Hourly & Weekday Distribution**, Top Active Repositories, and Top Authors.
- **Global Commit Timeline** with click-to-jump directly into the repository's Commit Graph.

### 4. Rich Settings & Developer Ergonomics
- **General**: Interface language (`System` / `English` / `简体中文`), Appearance (`System` / `Light` / `Dark`), **8 Theme Accent Colors** with live preview, and discard confirmation toggle.
- **Git & Sync**: Global `user.name` / `user.email` (`~/.gitconfig`) editor, local status polling interval, independent background auto-fetch schedule, `--prune` toggle, default Pull mode (`Merge` vs `Rebase`), and Git network command timeout.
- **Tools & Directories**: Separate **Default Terminal** (`Terminal`, `iTerm2`, `Warp`, `Ghostty`) and **Default Code Editor** (`VS Code`, `Cursor`, `Zed`, `IntelliJ IDEA`, `System Default`), default clone path, scan depth (`1–5`), and startup scan.
- **Workspace & Data**: Default Diff mode/font size/truncation threshold, Commit Graph page size, **JSON Backup Export/Import** (preserving favorites & labels), and **Environment Diagnostics** (`git --version`, `SSH_AUTH_SOCK`, data directory).

---

## Tech Stack & Architecture

- **Desktop Shell**: [Tauri v2](https://v2.tauri.app/) (Native OS WebView + minimal capability permissions)
- **Backend**: Rust + `tokio` + `git2` (in-process `.git` reads) + `notify` (FSEvents file watcher) + controlled `git` CLI subprocesses (writes & network sync with timeout & secret redaction)
- **Frontend**: React 18, TypeScript, Tailwind CSS v4 (CSS-first tokens), Zustand, `@tanstack/react-virtual`, `i18next`, `lucide-react`

```text
GitTree/
├── src/                        # React + TypeScript + Tailwind CSS v4 frontend
│   ├── components/
│   │   ├── dashboard/          # ProjectCard, Dashboard, FilterToolbar, BulkDock, ActivityDashboard
│   │   ├── repo/               # RepoWorkspace, FileStatusView, CommitGraphView, DiffViewer, dialogs/
│   │   ├── settings/           # Tabbed SettingsModal & SettingsTabs
│   │   └── layout/             # Multi-tab TabBar
│   ├── stores/                 # Zustand workspace & per-repo session stores
│   └── i18n/                   # Typed en-US & zh-CN localization resources
└── src-tauri/                  # Tauri v2 Rust backend
    └── src/
        ├── git/                # reader.rs (git2), graph.rs (SVG lanes), cli.rs, pool.rs
        ├── scanner.rs          # Pruned directory repository scanner
        ├── importer.rs         # SourceTree & BitGit importers
        ├── watcher.rs          # Debounced FSEvents watcher
        ├── store.rs            # Atomic JSON persistence with .bak recovery
        └── commands.rs         # Tauri IPC command handlers
```

---

## Keyboard Shortcuts

| Shortcut (macOS / Win·Linux) | Action |
| :--- | :--- |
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
- **Node.js** 18+ and **npm**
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
# Run Rust linter and tests (including 50-repo in-process benchmark)
cargo clippy --manifest-path src-tauri/Cargo.toml -- -D warnings
cargo test --manifest-path src-tauri/Cargo.toml

# Typecheck and build frontend assets
npm run build

# Build production desktop installer (.app / .dmg / etc.)
npm run tauri build
```
