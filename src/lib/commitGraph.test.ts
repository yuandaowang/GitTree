import { describe, expect, it } from 'vitest';
import type { GraphNode } from '../types';
import { UNCOMMITTED_COMMIT_ID, buildDisplayGraphNodes, hasIncomingEdgeFromAbove } from './commitGraph';

function node(id: string, lane: number): GraphNode {
  return {
    commit: {
      id,
      shortId: id,
      authorName: 'Ada',
      authorEmail: 'ada@example.com',
      timestamp: 1,
      summary: id,
      message: '',
      parentIds: [],
    },
    lane,
    edges: [],
    passThroughLanes: [],
  };
}

const labels = { summaryLabel: 'Uncommitted', authorLabel: 'You', shortIdLabel: '*' };

describe('buildDisplayGraphNodes', () => {
  it('leaves a clean graph unchanged', () => {
    const graph = [node('head', 0)];
    expect(buildDisplayGraphNodes({ graphNodes: graph, files: [], branches: [], ...labels })).toBe(graph);
  });

  it('connects the uncommitted row to HEAD when HEAD is the first commit', () => {
    const [uncommitted, head] = buildDisplayGraphNodes({
      graphNodes: [node('abc', 1)],
      files: [{ path: 'a.ts', oldPath: null, status: 'modified', isStaged: false }],
      branches: [
        {
          name: 'main',
          isCurrent: true,
          isRemote: false,
          upstream: null,
          commitId: 'abc',
          commitSummary: 'head',
          commitTime: 1,
        },
      ],
      ...labels,
    });
    expect(uncommitted.commit.id).toBe(UNCOMMITTED_COMMIT_ID);
    expect(uncommitted.lane).toBe(1);
    expect(uncommitted.edges).toEqual([{ fromLane: 1, toLane: 1 }]);
    expect(hasIncomingEdgeFromAbove(uncommitted, head)).toBe(true);
  });

  it('routes around lanes that are occupied above HEAD', () => {
    const rows = buildDisplayGraphNodes({
      graphNodes: [node('other', 0), node('head', 0)],
      files: [{ path: 'a.ts', oldPath: null, status: 'added', isStaged: true }],
      branches: [
        {
          name: 'main',
          isCurrent: true,
          isRemote: false,
          upstream: null,
          commitId: 'head',
          commitSummary: 'head',
          commitTime: 1,
        },
      ],
      ...labels,
    });
    expect(rows[0].lane).toBe(1);
    expect(rows[1].uncommittedPassThroughLane).toBe(1);
    expect(rows[2].uncommittedIncomingFromLane).toBe(1);
    expect(hasIncomingEdgeFromAbove(rows[1], rows[2])).toBe(false);
  });
});
