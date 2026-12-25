import { isCompletableNode } from "./questFilters";
import { indexGraph, neighborhoodIds, questNodeHeight, questNodeWidth, SKILL_CHIP_SIZE, skillReqForNode } from "./neighborhood";
import type { QuestGraph, QuestGraphEdge, QuestGraphNode } from "./types";

export type NetworkSubgraph = {
  nodes: QuestGraphNode[];
  edges: QuestGraphEdge[];
};

export const FORCE_DEFAULT_SERIES = "Mahjarrat";

function isReqNode(node: QuestGraphNode): boolean {
  return (
    node.category === "skill" ||
    node.category === "quest_points" ||
    node.category === "kudos" ||
    node.category === "resource" ||
    node.category === "combat"
  );
}

export function networkNodeSize(
  node: QuestGraphNode,
  skillLevelText?: string | null,
): { width: number; height: number } {
  if (node.category === "skill") {
    const extra = skillLevelText && skillLevelText.length > 2 ? 8 : 0;
    return { width: SKILL_CHIP_SIZE.width + extra, height: SKILL_CHIP_SIZE.height };
  }
  if (isReqNode(node)) return { width: questNodeWidth(node.label), height: questNodeHeight(node.category) };
  return { width: questNodeWidth(node.label), height: questNodeHeight(node.category) };
}

export function forceScopeReady(series: string, isolatedId: string | null): boolean {
  return Boolean(series) || Boolean(isolatedId);
}

export function networkSubgraph(
  graph: QuestGraph,
  questIds: Set<string>,
  isolatedId: string | null,
  includeSkills = true,
): NetworkSubgraph {
  const nodesById = new Map(graph.nodes.map((node) => [node.id, node]));
  const hood = isolatedId ? neighborhoodIds(graph, isolatedId) : null;

  const selected = new Set<string>();
  for (const node of graph.nodes) {
    if (isCompletableNode(node)) {
      if (!questIds.has(node.id)) continue;
      if (hood && !hood.has(node.id)) continue;
      selected.add(node.id);
    }
  }
  if (isolatedId) {
    const focus = nodesById.get(isolatedId);
    if (!focus) throw new Error(`quest network: unknown isolate ${isolatedId}`);
    selected.add(isolatedId);
  }

  for (const edge of graph.edges) {
    if (edge.relationship_type !== "requires_skill") continue;
    if (!selected.has(edge.to_node_id)) continue;
    const source = nodesById.get(edge.from_node_id);
    if (!source) throw new Error(`quest network: missing skill source ${edge.from_node_id}`);
    if (!isReqNode(source)) continue;
    if (source.category === "skill" && !includeSkills) continue;
    selected.add(source.id);
  }

  const nodes = graph.nodes.filter((node) => selected.has(node.id));
  const edges = graph.edges.filter(
    (edge) => selected.has(edge.from_node_id) && selected.has(edge.to_node_id),
  );
  return { nodes, edges };
}

export function dependencyDepths(nodes: QuestGraphNode[], edges: QuestGraphEdge[]): Map<string, number> {
  const completable = new Set(nodes.filter(isCompletableNode).map((node) => node.id));
  const incoming = new Map<string, string[]>();
  for (const id of completable) incoming.set(id, []);
  for (const edge of edges) {
    if (edge.relationship_type !== "requires_quest") continue;
    if (!completable.has(edge.from_node_id) || !completable.has(edge.to_node_id)) continue;
    incoming.get(edge.to_node_id)?.push(edge.from_node_id);
  }
  const depth = new Map<string, number>();
  const visiting = new Set<string>();

  function walk(id: string): number {
    const cached = depth.get(id);
    if (cached != null) return cached;
    if (visiting.has(id)) return 0;
    visiting.add(id);
    let best = 0;
    for (const parent of incoming.get(id) ?? []) {
      best = Math.max(best, walk(parent) + 1);
    }
    visiting.delete(id);
    depth.set(id, best);
    return best;
  }

  for (const id of completable) walk(id);
  return depth;
}

export function externalPrerequisiteCounts(
  graph: QuestGraph,
  visibleIds: Set<string>,
): Map<string, number> {
  const { nodesById, incoming } = indexGraph(graph);
  const counts = new Map<string, number>();
  for (const id of visibleIds) {
    const node = nodesById.get(id);
    if (!node || !isCompletableNode(node)) continue;
    let count = 0;
    for (const edge of incoming.get(id) ?? []) {
      if (edge.relationship_type !== "requires_quest") continue;
      const source = nodesById.get(edge.from_node_id);
      if (!source || !isCompletableNode(source)) continue;
      if (!visibleIds.has(source.id)) count += 1;
    }
    if (count > 0) counts.set(id, count);
  }
  return counts;
}

export function layeredForcePositions(
  nodes: QuestGraphNode[],
  edges: QuestGraphEdge[],
  viewWidth: number,
  viewHeight: number,
): Map<string, { x: number; y: number }> {
  const depths = dependencyDepths(nodes, edges);
  const maxDepth = Math.max(0, ...depths.values());
  const rows = new Map<number, QuestGraphNode[]>();
  const skills: QuestGraphNode[] = [];
  const others: QuestGraphNode[] = [];
  for (const node of nodes) {
    if (node.category === "skill" || isReqNode(node)) {
      if (node.category === "skill") skills.push(node);
      else others.push(node);
      continue;
    }
    const depth = depths.get(node.id) ?? 0;
    const bucket = rows.get(depth) ?? [];
    bucket.push(node);
    rows.set(depth, bucket);
  }

  const positions = new Map<string, { x: number; y: number }>();
  const top = 90;
  const bottom = viewHeight - 90;
  const span = Math.max(1, maxDepth);
  for (const [depth, members] of rows) {
    members.sort((left, right) => left.label.localeCompare(right.label));
    const y = bottom - ((bottom - top) * depth) / span;
    members.forEach((node, index) => {
      const x = ((index + 1) / (members.length + 1)) * (viewWidth * 0.72) + viewWidth * 0.22;
      positions.set(node.id, { x, y });
    });
  }
  skills.sort((left, right) => left.label.localeCompare(right.label));
  skills.forEach((node, index) => {
    positions.set(node.id, {
      x: 70,
      y: 80 + index * 36,
    });
  });
  others.forEach((node, index) => {
    positions.set(node.id, {
      x: 70,
      y: 80 + (skills.length + index) * 36,
    });
  });
  return positions;
}

export function skillChipForNetwork(
  node: QuestGraphNode,
  edges: QuestGraphEdge[],
  isolatedId: string | null,
  visibleIds: Set<string>,
) {
  return skillReqForNode(node, edges, isolatedId ?? "", visibleIds);
}
