import { indexSkillGraph, methodWidth, neighborhoodIds } from "./graphIndex";
import { methodMatchesFilters, type SkillFilters } from "./skillFilters";
import type { SkillGraph, SkillGraphEdge, SkillGraphNode } from "./types";

export type SkillNetworkSubgraph = {
  nodes: SkillGraphNode[];
  edges: SkillGraphEdge[];
};

export const FORCE_DEFAULT_SKILL = "Woodcutting";
export const SKILL_CHIP_SIZE = { width: 52, height: 28 };

export function forceScopeReady(skill: string, isolatedId: string | null): boolean {
  return Boolean(skill) || Boolean(isolatedId);
}

export function networkNodeSize(node: SkillGraphNode): { width: number; height: number } {
  if (node.category === "skill") return SKILL_CHIP_SIZE;
  return { width: methodWidth(node.label), height: 50 };
}

export function skillChipLevel(
  node: SkillGraphNode,
  edges: SkillGraphEdge[],
  visibleIds: Set<string>,
): string | null {
  if (node.category !== "skill") return null;
  let max = 0;
  for (const edge of edges) {
    if (edge.from_node_id !== node.id) continue;
    if (edge.relationship_type !== "unlocks" && edge.relationship_type !== "requires_skill") continue;
    if (!visibleIds.has(edge.to_node_id) || edge.level == null) continue;
    max = Math.max(max, edge.level);
  }
  return max > 0 ? String(max) : null;
}

export function layeredForcePositions(
  nodes: SkillGraphNode[],
  viewWidth: number,
  viewHeight: number,
): Map<string, { x: number; y: number }> {
  const skills = nodes.filter((node) => node.category === "skill").sort((left, right) => left.label.localeCompare(right.label));
  const methods = nodes.filter((node) => node.category === "method");
  const levels = [...new Set(methods.map((node) => node.level ?? 1))].sort((a, b) => a - b);
  const maxIndex = Math.max(1, levels.length - 1);
  const positions = new Map<string, { x: number; y: number }>();
  skills.forEach((node, index) => {
    positions.set(node.id, { x: 80, y: 70 + index * 36 });
  });
  for (const level of levels) {
    const members = methods
      .filter((node) => (node.level ?? 1) === level)
      .sort((left, right) => left.label.localeCompare(right.label));
    const row = levels.indexOf(level);
    const y = viewHeight - 90 - ((viewHeight - 180) * row) / maxIndex;
    members.forEach((node, index) => {
      const x = ((index + 1) / (members.length + 1)) * (viewWidth * 0.72) + viewWidth * 0.22;
      positions.set(node.id, { x, y });
    });
  }
  return positions;
}

export function skillNetworkSubgraph(
  graph: SkillGraph,
  filters: SkillFilters,
  isolatedId: string | null,
): SkillNetworkSubgraph {
  const { nodesById } = indexSkillGraph(graph);
  const selected = new Set<string>();
  for (const node of graph.nodes) {
    if (node.category !== "method") continue;
    if (!methodMatchesFilters(node, filters)) continue;
    selected.add(node.id);
  }
  if (isolatedId) {
    const focus = nodesById.get(isolatedId);
    if (!focus) throw new Error(`skill network: unknown isolate ${isolatedId}`);
    const hood = neighborhoodIds(graph, isolatedId);
    for (const id of [...selected]) {
      if (!hood.has(id)) selected.delete(id);
    }
    selected.add(isolatedId);
  }
  for (const edge of graph.edges) {
    if (edge.relationship_type === "feeds") continue;
    if (!selected.has(edge.to_node_id)) continue;
    const source = nodesById.get(edge.from_node_id);
    if (!source) throw new Error(`skill network: missing source ${edge.from_node_id}`);
    if (source.category === "skill") selected.add(source.id);
  }
  const nodes = graph.nodes.filter((node) => selected.has(node.id));
  const edges = graph.edges.filter((edge) => selected.has(edge.from_node_id) && selected.has(edge.to_node_id));
  return { nodes, edges };
}
