import type { DiaryData, DiaryRegion, DiaryTierRequirements } from "./types";
import type { DiaryTier } from "../osrs-quests/types";

const TIERS: DiaryTier[] = ["easy", "medium", "hard", "elite"];

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(`diary data: ${message}`);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseTier(raw: unknown, regionId: string, tier: DiaryTier): DiaryTierRequirements {
  assert(isRecord(raw), `${regionId} ${tier} must be an object`);
  assert(Array.isArray(raw.skills), `${regionId} ${tier} skills must be an array`);
  return {
    skills: raw.skills.map((skill, index) => {
      assert(isRecord(skill), `${regionId} ${tier} skills[${index}] must be an object`);
      assert(typeof skill.skill === "string", `${regionId} ${tier} skill name required`);
      assert(typeof skill.level === "number", `${regionId} ${tier} skill level required`);
      return { skill: skill.skill, level: skill.level, boostable: skill.boostable === true };
    }),
    combat: typeof raw.combat === "number" ? raw.combat : null,
    quest_points: typeof raw.quest_points === "number" ? raw.quest_points : null,
    quests: Array.isArray(raw.quests) ? raw.quests.filter((item): item is string => typeof item === "string") : [],
    started: Array.isArray(raw.started) ? raw.started.filter((item): item is string => typeof item === "string") : [],
    partial: Array.isArray(raw.partial) ? raw.partial.filter((item): item is string => typeof item === "string") : [],
    other: Array.isArray(raw.other) ? raw.other.filter((item): item is string => typeof item === "string") : [],
    notes: Array.isArray(raw.notes) ? raw.notes.filter((item): item is string => typeof item === "string") : [],
  };
}

export function parseDiaryData(raw: unknown): DiaryData {
  assert(isRecord(raw), "diary data must be an object");
  assert(raw.title === "OSRS Achievement Diaries", "unexpected diary title");
  assert(isRecord(raw.source), "diary source required");
  assert(Array.isArray(raw.regions) && raw.regions.length === 12, "diary data must include 12 regions");
  const regions: DiaryRegion[] = raw.regions.map((region, index) => {
    assert(isRecord(region), `regions[${index}] must be an object`);
    assert(typeof region.id === "string", `regions[${index}].id required`);
    assert(typeof region.label === "string", `regions[${index}].label required`);
    assert(typeof region.wiki_slug === "string", `${region.id} wiki_slug required`);
    assert(typeof region.wiki_url === "string", `${region.id} wiki_url required`);
    assert(isRecord(region.tiers), `${region.id} tiers required`);
    const tiers = {} as Record<DiaryTier, DiaryTierRequirements>;
    for (const tier of TIERS) {
      tiers[tier] = parseTier(region.tiers[tier], region.id, tier);
    }
    return {
      id: region.id,
      label: region.label,
      wiki_slug: region.wiki_slug,
      wiki_url: region.wiki_url,
      tiers,
    };
  });
  return {
    title: raw.title,
    source: {
      index_page: String(raw.source.index_page ?? ""),
      region_pages: Array.isArray(raw.source.region_pages)
        ? raw.source.region_pages.filter((item): item is string => typeof item === "string")
        : [],
      fetched_at: String(raw.source.fetched_at ?? ""),
      license: String(raw.source.license ?? ""),
      index_url: String(raw.source.index_url ?? ""),
    },
    regions,
  };
}

export function diaryAssetUrl(): string {
  return `${import.meta.env.BASE_URL}osrs-diaries/diaries.json`;
}

export async function loadDiaryData(): Promise<DiaryData> {
  const response = await fetch(diaryAssetUrl());
  if (!response.ok) throw new Error(`diary data: failed to load (${response.status})`);
  return parseDiaryData(await response.json());
}
