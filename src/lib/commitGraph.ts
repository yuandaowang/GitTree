import type { BranchInfo, FileChange, GraphNode } from '../types';

export const UNCOMMITTED_COMMIT_ID = '__UNCOMMITTED__';

export interface DisplayGraphNode extends GraphNode {
  isUncommitted?: boolean;
  /** Lane passing straight through this row solely to connect the Uncommitted node down to HEAD. */
  uncommittedPassThroughLane?: number;
  /** When HEAD sits below occupied lanes, route the Uncommitted connector from this lane at y=0 into HEAD's node. */
  uncommittedIncomingFromLane?: number;
}

export function isUncommittedNodeId(id: string | null | undefined): boolean {
  return id === UNCOMMITTED_COMMIT_ID;
}

export interface BuildDisplayGraphOptions {
  graphNodes: GraphNode[];
  files: FileChange[];
  branches: BranchInfo[];
  summaryLabel: string;
  authorLabel: string;
  shortIdLabel: string;
}

function isLaneOccupiedInRange(nodes: GraphNode[], endExclusive: number, targetLane: number): boolean {
  for (let i = 0; i < endExclusive; i++) {
    const n = nodes[i];
    if (n.lane === targetLane) return true;
    if (n.passThroughLanes.includes(targetLane)) return true;
    if (n.edges.some((e) => e.fromLane === targetLane || e.toLane === targetLane)) {
      return true;
    }
  }
  return false;
}

function findFirstFreeLaneInRange(nodes: GraphNode[], endExclusive: number): number {
  let candidate = 0;
  while (isLaneOccupiedInRange(nodes, endExclusive, candidate)) {
    candidate += 1;
  }
  return candidate;
}

/**
 * Prepends a synthetic "Uncommitted changes" node at row 0 when the working tree / index has
 * pending changes, connecting it visually down to the current HEAD commit node.
 */
export function buildDisplayGraphNodes({
  graphNodes,
  files,
  branches,
  summaryLabel,
  authorLabel,
  shortIdLabel,
}: BuildDisplayGraphOptions): DisplayGraphNode[] {
  if (files.length === 0) {
    return graphNodes;
  }

  const currentBranch = branches.find((b) => b.isCurrent) ?? null;
  const headCommitId = currentBranch?.commitId || null;
  const headIndex = headCommitId
    ? graphNodes.findIndex((n) => n.commit.id === headCommitId)
    : -1;

  const makeUncommittedNode = (lane: number, targetLane: number | null): DisplayGraphNode => ({
    commit: {
      id: UNCOMMITTED_COMMIT_ID,
      shortId: shortIdLabel,
      authorName: authorLabel,
      authorEmail: '',
      timestamp: 0,
      summary: summaryLabel,
      message: '',
      parentIds: headCommitId ? [headCommitId] : [],
    },
    lane,
    edges: targetLane === null ? [] : [{ fromLane: lane, toLane: targetLane }],
    passThroughLanes: [],
    isUncommitted: true,
  });

  // Unborn repo or HEAD is outside the currently loaded slice
  if (headIndex === -1) {
    return [makeUncommittedNode(0, null), ...graphNodes];
  }

  // Common case: HEAD is already row 0
  if (headIndex === 0) {
    const headLane = graphNodes[0].lane;
    return [makeUncommittedNode(headLane, headLane), ...graphNodes];
  }

  // HEAD is further down because other branches have newer commits above it.
  const headLane = graphNodes[headIndex].lane;
  const headLaneOccupied = isLaneOccupiedInRange(graphNodes, headIndex, headLane);

  if (!headLaneOccupied) {
    const prefix = graphNodes.slice(0, headIndex).map<DisplayGraphNode>((n) => ({
      ...n,
      uncommittedPassThroughLane: headLane,
    }));
    return [
      makeUncommittedNode(headLane, headLane),
      ...prefix,
      ...graphNodes.slice(headIndex),
    ];
  }

  // Head's lane is occupied above HEAD; route along a free lane and curve into HEAD.
  const freeLane = findFirstFreeLaneInRange(graphNodes, headIndex);
  const prefix = graphNodes.slice(0, headIndex).map<DisplayGraphNode>((n) => ({
    ...n,
    uncommittedPassThroughLane: freeLane,
  }));
  const headRow: DisplayGraphNode = {
    ...graphNodes[headIndex],
    uncommittedIncomingFromLane: freeLane,
  };

  return [
    makeUncommittedNode(freeLane, freeLane),
    ...prefix,
    headRow,
    ...graphNodes.slice(headIndex + 1),
  ];
}

/**
 * Determines whether a graph row's node receives a connecting line from the row directly above it.
 */
export function hasIncomingEdgeFromAbove(
  prevNode: DisplayGraphNode | undefined,
  node: DisplayGraphNode
): boolean {
  if (!prevNode) return false;
  if (node.uncommittedIncomingFromLane !== undefined) return false;
  return (
    prevNode.edges.some((e) => e.toLane === node.lane) ||
    prevNode.passThroughLanes.includes(node.lane) ||
    prevNode.uncommittedPassThroughLane === node.lane
  );
}
