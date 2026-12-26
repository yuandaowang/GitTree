import { describe, expect, it, vi } from 'vitest';
import { pickOperationRemote, pullSource, remoteNameFromUpstream, resolveProjectRemote } from './gitRemote';

describe('remote selection', () => {
  it('keeps the entire tracked branch name and chooses the longest configured remote prefix', () => {
    const remotes = ['team', 'team/fork', 'origin'].map((name) => ({ name, url: name }));
    const local = { name: 'work', upstream: 'team/fork/topic/one', isCurrent: true,
      isRemote: false, commitId: 'a', commitTime: 0, commitSummary: '' };
    expect(pullSource(local, remotes)).toEqual({ remote: 'team/fork', branch: 'topic/one' });
    expect(pullSource({ ...local, upstream: null }, remotes)).toEqual({ remote: 'origin', branch: 'work' });
    expect(pullSource(local, [])).toEqual({ remote: '', branch: 'work' });
  });
  it('reads the remote name from an upstream', () => {
    expect(remoteNameFromUpstream('upstream/feature/one')).toBe('upstream');
    expect(remoteNameFromUpstream('main')).toBeNull();
    expect(remoteNameFromUpstream(null)).toBeNull();
  });

  it('falls back to the first configured remote when there is no upstream', () => {
    expect(pickOperationRemote(null, [{ name: 'origin' }, { name: 'upstream' }])).toBe('origin');
    expect(pickOperationRemote('fork/main', [{ name: 'origin' }])).toBe('fork');
    expect(pickOperationRemote(null, [])).toBeNull();
  });

  it('does not list remotes when the upstream already names one', async () => {
    const loadRemotes = vi.fn();
    const remote = await resolveProjectRemote(
      {
        localPath: '/repo',
        gitStatus: {
          isRepo: true,
          currentBranch: 'main',
          unpushedCommits: 0,
          behindCommits: 0,
          uncommittedFiles: 0,
          hasRemote: true,
          upstream: 'upstream/main',
          remoteUrl: null,
          lastChecked: '',
        },
      },
      loadRemotes
    );
    expect(remote).toBe('upstream');
    expect(loadRemotes).not.toHaveBeenCalled();
  });

  it('uses the remote list when the branch has no upstream', async () => {
    const remote = await resolveProjectRemote(
      { localPath: '/repo', gitStatus: null },
      async () => [{ name: 'origin' }]
    );
    expect(remote).toBe('origin');
  });
});
