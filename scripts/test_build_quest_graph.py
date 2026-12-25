#!/usr/bin/env python3
from __future__ import annotations

import unittest

from build_quest_graph import (
    build_graph,
    names_missing_from_questreq,
    supplement_questreq,
)
from quest_wiki import parse_quest_details_requirements


GRAVEYARD = """
{{Quest details
|requirements = * {{SCP|Sailing|65|link=yes}}
* {{SCP|Agility|65|link=yes}}
*Completion of the following quests:
**[[The Fremennik Exiles]]
***[[The Fremennik Isles]]
**[[Olaf's Quest]]
**[[Pandemonium]]
|items = * A knife
}}
"""

FRACTURED = """
{{Quest details
|requirements =
*Completion of [[While Guthix Sleeps]], which requires the following quests:
**[[Defender of Varrock]]
***[[Shield of Arrav]]
|items = Combat gear
}}
"""


class QuestGraphBuildTests(unittest.TestCase):
    def test_direct_prereqs_skip_nested_expansions(self) -> None:
        parsed = parse_quest_details_requirements(GRAVEYARD, "The Graveyard")
        self.assertEqual(parsed["quests"], ["The Fremennik Exiles", "Olaf's Quest", "Pandemonium"])
        self.assertEqual(parsed["skills"], [["Sailing", 65], ["Agility", 65]])
        self.assertTrue(parsed["complete"])

    def test_named_quest_expansion_keeps_only_the_named_prereq(self) -> None:
        parsed = parse_quest_details_requirements(FRACTURED, "The Fractured Archive")
        self.assertEqual(parsed["quests"], ["While Guthix Sleeps"])

    def test_unparsed_requirement_lines_are_flagged_incomplete(self) -> None:
        parsed = parse_quest_details_requirements(
            """
{{Quest details
|requirements =
*{{SCP|Mining|42|link=yes}}
*Various skills depending on the favour activities done
}}
""",
            "Architectural Alliance",
        )
        self.assertEqual(parsed["skills"], [["Mining", 42]])
        self.assertFalse(parsed["complete"])
        self.assertTrue(any("Various skills" in note for note in parsed["notes"]))

    def test_list_coverage_detects_missing_questreq_keys(self) -> None:
        questreq = {"Cook's Assistant": {"quests": [], "skills": []}}
        list_meta = {
            "Cook's Assistant": {"name": "Cook's Assistant"},
            "The Graveyard": {"name": "The Graveyard"},
            "Learning the Ropes": {"name": "Learning the Ropes"},
        }
        questreq["Tutorial Island"] = {"quests": [], "skills": []}
        missing = names_missing_from_questreq(questreq, list_meta)
        self.assertEqual(missing, ["The Graveyard"])

    def test_supplement_fills_missing_requirements(self) -> None:
        questreq = {"Pandemonium": {"quests": [], "skills": []}}
        list_meta = {
            "Pandemonium": {"name": "Pandemonium", "kind": "quest"},
            "The Graveyard": {
                "name": "The Graveyard",
                "kind": "quest",
                "difficulty": "Master",
                "length": "Medium",
                "series": "Fremennik",
                "series_index": "5",
                "members": True,
                "number": 192,
                "wiki_path": "/w/The_Graveyard",
            },
        }
        merged, reports = supplement_questreq(
            questreq,
            list_meta,
            {"The Graveyard": GRAVEYARD},
        )
        self.assertIn("The Graveyard", merged)
        graph = build_graph(merged, list_meta, reports)
        labels = {node["label"] for node in graph["nodes"]}
        self.assertIn("The Graveyard", labels)
        self.assertIn("Sailing", labels)
        edges = [
            edge
            for edge in graph["edges"]
            if edge["to_node_id"] == "quest:the-graveyard" and edge["relationship_type"] == "requires_quest"
        ]
        self.assertEqual(
            sorted(edge["from_node_id"] for edge in edges),
            ["quest:olaf-s-quest", "quest:pandemonium", "quest:the-fremennik-exiles"],
        )


if __name__ == "__main__":
    unittest.main()
