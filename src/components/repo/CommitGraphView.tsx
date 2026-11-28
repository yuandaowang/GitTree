import { useState } from 'react';
import { useRepoStore } from '../../stores/useRepoStore';
import { GitCommit, User, Calendar } from 'lucide-react';

const LANE_COLORS = [
  '#0d9488', // teal
  '#2563eb', // blue
  '#7c3aed', // violet
  '#d97706', // amber
  '#e11d48', // rose
  '#059669', // emerald
  '#4f46e5', // indigo
];

export function CommitGraphView() {
  const { graphNodes, branches, tags } = useRepoStore();
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);

  const selectedNode = graphNodes.find((n) => n.commit.id === selectedNodeId) || graphNodes[0] || null;

  if (graphNodes.length === 0) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center text-gray-400 gap-2 p-8">
        <GitCommit className="w-8 h-8 opacity-40" />
        <p className="text-xs">No commits in repository history</p>
      </div>
    );
  }

  const ROW_HEIGHT = 28;
  const LANE_WIDTH = 14;

  return (
    <div className="flex-1 flex flex-col overflow-hidden bg-white dark:bg-gray-900 select-none">
      {/* Top Half: Virtualized / Scrollable Graph Table */}
      <div className="flex-1 overflow-auto border-b border-gray-200 dark:border-gray-800">
        <table className="w-full text-xs font-sans border-collapse">
          <thead>
            <tr className="h-7 bg-gray-50 dark:bg-gray-800/80 border-b border-gray-200 dark:border-gray-800 text-[11px] font-semibold text-gray-500 sticky top-0 z-10">
              <th className="w-32 px-3 text-left">Graph</th>
              <th className="w-20 px-2 text-left">Commit</th>
              <th className="px-3 text-left">Summary</th>
              <th className="w-32 px-3 text-left">Author</th>
              <th className="w-28 px-3 text-right">Date</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100 dark:divide-gray-800/50">
            {graphNodes.map((node) => {
              const { commit, lane, edges } = node;
              const isSelected = selectedNode?.commit.id === commit.id;

              // Check if any branch or tag points to this commit
              const pointingBranches = branches.filter((b) => b.commitId === commit.id);
              const pointingTags = tags.filter((t) => t.commitId === commit.id);

              const color = LANE_COLORS[lane % LANE_COLORS.length];
              const nodeX = lane * LANE_WIDTH + 10;
              const nodeY = ROW_HEIGHT / 2;

              return (
                <tr
                  key={commit.id}
                  onClick={() => setSelectedNodeId(commit.id)}
                  className={`h-7 cursor-pointer transition-colors ${
                    isSelected
                      ? 'bg-teal-50 dark:bg-teal-950/60 text-teal-950 dark:text-teal-100 font-medium'
                      : 'hover:bg-gray-50 dark:hover:bg-gray-800/50 text-gray-700 dark:text-gray-300'
                  }`}
                >
                  {/* Graph Canvas SVG Column */}
                  <td className="px-2 py-0 relative overflow-hidden align-middle">
                    <svg
                      className="w-full h-7 overflow-visible block"
                      style={{ height: ROW_HEIGHT }}
                    >
                      {/* Connection edges to parents */}
                      {edges.map((e, idx) => {
                        const targetX = e.toLane * LANE_WIDTH + 10;
                        const targetY = ROW_HEIGHT + ROW_HEIGHT / 2;
                        return (
                          <path
                            key={idx}
                            d={`M ${nodeX} ${nodeY} C ${nodeX} ${nodeY + 12}, ${targetX} ${targetY - 12}, ${targetX} ${targetY}`}
                            fill="none"
                            stroke={color}
                            strokeWidth="1.75"
                            strokeLinecap="round"
                          />
                        );
                      })}

                      {/* Commit Node Circle */}
                      <circle
                        cx={nodeX}
                        cy={nodeY}
                        r="4"
                        fill={color}
                        stroke="white"
                        strokeWidth="1.5"
                        className="dark:stroke-gray-900"
                      />
                    </svg>
                  </td>

                  {/* Short SHA */}
                  <td className="px-2 font-mono text-[11px] text-teal-600 dark:text-teal-400 font-bold">
                    {commit.shortId}
                  </td>

                  {/* Summary & Branch/Tag Badges */}
                  <td className="px-3 truncate">
                    <div className="flex items-center gap-1.5 truncate">
                      {pointingBranches.map((b) => (
                        <span
                          key={b.name}
                          className={`px-1.5 py-0.2 rounded text-[10px] font-bold font-mono border ${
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
                          className="px-1.5 py-0.2 rounded text-[10px] font-bold font-mono bg-amber-50 dark:bg-amber-950 text-amber-700 dark:text-amber-300 border border-amber-300 dark:border-amber-700"
                        >
                          🏷 {t.name}
                        </span>
                      ))}

                      <span className="truncate text-xs">{commit.summary}</span>
                    </div>
                  </td>

                  {/* Author */}
                  <td className="px-3 text-gray-500 dark:text-gray-400 truncate text-[11px]">
                    {commit.authorName}
                  </td>

                  {/* Date */}
                  <td className="px-3 text-right text-gray-400 font-mono text-[10px] whitespace-nowrap">
                    {new Date(commit.timestamp * 1000).toLocaleDateString()}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Bottom Detail Drawer: Selected Commit Info */}
      {selectedNode && (
        <div className="h-44 border-t border-gray-200 dark:border-gray-800 p-4 bg-gray-50/70 dark:bg-gray-950/60 flex flex-col justify-between overflow-y-auto">
          <div className="space-y-2">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h3 className="font-bold text-sm text-gray-900 dark:text-gray-100 flex items-center gap-2">
                  <span>{selectedNode.commit.summary}</span>
                </h3>
                {selectedNode.commit.message && selectedNode.commit.message !== selectedNode.commit.summary && (
                  <p className="text-xs text-gray-600 dark:text-gray-400 whitespace-pre-wrap mt-1">
                    {selectedNode.commit.message}
                  </p>
                )}
              </div>
              <span className="font-mono text-xs px-2 py-0.5 rounded bg-gray-200 dark:bg-gray-800 text-teal-600 dark:text-teal-400 font-bold shrink-0">
                {selectedNode.commit.id}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-4 text-xs text-gray-500 font-mono pt-1">
              <span className="flex items-center gap-1 font-sans">
                <User className="w-3.5 h-3.5 text-gray-400" />
                <span>{selectedNode.commit.authorName}</span>
                <span className="text-gray-400">({selectedNode.commit.authorEmail})</span>
              </span>

              <span className="flex items-center gap-1 font-sans">
                <Calendar className="w-3.5 h-3.5 text-gray-400" />
                <span>{new Date(selectedNode.commit.timestamp * 1000).toLocaleString()}</span>
              </span>

              {selectedNode.commit.parentIds.length > 0 && (
                <div className="flex items-center gap-1 text-[11px]">
                  <span>Parents:</span>
                  {selectedNode.commit.parentIds.map((p) => (
                    <span key={p} className="text-teal-600">
                      {p.slice(0, 7)}
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
