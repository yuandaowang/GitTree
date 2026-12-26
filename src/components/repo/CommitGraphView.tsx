import { useEffect, useMemo, useRef, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { useTranslation } from 'react-i18next';
import { useShallow } from 'zustand/react/shallow';
import { useRepoStore } from '../../stores/useRepoStore';
import { DiffViewer } from './DiffViewer';
import { CommitContextMenu, type CommitContextTarget } from './CommitContextMenu';
import { CommitDetailsModal } from './dialogs/CommitDetailsModal';
import { UncommittedGraphPanel } from './UncommittedGraphPanel';
import { SplitResizer, usePersistentSplit } from './SplitResizer';
import { Tooltip } from '../common/Tooltip';
import { formatDateTime, formatShortDate } from '../../lib/format';
import { onForegroundRestore } from '../../lib/foregroundRepaint';
import {
  buildDisplayGraphNodes,
  hasIncomingEdgeFromAbove,
  isUncommittedNodeId,
  type DisplayGraphNode,
} from '../../lib/commitGraph';
import type {
  BisectStateInfo,
  BranchInfo,
  CommitFileChange,
  FileChange,
  TagInfo,
} from '../../types';
import {
  GitCommit,
  User,
  Calendar,
  Search,
  FileCode2,
  ChevronDown,
  RefreshCw,
  Info,
} from 'lucide-react';

const LANE_COLORS = [
  '#0d9488', // teal
  '#2563eb', // blue
  '#7c3aed', // violet
  '#d97706', // amber
  '#e11d48', // rose
  '#059669', // emerald
  '#4f46e5', // indigo
];

const ROW_HEIGHT = 30;
const LANE_WIDTH = 14;

export function CommitGraphView() {
  const { t } = useTranslation('repo');
  const {
    graphNodes,
    files,
    loadingFiles,
    branches,
    tags,
    bisectState,
    hasMoreGraph,
    loadMoreGraph,
    selectedCommitId,
    setSelectedCommitId,
    selectedCommitFiles,
    selectedCommitFilePath,
    selectedCommitDiff,
    selectCommitFile,
    setViewMode,
  } = useRepoStore(
    useShallow((s) => ({
      graphNodes: s.graphNodes,
      files: s.files,
      loadingFiles: s.loadingFiles,
      branches: s.branches,
      tags: s.tags,
      bisectState: s.bisectState,
      hasMoreGraph: s.hasMoreGraph,
      loadMoreGraph: s.loadMoreGraph,
      selectedCommitId: s.selectedCommitId,
      setSelectedCommitId: s.setSelectedCommitId,
      selectedCommitFiles: s.selectedCommitFiles,
      selectedCommitFilePath: s.selectedCommitFilePath,
      selectedCommitDiff: s.selectedCommitDiff,
      selectCommitFile: s.selectCommitFile,
      setViewMode: s.setViewMode,
    }))
  );

  const [searchTerm, setSearchTerm] = useState('');
  const [contextTarget, setContextTarget] = useState<CommitContextTarget | null>(null);
  const [isDetailsOpen, setIsDetailsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const [bounds, setBounds] = useState({ width: 0, height: 0 });

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => {
      if (el.clientWidth > 0 && el.clientHeight > 0) {
        setBounds({ width: el.clientWidth, height: el.clientHeight });
      }
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const maxDrawerHeight = bounds.height > 0 ? Math.max(200, bounds.height - 150) : 900;
  const maxDetailLeftWidth = bounds.width > 0 ? Math.max(260, bounds.width - 260) : 900;

  const {
    size: drawerHeight,
    setSize: setDrawerHeight,
    reset: resetDrawerHeight,
  } = usePersistentSplit({
    storageKey: 'gittree.split.graphDrawerHeight',
    defaultSize: 256,
    minSize: 140,
    maxSize: maxDrawerHeight,
  });

  const {
    size: detailLeftWidth,
    setSize: setDetailLeftWidth,
    reset: resetDetailLeftWidth,
  } = usePersistentSplit({
    storageKey: 'gittree.split.graphDetailLeftWidth',
    defaultSize: 384,
    minSize: 220,
    maxSize: maxDetailLeftWidth,
  });

  const displayNodes = useMemo(
    () =>
      buildDisplayGraphNodes({
        graphNodes,
        files,
        branches,
        summaryLabel: t('graph.uncommitted.summary'),
        authorLabel: t('graph.uncommitted.author'),
        shortIdLabel: t('graph.uncommitted.badge'),
      }),
    [graphNodes, files, branches, t]
  );

  const filteredNodes = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return displayNodes;
    return displayNodes.filter((n) => {
      if (isUncommittedNodeId(n.commit.id)) {
        return (
          n.commit.summary.toLowerCase().includes(q) ||
          'uncommitted changes'.includes(q) ||
          files.some((f) => f.path.toLowerCase().includes(q))
        );
      }
      return (
        n.commit.summary.toLowerCase().includes(q) ||
        n.commit.id.toLowerCase().includes(q) ||
        n.commit.authorName.toLowerCase().includes(q)
      );
    });
  }, [displayNodes, searchTerm, files]);

  const selectedNode = useMemo(
    () =>
      displayNodes.find((n) => n.commit.id === selectedCommitId) ||
      filteredNodes[0] ||
      null,
    [displayNodes, filteredNodes, selectedCommitId]
  );

  const isUncommittedSelected = Boolean(selectedNode && isUncommittedNodeId(selectedNode.commit.id));
  const changedFiles = selectedCommitFiles ?? [];

  const selectedPointingBranches = useMemo(
    () =>
      selectedNode && !isUncommittedSelected
        ? branches.filter((b) => b.commitId === selectedNode.commit.id)
        : [],
    [branches, selectedNode, isUncommittedSelected]
  );

  const selectedPointingTags = useMemo(
    () =>
      selectedNode && !isUncommittedSelected
        ? tags.filter((tag) => tag.commitId === selectedNode.commit.id)
        : [],
    [tags, selectedNode, isUncommittedSelected]
  );

  if (loadingFiles && displayNodes.length === 0) {
    return (
      <div className="flex-1 flex items-center justify-center text-gray-400 gap-2 p-8">
        <RefreshCw className="w-4 h-4 animate-spin text-teal-600" />
        <span className="text-xs">{t('graph.loading')}</span>
      </div>
    );
  }

  if (displayNodes.length === 0) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center text-gray-400 gap-2 p-8">
        <GitCommit className="w-8 h-8 opacity-40" />
        <p className="text-xs">{t('graph.empty')}</p>
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      className="flex-1 flex flex-col overflow-hidden bg-white dark:bg-gray-900 select-none min-w-0"
    >
      {/* Top Graph Search & Info Bar */}
      <div className="h-9 px-3 border-b border-gray-200 dark:border-gray-800 bg-gray-50/80 dark:bg-gray-900 flex items-center justify-between gap-3 shrink-0">
        <div className="relative w-72">
          <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder={t('graph.searchPlaceholder')}
            className="w-full h-6.5 pl-8 pr-2.5 text-xs bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded outline-none focus:border-teal-500"
          />
        </div>
        <div className="flex items-center gap-2 text-[11px] text-gray-500 font-mono">
          <span>
            {t('graph.commitCount', {
              count: searchTerm.trim()
                ? filteredNodes.filter((n) => !n.isUncommitted).length
                : graphNodes.length,
            })}
          </span>
          {hasMoreGraph && (
            <button
              type="button"
              onClick={() => void loadMoreGraph()}
              className="px-2 py-0.5 rounded bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300 border border-teal-200 dark:border-teal-800 hover:bg-teal-100 inline-flex items-center gap-1 font-sans font-semibold"
            >
              <ChevronDown className="w-3 h-3" />
              <span>{t('graph.loadMore')}</span>
            </button>
          )}
        </div>
      </div>

      {/* Column Headers */}
      <div className="h-7 bg-gray-50 dark:bg-gray-800/80 border-b border-gray-200 dark:border-gray-800 text-[11px] font-semibold text-gray-500 grid grid-cols-[120px_76px_1fr_130px_96px] items-center px-3 shrink-0">
        <div>{t('graph.columns.graph')}</div>
        <div>{t('graph.columns.commit')}</div>
        <div>{t('graph.columns.summary')}</div>
        <div>{t('graph.columns.author')}</div>
        <div className="text-right">{t('graph.columns.date')}</div>
      </div>

      {/* Graph Rows */}
      <CommitGraphRows
        filteredNodes={filteredNodes}
        files={files}
        branches={branches}
        tags={tags}
        bisectState={bisectState}
        selectedCommitId={selectedNode?.commit.id ?? null}
        showSvg={!searchTerm}
        onSelectCommit={(id) => void setSelectedCommitId(id)}
        onDoubleClickUncommitted={() => setViewMode('status')}
        onContextMenuCommit={(e, node, pointingBranches) => {
          e.preventDefault();
          e.stopPropagation();
          void setSelectedCommitId(node.commit.id);
          setContextTarget({
            commit: node.commit,
            pointingBranches,
            x: e.clientX,
            y: e.clientY,
          });
        }}
      />

      <CommitContextMenu target={contextTarget} onClose={() => setContextTarget(null)} />

      {/* Bottom Detail Split Drawer: Commit Meta + Changed Files | File Diff */}
      {selectedNode && (
        <>
          <SplitResizer
            orientation="horizontal"
            onDragDelta={(delta) => setDrawerHeight((h) => h - delta)}
            onReset={resetDrawerHeight}
          />
          <div
            style={{ height: `${drawerHeight}px` }}
            className="flex overflow-hidden bg-gray-50/70 dark:bg-gray-950/60 shrink-0"
          >
            <div
              style={{ width: `${detailLeftWidth}px` }}
              className="flex flex-col overflow-hidden shrink-0"
            >
              {isUncommittedSelected ? (
                <UncommittedGraphPanel />
              ) : (
                <>
                  <div className="p-3 border-b border-gray-200 dark:border-gray-800 space-y-1.5 overflow-y-auto max-h-[45%]">
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="font-bold text-xs text-gray-900 dark:text-gray-100 leading-snug">
                        {selectedNode.commit.summary}
                      </h3>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-gray-200 dark:bg-gray-800 text-teal-600 dark:text-teal-400 font-bold">
                          {selectedNode.commit.shortId}
                        </span>
                        <Tooltip content={t('graph.detailsTooltip')}>
                          <button
                            type="button"
                            onClick={() => setIsDetailsOpen(true)}
                            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-300 hover:border-teal-500 hover:text-teal-600 dark:hover:text-teal-400 transition-colors"
                          >
                            <Info className="w-3 h-3" />
                            <span>{t('graph.detailsButton')}</span>
                          </button>
                        </Tooltip>
                      </div>
                    </div>

                    {selectedNode.commit.message &&
                      selectedNode.commit.message.trim() !== selectedNode.commit.summary.trim() && (
                        <p className="text-[11px] text-gray-600 dark:text-gray-400 whitespace-pre-wrap">
                          {selectedNode.commit.message}
                        </p>
                      )}

                    <div className="flex flex-wrap items-center gap-3 text-[11px] text-gray-500 pt-0.5">
                      <span className="flex items-center gap-1">
                        <User className="w-3 h-3 text-gray-400" />
                        <span>{selectedNode.commit.authorName}</span>
                      </span>
                      <span className="flex items-center gap-1">
                        <Calendar className="w-3 h-3 text-gray-400" />
                        <span>{formatDateTime(selectedNode.commit.timestamp)}</span>
                      </span>
                    </div>
                  </div>

                  <div className="px-3 py-1.5 bg-gray-100/70 dark:bg-gray-900 text-[10px] font-bold text-gray-500 uppercase tracking-wider border-b border-gray-200 dark:border-gray-800">
                    {t('graph.changedFiles', { count: changedFiles.length })}
                  </div>

                  <CommitFilesList
                    files={changedFiles}
                    selectedPath={selectedCommitFilePath}
                    onSelect={(path) => void selectCommitFile(path)}
                  />
                </>
              )}
            </div>

            <SplitResizer
              orientation="vertical"
              onDragDelta={(delta) => setDetailLeftWidth((w) => w + delta)}
              onReset={resetDetailLeftWidth}
            />

            {isUncommittedSelected ? (
              <DiffViewer />
            ) : (
              <DiffViewer
                diffOverride={selectedCommitDiff}
                filePathOverride={selectedCommitFilePath}
                badgeOverride={t('graph.commitBadge', { sha: selectedNode.commit.shortId })}
                revisionOverride={selectedNode.commit.id}
                loadingOverride={false}
                onLoadFull={() => {
                  if (selectedCommitFilePath) {
                    void selectCommitFile(selectedCommitFilePath, true);
                  }
                }}
              />
            )}
          </div>
        </>
      )}

      <CommitDetailsModal
        isOpen={isDetailsOpen && !isUncommittedSelected}
        onClose={() => setIsDetailsOpen(false)}
        commit={isUncommittedSelected ? null : (selectedNode?.commit ?? null)}
        pointingBranches={selectedPointingBranches}
        pointingTags={selectedPointingTags}
        changedFiles={changedFiles}
        onSelectParentCommit={(parentId) => {
          const existsInGraph = graphNodes.some((n) => n.commit.id === parentId);
          if (!existsInGraph && hasMoreGraph) {
            void loadMoreGraph().then(() => setSelectedCommitId(parentId));
          } else {
            void setSelectedCommitId(parentId);
          }
        }}
      />
    </div>
  );
}

function CommitFilesList({
  files,
  selectedPath,
  onSelect,
}: {
  files: CommitFileChange[];
  selectedPath: string | null;
  onSelect: (path: string) => void;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const useVirtual = files.length > 30;

  const virtualizer = useVirtualizer({
    count: files.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => 26,
    initialRect: { width: 340, height: 180 },
    overscan: 10,
    enabled: useVirtual,
  });

  const renderItem = (f: CommitFileChange, style?: React.CSSProperties) => (
    <button
      key={f.path}
      type="button"
      style={style}
      onClick={() => onSelect(f.path)}
      className={`w-full flex items-center gap-2 px-2 py-1 rounded text-left text-[11px] transition-colors ${
        selectedPath === f.path
          ? 'bg-teal-50 dark:bg-teal-950/60 text-teal-800 dark:text-teal-200 font-semibold'
          : 'text-gray-700 dark:text-gray-300 hover:bg-gray-200/50 dark:hover:bg-gray-800'
      }`}
    >
      <FileCode2 className="w-3 h-3 shrink-0 text-teal-600" />
      <span className="truncate flex-1">{f.path}</span>
      <span className="text-[9px] uppercase font-mono text-gray-400 shrink-0">{f.status}</span>
    </button>
  );

  if (!useVirtual) {
    return (
      <div ref={scrollRef} className="flex-1 overflow-y-auto p-1.5 space-y-0.5">
        {files.map((f) => renderItem(f))}
      </div>
    );
  }

  return (
    <div ref={scrollRef} className="flex-1 overflow-y-auto p-1.5">
      <div
        style={{
          height: `${virtualizer.getTotalSize()}px`,
          width: '100%',
          position: 'relative',
        }}
      >
        {virtualizer.getVirtualItems().map((vRow) => {
          const f = files[vRow.index];
          if (!f) return null;
          return renderItem(f, {
            position: 'absolute',
            top: 0,
            left: 0,
            width: '100%',
            height: `${vRow.size}px`,
            transform: `translateY(${vRow.start}px)`,
          });
        })}
      </div>
    </div>
  );
}

function CommitGraphRows({
  filteredNodes,
  files,
  branches,
  tags,
  bisectState,
  selectedCommitId,
  showSvg,
  onSelectCommit,
  onDoubleClickUncommitted,
  onContextMenuCommit,
}: {
  filteredNodes: DisplayGraphNode[];
  files: FileChange[];
  branches: BranchInfo[];
  tags: TagInfo[];
  bisectState: BisectStateInfo | null;
  selectedCommitId: string | null;
  showSvg: boolean;
  onSelectCommit: (id: string) => void;
  onDoubleClickUncommitted: () => void;
  onContextMenuCommit: (
    e: React.MouseEvent,
    node: DisplayGraphNode,
    pointingBranches: BranchInfo[]
  ) => void;
}) {
  const { t } = useTranslation('repo');
  const scrollRef = useRef<HTMLDivElement>(null);
  const useVirtual = filteredNodes.length > 30;
  const stagedCount = useMemo(() => files.filter((f) => f.isStaged).length, [files]);
  const unstagedCount = files.length - stagedCount;

  const branchesByCommit = useMemo(() => {
    const map = new Map<string, BranchInfo[]>();
    for (const b of branches) {
      const list = map.get(b.commitId);
      if (list) list.push(b);
      else map.set(b.commitId, [b]);
    }
    return map;
  }, [branches]);

  const tagsByCommit = useMemo(() => {
    const map = new Map<string, TagInfo[]>();
    for (const tag of tags) {
      const list = map.get(tag.commitId);
      if (list) list.push(tag);
      else map.set(tag.commitId, [tag]);
    }
    return map;
  }, [tags]);

  const rowVirtualizer = useVirtualizer({
    count: filteredNodes.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW_HEIGHT,
    initialRect: { width: 900, height: 480 },
    overscan: 12,
    enabled: useVirtual,
  });

  useEffect(() => {
    return onForegroundRestore(() => {
      const el = scrollRef.current;
      if (useVirtual && el && el.clientWidth > 0 && el.clientHeight > 0) {
        rowVirtualizer.measure();
      }
    });
  }, [useVirtual, rowVirtualizer]);

  if (filteredNodes.length === 0) {
    return (
      <div className="flex-1 flex items-center justify-center text-xs text-gray-400 border-b border-gray-200 dark:border-gray-800">
        {t('graph.noFilterMatch')}
      </div>
    );
  }

  const renderRow = (node: DisplayGraphNode, rowIndex: number, style?: React.CSSProperties) => {
    const { commit, lane, edges, passThroughLanes } = node;
    const isUncommitted = Boolean(node.isUncommitted);
    const isSelected = selectedCommitId === commit.id;
    const pointingBranches = isUncommitted ? [] : (branchesByCommit.get(commit.id) ?? []);
    const pointingTags = isUncommitted ? [] : (tagsByCommit.get(commit.id) ?? []);

    const isBisectActive = !isUncommitted && Boolean(bisectState?.active);
    const isBisectCulprit = isBisectActive && bisectState?.culpritCommit?.id === commit.id;
    const isBisectHead = isBisectActive && bisectState?.currentCommitId === commit.id;
    const isBisectBad = isBisectActive && bisectState?.badCommitId === commit.id;
    const isBisectGood = isBisectActive && bisectState?.goodCommitIds.includes(commit.id);
    const isBisectSkip = isBisectActive && bisectState?.skippedCommitIds.includes(commit.id);

    const color = LANE_COLORS[lane % LANE_COLORS.length];
    const uncommittedColor = '#94a3b8';
    const nodeX = lane * LANE_WIDTH + 10;
    const nodeY = ROW_HEIGHT / 2;
    const prevNode = rowIndex > 0 ? filteredNodes[rowIndex - 1] : undefined;
    const hasIncoming = hasIncomingEdgeFromAbove(prevNode, node);

    return (
      <div
        key={commit.id}
        onClick={() => onSelectCommit(commit.id)}
        onDoubleClick={isUncommitted ? onDoubleClickUncommitted : undefined}
        onContextMenu={(e) => onContextMenuCommit(e, node, pointingBranches)}
        style={{ height: `${ROW_HEIGHT}px`, ...style }}
        className={`grid grid-cols-[120px_76px_1fr_130px_96px] items-center px-3 text-xs cursor-pointer border-b border-gray-100/70 dark:border-gray-800/40 transition-colors ${
          isUncommitted
            ? isSelected
              ? 'bg-amber-50/90 dark:bg-amber-950/50 text-gray-900 dark:text-gray-100 font-semibold'
              : 'bg-gray-50/80 dark:bg-gray-800/30 hover:bg-amber-50/50 dark:hover:bg-amber-950/30 text-gray-900 dark:text-gray-100 font-semibold'
            : isBisectCulprit
            ? 'bg-emerald-50/90 dark:bg-emerald-950/50 text-emerald-950 dark:text-emerald-100 font-semibold'
            : isBisectHead
            ? 'bg-amber-50/90 dark:bg-amber-950/40 text-amber-950 dark:text-amber-100 font-medium'
            : isSelected
            ? 'bg-teal-50 dark:bg-teal-950/60 text-teal-950 dark:text-teal-100 font-medium'
            : 'hover:bg-gray-50 dark:hover:bg-gray-800/50 text-gray-700 dark:text-gray-300'
        }`}
      >
        <div className="relative h-full overflow-hidden">
          {showSvg && (
            <svg className="w-full h-full overflow-visible block">
              {passThroughLanes.map((pLane) => {
                const px = pLane * LANE_WIDTH + 10;
                return (
                  <line
                    key={`pt-${pLane}`}
                    x1={px}
                    y1={0}
                    x2={px}
                    y2={ROW_HEIGHT}
                    stroke={LANE_COLORS[pLane % LANE_COLORS.length]}
                    strokeWidth="1.75"
                  />
                );
              })}

              {node.uncommittedPassThroughLane !== undefined && (
                <line
                  x1={node.uncommittedPassThroughLane * LANE_WIDTH + 10}
                  y1={0}
                  x2={node.uncommittedPassThroughLane * LANE_WIDTH + 10}
                  y2={ROW_HEIGHT}
                  stroke={uncommittedColor}
                  strokeWidth="1.75"
                />
              )}

              {node.uncommittedIncomingFromLane !== undefined && (
                <path
                  d={`M ${node.uncommittedIncomingFromLane * LANE_WIDTH + 10} 0 C ${
                    node.uncommittedIncomingFromLane * LANE_WIDTH + 10
                  } ${nodeY * 0.6}, ${nodeX} ${nodeY * 0.4}, ${nodeX} ${nodeY}`}
                  fill="none"
                  stroke={uncommittedColor}
                  strokeWidth="1.75"
                  strokeLinecap="round"
                />
              )}

              {hasIncoming && (
                <line
                  x1={nodeX}
                  y1={0}
                  x2={nodeX}
                  y2={nodeY}
                  stroke={color}
                  strokeWidth="1.75"
                />
              )}

              {edges.map((e, idx) => {
                const targetX = e.toLane * LANE_WIDTH + 10;
                const targetY = ROW_HEIGHT;
                const edgeColor = isUncommitted
                  ? uncommittedColor
                  : e.toLane === lane
                  ? color
                  : LANE_COLORS[e.toLane % LANE_COLORS.length];
                return (
                  <path
                    key={idx}
                    d={`M ${nodeX} ${nodeY} C ${nodeX} ${nodeY + 10}, ${targetX} ${
                      targetY - 10
                    }, ${targetX} ${targetY}`}
                    fill="none"
                    stroke={edgeColor}
                    strokeWidth="1.75"
                    strokeLinecap="round"
                  />
                );
              })}

              {isUncommitted ? (
                <circle
                  cx={nodeX}
                  cy={nodeY}
                  r="4.25"
                  fill="white"
                  stroke="#64748b"
                  strokeWidth="2"
                  className="dark:fill-gray-900 dark:stroke-gray-400"
                />
              ) : (
                <circle
                  cx={nodeX}
                  cy={nodeY}
                  r="4"
                  fill={color}
                  stroke="white"
                  strokeWidth="1.5"
                  className="dark:stroke-gray-900"
                />
              )}
            </svg>
          )}
        </div>

        <div className="truncate">
          {isUncommitted ? (
            <span className="inline-block font-mono text-[10px] px-1.5 py-0.2 rounded bg-amber-100/90 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 font-bold">
              {commit.shortId}
            </span>
          ) : (
            <span className="font-mono text-[11px] text-teal-600 dark:text-teal-400 font-bold">
              {commit.shortId}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 truncate pr-2">
          {pointingBranches.map((b) => (
            <span
              key={b.name}
              className={`px-1.5 py-0.2 rounded text-[10px] font-bold font-mono border shrink-0 ${
                b.isCurrent
                  ? 'bg-teal-600 text-white border-teal-600'
                  : 'bg-teal-50 dark:bg-teal-950 text-teal-700 dark:text-teal-300 border-teal-300 dark:border-teal-700'
              }`}
            >
              {b.name}
            </span>
          ))}

          {pointingTags.map((t) => (
            <span
              key={t.name}
              className="px-1.5 py-0.2 rounded text-[10px] font-bold font-mono bg-amber-50 dark:bg-amber-950 text-amber-700 dark:text-amber-300 border border-amber-300 dark:border-amber-700 shrink-0"
            >
              🏷 {t.name}
            </span>
          ))}

          {isBisectCulprit && (
            <span className="px-1.5 py-0.2 rounded text-[10px] font-bold font-mono bg-emerald-600 text-white shrink-0">
              {t('dialogs.bisect.graphCulprit')}
            </span>
          )}
          {isBisectHead && !isBisectCulprit && (
            <span className="px-1.5 py-0.2 rounded text-[10px] font-bold font-mono bg-amber-500 text-white shrink-0">
              {t('dialogs.bisect.graphHead')}
            </span>
          )}
          {isBisectBad && !isBisectCulprit && (
            <span className="px-1.5 py-0.2 rounded text-[10px] font-bold font-mono bg-rose-600 text-white shrink-0">
              {t('dialogs.bisect.graphBad')}
            </span>
          )}
          {isBisectGood && (
            <span className="px-1.5 py-0.2 rounded text-[10px] font-bold font-mono bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-700 shrink-0">
              {t('dialogs.bisect.graphGood')}
            </span>
          )}
          {isBisectSkip && (
            <span className="px-1.5 py-0.2 rounded text-[10px] font-bold font-mono bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-700 shrink-0">
              {t('dialogs.bisect.graphSkip')}
            </span>
          )}

          <span className={`truncate text-xs ${isUncommitted ? 'font-bold' : ''}`}>
            {commit.summary}
          </span>
          {isUncommitted && (
            <span className="text-[10px] font-normal text-gray-500 dark:text-gray-400 shrink-0">
              ({t('graph.uncommitted.statsSummary', { count: files.length })}
              {stagedCount > 0 ? ` · ${t('graph.uncommitted.stagedBadge', { count: stagedCount })}` : ''}
              {unstagedCount > 0 ? ` · ${t('graph.uncommitted.unstagedBadge', { count: unstagedCount })}` : ''})
            </span>
          )}
        </div>

        <div className="text-gray-500 dark:text-gray-400 truncate text-[11px] pr-2 font-normal">
          {commit.authorName}
        </div>

        <div className="text-right text-gray-400 font-mono text-[10px] whitespace-nowrap font-normal">
          {isUncommitted ? t('graph.uncommitted.now') : formatShortDate(commit.timestamp)}
        </div>
      </div>
    );
  };

  if (!useVirtual) {
    return (
      <div
        ref={scrollRef}
        data-repaint-surface="true"
        className="flex-1 overflow-auto border-b border-gray-200 dark:border-gray-800"
      >
        {filteredNodes.map((node, idx) => renderRow(node, idx))}
      </div>
    );
  }

  return (
    <div
      ref={scrollRef}
      data-repaint-surface="true"
      className="flex-1 overflow-auto border-b border-gray-200 dark:border-gray-800"
    >
      <div
        style={{
          height: `${rowVirtualizer.getTotalSize()}px`,
          width: '100%',
          position: 'relative',
        }}
      >
        {rowVirtualizer.getVirtualItems().map((vRow) => {
          const node = filteredNodes[vRow.index];
          if (!node) return null;
          return renderRow(node, vRow.index, {
            position: 'absolute',
            top: 0,
            left: 0,
            width: '100%',
            transform: `translateY(${vRow.start}px)`,
          });
        })}
      </div>
    </div>
  );
}
