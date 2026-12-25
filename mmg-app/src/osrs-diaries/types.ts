import type { DiaryTier } from "../osrs-quests/types";

export type DiarySkillReq = {
  skill: string;
  level: number;
  boostable: boolean;
};

export type DiaryTierRequirements = {
  skills: DiarySkillReq[];
  combat: number | null;
  quest_points: number | null;
  quests: string[];
  started: string[];
  partial: string[];
  other: string[];
  notes: string[];
};

export type DiaryRegion = {
  id: string;
  label: string;
  wiki_slug: string;
  wiki_url: string;
  tiers: Record<DiaryTier, DiaryTierRequirements>;
};

export type DiaryData = {
  title: string;
  source: {
    index_page: string;
    region_pages: string[];
    fetched_at: string;
    license: string;
    index_url: string;
  };
  regions: DiaryRegion[];
};
