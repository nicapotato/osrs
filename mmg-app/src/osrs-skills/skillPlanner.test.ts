import { describe, expect, test } from "bun:test";

import { FORCE_DEFAULT_SKILL, forceScopeReady, layeredForcePositions } from "./layoutNetwork";
import { layoutSkillTimeline } from "./layoutTimeline";
import { buildSkillMethodHeatmap, heatmapCellAt } from "./skillMethodHeatmap";
import { rankMethod, skillTargetsForMethods, sortMethodRanks } from "./skillRequirements";
import { remainingXp, xpForLevel } from "../osrs-quests/skillXp";
import type { SkillGraph } from "./types";

const graph: SkillGraph = {
  title: "OSRS Skill Method Graph",
  source: {
    skill_calc_pages: [],
    level_up_pages: [],
    bucket: "recipe",
    fetched_at: "2026-12-25T00:00:00Z",
    license: "test",
  },
  nodes: [
    { id: "skill:woodcutting", label: "Woodcutting", category: "skill", skill_key: "Woodcutting" },
    { id: "skill:fletching", label: "Fletching", category: "skill", skill_key: "Fletching" },
    {
      id: "method:logs",
      label: "Logs",
      category: "method",
      primary_skill: "Woodcutting",
      level: 1,
      method_type: "Unlock",
      cross_skill_count: 1,
    },
    {
      id: "method:willow",
      label: "Willow logs",
      category: "method",
      primary_skill: "Woodcutting",
      level: 30,
      method_type: "Unlock",
      cross_skill_count: 1,
    },
    {
      id: "method:shortbow",
      label: "Willow shortbow",
      category: "method",
      primary_skill: "Fletching",
      level: 35,
      method_type: "Recipe",
      cross_skill_count: 2,
    },
    {
      id: "method:orphan",
      label: "Orphan method",
      category: "method",
      primary_skill: "Woodcutting",
      level: 40,
      method_type: "Unlock",
      cross_skill_count: 1,
    },
  ],
  edges: [
    { id: "u:logs", from_node_id: "skill:woodcutting", to_node_id: "method:logs", relationship_type: "unlocks", level: 1 },
    { id: "u:willow", from_node_id: "skill:woodcutting", to_node_id: "method:willow", relationship_type: "unlocks", level: 30 },
    { id: "u:shortbow", from_node_id: "skill:fletching", to_node_id: "method:shortbow", relationship_type: "unlocks", level: 35 },
    {
      id: "r:shortbow:wc",
      from_node_id: "skill:woodcutting",
      to_node_id: "method:shortbow",
      relationship_type: "requires_skill",
      level: 30,
    },
  ],
};

const profile = {
  username: "zezima",
  displayName: "Zezima",
  playerType: "regular" as const,
  combatLevel: 3,
  fetchedAt: "",
  snapshotCreatedAt: null,
  womUpdatedAt: null,
  skills: [
    { skillKey: "Woodcutting", womMetric: "woodcutting", level: 20, experience: 4470, rank: 1 },
    { skillKey: "Fletching", womMetric: "fletching", level: 10, experience: 1154, rank: 1 },
  ],
};

describe("skill requirements", () => {
  test("method targets keep the highest required level", () => {
    const targets = skillTargetsForMethods(graph, ["method:willow", "method:shortbow"]);
    expect(targets.find((skill) => skill.skillKey === "Woodcutting")?.level).toBe(30);
    expect(targets.find((skill) => skill.skillKey === "Fletching")?.level).toBe(35);
  });

  test("partial xp uses actual experience", () => {
    const willow = graph.nodes.find((node) => node.id === "method:willow");
    if (!willow) throw new Error("missing willow");
    const rank = rankMethod(graph, willow, profile);
    expect(rank.missingLevels).toBe(10);
    expect(rank.remainingXp).toBe(remainingXp(4470, 30));
    expect(rank.skillReady).toBe(false);
  });

  test("missing profile data and incomplete methods are not ranked as free", () => {
    const willow = graph.nodes.find((node) => node.id === "method:willow");
    const orphan = graph.nodes.find((node) => node.id === "method:orphan");
    if (!willow || !orphan) throw new Error("missing method");
    expect(rankMethod(graph, willow, null).remainingXp).toBeNull();
    const incomplete = rankMethod(graph, orphan, profile);
    expect(incomplete.incomplete).toBe(true);
    expect(incomplete.remainingXp).toBeNull();
    const sorted = sortMethodRanks([incomplete, rankMethod(graph, willow, profile)], "xp");
    expect(sorted[0]?.id).toBe("method:willow");
    expect(sorted[1]?.incomplete).toBe(true);
  });
});

describe("skill heatmap", () => {
  test("cells store max required levels", () => {
    const methods = graph.nodes.filter((node) => node.category === "method" && node.id !== "method:orphan");
    const matrix = buildSkillMethodHeatmap(graph, methods, "skill");
    const cell = heatmapCellAt(matrix, "Woodcutting", "skill:Fletching");
    expect(cell?.maxLevel).toBe(30);
    expect(matrix.rows.find((row) => row.skillKey === "Woodcutting")?.maxLevel).toBe(30);
    expect(matrix.totals.maxLevel).toBe(35);
  });
});

describe("skill timeline", () => {
  test("packs occupied levels and omits fan edges", () => {
    const layout = layoutSkillTimeline(graph, "skill:woodcutting", 20);
    const levels = layout.rail.map((mark) => mark.level);
    expect(levels).toEqual([1, 30]);
    expect(layout.edges).toHaveLength(0);
    expect(layout.height).toBeLessThan(400);
    const logs = layout.nodes.find((node) => node.id === "method:logs");
    const willow = layout.nodes.find((node) => node.id === "method:willow");
    expect((willow?.y ?? 0) > (logs?.y ?? 0)).toBe(true);
    expect(layout.currentY).not.toBeNull();
  });
});

describe("skill force layout", () => {
  test("requires a skill or isolate", () => {
    expect(forceScopeReady("", null)).toBe(false);
    expect(forceScopeReady(FORCE_DEFAULT_SKILL, null)).toBe(true);
  });

  test("higher method levels sit above lower ones", () => {
    const nodes = graph.nodes.filter((node) => node.id === "method:logs" || node.id === "method:willow");
    const positions = layeredForcePositions(nodes, 1000, 800);
    expect((positions.get("method:willow")?.y ?? 0) < (positions.get("method:logs")?.y ?? 0)).toBe(true);
  });
});

describe("skill xp table", () => {
  test("level 2 needs 83 xp", () => {
    expect(xpForLevel(2)).toBe(83);
  });
});
