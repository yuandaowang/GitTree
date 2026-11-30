import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useShallow } from 'zustand/react/shallow';
import { useRepoStore } from '../../stores/useRepoStore';
import { useWorkspaceStore } from '../../stores/useWorkspaceStore';
import { confirmDialog } from '../../stores/useConfirmStore';
import { BranchContextMenu, type BranchContextTarget } from './BranchContextMenu';
import {
  SidebarItemContextMenu,
  type SidebarItemContextTarget,
} from './SidebarItemContextMenu';
import type { BranchInfo, SubmoduleInfo } from '../../types';
import { tauriApi } from '../../lib/tauri';
import toast from 'react-hot-toast';
import {
  FileText,
  History,
  GitBranch,
  GitFork,
  Tag,
  Archive,
  ChevronDown,
  ChevronRight,
  Folder,
  FolderGit2,
  Code2,
  Terminal,
  BarChart3,
  Settings2,
} from 'lucide-react';

interface BranchTreeNode {
  name: string;
  branch?: BranchInfo;
  children: Map<string, BranchTreeNode>;
}

function buildBranchTree(branches: BranchInfo[]): BranchTreeNode {
  const root: BranchTreeNode = { name: '', children: new Map() };
  for (const branch of branches) {
    const parts = branch.name.split('/');
    let curr = root;
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      if (!curr.children.has(part)) {
        curr.children.set(part, { name: part, children: new Map() });
      }
      curr = curr.children.get(part)!;
      if (i === parts.length - 1) {
        curr.branch = branch;
      }
    }
  }
  return root;
}

interface RepoSidebarProps {
  width?: number;
}

export function RepoSidebar({ width = 240 }: RepoSidebarProps) {
  const { t } = useTranslation('repo');
  const {
    files,
    branches,
    tags,
    stashes,
    worktrees,
    currentRepoPath,
    viewMode,
    setViewMode,
    checkoutBranch,
    createBranch,
    setSelectedCommitId,
    setActiveModal,
  } = useRepoStore(
    useShallow((s) => ({
      files: s.files,
      branches: s.branches,
      tags: s.tags,
      stashes: s.stashes,
      worktrees: s.worktrees,
      currentRepoPath: s.currentRepoPath,
      viewMode: s.viewMode,
      setViewMode: s.setViewMode,
      checkoutBranch: s.checkoutBranch,
      createBranch: s.createBranch,
      setSelectedCommitId: s.setSelectedCommitId,
      setActiveModal: s.setActiveModal,
    }))
  );

  const [branchesExpanded, setBranchesExpanded] = useState(true);
  const [remotesExpanded, setRemotesExpanded] = useState(true);
  const [worktreesExpanded, setWorktreesExpanded] = useState(false);
  const [submodulesExpanded, setSubmodulesExpanded] = useState(false);
  const [submodules, setSubmodules] = useState<SubmoduleInfo[]>([]);
  const [tagsExpanded, setTagsExpanded] = useState(false);
  const [stashesExpanded, setStashesExpanded] = useState(false);
  const [branchContextTarget, setBranchContextTarget] = useState<BranchContextTarget | null>(null);
  const [itemContextTarget, setItemContextTarget] = useState<SidebarItemContextTarget | null>(null);

  const projects = useWorkspaceStore((s) => s.projects);
  const openSubmoduleTab = useWorkspaceStore((s) => s.openSubmoduleTab);

  useEffect(() => {
    if (!submodulesExpanded || !currentRepoPath) return;
    let cancelled = false;
    void tauriApi.getSubmodules(currentRepoPath).then((list) => {
      if (!cancelled) setSubmodules(list);
    }).catch(() => {
      if (!cancelled) setSubmodules([]);
    });
    return () => {
      cancelled = true;
    };
  }, [submodulesExpanded, currentRepoPath]);

  const openBranchContext = (e: React.MouseEvent, branch: BranchInfo) => {
    e.preventDefault();
    e.stopPropagation();
    setItemContextTarget(null);
    setBranchContextTarget({ branch, x: e.clientX, y: e.clientY });
  };

  const localBranches = useMemo(() => branches.filter((b) => !b.isRemote), [branches]);
  const remoteBranches = useMemo(() => branches.filter((b) => b.isRemote), [branches]);
  const localTree = useMemo(() => buildBranchTree(localBranches), [localBranches]);
  const remoteTree = useMemo(() => buildBranchTree(remoteBranches), [remoteBranches]);

  const unstagedCount = files.filter((f) => !f.isStaged).length;
  const stagedCount = files.filter((f) => f.isStaged).length;
  const totalChanges = unstagedCount + stagedCount;

  const handleBranchAction = (branch: BranchInfo) => {
    if (branch.isCurrent) return;
    if (!branch.isRemote) {
      void checkoutBranch(branch.name);
    } else {
      const localName = branch.name.includes('/')
        ? branch.name.split('/').slice(1).join('/')
        : branch.name;
      void confirmDialog({
        title: t('toolbar.branch'),
        message: t('sidebar.confirmCheckoutRemote', { local: localName, remote: branch.name }),
        confirmText: t('dialogs.branch.checkout'),
      }).then((ok) => {
        if (ok) void createBranch(localName, true, branch.name);
      });
    }
  };

  return (
    <aside
      style={{ width: `${width}px` }}
      className="bg-gray-50/60 dark:bg-gray-950/80 flex flex-col select-none overflow-y-auto text-xs py-2 shrink-0"
    >
      {/* Workspace Section */}
      <div className="px-3 pb-2 space-y-0.5">
        <div className="px-2 py-1 text-[10px] font-bold text-gray-400 uppercase tracking-wider">
          {t('sidebar.workspace')}
        </div>

        <button
          type="button"
          onClick={() => setViewMode('status')}
          className={`w-full flex items-center justify-between px-2 py-1.5 rounded-lg font-medium transition-colors ${
            viewMode === 'status'
              ? 'bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300 font-semibold'
              : 'text-gray-700 dark:text-gray-300 hover:bg-gray-200/50 dark:hover:bg-gray-800/50'
          }`}
        >
          <div className="flex items-center gap-2">
            <FileText className="w-3.5 h-3.5 text-teal-600" />
            <span>{t('sidebar.fileStatus')}</span>
          </div>
          {totalChanges > 0 && (
            <span className="text-[10px] font-mono px-1.5 py-0.2 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300 font-bold">
              {totalChanges}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => setViewMode('history')}
          className={`w-full flex items-center justify-between px-2 py-1.5 rounded-lg font-medium transition-colors ${
            viewMode === 'history'
              ? 'bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300 font-semibold'
              : 'text-gray-700 dark:text-gray-300 hover:bg-gray-200/50 dark:hover:bg-gray-800/50'
          }`}
        >
          <div className="flex items-center gap-2">
            <History className="w-3.5 h-3.5 text-teal-600" />
            <span>{t('sidebar.historyGraph')}</span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => setViewMode('insights')}
          className={`w-full flex items-center justify-between px-2 py-1.5 rounded-lg font-medium transition-colors ${
            viewMode === 'insights'
              ? 'bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300 font-semibold'
              : 'text-gray-700 dark:text-gray-300 hover:bg-gray-200/50 dark:hover:bg-gray-800/50'
          }`}
        >
          <div className="flex items-center gap-2">
            <BarChart3 className="w-3.5 h-3.5 text-teal-600" />
            <span>{t('sidebar.insights')}</span>
          </div>
        </button>
      </div>

      <div className="h-px bg-gray-200 dark:border-gray-800 my-1 mx-3" />

      {/* Local Branches Tree */}
      <div className="px-3 py-1 space-y-0.5">
        <button
          type="button"
          onClick={() => setBranchesExpanded(!branchesExpanded)}
          className="w-full flex items-center justify-between px-2 py-1 text-[10px] font-bold text-gray-400 uppercase tracking-wider hover:text-gray-600 dark:hover:text-gray-200"
        >
          <span>{t('sidebar.branches', { count: localBranches.length })}</span>
          {branchesExpanded ? (
            <ChevronDown className="w-3 h-3" />
          ) : (
            <ChevronRight className="w-3 h-3" />
          )}
        </button>

        {branchesExpanded && (
          <TreeChildren
            node={localTree}
            depth={0}
            isRemote={false}
            onDoubleClickBranch={handleBranchAction}
            onContextMenuBranch={openBranchContext}
          />
        )}
      </div>

      {/* Remotes Tree */}
      <div className="px-3 py-1 space-y-0.5">
        <div className="flex items-center">
          <button
            type="button"
            onClick={() => setRemotesExpanded(!remotesExpanded)}
            className="flex-1 flex items-center justify-between px-2 py-1 text-[10px] font-bold text-gray-400 uppercase tracking-wider hover:text-gray-600 dark:hover:text-gray-200"
          >
            <span>{t('sidebar.remotes', { count: remoteBranches.length })}</span>
            {remotesExpanded ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
          </button>
          <button
            type="button"
            onClick={() => setActiveModal('remote')}
            aria-label={t('sidebar.manageRemotes')}
            className="p-1 text-gray-400 hover:text-gray-700 dark:hover:text-gray-200"
          >
            <Settings2 className="w-3 h-3" />
          </button>
        </div>

        {remotesExpanded && (
          <TreeChildren
            node={remoteTree}
            depth={0}
            isRemote={true}
            onDoubleClickBranch={handleBranchAction}
            onContextMenuBranch={openBranchContext}
          />
        )}
      </div>

      {/* Tags Section */}
      <div className="px-3 py-1 space-y-0.5">
        <button
          type="button"
          onClick={() => setTagsExpanded(!tagsExpanded)}
          className="w-full flex items-center justify-between px-2 py-1 text-[10px] font-bold text-gray-400 uppercase tracking-wider hover:text-gray-600 dark:hover:text-gray-200"
        >
          <span>{t('sidebar.tags', { count: tags.length })}</span>
          {tagsExpanded ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
        </button>

        {tagsExpanded && (
          <div className="space-y-0.5 pl-1">
            {tags.length === 0 ? (
              <span className="px-2 py-1 text-[10px] text-gray-400 block">
                {t('sidebar.noTags')}
              </span>
            ) : (
              tags.map((tg) => (
                <div
                  key={tg.name}
                  onClick={() => {
                    setViewMode('history');
                    void setSelectedCommitId(tg.commitId);
                  }}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setBranchContextTarget(null);
                    setItemContextTarget({ kind: 'tag', tag: tg, x: e.clientX, y: e.clientY });
                  }}
                  className="flex items-center gap-1.5 px-2 py-1 rounded-md text-[11px] text-gray-700 dark:text-gray-300 hover:bg-gray-200/50 dark:hover:bg-gray-800/50 truncate cursor-pointer"
                  title={t('sidebar.tagLocateTooltip', { name: tg.name })}
                >
                  <Tag className="w-3 h-3 shrink-0 text-amber-500" />
                  <span className="truncate">{tg.name}</span>
                </div>
              ))
            )}
          </div>
        )}
      </div>

      {/* Stashes Section */}
      <div className="px-3 py-1 space-y-0.5">
        <button
          type="button"
          onClick={() => setStashesExpanded(!stashesExpanded)}
          className="w-full flex items-center justify-between px-2 py-1 text-[10px] font-bold text-gray-400 uppercase tracking-wider hover:text-gray-600 dark:hover:text-gray-200"
        >
          <span>{t('sidebar.stashes', { count: stashes.length })}</span>
          {stashesExpanded ? (
            <ChevronDown className="w-3 h-3" />
          ) : (
            <ChevronRight className="w-3 h-3" />
          )}
        </button>

        {stashesExpanded && (
          <div className="space-y-0.5 pl-1">
            {stashes.length === 0 ? (
              <span className="px-2 py-1 text-[10px] text-gray-400 block">
                {t('sidebar.noStashes')}
              </span>
            ) : (
              stashes.map((s) => (
                <div
                  key={s.index}
                  onClick={() => setActiveModal('stash')}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setBranchContextTarget(null);
                    setItemContextTarget({ kind: 'stash', stash: s, x: e.clientX, y: e.clientY });
                  }}
                  className="flex items-center gap-1.5 px-2 py-1 rounded-md text-[11px] text-gray-700 dark:text-gray-300 hover:bg-gray-200/50 dark:hover:bg-gray-800/50 truncate cursor-pointer"
                  title={s.message}
                >
                  <Archive className="w-3 h-3 shrink-0 text-blue-500" />
                  <span className="truncate font-mono">stash@{`{${s.index}}`}</span>
                </div>
              ))
            )}
          </div>
        )}
      </div>

      <div className="px-3 py-1 space-y-0.5">
        <button
          type="button"
          onClick={() => setSubmodulesExpanded(!submodulesExpanded)}
          className="w-full flex items-center justify-between px-2 py-1 text-[10px] font-bold text-gray-400 uppercase tracking-wider hover:text-gray-600 dark:hover:text-gray-200"
        >
          <span>{t('sidebar.submodules', { count: submodules.length })}</span>
          {submodulesExpanded ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
        </button>
        {submodulesExpanded && (
          <div className="space-y-0.5 pl-1">
            {submodules.length === 0 ? (
              <span className="px-2 py-1 text-[10px] text-gray-400 block">{t('sidebar.noSubmodules')}</span>
            ) : (
              submodules.map((module) => (
                <div key={module.path} className="px-2 py-1 text-[11px]">
                  <button
                    type="button"
                    className="font-mono truncate text-left text-gray-700 dark:text-gray-200 hover:underline"
                    onClick={() => {
                      const parent = projects.find((project) => project.localPath === currentRepoPath);
                      if (parent && currentRepoPath) {
                        openSubmoduleTab(parent, module.path, module.name);
                      }
                    }}
                  >
                    {module.path}
                  </button>
                  <div className="text-[10px] text-gray-400">
                    {module.status === 'uninitialized'
                      ? t('sidebar.submoduleStatus.uninitialized')
                      : module.status === 'dirty'
                        ? t('sidebar.submoduleStatus.dirty')
                        : module.status === 'pointer_mismatch'
                          ? t('sidebar.submoduleStatus.pointer_mismatch')
                          : t('sidebar.submoduleStatus.clean')}
                  </div>
                </div>
              ))
            )}
            <button
              type="button"
              className="px-2 py-1 text-[10px] text-teal-700 dark:text-teal-300"
              onClick={() => {
                if (!currentRepoPath) return;
                void tauriApi.gitSubmoduleUpdate(currentRepoPath, true, false).then(() =>
                  tauriApi.getSubmodules(currentRepoPath).then(setSubmodules)
                );
              }}
            >
              {t('sidebar.submoduleUpdate')}
            </button>
          </div>
        )}
      </div>

      {/* Worktrees Section */}
      <div className="px-3 py-1 space-y-0.5">
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={() => setWorktreesExpanded(!worktreesExpanded)}
            className="flex-1 flex items-center justify-between px-2 py-1 text-[10px] font-bold text-gray-400 uppercase tracking-wider hover:text-gray-600 dark:hover:text-gray-200"
          >
            <span>{t('sidebar.worktrees', { count: worktrees.length })}</span>
            {worktreesExpanded ? (
              <ChevronDown className="w-3 h-3" />
            ) : (
              <ChevronRight className="w-3 h-3" />
            )}
          </button>
          <button
            type="button"
            onClick={() => setActiveModal('worktree')}
            className="px-1.5 py-0.5 text-[10px] font-medium text-teal-600 dark:text-teal-400 hover:underline shrink-0"
          >
            {t('sidebar.manageWorktrees')}
          </button>
        </div>

        {worktreesExpanded && (
          <div className="space-y-0.5 pl-1">
            {worktrees.length <= 1 && worktrees.every((w) => w.isMain) && (
              <span className="px-2 py-1 text-[10px] text-gray-400 block">
                {t('sidebar.noWorktrees')}
              </span>
            )}
            {worktrees.map((wt) => {
              const isCurrent = wt.path === currentRepoPath;
              const handleSwitchWorktree = () => {
                if (wt.isPrunable) {
                  setActiveModal('worktree');
                  return;
                }
                if (isCurrent) return;
                const ws = useWorkspaceStore.getState();
                const currentTab = ws.tabs.find((tab) => tab.id === ws.activeTabId);
                const parentProject =
                  (currentTab?.projectId
                    ? ws.projects.find((p) => p.id === currentTab.projectId)
                    : undefined) ??
                  ws.projects.find((p) =>
                    worktrees.some((item) => item.path === p.localPath)
                  );
                if (!parentProject) {
                  setActiveModal('worktree');
                  return;
                }
                if (wt.isMain) {
                  ws.openRepoTab(parentProject);
                } else {
                  ws.openWorktreeTab(parentProject, wt);
                }
              };
              return (
                <div
                  key={wt.path}
                  onClick={handleSwitchWorktree}
                  className={`group flex items-center justify-between gap-1 px-2 py-1 rounded-md text-[11px] cursor-pointer ${
                    isCurrent
                      ? 'bg-teal-100/50 dark:bg-teal-900/30 text-teal-800 dark:text-teal-200 font-medium'
                      : 'text-gray-700 dark:text-gray-300 hover:bg-gray-200/50 dark:hover:bg-gray-800/50'
                  }`}
                  title={wt.path}
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    <GitFork className="w-3 h-3 shrink-0 text-teal-600" />
                    <span className="truncate">{wt.branch || wt.name}</span>
                    {wt.dirtyFiles > 0 && (
                      <span
                        className="text-[9px] px-1 rounded bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 font-mono shrink-0"
                        title={t('sidebar.worktreeDirtyTooltip', { count: wt.dirtyFiles })}
                      >
                        {wt.dirtyFiles}
                      </span>
                    )}
                    {wt.isPrunable && (
                      <span className="text-[9px] px-1 rounded bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 shrink-0">
                        {t('sidebar.worktreePrunableBadge')}
                      </span>
                    )}
                  </div>

                  {!wt.isPrunable && (
                    <div className="hidden group-hover:flex items-center gap-0.5 shrink-0">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          void tauriApi.openInEditor(wt.path).catch((err) => toast.error(String(err)));
                        }}
                        className="p-0.5 rounded hover:bg-gray-300/60 dark:hover:bg-gray-700 text-gray-500"
                        title={t('sidebar.worktreeOpenEditorTooltip')}
                      >
                        <Code2 className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          void tauriApi.openInTerminal(wt.path).catch((err) => toast.error(String(err)));
                        }}
                        className="p-0.5 rounded hover:bg-gray-300/60 dark:hover:bg-gray-700 text-gray-500"
                        title={t('sidebar.worktreeOpenTerminalTooltip')}
                      >
                        <Terminal className="w-3 h-3" />
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      <BranchContextMenu
        target={branchContextTarget}
        onClose={() => setBranchContextTarget(null)}
      />
      <SidebarItemContextMenu
        target={itemContextTarget}
        onClose={() => setItemContextTarget(null)}
      />
    </aside>
  );
}

function TreeChildren({
  node,
  depth,
  isRemote,
  onDoubleClickBranch,
  onContextMenuBranch,
}: {
  node: BranchTreeNode;
  depth: number;
  isRemote: boolean;
  onDoubleClickBranch: (b: BranchInfo) => void;
  onContextMenuBranch: (e: React.MouseEvent, b: BranchInfo) => void;
}) {
  const entries = Array.from(node.children.values()).sort((a, b) => {
    const aIsFolder = a.children.size > 0 && !a.branch;
    const bIsFolder = b.children.size > 0 && !b.branch;
    if (aIsFolder !== bIsFolder) return aIsFolder ? -1 : 1;
    return a.name.localeCompare(b.name);
  });

  return (
    <div className="space-y-0.5">
      {entries.map((child) => (
        <TreeItem
          key={`${depth}-${child.name}`}
          item={child}
          depth={depth}
          isRemote={isRemote}
          onDoubleClickBranch={onDoubleClickBranch}
          onContextMenuBranch={onContextMenuBranch}
        />
      ))}
    </div>
  );
}

function TreeItem({
  item,
  depth,
  isRemote,
  onDoubleClickBranch,
  onContextMenuBranch,
}: {
  item: BranchTreeNode;
  depth: number;
  isRemote: boolean;
  onDoubleClickBranch: (b: BranchInfo) => void;
  onContextMenuBranch: (e: React.MouseEvent, b: BranchInfo) => void;
}) {
  const { t } = useTranslation('repo');
  const [open, setOpen] = useState(true);
  const hasChildren = item.children.size > 0;
  const padLeft = depth * 10 + 6;

  return (
    <div>
      {item.branch ? (
        <div
          onDoubleClick={() => onDoubleClickBranch(item.branch!)}
          onContextMenu={(e) => onContextMenuBranch(e, item.branch!)}
          style={{ paddingLeft: padLeft }}
          className={`flex items-center justify-between pr-2 py-1 rounded-md text-[11px] truncate cursor-pointer ${
            item.branch.isCurrent
              ? 'bg-teal-100/60 dark:bg-teal-900/40 text-teal-800 dark:text-teal-200 font-bold'
              : 'text-gray-700 dark:text-gray-300 hover:bg-gray-200/50 dark:hover:bg-gray-800/50'
          }`}
          title={
            item.branch.isCurrent
              ? t('sidebar.branchHeadTooltip', { name: item.branch.name })
              : t('sidebar.branchCheckoutTooltip', { name: item.branch.name })
          }
        >
          <div className="flex items-center gap-1.5 truncate">
            {isRemote ? (
              <FolderGit2 className="w-3 h-3 shrink-0 text-gray-400" />
            ) : (
              <GitBranch className="w-3 h-3 shrink-0 text-teal-600" />
            )}
            <span className="truncate">{item.name}</span>
          </div>
          {item.branch.isCurrent && (
            <span className="text-[9px] bg-teal-600 text-white px-1 rounded shrink-0">HEAD</span>
          )}
        </div>
      ) : null}

      {hasChildren && (
        <div>
          <button
            type="button"
            onClick={() => setOpen(!open)}
            style={{ paddingLeft: padLeft }}
            className="w-full flex items-center gap-1 pr-2 py-1 rounded-md text-[11px] text-gray-600 dark:text-gray-400 hover:bg-gray-200/40 dark:hover:bg-gray-800/40 font-medium"
          >
            {open ? (
              <ChevronDown className="w-2.5 h-2.5 shrink-0" />
            ) : (
              <ChevronRight className="w-2.5 h-2.5 shrink-0" />
            )}
            <Folder className="w-3 h-3 shrink-0 text-gray-400" />
            <span className="truncate">{item.name}</span>
          </button>
          {open && (
            <TreeChildren
              node={item}
              depth={depth + 1}
              isRemote={isRemote}
              onDoubleClickBranch={onDoubleClickBranch}
              onContextMenuBranch={onContextMenuBranch}
            />
          )}
        </div>
      )}
    </div>
  );
}
