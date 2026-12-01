import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const BUCKET_DEFINITIONS = [
  { key: 'features', heading: 'Features' },
  { key: 'fixes', heading: 'Bug Fixes' },
  { key: 'performance', heading: 'Performance' },
  { key: 'refactor', heading: 'Refactoring' },
  { key: 'docs', heading: 'Documentation' },
  { key: 'chore', heading: 'Build, CI & Maintenance' },
  { key: 'other', heading: 'Other Changes' },
];

const RELEASE_BUMP_RE = /^chore\(release\):\s*bump version\b/i;

function runGit(args) {
  return execFileSync('git', args, { encoding: 'utf8' }).trim();
}

export function classifyCommit(subject) {
  const trimmed = String(subject ?? '').trim();
  const match = trimmed.match(/^([a-zA-Z]+)(?:\(([^)]+)\))?(!)?:\s*(.+)$/);
  if (!match) {
    return { bucket: 'other', cleaned: trimmed };
  }

  const type = match[1].toLowerCase();
  const scope = match[2]?.trim();
  const isBreaking = Boolean(match[3]);
  const desc = match[4].trim();

  const prefix = isBreaking ? '**Breaking:** ' : '';
  const cleaned = scope ? `${prefix}**${scope}**: ${desc}` : `${prefix}${desc}`;

  if (type === 'feat') return { bucket: 'features', cleaned };
  if (type === 'fix') return { bucket: 'fixes', cleaned };
  if (type === 'perf') return { bucket: 'performance', cleaned };
  if (type === 'refactor') return { bucket: 'refactor', cleaned };
  if (type === 'docs') return { bucket: 'docs', cleaned };
  if (['chore', 'build', 'ci', 'style', 'test'].includes(type)) {
    return { bucket: 'chore', cleaned };
  }
  return { bucket: 'other', cleaned: `${prefix}${trimmed}` };
}

export function parseGitLogOutput(raw) {
  if (!raw || !raw.trim()) return [];
  return raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [hash = '', shortId = '', ...rest] = line.split('\t');
      return {
        hash,
        shortId: shortId || hash.slice(0, 7),
        subject: rest.join('\t').trim(),
      };
    })
    .filter((item) => item.subject.length > 0);
}

export function buildReleaseNotesMarkdown({
  currentTag,
  previousTag = null,
  commits = [],
  repository = 'yuandaowang/GitTree',
  serverUrl = 'https://github.com',
}) {
  const nonBumpCommits = commits.filter((c) => !RELEASE_BUMP_RE.test(c.subject));
  const selectedCommits = nonBumpCommits.length > 0 ? nonBumpCommits : commits;

  const buckets = new Map(BUCKET_DEFINITIONS.map((def) => [def.key, []]));
  for (const commit of selectedCommits) {
    const { bucket, cleaned } = classifyCommit(commit.subject);
    const list = buckets.get(bucket) ?? buckets.get('other');
    list.push({ ...commit, cleaned });
  }

  const lines = [];
  for (const { key, heading } of BUCKET_DEFINITIONS) {
    const items = buckets.get(key) ?? [];
    if (items.length === 0) continue;
    lines.push(`### ${heading}`, '');
    for (const item of items) {
      const shaSuffix = item.shortId ? ` (\`${item.shortId}\`)` : '';
      lines.push(`- ${item.cleaned}${shaSuffix}`);
    }
    lines.push('');
  }

  if (lines.length === 0) {
    lines.push(`Release ${currentTag}.`, '');
  }

  if (previousTag) {
    const base = serverUrl.replace(/\/+$/, '');
    lines.push(`**Full Changelog**: ${base}/${repository}/compare/${previousTag}...${currentTag}`);
  }

  return `${lines.join('\n').trim()}\n`;
}

export function findPreviousTag(currentTag) {
  const isCurrentPrerelease = currentTag.includes('-');
  const args = ['describe', '--tags', '--abbrev=0', '--match', 'v*'];
  if (!isCurrentPrerelease) {
    args.push('--exclude', '*-*');
  }
  args.push(`${currentTag}^`);

  try {
    const prev = runGit(args);
    return prev || null;
  } catch {
    return null;
  }
}

export function collectCommitsBetween(previousTag, currentTag) {
  const range = previousTag ? `${previousTag}..${currentTag}` : currentTag;
  const raw = runGit(['log', '--no-merges', '--format=%H%x09%h%x09%s', range]);
  return parseGitLogOutput(raw);
}

function parseCliArgs(argv) {
  const result = {
    tag: process.env.GITHUB_REF_NAME || '',
    out: 'release-notes.md',
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--tag' && argv[i + 1]) {
      result.tag = argv[i + 1];
      i += 1;
    } else if (arg === '--out' && argv[i + 1]) {
      result.out = argv[i + 1];
      i += 1;
    }
  }
  return result;
}

function main() {
  const { tag, out } = parseCliArgs(process.argv.slice(2));
  const currentTag = tag || runGit(['describe', '--tags', '--exact-match', 'HEAD']);
  const previousTag = findPreviousTag(currentTag);
  const commits = collectCommitsBetween(previousTag, currentTag);

  const markdown = buildReleaseNotesMarkdown({
    currentTag,
    previousTag,
    commits,
    repository: process.env.GITHUB_REPOSITORY || 'yuandaowang/GitTree',
    serverUrl: process.env.GITHUB_SERVER_URL || 'https://github.com',
  });

  writeFileSync(out, markdown, 'utf8');
  process.stdout.write(markdown);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}
