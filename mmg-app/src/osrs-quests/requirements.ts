import type { CharacterProfile } from "../osrs-character/types";
import { indexGraph } from "./neighborhood";
import { isCompletableNode } from "./questFilters";
import { remainingXp, xpForLevel } from "./skillXp";
import type { GapMetric, QuestGraph, QuestGraphEdge, QuestGraphNode } from "./types";

export type SkillTarget = {
  skillId: string;
  skillKey: string;
  skillLabel: string;
  level: number;
  boostable: boolean;
  ironmanOnly: boolean;
  sources: { questId: string; questLabel: string; level: number; startedOnly: boolean }[];
};

export type RequirementSet = {
  id: string;
  label: string;
  skills: SkillTarget[];
  started: string[];
  other: string[];
  incomplete: boolean;
};

export type SkillGap = {
  skillKey: string;
  skillLabel: string;
  currentLevel: number | null;
  currentXp: number | null;
  targetLevel: number;
  missingLevels: number | null;
  missingXp: number | null;
  met: boolean | null;
};

export type GoalRank = {
  id: string;
  label: string;
  remainingXp: number | null;
  missingLevels: number | null;
  skillReady: boolean | null;
  outstandingQuests: string[];
  other: string[];
  incomplete: boolean;
  gaps: SkillGap[];
};

function skillEdgeLevel(edge: QuestGraphEdge): number {
  if (typeof edge.level !== "number") {
    throw new Error(`requirements: skill edge ${edge.id} missing level`);
  }
  return edge.level;
}

export function completionClosure(graph: QuestGraph, seedIds: Iterable<string>): Set<string> {
  const { nodesById, incoming } = indexGraph(graph);
  const closed = new Set<string>();
  const stack = [...seedIds];
  while (stack.length > 0) {
    const id = stack.pop();
    if (!id || closed.has(id)) continue;
    const node = nodesById.get(id);
    if (!node || !isCompletableNode(node)) continue;
    closed.add(id);
    for (const edge of incoming.get(id) ?? []) {
      if (edge.relationship_type !== "requires_quest") continue;
      if (edge.started_only) continue;
      stack.push(edge.from_node_id);
    }
  }
  return closed;
}

export function startedPrereqs(graph: QuestGraph, seedIds: Iterable<string>): string[] {
  const { nodesById, incoming } = indexGraph(graph);
  const names: string[] = [];
  for (const id of seedIds) {
    for (const edge of incoming.get(id) ?? []) {
      if (edge.relationship_type !== "requires_quest" || !edge.started_only) continue;
      const source = nodesById.get(edge.from_node_id);
      if (source) names.push(source.label);
    }
  }
  return [...new Set(names)].sort();
}

export function skillTargetsForQuests(
  graph: QuestGraph,
  questIds: Iterable<string>,
  ironman: boolean,
): SkillTarget[] {
  const { nodesById, incoming } = indexGraph(graph);
  const closed = completionClosure(graph, questIds);
  const bySkill = new Map<string, SkillTarget>();

  for (const questId of closed) {
    const quest = nodesById.get(questId);
    if (!quest) continue;
    for (const edge of incoming.get(questId) ?? []) {
      if (edge.relationship_type !== "requires_skill") continue;
      if (edge.ironman_only && !ironman) continue;
      const skill = nodesById.get(edge.from_node_id);
      if (!skill || skill.category !== "skill" || !skill.skill_key) continue;
      const level = skillEdgeLevel(edge);
      const existing = bySkill.get(skill.id);
      const source = {
        questId: quest.id,
        questLabel: quest.label,
        level,
        startedOnly: false,
      };
      if (!existing) {
        bySkill.set(skill.id, {
          skillId: skill.id,
          skillKey: skill.skill_key,
          skillLabel: skill.label,
          level,
          boostable: edge.boostable === true,
          ironmanOnly: edge.ironman_only === true,
          sources: [source],
        });
        continue;
      }
      existing.sources.push(source);
      if (level > existing.level) {
        existing.level = level;
        existing.boostable = edge.boostable === true;
        existing.ironmanOnly = edge.ironman_only === true;
      }
    }
  }

  return [...bySkill.values()].sort((left, right) => left.skillLabel.localeCompare(right.skillLabel));
}

export function requirementSetForQuests(
  graph: QuestGraph,
  id: string,
  label: string,
  questIds: Iterable<string>,
  ironman: boolean,
): RequirementSet {
  const ids = [...questIds];
  const { nodesById } = indexGraph(graph);
  const incomplete = ids.some((questId) => nodesById.get(questId)?.requirements_complete === false);
  const other = ids.flatMap((questId) => nodesById.get(questId)?.requirements_notes ?? []);
  return {
    id,
    label,
    skills: skillTargetsForQuests(graph, ids, ironman),
    started: startedPrereqs(graph, ids),
    other,
    incomplete,
  };
}

export function profileSkillMap(profile: CharacterProfile | null): Record<string, { level: number; xp: number }> {
  const map: Record<string, { level: number; xp: number }> = {};
  if (!profile) return map;
  for (const skill of profile.skills) {
    map[skill.skillKey] = { level: skill.level, xp: skill.experience };
  }
  return map;
}

export function gapsForTargets(
  targets: SkillTarget[],
  profile: CharacterProfile | null,
): SkillGap[] {
  const skills = profileSkillMap(profile);
  const hasProfile = Boolean(profile) && Object.keys(skills).length > 0;
  return targets.map((target) => {
    const have = skills[target.skillKey];
    if (!hasProfile || !have) {
      return {
        skillKey: target.skillKey,
        skillLabel: target.skillLabel,
        currentLevel: hasProfile ? 1 : null,
        currentXp: hasProfile ? xpForLevel(1) : null,
        targetLevel: target.level,
        missingLevels: hasProfile ? Math.max(0, target.level - 1) : null,
        missingXp: hasProfile ? remainingXp(xpForLevel(1), target.level) : null,
        met: hasProfile ? 1 >= target.level : null,
      };
    }
    const missingLevels = Math.max(0, target.level - have.level);
    return {
      skillKey: target.skillKey,
      skillLabel: target.skillLabel,
      currentLevel: have.level,
      currentXp: have.xp,
      targetLevel: target.level,
      missingLevels,
      missingXp: remainingXp(have.xp, target.level),
      met: have.level >= target.level,
    };
  });
}

export function rankGoal(
  set: RequirementSet,
  profile: CharacterProfile | null,
  completed: Set<string>,
  graph: QuestGraph,
): GoalRank {
  const gaps = gapsForTargets(set.skills, profile);
  const { nodesById, incoming } = indexGraph(graph);
  const outstanding: string[] = [];
  if (set.id.startsWith("quest:")) {
    for (const questId of completionClosure(graph, [set.id])) {
      if (completed.has(questId) && questId !== set.id) continue;
      for (const edge of incoming.get(questId) ?? []) {
        if (edge.relationship_type !== "requires_quest" || edge.started_only) continue;
        if (!completed.has(edge.from_node_id)) {
          const source = nodesById.get(edge.from_node_id);
          if (source) outstanding.push(source.label);
        }
      }
    }
  }
  void nodesById;
  const hasProfile = Boolean(profile) && gaps.every((gap) => gap.missingXp != null);
  const remaining = hasProfile ? gaps.reduce((sum, gap) => sum + (gap.missingXp ?? 0), 0) : null;
  const missingLevels = hasProfile ? gaps.reduce((sum, gap) => sum + (gap.missingLevels ?? 0), 0) : null;
  const skillReady = hasProfile ? gaps.every((gap) => gap.met) : null;
  return {
    id: set.id,
    label: set.label,
    remainingXp: set.incomplete ? null : remaining,
    missingLevels: set.incomplete ? null : missingLevels,
    skillReady,
    outstandingQuests: [...new Set(outstanding)].sort(),
    other: [...set.started.map((name) => `Started: ${name}`), ...set.other],
    incomplete: set.incomplete,
    gaps,
  };
}

export function sortGoalRanks(ranks: GoalRank[], metric: GapMetric): GoalRank[] {
  return ranks.slice().sort((left, right) => {
    if (left.incomplete !== right.incomplete) return left.incomplete ? 1 : -1;
    const leftValue = metric === "xp" ? left.remainingXp : left.missingLevels;
    const rightValue = metric === "xp" ? right.remainingXp : right.missingLevels;
    if (leftValue == null && rightValue == null) return left.label.localeCompare(right.label);
    if (leftValue == null) return 1;
    if (rightValue == null) return -1;
    if (leftValue !== rightValue) return leftValue - rightValue;
    return left.label.localeCompare(right.label);
  });
}

export function maxLevelForSkill(targets: SkillTarget[], skillKey: string): number {
  return targets.find((target) => target.skillKey === skillKey)?.level ?? 0;
}
