import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";

import { parseDiaryData } from "./loadDiaries";

describe("diary data", () => {
  test("covers 12 regions and 4 cumulative tiers", () => {
    const raw = JSON.parse(
      readFileSync(path.resolve(import.meta.dir, "../../public/osrs-diaries/diaries.json"), "utf8"),
    );
    const data = parseDiaryData(raw);
    expect(data.regions).toHaveLength(12);
    const desert = data.regions.find((region) => region.id === "desert");
    expect(desert).toBeTruthy();
    const easy = desert?.tiers.easy.skills.find((skill) => skill.skill === "Thieving")?.level ?? 0;
    const elite = desert?.tiers.elite.skills.find((skill) => skill.skill === "Fletching")?.level ?? 0;
    expect(easy).toBe(21);
    expect(elite).toBe(95);
    const lumbridge = data.regions.find((region) => region.id === "lumbridge");
    expect(lumbridge?.tiers.elite.quests).toContain("All quests");
    expect(lumbridge?.tiers.elite.skills.some((skill) => skill.skill === "Sailing")).toBe(true);
  });
});
