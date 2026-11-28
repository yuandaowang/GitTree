import React, { useState } from 'react';
import { useWorkspaceStore } from '../../stores/useWorkspaceStore';
import { tauriApi } from '../../lib/tauri';
import toast from 'react-hot-toast';
import {
  FolderPlus,
  Search,
  Download,
  Share2,
  X,
  CheckCircle2,
  FolderSearch,
  Globe,
  FolderOpen,
} from 'lucide-react';
import type { Project } from '../../types';

interface AddProjectModalProps {
  isOpen: boolean;
  onClose: () => void;
}

type TabMode = 'scan' | 'local' | 'clone' | 'bitgit';

export function AddProjectModal({ isOpen, onClose }: AddProjectModalProps) {
  const { loadProjects, refreshAllProjects } = useWorkspaceStore();
  const [mode, setMode] = useState<TabMode>('scan');

  // Single Local
  const [localPath, setLocalPath] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Scan Directory
  const [scanDir, setScanDir] = useState('/Users/wang/Desktop/Coding');
  const [maxDepth] = useState(3);
  const [isScanning, setIsScanning] = useState(false);
  const [scanResults, setScanResults] = useState<Project[]>([]);
  const [selectedScanIds, setSelectedScanIds] = useState<Set<string>>(new Set());

  // Clone Remote
  const [cloneUrl, setCloneUrl] = useState('');
  const [cloneTargetDir, setCloneTargetDir] = useState('/Users/wang/Desktop/Coding');
  const [isCloning, setIsCloning] = useState(false);

  // BitGit Import
  const [isImporting, setIsImporting] = useState(false);

  if (!isOpen) return null;

  const handleBrowse = async (setter: (path: string) => void) => {
    try {
      const picked = await tauriApi.pickDirectory();
      if (picked) setter(picked);
    } catch (err: unknown) {
      toast.error(`Folder picker failed: ${String(err)}`);
    }
  };

  const handleAddSingleLocal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!localPath.trim()) return;
    setIsSubmitting(true);
    try {
      const scanned = await tauriApi.scanDirectory(localPath.trim(), 1);
      if (scanned.length === 0) {
        toast.error('The selected path does not appear to be a valid Git repository.');
        setIsSubmitting(false);
        return;
      }
      const p = scanned[0];
      await tauriApi.upsertProject(p);
      await loadProjects();
      void refreshAllProjects(true);
      toast.success(`Repository "${p.name}" added`);
      onClose();
    } catch (err: unknown) {
      toast.error(`Error adding project: ${String(err)}`);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleRunScan = async () => {
    if (!scanDir.trim()) return;
    setIsScanning(true);
    try {
      const results = await tauriApi.scanDirectory(scanDir.trim(), maxDepth);
      setScanResults(results);
      setSelectedScanIds(new Set(results.map((r) => r.id)));
      if (results.length === 0) {
        toast('No Git repositories found in this path');
      } else {
        toast.success(`Found ${results.length} repositories`);
      }
    } catch (err: unknown) {
      toast.error(`Scan failed: ${String(err)}`);
    } finally {
      setIsScanning(false);
    }
  };

  const handleSaveScanned = async () => {
    const toSave = scanResults.filter((r) => selectedScanIds.has(r.id));
    if (toSave.length === 0) return;
    setIsSubmitting(true);
    try {
      for (const p of toSave) {
        await tauriApi.upsertProject(p);
      }
      await loadProjects();
      void refreshAllProjects(true);
      toast.success(`Added ${toSave.length} repositories`);
      onClose();
    } catch (err: unknown) {
      toast.error(`Save failed: ${String(err)}`);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleClone = async (e: React.FormEvent) => {
    e.preventDefault();
    const url = cloneUrl.trim();
    const baseDir = cloneTargetDir.trim();
    if (!url || !baseDir) return;

    const repoName = url
      .split('/')
      .pop()
      ?.replace(/\.git$/, '') || 'cloned-repo';
    const fullTarget = baseDir.endsWith(`/${repoName}`) ? baseDir : `${baseDir}/${repoName}`;

    setIsCloning(true);
    try {
      const project = await tauriApi.gitClone(url, fullTarget);
      await loadProjects();
      toast.success(`Cloned "${project.name}" successfully`);
      onClose();
    } catch (err: unknown) {
      toast.error(`Clone failed: ${String(err)}`);
    } finally {
      setIsCloning(false);
    }
  };

  const handleImportBitgit = async () => {
    setIsImporting(true);
    try {
      const imported = await tauriApi.importBitgitProjects();
      await loadProjects();
      toast.success(`Successfully imported ${imported.length} projects and labels from BitGit!`);
      onClose();
    } catch (err: unknown) {
      toast.error(`BitGit import failed: ${String(err)}`);
    } finally {
      setIsImporting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-2xl shadow-2xl w-full max-w-xl overflow-hidden flex flex-col">
        {/* Modal Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100 dark:border-gray-800">
          <h2 className="text-base font-bold text-gray-900 dark:text-gray-100 flex items-center gap-2">
            <FolderPlus className="w-5 h-5 text-teal-600" />
            <span>Add Repositories to GitTree</span>
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-md text-gray-400 hover:text-gray-600 dark:hover:text-gray-200"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Mode Tabs */}
        <div className="flex border-b border-gray-100 dark:border-gray-800 px-5 pt-2 bg-gray-50/50 dark:bg-gray-950/40 gap-4 text-xs font-semibold">
          <button
            type="button"
            onClick={() => setMode('scan')}
            className={`pb-2.5 flex items-center gap-1.5 border-b-2 transition-colors ${
              mode === 'scan'
                ? 'border-teal-600 text-teal-600 dark:text-teal-400'
                : 'border-transparent text-gray-500 hover:text-gray-800 dark:hover:text-gray-200'
            }`}
          >
            <FolderSearch className="w-4 h-4" />
            <span>Scan Directory</span>
          </button>

          <button
            type="button"
            onClick={() => setMode('local')}
            className={`pb-2.5 flex items-center gap-1.5 border-b-2 transition-colors ${
              mode === 'local'
                ? 'border-teal-600 text-teal-600 dark:text-teal-400'
                : 'border-transparent text-gray-500 hover:text-gray-800 dark:hover:text-gray-200'
            }`}
          >
            <FolderPlus className="w-4 h-4" />
            <span>Local Repo</span>
          </button>

          <button
            type="button"
            onClick={() => setMode('clone')}
            className={`pb-2.5 flex items-center gap-1.5 border-b-2 transition-colors ${
              mode === 'clone'
                ? 'border-teal-600 text-teal-600 dark:text-teal-400'
                : 'border-transparent text-gray-500 hover:text-gray-800 dark:hover:text-gray-200'
            }`}
          >
            <Globe className="w-4 h-4" />
            <span>Clone Remote</span>
          </button>

          <button
            type="button"
            onClick={() => setMode('bitgit')}
            className={`pb-2.5 flex items-center gap-1.5 border-b-2 transition-colors ${
              mode === 'bitgit'
                ? 'border-teal-600 text-teal-600 dark:text-teal-400'
                : 'border-transparent text-gray-500 hover:text-gray-800 dark:hover:text-gray-200'
            }`}
          >
            <Share2 className="w-4 h-4" />
            <span>Import BitGit</span>
          </button>
        </div>

        {/* Tab Content */}
        <div className="p-5 flex-1 overflow-y-auto max-h-[60vh]">
          {mode === 'scan' && (
            <div className="space-y-4">
              <p className="text-xs text-gray-500">
                Recursively discover Git repositories under your workspace directory. Skips
                node_modules and build artifacts automatically.
              </p>

              <div className="space-y-2">
                <label className="text-xs font-semibold text-gray-700 dark:text-gray-300">
                  Folder Path
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={scanDir}
                    onChange={(e) => setScanDir(e.target.value)}
                    placeholder="/Users/.../Coding"
                    className="flex-1 h-9 px-3 text-xs bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg outline-none focus:border-teal-500"
                  />
                  <button
                    type="button"
                    onClick={() => void handleBrowse(setScanDir)}
                    className="px-2.5 py-2 bg-gray-100 dark:bg-gray-800 hover:bg-gray-200 dark:hover:bg-gray-700 border border-gray-200 dark:border-gray-700 rounded-lg text-xs"
                    title="Browse directory"
                  >
                    <FolderOpen className="w-4 h-4 text-gray-600 dark:text-gray-300" />
                  </button>
                  <button
                    type="button"
                    onClick={handleRunScan}
                    disabled={isScanning}
                    className="px-4 py-2 bg-teal-600 hover:bg-teal-700 text-white rounded-lg text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50"
                  >
                    <Search className={`w-3.5 h-3.5 ${isScanning ? 'animate-spin' : ''}`} />
                    <span>{isScanning ? 'Scanning...' : 'Scan'}</span>
                  </button>
                </div>
              </div>

              {scanResults.length > 0 && (
                <div className="space-y-2 pt-2 border-t border-gray-100 dark:border-gray-800">
                  <div className="flex items-center justify-between text-xs font-semibold text-gray-700 dark:text-gray-300">
                    <span>Discovered Repositories ({scanResults.length})</span>
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedScanIds(
                          selectedScanIds.size === scanResults.length
                            ? new Set()
                            : new Set(scanResults.map((r) => r.id))
                        )
                      }
                      className="text-teal-600 dark:text-teal-400 font-medium"
                    >
                      {selectedScanIds.size === scanResults.length ? 'Deselect All' : 'Select All'}
                    </button>
                  </div>

                  <div className="max-h-48 overflow-y-auto space-y-1.5 pr-1">
                    {scanResults.map((r) => {
                      const isChecked = selectedScanIds.has(r.id);
                      return (
                        <label
                          key={r.id}
                          className="flex items-center gap-2 p-2 rounded-lg bg-gray-50 dark:bg-gray-800/60 border border-gray-100 dark:border-gray-800 text-xs cursor-pointer hover:bg-gray-100"
                        >
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() => {
                              const next = new Set(selectedScanIds);
                              if (next.has(r.id)) next.delete(r.id);
                              else next.add(r.id);
                              setSelectedScanIds(next);
                            }}
                            className="rounded border-gray-300 text-teal-600"
                          />
                          <span className="font-bold flex-1 truncate">{r.name}</span>
                          <span className="text-gray-400 font-mono text-[10px] truncate max-w-xs">
                            {r.localPath}
                          </span>
                        </label>
                      );
                    })}
                  </div>

                  <div className="pt-2 flex justify-end">
                    <button
                      type="button"
                      onClick={handleSaveScanned}
                      disabled={isSubmitting || selectedScanIds.size === 0}
                      className="px-4 py-2 bg-teal-600 hover:bg-teal-700 text-white rounded-lg text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Add Selected ({selectedScanIds.size})</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {mode === 'local' && (
            <form onSubmit={handleAddSingleLocal} className="space-y-4">
              <p className="text-xs text-gray-500">
                Directly register an existing local Git directory into GitTree.
              </p>

              <div className="space-y-2">
                <label className="text-xs font-semibold text-gray-700 dark:text-gray-300">
                  Local Repository Path
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={localPath}
                    onChange={(e) => setLocalPath(e.target.value)}
                    placeholder="/Users/username/Projects/my-app"
                    className="flex-1 h-9 px-3 text-xs bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg outline-none focus:border-teal-500"
                  />
                  <button
                    type="button"
                    onClick={() => void handleBrowse(setLocalPath)}
                    className="px-2.5 py-2 bg-gray-100 dark:bg-gray-800 hover:bg-gray-200 dark:hover:bg-gray-700 border border-gray-200 dark:border-gray-700 rounded-lg text-xs"
                    title="Browse folder"
                  >
                    <FolderOpen className="w-4 h-4 text-gray-600 dark:text-gray-300" />
                  </button>
                </div>
              </div>

              <div className="flex justify-end pt-3">
                <button
                  type="submit"
                  disabled={isSubmitting || !localPath.trim()}
                  className="px-4 py-2 bg-teal-600 hover:bg-teal-700 text-white rounded-lg text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50"
                >
                  <span>Add Repository</span>
                </button>
              </div>
            </form>
          )}

          {mode === 'clone' && (
            <form onSubmit={handleClone} className="space-y-4">
              <p className="text-xs text-gray-500">
                Clone a remote Git repository via HTTPS or SSH using your system credentials.
              </p>

              <div className="space-y-2">
                <label className="text-xs font-semibold text-gray-700 dark:text-gray-300">
                  Repository URL
                </label>
                <input
                  type="text"
                  value={cloneUrl}
                  onChange={(e) => setCloneUrl(e.target.value)}
                  placeholder="https://github.com/org/repo.git or git@github.com:org/repo.git"
                  className="w-full h-9 px-3 text-xs bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg outline-none focus:border-teal-500 font-mono"
                />
              </div>

              <div className="space-y-2">
                <label className="text-xs font-semibold text-gray-700 dark:text-gray-300">
                  Parent Destination Directory
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={cloneTargetDir}
                    onChange={(e) => setCloneTargetDir(e.target.value)}
                    placeholder="/Users/.../Coding"
                    className="flex-1 h-9 px-3 text-xs bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg outline-none focus:border-teal-500 font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => void handleBrowse(setCloneTargetDir)}
                    className="px-2.5 py-2 bg-gray-100 dark:bg-gray-800 hover:bg-gray-200 dark:hover:bg-gray-700 border border-gray-200 dark:border-gray-700 rounded-lg text-xs"
                    title="Browse folder"
                  >
                    <FolderOpen className="w-4 h-4 text-gray-600 dark:text-gray-300" />
                  </button>
                </div>
              </div>

              <div className="flex justify-end pt-3">
                <button
                  type="submit"
                  disabled={isCloning || !cloneUrl.trim() || !cloneTargetDir.trim()}
                  className="px-4 py-2 bg-teal-600 hover:bg-teal-700 text-white rounded-lg text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50"
                >
                  <Download className={`w-3.5 h-3.5 ${isCloning ? 'animate-bounce' : ''}`} />
                  <span>{isCloning ? 'Cloning...' : 'Clone & Add'}</span>
                </button>
              </div>
            </form>
          )}

          {mode === 'bitgit' && (
            <div className="space-y-4 text-center py-4">
              <div className="w-12 h-12 rounded-full bg-teal-50 dark:bg-teal-950/60 text-teal-600 mx-auto flex items-center justify-center">
                <Share2 className="w-6 h-6" />
              </div>
              <div className="space-y-1">
                <h3 className="text-sm font-bold text-gray-900 dark:text-gray-100">
                  Migrate from BitGit
                </h3>
                <p className="text-xs text-gray-500 max-w-sm mx-auto">
                  Automatically read existing projects, folder paths, favorites, and label metadata
                  from BitGit's local cache.
                </p>
              </div>

              <button
                type="button"
                onClick={handleImportBitgit}
                disabled={isImporting}
                className="px-5 py-2.5 bg-teal-600 hover:bg-teal-700 text-white rounded-xl text-xs font-semibold inline-flex items-center gap-2 shadow-xs transition-colors disabled:opacity-50"
              >
                <Download className={`w-4 h-4 ${isImporting ? 'animate-spin' : ''}`} />
                <span>{isImporting ? 'Importing...' : 'One-Click Import from BitGit'}</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
