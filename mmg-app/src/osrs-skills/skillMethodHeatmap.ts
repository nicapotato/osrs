import { skillColor } from "./skillColors";
import { skillTargetsForMethods, type SkillReqTarget } from "./skillRequirements";
import type { SkillGraph, SkillGraphNode, SkillHeatmapColumns } from "./types";

export type SkillHeatmapHit = {
  method: SkillGraphNode;
  skillKey: string;
  skillLabel: string;
  level: number;
};

export type SkillHeatmapCell = {
  skillKey: string;
  columnId: string;
  maxLevel: number;
  hits: SkillHeatmapHit[];
};

export type SkillHeatmapColumn = {
  id: string;
  label: string;
  color: string;
  methodCount: number;
  maxLevel: number;
};

export type SkillHeatmapRow = {
  skillKey: string;
  skillLabel: string;
  maxLevel: number;
};

export type SkillMethodHeatmap = {
  rows: SkillHeatmapRow[];
  columns: SkillHeatmapColumn[];
  cells: Map<string, SkillHeatmapCell>;
  totals: { maxLevel: number };
};

function cellKey(skillKey: string, columnId: string): string {
  return `${skillKey}::${columnId}`;
}

export function heatmapColumnId(method: SkillGraphNode, mode: SkillHeatmapColumns): string {
  if (method.category !== "method") {
    throw new Error(`skill heatmap: expected method ${method.id}`);
  }
  if (mode === "skill") return `skill:${method.primary_skill ?? "Other"}`;
  if (mode === "methodType") return `type:${method.method_type ?? "Other"}`;
  throw new Error(`skill heatmap: unknown column mode ${mode}`);
}

export function heatmapColumnLabel(columnId: string, mode: SkillHeatmapColumns): string {
  const prefix = mode === "skill" ? "skill:" : "type:";
  if (!columnId.startsWith(prefix)) {
    throw new Error(`skill heatmap: column ${columnId} does not match mode ${mode}`);
  }
  return columnId.slice(prefix.length);
}

export function buildSkillMethodHeatmap(
  graph: SkillGraph,
  methods: SkillGraphNode[],
  mode: SkillHeatmapColumns,
): SkillMethodHeatmap {
  const groups = new Map<string, SkillGraphNode[]>();
  for (const method of methods) {
    if (method.category !== "method") continue;
    const id = heatmapColumnId(method, mode);
    const bucket = groups.get(id) ?? [];
    bucket.push(method);
    groups.set(id, bucket);
  }

  const columns: SkillHeatmapColumn[] = [];
  const rowsByKey = new Map<string, SkillHeatmapRow>();
  const cells = new Map<string, SkillHeatmapCell>();
  const nodesById = new Map(graph.nodes.map((node) => [node.id, node]));

  for (const [columnId, members] of groups) {
    const label = heatmapColumnLabel(columnId, mode);
    const targets = skillTargetsForMethods(
      graph,
      members.map((method) => method.id),
    );
    columns.push({
      id: columnId,
      label,
      color: mode === "skill" ? skillColor(label) : "#8a7048",
      methodCount: members.length,
      maxLevel: targets.reduce((max, skill) => Math.max(max, skill.level), 0),
    });
    for (const skill of targets) {
      const row = rowsByKey.get(skill.skillKey) ?? {
        skillKey: skill.skillKey,
        skillLabel: skill.skillLabel,
        maxLevel: 0,
      };
      row.maxLevel = Math.max(row.maxLevel, skill.level);
      rowsByKey.set(skill.skillKey, row);
      const hits: SkillHeatmapHit[] = skill.sources
        .filter((source) => source.level === skill.level)
        .map((source) => {
          const method = nodesById.get(source.methodId);
          if (!method) throw new Error(`skill heatmap: missing method ${source.methodId}`);
          return {
            method,
            skillKey: skill.skillKey,
            skillLabel: skill.skillLabel,
            level: source.level,
          };
        });
      cells.set(cellKey(skill.skillKey, columnId), {
        skillKey: skill.skillKey,
        columnId,
        maxLevel: skill.level,
        hits,
      });
    }
  }

  const rows = [...rowsByKey.values()].sort(
    (left, right) => right.maxLevel - left.maxLevel || left.skillLabel.localeCompare(right.skillLabel),
  );
  columns.sort((left, right) => right.maxLevel - left.maxLevel || left.label.localeCompare(right.label));
  return {
    rows,
    columns,
    cells,
    totals: { maxLevel: rows.reduce((max, row) => Math.max(max, row.maxLevel), 0) },
  };
}

export function heatmapCellAt(matrix: SkillMethodHeatmap, skillKey: string, columnId: string): SkillHeatmapCell | null {
  return matrix.cells.get(cellKey(skillKey, columnId)) ?? null;
}

export function hitsForSelection(
  matrix: SkillMethodHeatmap,
  selection: { kind: "cell"; skillKey: string; columnId: string } | { kind: "row"; skillKey: string } | { kind: "column"; columnId: string },
): SkillHeatmapHit[] {
  if (selection.kind === "cell") {
    return heatmapCellAt(matrix, selection.skillKey, selection.columnId)?.hits ?? [];
  }
  if (selection.kind === "row") {
    const hits: SkillHeatmapHit[] = [];
    for (const column of matrix.columns) {
      const cell = heatmapCellAt(matrix, selection.skillKey, column.id);
      if (cell) hits.push(...cell.hits);
    }
    return hits;
  }
  const hits: SkillHeatmapHit[] = [];
  for (const row of matrix.rows) {
    const cell = heatmapCellAt(matrix, row.skillKey, selection.columnId);
    if (cell) hits.push(...cell.hits);
  }
  return hits;
}

export function maxNeededTargets(matrix: SkillMethodHeatmap): SkillReqTarget[] {
  return matrix.rows.map((row) => ({
    skillKey: row.skillKey,
    skillLabel: row.skillLabel,
    level: row.maxLevel,
    sources: [],
  }));
}
