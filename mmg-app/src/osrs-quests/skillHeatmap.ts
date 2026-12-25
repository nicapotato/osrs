import { familyKey } from "./packTree";
import { difficultyBucket, difficultyRank, isCompletableNode, seriesColor } from "./questFilters";
import { requirementSetForQuests, type RequirementSet, type SkillTarget } from "./requirements";
import type { HeatmapColumnMode, HeatmapSort, QuestGraph, QuestGraphNode } from "./types";

export type HeatmapHit = {
  quest: QuestGraphNode;
  skillId: string;
  skillLabel: string;
  level: number;
  boostable: boolean;
  ironmanOnly: boolean;
};

export type HeatmapCell = {
  skillId: string;
  columnId: string;
  maxLevel: number;
  hits: HeatmapHit[];
  target: SkillTarget | null;
};

export type HeatmapColumn = {
  id: string;
  label: string;
  mode: HeatmapColumnMode;
  color: string;
  questCount: number;
  maxLevel: number;
  maxDifficultyRank: number;
  set: RequirementSet;
};

export type HeatmapRow = {
  skillId: string;
  skillLabel: string;
  skillKey: string;
  maxLevel: number;
};

export type SkillHeatmap = {
  rows: HeatmapRow[];
  columns: HeatmapColumn[];
  cells: Map<string, HeatmapCell>;
  totals: { maxLevel: number };
};

function cellKey(skillId: string, columnId: string): string {
  return `${skillId}::${columnId}`;
}

export function heatmapColumnId(node: QuestGraphNode, mode: HeatmapColumnMode): string {
  if (!isCompletableNode(node)) {
    throw new Error(`quest heatmap: expected completable node ${node.id}`);
  }
  if (mode === "series") return `series:${familyKey(node)}`;
  if (mode === "difficulty") return `difficulty:${difficultyBucket(node.difficulty)}`;
  if (mode === "quest") return node.id;
  throw new Error(`quest heatmap: unknown column mode ${mode}`);
}

export function heatmapColumnLabel(columnId: string, mode: HeatmapColumnMode, node?: QuestGraphNode): string {
  if (mode === "quest") return node?.label ?? columnId;
  const prefix = mode === "series" ? "series:" : "difficulty:";
  if (!columnId.startsWith(prefix)) {
    throw new Error(`quest heatmap: column ${columnId} does not match mode ${mode}`);
  }
  return columnId.slice(prefix.length);
}

function columnColor(label: string, mode: HeatmapColumnMode): string {
  if (mode === "difficulty") {
    if (label === "Unrated") return "#8a7048";
    const fillByName: Record<string, string> = {
      Novice: "#b7d59a",
      Intermediate: "#ead56a",
      Experienced: "#e0a24a",
      Master: "#d46a5a",
      Grandmaster: "#9b6bb8",
      Special: "#d4c4a8",
    };
    const fill = fillByName[label];
    if (!fill) throw new Error(`quest heatmap: no color for difficulty ${label}`);
    return fill;
  }
  if (mode === "quest") return "#8a7048";
  if (label === "Standalone" || label === "Miniquests" || label === "Diaries" || label === "Other") {
    return "#8a7048";
  }
  return seriesColor(label);
}

function compareName(left: string, right: string): number {
  return left.localeCompare(right);
}

export function sortHeatmap(matrix: SkillHeatmap, columnSort: HeatmapSort, rowSort: HeatmapSort): SkillHeatmap {
  const columns = matrix.columns.slice().sort((left, right) => {
    if (columnSort === "name") return compareName(left.label, right.label);
    if (columnSort === "maxLevel") {
      const byMax = right.maxLevel - left.maxLevel;
      return byMax !== 0 ? byMax : compareName(left.label, right.label);
    }
    if (columnSort === "difficulty") {
      const byRank = left.maxDifficultyRank - right.maxDifficultyRank;
      return byRank !== 0 ? byRank : compareName(left.label, right.label);
    }
    throw new Error(`quest heatmap: unknown column sort ${columnSort}`);
  });

  const rows = matrix.rows.slice().sort((left, right) => {
    if (rowSort === "name") return compareName(left.skillLabel, right.skillLabel);
    if (rowSort === "maxLevel" || rowSort === "difficulty") {
      const byMax = right.maxLevel - left.maxLevel;
      return byMax !== 0 ? byMax : compareName(left.skillLabel, right.skillLabel);
    }
    throw new Error(`quest heatmap: unknown row sort ${rowSort}`);
  });

  return { ...matrix, rows, columns };
}

export function buildSkillHeatmap(
  graph: QuestGraph,
  visibleQuestIds: Set<string>,
  mode: HeatmapColumnMode,
  ironman: boolean,
): SkillHeatmap {
  const visible = graph.nodes.filter((node) => isCompletableNode(node) && visibleQuestIds.has(node.id));
  if (visible.length === 0) {
    throw new Error("quest heatmap: no visible quests");
  }

  const groups = new Map<string, QuestGraphNode[]>();
  for (const node of visible) {
    const id = heatmapColumnId(node, mode);
    const bucket = groups.get(id) ?? [];
    bucket.push(node);
    groups.set(id, bucket);
  }

  const columns: HeatmapColumn[] = [];
  const rowsById = new Map<string, HeatmapRow>();
  const cells = new Map<string, HeatmapCell>();
  const nodesById = new Map(graph.nodes.map((node) => [node.id, node]));

  for (const [columnId, members] of groups) {
    const label = heatmapColumnLabel(columnId, mode, members[0]);
    const set = requirementSetForQuests(
      graph,
      columnId,
      label,
      members.map((node) => node.id),
      ironman,
    );
    const column: HeatmapColumn = {
      id: columnId,
      label,
      mode,
      color: columnColor(label, mode),
      questCount: members.length,
      maxLevel: set.skills.reduce((max, skill) => Math.max(max, skill.level), 0),
      maxDifficultyRank: members.reduce((max, node) => Math.max(max, difficultyRank(node.difficulty)), 0),
      set,
    };
    columns.push(column);

    for (const skill of set.skills) {
      const row = rowsById.get(skill.skillId) ?? {
        skillId: skill.skillId,
        skillLabel: skill.skillLabel,
        skillKey: skill.skillKey,
        maxLevel: 0,
      };
      row.maxLevel = Math.max(row.maxLevel, skill.level);
      rowsById.set(skill.skillId, row);
      const hits: HeatmapHit[] = skill.sources
        .filter((source) => source.level === skill.level)
        .map((source) => {
          const quest = nodesById.get(source.questId);
          if (!quest) throw new Error(`quest heatmap: missing source quest ${source.questId}`);
          return {
            quest,
            skillId: skill.skillId,
            skillLabel: skill.skillLabel,
            level: source.level,
            boostable: skill.boostable,
            ironmanOnly: skill.ironmanOnly,
          };
        });
      cells.set(cellKey(skill.skillId, columnId), {
        skillId: skill.skillId,
        columnId,
        maxLevel: skill.level,
        hits,
        target: skill,
      });
    }
  }

  return {
    rows: [...rowsById.values()],
    columns,
    cells,
    totals: {
      maxLevel: [...rowsById.values()].reduce((max, row) => Math.max(max, row.maxLevel), 0),
    },
  };
}

export function heatmapCellAt(matrix: SkillHeatmap, skillId: string, columnId: string): HeatmapCell | null {
  return matrix.cells.get(cellKey(skillId, columnId)) ?? null;
}

export function hitsForSelection(
  matrix: SkillHeatmap,
  selection: { kind: "cell"; skillId: string; columnId: string } | { kind: "row"; skillId: string } | { kind: "column"; columnId: string },
): HeatmapHit[] {
  if (selection.kind === "cell") {
    return heatmapCellAt(matrix, selection.skillId, selection.columnId)?.hits ?? [];
  }
  if (selection.kind === "row") {
    const hits: HeatmapHit[] = [];
    for (const column of matrix.columns) {
      const cell = heatmapCellAt(matrix, selection.skillId, column.id);
      if (cell) hits.push(...cell.hits);
    }
    return hits;
  }
  const hits: HeatmapHit[] = [];
  for (const row of matrix.rows) {
    const cell = heatmapCellAt(matrix, row.skillId, selection.columnId);
    if (cell) hits.push(...cell.hits);
  }
  return hits;
}
