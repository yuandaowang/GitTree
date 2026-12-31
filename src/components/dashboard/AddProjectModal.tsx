import React, { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useShallow } from 'zustand/react/shallow';
import { CloneCancelled } from '../../stores/useTransferStore';
import { useWorkspaceStore } from '../../stores/useWorkspaceStore';
import { tauriApi } from '../../lib/tauri';
import { mergeScanIssues } from '../../lib/scanIssues';
import { ScanIssueDetail, ScanIssues } from '../common/ScanIssues';
import {
  labelCatalog,
  labelColorClass,
  MAX_LABEL_CHARS,
  MAX_LABELS,
  mergeLabels,
  validateLabel,
} from '../../lib/labels';
import { ImportLabelsField } from './ImportLabelsField';
import toast from 'react-hot-toast';
import {
  FolderPlus,
  Search,
  Download,
  X,
  CheckCircle2,
  FolderSearch,
  Globe,
  FolderOpen,
  GitBranch,
  Loader2,
} from 'lucide-react';
import type { Project, ScanIssue } from '../../types';

interface AddProjectModalProps {
  isOpen: boolean;
  onClose: () => void;
}

type TabMode = 'scan' | 'local' | 'clone' | 'sourcetree';

const SCAN_INCLUDE_WORKTREES_KEY = 'gittree.scanIncludeWorktrees';

function readScanIncludeWorktreesPreference(): boolean {
  try {
    return window.localStorage.getItem(SCAN_INCLUDE_WORKTREES_KEY) !== 'false';
  } catch {
    return true;
  }
}

export function AddProjectModal({ isOpen, onClose }: AddProjectModalProps) {
  const { t } = useTranslation(['dashboard', 'common']);
  const { projects, loadProjects, refreshAllProjects, settings } = useWorkspaceStore(
    useShallow((s) => ({
      projects: s.projects,
      loadProjects: s.loadProjects,
      refreshAllProjects: s.refreshAllProjects,
      settings: s.settings,
    }))
  );
  const existingLabelSuggestions = useMemo(
    () => labelCatalog(projects).map((item) => item.name),
    [projects]
  );
  const [mode, setMode] = useState<TabMode>('scan');

  // Single Local
  const [localPath, setLocalPath] = useState('');
  const [localError, setLocalError] = useState<ScanIssue | 'invalidRepo' | null>(null);
  const [localLabels, setLocalLabels] = useState<string[]>([]);
  const [localLabelInput, setLocalLabelInput] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Scan Directory
  const [scanDir, setScanDir] = useState(
    () => settings.scanDirectories[0] || settings.defaultCloneDir || ''
  );
  const maxDepth = settings.scanDepth || 3;
  const [includeWorktrees, setIncludeWorktrees] = useState<boolean>(
    readScanIncludeWorktreesPreference
  );
  const [isScanning, setIsScanning] = useState(false);
  const [scanResults, setScanResults] = useState<Project[]>([]);
  const [scanIssues, setScanIssues] = useState<ScanIssue[]>([]);
  const [selectedScanIds, setSelectedScanIds] = useState<Set<string>>(new Set());
  const [scanLabels, setScanLabels] = useState<string[]>([]);
  const [scanLabelInput, setScanLabelInput] = useState('');

  // Clone Remote
  const [cloneUrl, setCloneUrl] = useState('');
  const [cloneTargetDir, setCloneTargetDir] = useState(
    () => settings.defaultCloneDir || settings.scanDirectories[0] || ''
  );
  const [isCloning, setIsCloning] = useState(false);
  const [recurseSubmodules, setRecurseSubmodules] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setCloneTargetDir(settings.defaultCloneDir || settings.scanDirectories[0] || '');
    setScanDir((prev) => prev || settings.scanDirectories[0] || settings.defaultCloneDir || '');
  }, [isOpen, settings.defaultCloneDir, settings.scanDirectories]);

  // SourceTree Import
  const [stCustomPath, setStCustomPath] = useState<string | null>(null);
  const [stPreview, setStPreview] = useState<Project[]>([]);
  const [stSelectedPaths, setStSelectedPaths] = useState<Set<string>>(new Set());
  const [stLoading, setStLoading] = useState(false);
  const [stError, setStError] = useState<string | null>(null);
  const [isImportingSt, setIsImportingSt] = useState(false);

  useEffect(() => {
    if (!isOpen || mode !== 'sourcetree') return;
    let cancelled = false;
    setStLoading(true);
    setStError(null);
    void tauriApi
      .previewSourcetreeProjects(stCustomPath ?? undefined)
      .then((list) => {
        if (cancelled) return;
        setStPreview(list);
        setStSelectedPaths(new Set(list.map((p) => p.localPath)));
        setStLoading(false);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setStPreview([]);
        setStSelectedPaths(new Set());
        setStError(String(err));
        setStLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, mode, stCustomPath]);

  if (!isOpen) return null;

  const handleBrowse = async (setter: (path: string) => void) => {
    try {
      const picked = await tauriApi.pickDirectory();
      if (picked) setter(picked);
    } catch (err: unknown) {
      toast.error(t('dashboard:toast.folderPickerFailed', { error: String(err) }));
    }
  };

  const resolveLabelsForSubmit = (
    selected: string[],
    pendingInput: string,
    setSelected: (next: string[]) => void,
    setPendingInput: (val: string) => void
  ): string[] | null => {
    const trimmed = pendingInput.trim();
    if (!trimmed) return selected;

    const result = validateLabel(trimmed);
    if (!result.ok) {
      if (result.reason === 'tooLong') {
        toast.error(t('dashboard:addModal.labels.tooLong', { max: MAX_LABEL_CHARS }));
      } else if (result.reason === 'invalidChars') {
        toast.error(t('dashboard:addModal.labels.invalidChars'));
      }
      return null;
    }

    const exists = selected.some((l) => l.toLowerCase() === result.value.toLowerCase());
    if (!exists && selected.length >= MAX_LABELS) {
      toast.error(t('dashboard:addModal.labels.maxReached', { max: MAX_LABELS }));
      return null;
    }

    const merged = mergeLabels(selected, [result.value]);
    setSelected(merged);
    setPendingInput('');
    return merged;
  };

  const prepareProjectForUpsert = (scannedProject: Project, labelsToBind: string[]): Project => {
    const existing = projects.find(
      (item) => item.id === scannedProject.id || item.localPath === scannedProject.localPath
    );
    if (!existing) {
      return {
        ...scannedProject,
        labels: mergeLabels([], labelsToBind),
      };
    }
    return {
      ...scannedProject,
      createdAt: existing.createdAt,
      favorite: existing.favorite,
      archived: existing.archived,
      description: existing.description,
      trusted: existing.trusted,
      labels: mergeLabels(existing.labels ?? [], labelsToBind),
    };
  };

  const changeLocalPath = (path: string) => {
    setLocalPath(path);
    setLocalError(null);
  };

  const handleAddSingleLocal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!localPath.trim()) return;
    const labelsToBind = resolveLabelsForSubmit(
      localLabels,
      localLabelInput,
      setLocalLabels,
      setLocalLabelInput
    );
    if (!labelsToBind) return;

    setIsSubmitting(true);
    try {
      const { projects: [project], issues } = await tauriApi.scanDirectory(localPath.trim(), 0, true);
      if (!project) {
        setLocalError(issues[0] ?? 'invalidRepo');
        return;
      }
      setLocalError(null);
      const p = prepareProjectForUpsert(project, labelsToBind);
      await tauriApi.upsertProject(p);
      await loadProjects();
      void refreshAllProjects(true);
      toast.success(t('dashboard:addModal.local.addedToast', { name: p.name }));
      onClose();
    } catch (err: unknown) {
      toast.error(t('dashboard:toast.addFailed', { error: String(err) }));
    } finally {
      setIsSubmitting(false);
    }
  };

  const clearScan = () => {
    setScanResults([]);
    setScanIssues([]);
    setSelectedScanIds(new Set());
  };

  const changeScanDir = (path: string) => {
    setScanDir(path);
    clearScan();
  };

  const handleRunScan = async (retry?: ScanIssue) => {
    if (!scanDir.trim()) return;
    setIsScanning(true);
    try {
      const report = await tauriApi.scanDirectory(
        retry?.path ?? scanDir.trim(), retry?.retryDepth ?? maxDepth, includeWorktrees
      );
      setScanIssues(mergeScanIssues(report.issues, scanIssues, retry));
      if (retry) {
        const existing = new Set(scanResults.map((p) => p.id));
        const recovered = report.projects.filter((p) => !existing.has(p.id));
        setScanResults([...recovered, ...scanResults]);
        setSelectedScanIds((prev) => new Set([...prev, ...recovered.map((p) => p.id)]));
      } else {
        setScanResults(report.projects);
        setSelectedScanIds(new Set(report.projects.map((p) => p.id)));
      }
      if (report.issues.length > 0) return;
      if (report.projects.length === 0) {
        toast(t('dashboard:addModal.scan.noneFound'));
      } else {
        toast.success(t('dashboard:addModal.scan.foundToast', { count: report.projects.length }));
      }
    } catch (err: unknown) {
      toast.error(t('dashboard:toast.scanFailed', { error: String(err) }));
    } finally {
      setIsScanning(false);
    }
  };

  const handleSaveScanned = async () => {
    const toSave = scanResults.filter((r) => selectedScanIds.has(r.id));
    if (toSave.length === 0) return;
    const labelsToBind = resolveLabelsForSubmit(
      scanLabels,
      scanLabelInput,
      setScanLabels,
      setScanLabelInput
    );
    if (!labelsToBind) return;

    setIsSubmitting(true);
    try {
      for (const scanned of toSave) {
        await tauriApi.upsertProject(prepareProjectForUpsert(scanned, labelsToBind));
      }
      await loadProjects();
      void refreshAllProjects(true);
      toast.success(t('dashboard:addModal.scan.addedToast', { count: toSave.length }));
      onClose();
    } catch (err: unknown) {
      toast.error(t('dashboard:toast.saveFailed', { error: String(err) }));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleClone = async (e: React.FormEvent) => {
    e.preventDefault();
    const url = cloneUrl.trim();
    const baseDir = cloneTargetDir.trim();
    if (!url || !baseDir) return;

    const repoName =
      url
        .split('/')
        .pop()
        ?.replace(/\.git$/, '') || 'cloned-repo';
    const fullTarget = baseDir.endsWith(`/${repoName}`) ? baseDir : `${baseDir}/${repoName}`;

    setIsCloning(true);
    try {
      const cloning = tauriApi.gitClone(url, fullTarget, recurseSubmodules);
      onClose();
      const project = await cloning;
      await loadProjects();
      toast.success(t('dashboard:addModal.clone.successToast', { name: project.name }));
    } catch (err: unknown) {
      if (err instanceof CloneCancelled) return;
      toast.error(t('dashboard:toast.cloneFailed', { error: String(err) }));
    } finally {
      setIsCloning(false);
    }
  };

  const handlePickSourcetreeFile = async () => {
    try {
      const picked = await tauriApi.pickSourcetreeFile();
      if (picked) {
        setStCustomPath(picked);
      }
    } catch (err: unknown) {
      toast.error(t('dashboard:toast.filePickerFailed', { error: String(err) }));
    }
  };

  const handleImportSourcetree = async () => {
    const selected = Array.from(stSelectedPaths);
    if (selected.length === 0) return;
    setIsImportingSt(true);
    try {
      const imported = await tauriApi.importSourcetreeProjects(
        selected,
        stCustomPath ?? undefined
      );
      await loadProjects();
      toast.success(t('dashboard:addModal.sourcetree.successToast', { count: imported.length }));
      onClose();
    } catch (err: unknown) {
      toast.error(t('dashboard:toast.sourcetreeImportFailed', { error: String(err) }));
    } finally {
      setIsImportingSt(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-2xl shadow-2xl w-full max-w-2xl max-h-full overflow-hidden flex flex-col">
        {/* Modal Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100 dark:border-gray-800">
          <h2 className="text-base font-bold text-gray-900 dark:text-gray-100 flex items-center gap-2">
            <FolderPlus className="w-5 h-5 text-teal-600" />
            <span>{t('dashboard:addModal.title')}</span>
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
        <div className="flex border-b border-gray-100 dark:border-gray-800 px-5 pt-2 bg-gray-50/50 dark:bg-gray-950/40 gap-4 text-xs font-semibold overflow-x-auto">
          <button
            type="button"
            onClick={() => setMode('scan')}
            className={`pb-2.5 flex items-center gap-1.5 border-b-2 transition-colors whitespace-nowrap ${mode === 'scan'
              ? 'border-teal-600 text-teal-600 dark:text-teal-400'
              : 'border-transparent text-gray-500 hover:text-gray-800 dark:hover:text-gray-200'
              }`}
          >
            <FolderSearch className="w-4 h-4" />
            <span>{t('dashboard:addModal.tabs.scan')}</span>
          </button>

          <button
            type="button"
            onClick={() => setMode('local')}
            className={`pb-2.5 flex items-center gap-1.5 border-b-2 transition-colors whitespace-nowrap ${mode === 'local'
              ? 'border-teal-600 text-teal-600 dark:text-teal-400'
              : 'border-transparent text-gray-500 hover:text-gray-800 dark:hover:text-gray-200'
              }`}
          >
            <FolderPlus className="w-4 h-4" />
            <span>{t('dashboard:addModal.tabs.local')}</span>
          </button>

          <button
            type="button"
            onClick={() => setMode('clone')}
            className={`pb-2.5 flex items-center gap-1.5 border-b-2 transition-colors whitespace-nowrap ${mode === 'clone'
              ? 'border-teal-600 text-teal-600 dark:text-teal-400'
              : 'border-transparent text-gray-500 hover:text-gray-800 dark:hover:text-gray-200'
              }`}
          >
            <Globe className="w-4 h-4" />
            <span>{t('dashboard:addModal.tabs.clone')}</span>
          </button>

          <button
            type="button"
            onClick={() => setMode('sourcetree')}
            className={`pb-2.5 flex items-center gap-1.5 border-b-2 transition-colors whitespace-nowrap ${mode === 'sourcetree'
              ? 'border-teal-600 text-teal-600 dark:text-teal-400'
              : 'border-transparent text-gray-500 hover:text-gray-800 dark:hover:text-gray-200'
              }`}
          >
            <GitBranch className="w-4 h-4" />
            <span>{t('dashboard:addModal.tabs.sourcetree')}</span>
          </button>
        </div>

        {/* Tab Content */}
        <div className="p-5 flex-1 overflow-y-auto max-h-[65vh]">
          {mode === 'scan' && (
            <div className="space-y-4">
              <p className="text-xs text-gray-500">{t('dashboard:addModal.scan.hint')}</p>

              <div className="space-y-2">
                <label className="text-xs font-semibold text-gray-700 dark:text-gray-300">
                  {t('dashboard:addModal.scan.folderLabel')}
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={scanDir}
                    disabled={isScanning || isSubmitting}
                    onChange={(e) => changeScanDir(e.target.value)}
                    placeholder={t('dashboard:addModal.scan.folderPlaceholder')}
                    className="flex-1 h-9 px-3 text-xs bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg outline-none focus:border-teal-500"
                  />
                  <button
                    type="button"
                    disabled={isScanning || isSubmitting}
                    onClick={() => void handleBrowse(changeScanDir)}
                    className="px-2.5 py-2 bg-gray-100 dark:bg-gray-800 hover:bg-gray-200 dark:hover:bg-gray-700 border border-gray-200 dark:border-gray-700 rounded-lg text-xs"
                    title={t('dashboard:addModal.scan.browseTooltip')}
                  >
                    <FolderOpen className="w-4 h-4 text-gray-600 dark:text-gray-300" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleRunScan()}
                    disabled={isScanning || isSubmitting}
                    className="px-4 py-2 bg-teal-600 hover:bg-teal-700 text-white rounded-lg text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50"
                  >
                    {isScanning ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Search className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {isScanning
                        ? t('dashboard:addModal.scan.scanning')
                        : t('dashboard:addModal.scan.button')}
                    </span>
                  </button>
                </div>
                <label className="inline-flex items-center gap-2 text-xs text-gray-600 dark:text-gray-400 cursor-pointer select-none pt-0.5">
                  <input
                    type="checkbox"
                    checked={includeWorktrees}
                    disabled={isScanning || isSubmitting}
                    onChange={(e) => {
                      const next = e.target.checked;
                      setIncludeWorktrees(next);
                      clearScan();
                      try {
                        window.localStorage.setItem(SCAN_INCLUDE_WORKTREES_KEY, String(next));
                      } catch {
                        // Ignore storage write errors in restricted environments.
                      }
                    }}
                    className="rounded border-gray-300 text-teal-600 focus:ring-teal-500"
                  />
                  <span>{t('dashboard:addModal.scan.includeWorktrees')}</span>
                </label>
              </div>

              <ImportLabelsField
                labels={scanLabels}
                inputValue={scanLabelInput}
                onInputChange={setScanLabelInput}
                onChange={setScanLabels}
                suggestions={existingLabelSuggestions}
                disabled={isSubmitting}
              />

              <ScanIssues
                issues={scanIssues}
                busy={isScanning || isSubmitting}
                onRetry={handleRunScan}
                expanded={scanResults.length === 0}
              />

              {scanResults.length > 0 && (
                <div className="space-y-2 pt-2 border-t border-gray-100 dark:border-gray-800">
                  <div className="flex items-center justify-between text-xs font-semibold text-gray-700 dark:text-gray-300">
                    <span>
                      {t('dashboard:addModal.scan.discovered', { count: scanResults.length })}
                    </span>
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
                      {selectedScanIds.size === scanResults.length
                        ? t('dashboard:addModal.scan.deselectAll')
                        : t('dashboard:addModal.scan.selectAll')}
                    </button>
                  </div>

                  <div className="max-h-48 overflow-y-auto space-y-1.5 pr-1">
                    {scanResults.map((r) => {
                      const isChecked = selectedScanIds.has(r.id);
                      return (
                        <label
                          key={r.id}
                          className="flex items-center gap-2 p-2 rounded-lg bg-gray-50 dark:bg-gray-800/60 border border-gray-100 dark:border-gray-800 text-xs cursor-pointer hover:bg-gray-100 dark:hover:bg-gray-800"
                        >
                          <input
                            type="checkbox"
                            aria-label={`${r.name} ${r.localPath}`}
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
                </div>
              )}
            </div>
          )}

          {mode === 'local' && (
            <form onSubmit={handleAddSingleLocal} className="space-y-4">
              <p className="text-xs text-gray-500">{t('dashboard:addModal.local.hint')}</p>

              <div className="space-y-2">
                <label className="text-xs font-semibold text-gray-700 dark:text-gray-300">
                  {t('dashboard:addModal.local.pathLabel')}
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={localPath}
                    disabled={isSubmitting}
                    aria-invalid={!!localError}
                    aria-describedby={localError ? 'local-repo-error' : undefined}
                    onChange={(e) => changeLocalPath(e.target.value)}
                    placeholder={t('dashboard:addModal.local.pathPlaceholder')}
                    className="flex-1 h-9 px-3 text-xs bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg outline-none focus:border-teal-500"
                  />
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={() => void handleBrowse(changeLocalPath)}
                    className="px-2.5 py-2 bg-gray-100 dark:bg-gray-800 hover:bg-gray-200 dark:hover:bg-gray-700 border border-gray-200 dark:border-gray-700 rounded-lg text-xs"
                    title={t('dashboard:addModal.local.browseTooltip')}
                  >
                    <FolderOpen className="w-4 h-4 text-gray-600 dark:text-gray-300" />
                  </button>
                </div>
              </div>

              {localError && (
                <div id="local-repo-error" role="alert" className="rounded-lg border border-amber-200 bg-amber-50/60 dark:border-amber-900 dark:bg-amber-950/30">
                  {localError === 'invalidRepo' ? (
                    <p className="px-3 py-2 text-xs text-amber-900 dark:text-amber-200">
                      {t('dashboard:addModal.local.invalidRepo')}
                    </p>
                  ) : (
                    <ScanIssueDetail issue={localError} />
                  )}
                </div>
              )}

              <ImportLabelsField
                labels={localLabels}
                inputValue={localLabelInput}
                onInputChange={setLocalLabelInput}
                onChange={setLocalLabels}
                suggestions={existingLabelSuggestions}
                disabled={isSubmitting}
              />

              <div className="flex justify-end pt-3">
                <button
                  type="submit"
                  disabled={isSubmitting || !localPath.trim()}
                  className="px-4 py-2 bg-teal-600 hover:bg-teal-700 text-white rounded-lg text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50"
                >
                  <span>{localError ? t('dashboard:scanIssues.retry') : t('dashboard:addModal.local.submit')}</span>
                </button>
              </div>
            </form>
          )}

          {mode === 'clone' && (
            <form onSubmit={handleClone} className="space-y-4">
              <p className="text-xs text-gray-500">{t('dashboard:addModal.clone.hint')}</p>

              <div className="space-y-2">
                <label className="text-xs font-semibold text-gray-700 dark:text-gray-300">
                  {t('dashboard:addModal.clone.urlLabel')}
                </label>
                <input
                  type="text"
                  value={cloneUrl}
                  onChange={(e) => setCloneUrl(e.target.value)}
                  placeholder={t('dashboard:addModal.clone.urlPlaceholder')}
                  className="w-full h-9 px-3 text-xs bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg outline-none focus:border-teal-500 font-mono"
                />
              </div>

              <div className="space-y-2">
                <label className="text-xs font-semibold text-gray-700 dark:text-gray-300">
                  {t('dashboard:addModal.clone.targetLabel')}
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={cloneTargetDir}
                    onChange={(e) => setCloneTargetDir(e.target.value)}
                    placeholder={t('dashboard:addModal.clone.targetPlaceholder')}
                    className="flex-1 h-9 px-3 text-xs bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg outline-none focus:border-teal-500 font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => void handleBrowse(setCloneTargetDir)}
                    className="px-2.5 py-2 bg-gray-100 dark:bg-gray-800 hover:bg-gray-200 dark:hover:bg-gray-700 border border-gray-200 dark:border-gray-700 rounded-lg text-xs"
                    title={t('dashboard:addModal.local.browseTooltip')}
                  >
                    <FolderOpen className="w-4 h-4 text-gray-600 dark:text-gray-300" />
                  </button>
                </div>
              </div>

              <label className="flex items-center gap-2 text-xs text-gray-700 dark:text-gray-300">
                <input
                  type="checkbox"
                  checked={recurseSubmodules}
                  onChange={(e) => setRecurseSubmodules(e.target.checked)}
                />
                {t('dashboard:addModal.clone.recurseSubmodules')}
              </label>

              <div className="flex justify-end pt-3">
                <button
                  type="submit"
                  disabled={isCloning || !cloneUrl.trim() || !cloneTargetDir.trim()}
                  className="px-4 py-2 bg-teal-600 hover:bg-teal-700 text-white rounded-lg text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50"
                >
                  {isCloning ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Download className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {isCloning
                      ? t('dashboard:addModal.clone.cloning')
                      : t('dashboard:addModal.clone.submit')}
                  </span>
                </button>
              </div>
            </form>
          )}

          {mode === 'sourcetree' && (
            <div className="space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="text-sm font-bold text-gray-900 dark:text-gray-100">
                    {t('dashboard:addModal.sourcetree.title')}
                  </h3>
                  <p className="text-xs text-gray-500 mt-0.5">
                    {t('dashboard:addModal.sourcetree.hint')}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void handlePickSourcetreeFile()}
                  className="shrink-0 px-3 py-1.5 rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 hover:bg-gray-50 dark:hover:bg-gray-700 text-xs font-medium text-gray-700 dark:text-gray-200 inline-flex items-center gap-1.5 transition-colors"
                >
                  <FolderOpen className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
                  <span>{t('dashboard:addModal.sourcetree.browseFile')}</span>
                </button>
              </div>

              {stCustomPath && (
                <div className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg bg-gray-50 dark:bg-gray-800/70 border border-gray-200 dark:border-gray-700 text-[11px]">
                  <span className="font-mono text-gray-600 dark:text-gray-300 truncate">
                    {t('dashboard:addModal.sourcetree.customFile', { path: stCustomPath })}
                  </span>
                  <button
                    type="button"
                    onClick={() => setStCustomPath(null)}
                    className="shrink-0 text-teal-600 dark:text-teal-400 hover:underline font-medium"
                  >
                    {t('dashboard:addModal.sourcetree.resetAuto')}
                  </button>
                </div>
              )}

              {stLoading ? (
                <div className="py-10 flex items-center justify-center gap-2 text-xs text-gray-400">
                  <Loader2 className="w-4 h-4 animate-spin text-teal-600" />
                  <span>{t('dashboard:addModal.sourcetree.reading')}</span>
                </div>
              ) : stError ? (
                <div className="p-4 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300 space-y-2.5">
                  <div className="font-medium break-all">{stError}</div>
                  <p className="text-[11px] text-rose-600/90 dark:text-rose-300/80">
                    {t('dashboard:addModal.sourcetree.locateTip')}
                  </p>
                  <div>
                    <button
                      type="button"
                      onClick={() => void handlePickSourcetreeFile()}
                      className="px-3 py-1.5 rounded-lg bg-white dark:bg-gray-900 border border-rose-300 dark:border-rose-700 text-rose-700 dark:text-rose-200 hover:bg-rose-100/60 dark:hover:bg-rose-900/40 font-medium inline-flex items-center gap-1.5 transition-colors"
                    >
                      <FolderOpen className="w-3.5 h-3.5" />
                      <span>{t('dashboard:addModal.sourcetree.browseFile')}</span>
                    </button>
                  </div>
                </div>
              ) : stPreview.length === 0 ? (
                <div className="py-8 text-center text-xs text-gray-400 space-y-2">
                  <div>{t('dashboard:addModal.sourcetree.empty')}</div>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="flex items-center justify-between text-xs font-semibold text-gray-700 dark:text-gray-300">
                    <span>
                      {t('dashboard:addModal.sourcetree.foundSummary', {
                        total: stPreview.length,
                        selected: stSelectedPaths.size,
                      })}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setStSelectedPaths(
                          stSelectedPaths.size === stPreview.length
                            ? new Set()
                            : new Set(stPreview.map((p) => p.localPath))
                        )
                      }
                      className="text-teal-600 dark:text-teal-400 font-medium"
                    >
                      {stSelectedPaths.size === stPreview.length
                        ? t('dashboard:addModal.scan.deselectAll')
                        : t('dashboard:addModal.scan.selectAll')}
                    </button>
                  </div>

                  <div className="max-h-56 overflow-y-auto space-y-1.5 pr-1">
                    {stPreview.map((repo) => {
                      const checked = stSelectedPaths.has(repo.localPath);
                      return (
                        <label
                          key={repo.localPath}
                          className="flex items-center gap-2.5 p-2 rounded-lg bg-gray-50 dark:bg-gray-800/60 border border-gray-100 dark:border-gray-800 text-xs cursor-pointer hover:bg-gray-100 dark:hover:bg-gray-800"
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => {
                              const next = new Set(stSelectedPaths);
                              if (next.has(repo.localPath)) next.delete(repo.localPath);
                              else next.add(repo.localPath);
                              setStSelectedPaths(next);
                            }}
                            className="rounded border-gray-300 text-teal-600 shrink-0"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="font-bold text-gray-900 dark:text-gray-100">
                                {repo.name}
                              </span>
                              {repo.labels.map((lbl) => (
                                <span
                                  key={lbl}
                                  className={`px-1.5 py-0.2 rounded text-[10px] border font-medium ${labelColorClass(
                                    lbl
                                  )}`}
                                >
                                  {lbl}
                                </span>
                              ))}
                            </div>
                            <span className="text-gray-400 font-mono text-[10px] truncate block">
                              {repo.localPath}
                            </span>
                          </div>
                        </label>
                      );
                    })}
                  </div>

                  <div className="pt-2 flex justify-end">
                    <button
                      type="button"
                      onClick={() => void handleImportSourcetree()}
                      disabled={isImportingSt || stSelectedPaths.size === 0}
                      className="px-5 py-2 bg-teal-600 hover:bg-teal-700 text-white rounded-xl text-xs font-semibold inline-flex items-center gap-2 shadow-xs transition-colors disabled:opacity-50"
                    >
                      {isImportingSt ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Download className="w-4 h-4" />
                      )}
                      <span>
                        {isImportingSt
                          ? t('dashboard:addModal.sourcetree.importing')
                          : t('dashboard:addModal.sourcetree.submit', {
                            count: stSelectedPaths.size,
                          })}
                      </span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {mode === 'scan' && scanResults.length > 0 && (
          <div className="flex shrink-0 justify-end border-t border-gray-100 px-5 py-3 dark:border-gray-800">
            <button
              type="button"
              onClick={handleSaveScanned}
              disabled={isSubmitting || isScanning || selectedScanIds.size === 0}
              className="px-4 py-2 bg-teal-600 hover:bg-teal-700 text-white rounded-lg text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>{t('dashboard:addModal.scan.addSelected', { count: selectedScanIds.size })}</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
