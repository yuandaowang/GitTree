import { useState, useEffect } from 'react';
import { tauriApi } from './lib/tauri';
import type { Project } from './types';
import { FolderGit2, RefreshCw, CheckCircle2 } from 'lucide-react';

export default function App() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    tauriApi.listProjects()
      .then((res) => {
        setProjects(res);
        setLoading(false);
      })
      .catch((err) => {
        console.error('Failed to load projects:', err);
        setLoading(false);
      });
  }, []);

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-900 text-gray-900 dark:text-gray-100 flex flex-col">
      {/* Top Header Placeholder */}
      <header className="h-12 border-b border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-950 flex items-center px-4 justify-between select-none">
        <div className="flex items-center gap-2">
          <FolderGit2 className="w-5 h-5 text-teal-600 dark:text-teal-400" />
          <span className="font-bold tracking-tight text-base">GitTree</span>
          <span className="text-xs bg-teal-100 text-teal-800 dark:bg-teal-950 dark:text-teal-300 font-mono px-2 py-0.5 rounded-full">
            v0.1.0-alpha
          </span>
        </div>
        <div className="flex items-center gap-2 text-xs text-gray-500">
          <span>Tauri v2 + Rust Core Engine</span>
        </div>
      </header>

      {/* Main Container */}
      <main className="flex-1 p-6 flex flex-col items-center justify-center">
        {loading ? (
          <div className="flex items-center gap-2 text-sm text-gray-500">
            <RefreshCw className="w-4 h-4 animate-spin text-teal-600" />
            <span>Connecting to GitTree Rust engine...</span>
          </div>
        ) : (
          <div className="max-w-md text-center space-y-4">
            <div className="w-12 h-12 rounded-full bg-teal-50 dark:bg-teal-900/30 text-teal-600 dark:text-teal-400 mx-auto flex items-center justify-center">
              <CheckCircle2 className="w-6 h-6" />
            </div>
            <h2 className="text-xl font-bold">GitTree Core Engine Ready</h2>
            <p className="text-sm text-gray-500">
              Rust in-process git2 status reader, controlled CLI executor, and persistence ready.
              {projects.length} repository registered.
            </p>
          </div>
        )}
      </main>
    </div>
  );
}
