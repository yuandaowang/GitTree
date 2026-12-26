import type { BranchInfo, Project, RemoteInfo } from '../types';

export function splitRemoteBranch(ref: string, remotes: readonly Pick<RemoteInfo, 'name'>[]) {
  let remote = '';
  for (const { name } of remotes) {
    if (name.length > remote.length && ref.startsWith(name + '/')) remote = name;
  }
  if (!remote) return null;
  return { remote, branch: ref.slice(remote.length + 1) };
}

export function pullSource(current: BranchInfo | undefined, remotes: readonly RemoteInfo[]) {
  const tracked = splitRemoteBranch(current?.upstream ?? '', remotes);
  return tracked ?? {
    remote: remotes.find((r) => r.name === 'origin')?.name ?? remotes[0]?.name ?? '',
    branch: current?.name ?? '',
  };
}

/** Remote name encoded in an upstream such as `origin/main`. */
export function remoteNameFromUpstream(upstream: string | null | undefined): string | null {
  if (!upstream) return null;
  const slash = upstream.indexOf('/');
  if (slash <= 0) return null;
  const name = upstream.slice(0, slash).trim();
  return name || null;
}

/**
 * Prefer the upstream remote. Otherwise use the first configured remote
 * (`get_remotes` already returns `origin` first).
 */
export function pickOperationRemote(
  upstream: string | null | undefined,
  remotes: readonly { name: string }[]
): string | null {
  return remoteNameFromUpstream(upstream) ?? remotes.find((remote) => remote.name.trim())?.name ?? null;
}

export async function resolveProjectRemote(
  project: Pick<Project, 'localPath' | 'gitStatus'>,
  loadRemotes: (localPath: string) => Promise<readonly { name: string }[]>
): Promise<string | null> {
  const fromUpstream = remoteNameFromUpstream(project.gitStatus?.upstream);
  if (fromUpstream) return fromUpstream;
  try {
    const remotes = await loadRemotes(project.localPath);
    return pickOperationRemote(null, remotes);
  } catch {
    return null;
  }
}
