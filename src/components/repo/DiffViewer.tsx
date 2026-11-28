import { useState } from 'react';
import { useRepoStore } from '../../stores/useRepoStore';
import { FileDiff, Split, AlignLeft, RefreshCw } from 'lucide-react';

export function DiffViewer() {
  const { activeDiff, selectedFilePath, selectedFileStaged, loadingDiff } = useRepoStore();
  const [diffMode, setDiffMode] = useState<'unified' | 'split'>('unified');

  if (loadingDiff) {
    return (
      <div className="flex-1 flex items-center justify-center text-gray-400 gap-2">
        <RefreshCw className="w-4 h-4 animate-spin text-teal-600" />
        <span className="text-xs">Computing diff...</span>
      </div>
    );
  }

  if (!selectedFilePath || !activeDiff) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center text-gray-400 gap-2 p-8">
        <FileDiff className="w-8 h-8 opacity-40" />
        <p className="text-xs">Select a modified file from the list to preview diff</p>
      </div>
    );
  }

  const { addedLines, deletedLines, hunks, isBinary } = activeDiff;

  return (
    <div className="flex-1 flex flex-col bg-white dark:bg-gray-900 overflow-hidden font-mono text-xs">
      {/* Top Diff Header */}
      <div className="h-9 px-4 border-b border-gray-200 dark:border-gray-800 bg-gray-50 dark:bg-gray-800/60 flex items-center justify-between text-xs font-sans">
        <div className="flex items-center gap-2 truncate">
          <span className="font-bold text-gray-800 dark:text-gray-200 font-mono text-[11px] truncate">
            {selectedFilePath}
          </span>
          <span
            className={`text-[10px] px-1.5 py-0.2 rounded font-semibold ${
              selectedFileStaged
                ? 'bg-teal-100 text-teal-800 dark:bg-teal-950 dark:text-teal-300'
                : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
            }`}
          >
            {selectedFileStaged ? 'Staged' : 'Working Tree'}
          </span>
          <div className="flex items-center gap-1 text-[11px] font-mono">
            <span className="text-emerald-600 dark:text-emerald-400">+{addedLines}</span>
            <span className="text-rose-600 dark:text-rose-400">-{deletedLines}</span>
          </div>
        </div>

        {/* View mode toggle */}
        <div className="flex items-center gap-1 bg-gray-200 dark:bg-gray-700 p-0.5 rounded text-xs font-sans">
          <button
            type="button"
            onClick={() => setDiffMode('unified')}
            className={`p-1 rounded ${diffMode === 'unified' ? 'bg-white dark:bg-gray-900 shadow-xs' : 'text-gray-500'}`}
            title="Unified view"
          >
            <AlignLeft className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setDiffMode('split')}
            className={`p-1 rounded ${diffMode === 'split' ? 'bg-white dark:bg-gray-900 shadow-xs' : 'text-gray-500'}`}
            title="Split view"
          >
            <Split className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Diff Content Body */}
      <div className="flex-1 overflow-auto p-2">
        {isBinary ? (
          <div className="py-12 text-center text-xs text-gray-400">
            Binary file changes cannot be displayed as text.
          </div>
        ) : hunks.length === 0 ? (
          <div className="py-12 text-center text-xs text-gray-400">No content changes.</div>
        ) : (
          <div className="space-y-4">
            {hunks.map((hunk, hIdx) => (
              <div
                key={hIdx}
                className="border border-gray-200 dark:border-gray-800 rounded-lg overflow-hidden"
              >
                {/* Hunk Header */}
                <div className="bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 px-3 py-1 text-[11px] font-mono border-b border-gray-200 dark:border-gray-800">
                  {hunk.header.trim()}
                </div>

                {/* Lines */}
                <div className="divide-y divide-gray-100 dark:divide-gray-800/40 text-[11px]">
                  {hunk.lines.map((line, lIdx) => {
                    const isAdded = line.origin === '+';
                    const isDeleted = line.origin === '-';

                    const bg = isAdded
                      ? 'bg-emerald-50/80 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-200'
                      : isDeleted
                      ? 'bg-rose-50/80 dark:bg-rose-950/40 text-rose-900 dark:text-rose-200'
                      : 'text-gray-800 dark:text-gray-300';

                    return (
                      <div key={lIdx} className={`flex items-start ${bg} hover:brightness-95`}>
                        {/* Old line number */}
                        <span className="w-10 text-right pr-2 text-gray-400 select-none shrink-0 font-mono text-[10px]">
                          {line.oldLineno ?? ''}
                        </span>
                        {/* New line number */}
                        <span className="w-10 text-right pr-2 text-gray-400 select-none shrink-0 font-mono text-[10px] border-r border-gray-200 dark:border-gray-800">
                          {line.newLineno ?? ''}
                        </span>
                        {/* Origin marker */}
                        <span className="w-4 text-center select-none shrink-0 font-bold">
                          {line.origin}
                        </span>
                        {/* Code line */}
                        <pre className="flex-1 overflow-x-auto whitespace-pre font-mono pr-2">
                          {line.content}
                        </pre>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
