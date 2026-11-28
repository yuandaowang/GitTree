export const MAX_LABELS = 8;
export const MAX_LABEL_CHARS = 24;

export function collapseLabelSpace(value: string): string {
  return value.trim().replace(/\s+/g, ' ');
}

const LABEL_COLORS = [
  'bg-teal-50 text-teal-800 border-teal-200 dark:bg-teal-950/60 dark:text-teal-300 dark:border-teal-800',
  'bg-sky-50 text-sky-800 border-sky-200 dark:bg-sky-950/60 dark:text-sky-300 dark:border-sky-800',
  'bg-violet-50 text-violet-800 border-violet-200 dark:bg-violet-950/60 dark:text-violet-300 dark:border-violet-800',
  'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800',
  'bg-rose-50 text-rose-800 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800',
  'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800',
  'bg-indigo-50 text-indigo-800 border-indigo-200 dark:bg-indigo-950/60 dark:text-indigo-300 dark:border-indigo-800',
  'bg-fuchsia-50 text-fuchsia-800 border-fuchsia-200 dark:bg-fuchsia-950/60 dark:text-fuchsia-300 dark:border-fuchsia-800',
];

export function labelColorClass(name: string): string {
  let hash = 0;
  for (const char of name.toLowerCase()) {
    hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  }
  return LABEL_COLORS[hash % LABEL_COLORS.length];
}

export interface LabelCount {
  name: string;
  count: number;
}

export function labelCatalog(projects: { labels?: string[] }[]): LabelCount[] {
  const byKey = new Map<string, LabelCount>();
  for (const project of projects) {
    for (const label of project.labels ?? []) {
      const key = label.toLowerCase();
      const current = byKey.get(key);
      if (current) current.count += 1;
      else byKey.set(key, { name: label, count: 1 });
    }
  }
  return [...byKey.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}
