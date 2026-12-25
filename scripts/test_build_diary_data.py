#!/usr/bin/env python3
from __future__ import annotations

import unittest

from build_diary_data import parse_region, parse_skill_stats, extract_template


DESERT = """
==Overview==
<tabber>
|-|
Easy=
{{DiarySkillStats
|boostable=true
|Thieving = 21
|Hunter = 5
|Total = 56
}}
{| class="wikitable"
!Additional requirements
|-
|Started [[Icthlarin's Little Helper]]
|}
|-|
Medium=
{{DiarySkillStats
|boostable=true
|Mining = 37
|Total = 497
}}
{|
! Quest requirements
|-
|[[Eagles' Peak]]
|}
|-|
Hard=
{{DiarySkillStats
|boostable=true
|Agility = 70
|Combat = 85
|Total = 873
}}
|-|
Elite=
{{DiarySkillStats
|boostable=true
|Fletching = 95
|Thieving = 91
|ThievingNotes = {{boostable|n}}
|Combat = 85
|Total = 1194
}}
{|
! Quest requirements
|-
|[[Desert Treasure I]]
|}
</tabber>
"""


class DiaryBuildTests(unittest.TestCase):
    def test_boostable_notes_and_combat(self) -> None:
        template = extract_template(DESERT, "DiarySkillStats")[-1]
        stats = parse_skill_stats(template)
        thieving = next(row for row in stats["skills"] if row["skill"] == "Thieving")
        self.assertEqual(thieving["level"], 91)
        self.assertFalse(thieving["boostable"])
        self.assertEqual(stats["combat"], 85)

    def test_region_keeps_started_and_quests(self) -> None:
        region = parse_region({"id": "desert", "label": "Desert", "page": "Desert Diary"}, DESERT)
        self.assertEqual(region["tiers"]["easy"]["started"], ["Icthlarin's Little Helper"])
        self.assertEqual(region["tiers"]["medium"]["quests"], ["Eagles' Peak"])
        self.assertEqual(region["tiers"]["elite"]["quests"], ["Desert Treasure I"])
        fletching = next(row for row in region["tiers"]["elite"]["skills"] if row["skill"] == "Fletching")
        self.assertEqual(fletching["level"], 95)

    def test_placeholder_levels_and_wiki_refs_are_not_base_requirements(self) -> None:
        stats = parse_skill_stats(
            """
{{DiarySkillStats
|boostable=true
|Attack = 1
|AttackNotes = <ref name="WarriorsGuild">You'll need 130 combined levels in Attack and Strength.</ref>
|Fletching = 1
|FletchingNotes = <ref name="IronElite"/>
|Smithing = 13
}}
"""
        )
        skills = {row["skill"]: row["level"] for row in stats["skills"]}
        self.assertNotIn("Attack", skills)
        self.assertNotIn("Fletching", skills)
        self.assertEqual(skills["Smithing"], 13)
        self.assertTrue(any("130 combined levels" in note for note in stats["notes"]))
        self.assertFalse(any("<ref" in note for note in stats["notes"]))


if __name__ == "__main__":
    unittest.main()
