import type { CharacterProfile } from "../osrs-character/types";
import { remainingXp, xpForLevel } from "../osrs-quests/skillXp";
import { indexSkillGraph } from "./graphIndex";
import type { SkillGapMetric, SkillGraph, SkillGraphEdge, SkillGraphNode } from "./types";

export type SkillReqTarget = {
  skillKey: string;
  skillLabel: string;
  level: number;
  sources: { methodId: string; methodLabel: string; level: number }[];
};

export type SkillReqGap = {
  skillKey: string;
  skillLabel: string;
  currentLevel: number | null;
  currentXp: number | null;
  targetLevel: number;
  missingLevels: number | null;
  missingXp: number | null;
  met: boolean | null;
};

export type MethodRank = {
  id: string;
  label: string;
  remainingXp: number | null;
  missingLevels: number | null;
  skillReady: boolean | null;
  incomplete: boolean;
  gaps: SkillReqGap[];
};

function skillKeyFromNode(node: SkillGraphNode): string {
  const key = node.skill_key ?? node.label;
  if (!key) throw new Error(`skill requirements: node ${node.id} missing skill key`);
  return key;
}

export function profileSkillMap(profile: CharacterProfile | null): Record<string, { level: number; xp: number }> {
  const map: Record<string, { level: number; xp: number }> = {};
  if (!profile) return map;
  for (const skill of profile.skills) {
    map[skill.skillKey] = { level: skill.level, xp: skill.experience };
  }
  return map;
}

export function methodRequirementEdges(graph: SkillGraph, methodId: string): SkillGraphEdge[] {
  const { incoming } = indexSkillGraph(graph);
  return (incoming.get(methodId) ?? []).filter(
    (edge) => edge.relationship_type === "unlocks" || edge.relationship_type === "requires_skill",
  );
}

export function skillTargetsForMethods(graph: SkillGraph, methodIds: Iterable<string>): SkillReqTarget[] {
  const { nodesById, incoming } = indexSkillGraph(graph);
  const bySkill = new Map<string, SkillReqTarget>();
  for (const methodId of methodIds) {
    const method = nodesById.get(methodId);
    if (!method || method.category !== "method") continue;
    for (const edge of incoming.get(methodId) ?? []) {
      if (edge.relationship_type !== "unlocks" && edge.relationship_type !== "requires_skill") continue;
      if (typeof edge.level !== "number") {
        throw new Error(`skill requirements: edge ${edge.id} missing level`);
      }
      const skill = nodesById.get(edge.from_node_id);
      if (!skill || skill.category !== "skill") continue;
      const skillKey = skillKeyFromNode(skill);
      const source = { methodId: method.id, methodLabel: method.label, level: edge.level };
      const existing = bySkill.get(skillKey);
      if (!existing) {
        bySkill.set(skillKey, {
          skillKey,
          skillLabel: skill.label,
          level: edge.level,
          sources: [source],
        });
        continue;
      }
      existing.sources.push(source);
      if (edge.level > existing.level) existing.level = edge.level;
    }
  }
  return [...bySkill.values()].sort((left, right) => left.skillLabel.localeCompare(right.skillLabel));
}

export function gapsForSkillTargets(targets: SkillReqTarget[], profile: CharacterProfile | null): SkillReqGap[] {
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

export function rankMethod(graph: SkillGraph, method: SkillGraphNode, profile: CharacterProfile | null): MethodRank {
  if (method.category !== "method") {
    throw new Error(`skill requirements: expected method ${method.id}`);
  }
  const targets = skillTargetsForMethods(graph, [method.id]);
  const incomplete = targets.length === 0;
  const gaps = gapsForSkillTargets(targets, profile);
  const hasProfile = Boolean(profile) && gaps.every((gap) => gap.missingXp != null);
  const remaining = hasProfile ? gaps.reduce((sum, gap) => sum + (gap.missingXp ?? 0), 0) : null;
  const missingLevels = hasProfile ? gaps.reduce((sum, gap) => sum + (gap.missingLevels ?? 0), 0) : null;
  return {
    id: method.id,
    label: method.label,
    remainingXp: incomplete ? null : remaining,
    missingLevels: incomplete ? null : missingLevels,
    skillReady: hasProfile ? gaps.every((gap) => gap.met) : null,
    incomplete,
    gaps,
  };
}

export function sortMethodRanks(ranks: MethodRank[], metric: SkillGapMetric): MethodRank[] {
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
