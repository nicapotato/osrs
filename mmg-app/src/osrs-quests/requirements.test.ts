import { describe, expect, test } from "bun:test";

import { dependencyDepths, forceScopeReady, layeredForcePositions } from "./layoutNetwork";
import {
  completionClosure,
  gapsForTargets,
  rankGoal,
  requirementSetForQuests,
  skillTargetsForQuests,
  sortGoalRanks,
} from "./requirements";
import { remainingXp, xpForLevel } from "./skillXp";
import type { QuestGraph } from "./types";

const graph: QuestGraph = {
  title: "OSRS Quest Dependency Graph",
  source: {
    questreq_page: "Module:Questreq/data",
    quest_list_page: "Quests/List",
    fetched_at: "2026-12-25T00:00:00Z",
    license: "test",
  },
  nodes: [
    { id: "quest:start", label: "Start", category: "quest", series: "Mahjarrat" },
    { id: "quest:end", label: "End", category: "quest", series: "Mahjarrat" },
    { id: "quest:side", label: "Side", category: "quest", series: "Other" },
    { id: "skill:agility", label: "Agility", category: "skill", skill_key: "Agility" },
    { id: "skill:magic", label: "Magic", category: "skill", skill_key: "Magic" },
  ],
  edges: [
    { id: "eq:start:end", from_node_id: "quest:start", to_node_id: "quest:end", relationship_type: "requires_quest" },
    { id: "eq:side:end:started", from_node_id: "quest:side", to_node_id: "quest:end", relationship_type: "requires_quest", started_only: true },
    { id: "es:agility:start:40", from_node_id: "skill:agility", to_node_id: "quest:start", relationship_type: "requires_skill", level: 40 },
    { id: "es:agility:end:70", from_node_id: "skill:agility", to_node_id: "quest:end", relationship_type: "requires_skill", level: 70 },
    { id: "es:magic:side:66", from_node_id: "skill:magic", to_node_id: "quest:side", relationship_type: "requires_skill", level: 66 },
  ],
};

describe("skill xp", () => {
  test("level 2 needs 83 xp", () => {
    expect(xpForLevel(1)).toBe(0);
    expect(xpForLevel(2)).toBe(83);
    expect(remainingXp(50, 2)).toBe(33);
  });
});

describe("requirements", () => {
  test("shared maxima use the highest prerequisite once", () => {
    const targets = skillTargetsForQuests(graph, ["quest:end"], false);
    const agility = targets.find((skill) => skill.skillKey === "Agility");
    expect(agility?.level).toBe(70);
    expect(targets.some((skill) => skill.skillKey === "Magic")).toBe(false);
    expect(completionClosure(graph, ["quest:end"]).has("quest:side")).toBe(false);
  });

  test("partial xp uses actual experience", () => {
    const set = requirementSetForQuests(graph, "quest:end", "End", ["quest:end"], false);
    const gaps = gapsForTargets(set.skills, {
      username: "zezima",
      displayName: "Zezima",
      playerType: "regular",
      combatLevel: 3,
      fetchedAt: "",
      snapshotCreatedAt: null,
      womUpdatedAt: null,
      skills: [{ skillKey: "Agility", womMetric: "agility", level: 50, experience: 101333, rank: 1 }],
    });
    const agility = gaps.find((gap) => gap.skillKey === "Agility");
    expect(agility?.missingLevels).toBe(20);
    expect(agility?.missingXp).toBe(remainingXp(101333, 70));
  });

  test("missing profile data is not ranked as free", () => {
    const set = requirementSetForQuests(graph, "quest:end", "End", ["quest:end"], false);
    const rank = rankGoal(set, null, new Set(), graph);
    expect(rank.remainingXp).toBeNull();
    expect(sortGoalRanks([rank], "xp")[0]?.remainingXp).toBeNull();
  });

  test("ironman-only skills apply only to iron accounts", () => {
    const ironGraph: QuestGraph = {
      ...graph,
      edges: [
        ...graph.edges,
        {
          id: "es:magic:end:iron",
          from_node_id: "skill:magic",
          to_node_id: "quest:end",
          relationship_type: "requires_skill",
          level: 80,
          ironman_only: true,
        },
      ],
    };
    expect(skillTargetsForQuests(ironGraph, ["quest:end"], false).some((skill) => skill.skillKey === "Magic")).toBe(false);
    expect(skillTargetsForQuests(ironGraph, ["quest:end"], true).find((skill) => skill.skillKey === "Magic")?.level).toBe(80);
  });
});

describe("force layout", () => {
  test("requires a storyline or isolate", () => {
    expect(forceScopeReady("", null)).toBe(false);
    expect(forceScopeReady("Mahjarrat", null)).toBe(true);
  });

  test("progressed quests sit above their prerequisites", () => {
    const nodes = graph.nodes.filter((node) => node.id === "quest:start" || node.id === "quest:end");
    const edges = graph.edges.filter((edge) => edge.relationship_type === "requires_quest" && !edge.started_only);
    const depths = dependencyDepths(nodes, edges);
    expect(depths.get("quest:start")).toBe(0);
    expect(depths.get("quest:end")).toBe(1);
    const positions = layeredForcePositions(nodes, edges, 1000, 800);
    expect((positions.get("quest:end")?.y ?? 0) < (positions.get("quest:start")?.y ?? 0)).toBe(true);
  });
});
