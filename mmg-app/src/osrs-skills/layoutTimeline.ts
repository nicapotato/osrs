import { indexSkillGraph, methodWidth, neighborhoodIds, skillNodeSize } from "./graphIndex";
import type { SkillGraph, SkillGraphEdge, SkillGraphNode } from "./types";

export type LaidOutSkillNode = SkillGraphNode & {
  x: number;
  y: number;
  width: number;
  height: number;
  skillReq: { levelText: string } | null;
};

export type TimelineRailMark = {
  level: number;
  y: number;
  current: boolean;
};

export type TimelineHeader = {
  label: string;
  x: number;
};

export type SkillTimelineLayout = {
  nodes: LaidOutSkillNode[];
  edges: SkillGraphEdge[];
  width: number;
  height: number;
  rail: TimelineRailMark[];
  headers: TimelineHeader[];
  currentY: number | null;
  kind: "timeline" | "neighborhood";
};

const METHOD_HEIGHT = 50;
const LEVEL_GAP = 58;
const COL_GAP = 12;
const PAD_X = 96;
const PAD_Y = 28;
const WRAP_WIDTH = 860;
const SKILL_CHIP = { width: 56, height: 32 };

export function layoutSkillTimeline(
  graph: SkillGraph,
  skillId: string,
  currentLevel: number | null = null,
): SkillTimelineLayout {
  const { nodesById, outgoing } = indexSkillGraph(graph);
  const skill = nodesById.get(skillId);
  if (!skill || skill.category !== "skill") {
    throw new Error(`skill timeline: expected skill node ${skillId}`);
  }
  const methods = (outgoing.get(skillId) ?? [])
    .filter((edge) => edge.relationship_type === "unlocks")
    .map((edge) => {
      const node = nodesById.get(edge.to_node_id);
      if (!node) throw new Error(`skill timeline: missing method ${edge.to_node_id}`);
      return node;
    })
    .filter((node) => node.category === "method")
    .sort((a, b) => (a.level ?? 0) - (b.level ?? 0) || a.label.localeCompare(b.label));

  const byLevel = new Map<number, SkillGraphNode[]>();
  for (const method of methods) {
    const level = method.level;
    if (level == null) throw new Error(`skill timeline: method ${method.id} missing level`);
    const bucket = byLevel.get(level) ?? [];
    bucket.push(method);
    byLevel.set(level, bucket);
  }

  const laid: LaidOutSkillNode[] = [
    {
      ...skill,
      x: 16,
      y: PAD_Y,
      width: SKILL_CHIP.width,
      height: SKILL_CHIP.height,
      skillReq: currentLevel != null ? { levelText: String(currentLevel) } : null,
    },
  ];
  const rail: TimelineRailMark[] = [];
  let maxX = 16 + SKILL_CHIP.width;
  let y = PAD_Y;
  let currentY: number | null = null;
  const levels = [...byLevel.keys()].sort((a, b) => a - b);
  for (const level of levels) {
    const bucket = byLevel.get(level) ?? [];
    const rowY = y;
    const isCurrent =
      currentLevel != null &&
      level <= currentLevel &&
      (levels.find((next) => next > level) ?? 99) > currentLevel;
    rail.push({ level, y: rowY + METHOD_HEIGHT / 2, current: isCurrent || level === currentLevel });
    if (isCurrent || level === currentLevel) currentY = rowY;
    let x = PAD_X;
    for (const method of bucket) {
      const width = methodWidth(method.label);
      if (x > PAD_X && x + width > WRAP_WIDTH) {
        x = PAD_X;
        y += LEVEL_GAP;
      }
      laid.push({
        ...method,
        x,
        y,
        width,
        height: METHOD_HEIGHT,
        skillReq: { levelText: String(level) },
      });
      x += width + COL_GAP;
      maxX = Math.max(maxX, x);
    }
    y += LEVEL_GAP;
  }
  if (currentY == null && currentLevel != null && rail.length > 0) {
    const next = rail.find((mark) => mark.level > currentLevel);
    currentY = (next ?? rail[rail.length - 1]).y - METHOD_HEIGHT / 2;
  }
  return {
    nodes: laid,
    edges: [],
    width: Math.max(maxX + 24, 720),
    height: Math.max(y + PAD_Y, 220),
    rail,
    headers: [],
    currentY,
    kind: "timeline",
  };
}

export function layoutSkillNeighborhood(graph: SkillGraph, focusId: string): SkillTimelineLayout {
  const { nodesById, incoming, outgoing } = indexSkillGraph(graph);
  const focus = nodesById.get(focusId);
  if (!focus) throw new Error(`skill neighborhood: unknown ${focusId}`);
  const ids = neighborhoodIds(graph, focusId);
  const columns: SkillGraphNode[][] = [[], [], []];
  for (const id of ids) {
    const node = nodesById.get(id);
    if (!node) throw new Error(`skill neighborhood: missing ${id}`);
    if (id === focusId) {
      columns[1].push(node);
      continue;
    }
    if ((incoming.get(focusId) ?? []).some((edge) => edge.from_node_id === id)) {
      columns[0].push(node);
      continue;
    }
    if ((outgoing.get(focusId) ?? []).some((edge) => edge.to_node_id === id)) {
      columns[2].push(node);
      continue;
    }
    columns[node.category === "skill" ? 0 : 2].push(node);
  }
  for (const col of columns) {
    col.sort((a, b) => (a.level ?? 0) - (b.level ?? 0) || a.label.localeCompare(b.label));
  }
  const laid: LaidOutSkillNode[] = [];
  const colX = [24, 280, 620];
  let height = 80;
  for (let col = 0; col < columns.length; col += 1) {
    let y = 44;
    for (const node of columns[col]) {
      const size =
        node.category === "skill"
          ? { width: Math.max(skillNodeSize().width, methodWidth(node.label)), height: skillNodeSize().height }
          : { width: methodWidth(node.label), height: METHOD_HEIGHT };
      const reqEdge = (incoming.get(node.id) ?? []).find(
        (edge) => edge.relationship_type === "unlocks" || edge.relationship_type === "requires_skill",
      );
      laid.push({
        ...node,
        x: colX[col],
        y,
        width: size.width,
        height: size.height,
        skillReq: reqEdge?.level != null ? { levelText: String(reqEdge.level) } : null,
      });
      y += size.height + 14;
      height = Math.max(height, y);
    }
  }
  const edges = graph.edges.filter((edge) => ids.has(edge.from_node_id) && ids.has(edge.to_node_id));
  return {
    nodes: laid,
    edges,
    width: 860,
    height: height + 24,
    rail: [],
    headers: [
      { label: "Needs", x: colX[0] },
      { label: focus.category === "skill" ? "Skill" : "Method", x: colX[1] },
      { label: "Unlocks and feeds", x: colX[2] },
    ],
    currentY: null,
    kind: "neighborhood",
  };
}
