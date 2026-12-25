#!/usr/bin/env python3
"""Fetch OSRS Wiki Achievement Diary overviews and emit diaries.json."""

from __future__ import annotations

import argparse
import json
import re
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from quest_wiki import fetch_wiki_pages

WIKI_ORIGIN = "https://oldschool.runescape.wiki"
INDEX_PAGE = "Achievement Diary"
TIERS = ("easy", "medium", "hard", "elite")

REGIONS = [
    {"id": "ardougne", "label": "Ardougne", "page": "Ardougne Diary"},
    {"id": "desert", "label": "Desert", "page": "Desert Diary"},
    {"id": "falador", "label": "Falador", "page": "Falador Diary"},
    {"id": "fremennik", "label": "Fremennik", "page": "Fremennik Diary"},
    {"id": "kandarin", "label": "Kandarin", "page": "Kandarin Diary"},
    {"id": "karamja", "label": "Karamja", "page": "Karamja Diary"},
    {"id": "kourend", "label": "Kourend & Kebos", "page": "Kourend & Kebos Diary"},
    {"id": "lumbridge", "label": "Lumbridge & Draynor", "page": "Lumbridge & Draynor Diary"},
    {"id": "morytania", "label": "Morytania", "page": "Morytania Diary"},
    {"id": "varrock", "label": "Varrock", "page": "Varrock Diary"},
    {"id": "western", "label": "Western Provinces", "page": "Western Provinces Diary"},
    {"id": "wilderness", "label": "Wilderness", "page": "Wilderness Diary"},
]

SKILL_KEYS = {
    "Attack",
    "Strength",
    "Defence",
    "Hitpoints",
    "Ranged",
    "Prayer",
    "Magic",
    "Cooking",
    "Woodcutting",
    "Fletching",
    "Fishing",
    "Firemaking",
    "Crafting",
    "Smithing",
    "Mining",
    "Herblore",
    "Agility",
    "Thieving",
    "Slayer",
    "Farming",
    "Runecraft",
    "Hunter",
    "Construction",
    "Sailing",
}

LINK_RE = re.compile(r"\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|([^\]]+))?\]\]")
PARAM_RE = re.compile(r"^\|([A-Za-z][A-Za-z0-9 ]*)\s*=\s*(.*)$")
STARTED_RE = re.compile(r"Started\s+\[\[([^\]|#]+)", re.IGNORECASE)
PARTIAL_RE = re.compile(r"Partial completion of\s+\[\[([^\]|#]+)", re.IGNORECASE)
REF_PAIR_RE = re.compile(r"<ref\b[^>]*>(.*?)</ref>", re.IGNORECASE | re.DOTALL)
REF_SELF_RE = re.compile(r"<ref\b[^>]*/>", re.IGNORECASE)
TAG_RE = re.compile(r"<[^>]+>")
TEMPLATE_RE = re.compile(r"\{\{[^{}]*\}\}")


def unique(items: list[str]) -> list[str]:
    seen: set[str] = set()
    result: list[str] = []
    for item in items:
        if item and item not in seen:
            seen.add(item)
            result.append(item)
    return result


def clean_wiki_text(text: str) -> str:
    cleaned = REF_PAIR_RE.sub(r"\1", text)
    cleaned = REF_SELF_RE.sub("", cleaned)
    cleaned = LINK_RE.sub(
        lambda match: ""
        if match.group(1).strip().lower().startswith("file:")
        else (match.group(2) or match.group(1)).strip(),
        cleaned,
    )
    cleaned = TEMPLATE_RE.sub("", cleaned)
    cleaned = TAG_RE.sub("", cleaned)
    cleaned = re.sub(r"\s+", " ", cleaned).strip(" .;:")
    return cleaned


def fail(message: str) -> None:
    raise SystemExit(f"build_diary_data: {message}")


def default_output_path() -> Path:
    return Path(__file__).resolve().parent.parent / "mmg-app" / "public" / "osrs-diaries" / "diaries.json"


def extract_template(wikitext: str, name: str) -> list[str]:
    found: list[str] = []
    needle = "{{" + name
    start = 0
    while True:
        index = wikitext.find(needle, start)
        if index < 0:
            break
        depth = 0
        i = index
        end = None
        while i < len(wikitext) - 1:
            pair = wikitext[i : i + 2]
            if pair == "{{":
                depth += 1
                i += 2
                continue
            if pair == "}}":
                depth -= 1
                i += 2
                if depth == 0:
                    end = i
                    break
                continue
            i += 1
        if end is None:
            fail(f"unclosed template {name}")
        found.append(wikitext[index:end])
        start = end
    return found


def parse_skill_stats(template: str) -> dict[str, Any]:
    skills: list[dict[str, Any]] = []
    notes: list[str] = []
    combat: int | None = None
    quest_points: int | None = None
    default_boostable = True
    params: dict[str, str] = {}
    for line in template.splitlines():
        match = PARAM_RE.match(line.strip())
        if not match:
            continue
        params[match.group(1).strip()] = match.group(2).strip()
    boost_flag = params.get("boostable", "true").lower()
    default_boostable = boost_flag not in {"false", "no", "n"}
    for key, value in params.items():
        if key.endswith("Notes"):
            skill = key[: -len("Notes")]
            collapsed = clean_wiki_text(value)
            if collapsed:
                notes.append(f"{skill}: {collapsed}")
            continue
        if key in {"margin", "boostable", "selectable", "maxrefs", "Total"}:
            continue
        if key == "Combat":
            combat = int(re.sub(r"[^0-9]", "", value) or "0") or None
            continue
        if key == "Quest":
            digits = re.sub(r"[^0-9]", "", value)
            if digits:
                quest_points = int(digits)
            else:
                notes.append("Quest points: all quests")
            continue
        if key not in SKILL_KEYS:
            notes.append(f"Unparsed DiarySkillStats field {key}={value}")
            continue
        level_match = re.search(r"([0-9]+)", value)
        if not level_match:
            notes.append(f"{key} requirement is not a single level: {value}")
            continue
        level = int(level_match.group(1))
        if level <= 1:
            continue
        notes_key = f"{key}Notes"
        note = params.get(notes_key, "")
        boostable = default_boostable
        if re.search(r"\{\{boostable\|n", note, re.IGNORECASE) or re.search(r"cannot be boosted", note, re.IGNORECASE):
            boostable = False
        skills.append({"skill": key, "level": level, "boostable": boostable})
    skills.sort(key=lambda row: row["skill"])
    return {
        "skills": skills,
        "combat": combat,
        "quest_points": quest_points,
        "notes": notes,
    }


def section_for_tier(wikitext: str, tier: str) -> str:
    pattern = re.compile(
        rf"\|-\|\s*{tier}\s*=\s*(.*?)(?=\n\|-\||\n</tabber>|\Z)",
        re.IGNORECASE | re.DOTALL,
    )
    match = pattern.search(wikitext)
    if not match:
        fail(f"missing {tier} overview tab")
    return match.group(1)


def parse_quest_table(section: str) -> list[str]:
    quests: list[str] = []
    match = re.search(r"! ?Quest requirements(.*?)(?:\n\|\}|\Z)", section, re.DOTALL | re.IGNORECASE)
    if not match:
        return quests
    for target, display in LINK_RE.findall(match.group(1)):
        name = (display or target).strip()
        if target.strip() == "Quests/List":
            name = "All quests"
        if name and name not in quests:
            quests.append(name)
    return quests


def parse_additional(section: str) -> dict[str, list[str]]:
    started: list[str] = []
    partial: list[str] = []
    other: list[str] = []
    match = re.search(r"!Additional requirements(.*?)(?:\n\|\}|\Z)", section, re.DOTALL | re.IGNORECASE)
    if not match:
        return {"started": started, "partial": partial, "other": other}
    body = match.group(1)
    for line in body.splitlines():
        text = line.strip()
        if not text.startswith("|") or text.startswith("|-") or text.startswith("|}"):
            continue
        cell = text.lstrip("|").strip()
        if not cell or cell.lower() == "additional requirements":
            continue
        started_hit = STARTED_RE.search(cell)
        partial_hit = PARTIAL_RE.search(cell)
        if started_hit:
            started.append(started_hit.group(1).strip())
            continue
        if partial_hit:
            partial.append(partial_hit.group(1).strip())
            continue
        cleaned = clean_wiki_text(cell)
        if cleaned:
            other.append(cleaned)
    return {"started": unique(started), "partial": unique(partial), "other": unique(other)}


def parse_region(region: dict[str, str], wikitext: str) -> dict[str, Any]:
    tiers: dict[str, Any] = {}
    for tier in TIERS:
        section = section_for_tier(wikitext, tier)
        templates = extract_template(section, "DiarySkillStats")
        if not templates:
            fail(f"{region['page']} {tier}: missing DiarySkillStats")
        stats = parse_skill_stats(templates[0])
        extra = parse_additional(section)
        tiers[tier] = {
            "skills": stats["skills"],
            "combat": stats["combat"],
            "quest_points": stats["quest_points"],
            "quests": parse_quest_table(section),
            "started": extra["started"],
            "partial": extra["partial"],
            "other": extra["other"],
            "notes": stats["notes"],
        }
    return {
        "id": region["id"],
        "label": region["label"],
        "wiki_slug": region["page"].replace(" ", "_"),
        "wiki_url": f"{WIKI_ORIGIN}/w/{region['page'].replace(' ', '_')}",
        "tiers": tiers,
    }


def validate(data: dict[str, Any]) -> None:
    regions = data.get("regions")
    if not isinstance(regions, list) or len(regions) != 12:
        fail(f"expected 12 regions, got {0 if not isinstance(regions, list) else len(regions)}")
    ids = [region.get("id") for region in regions]
    if len(set(ids)) != 12:
        fail("duplicate region ids")
    for region in regions:
        tiers = region.get("tiers")
        if not isinstance(tiers, dict):
            fail(f"{region.get('id')} missing tiers")
        for tier in TIERS:
            payload = tiers.get(tier)
            if not isinstance(payload, dict):
                fail(f"{region.get('id')} missing {tier}")
            if not isinstance(payload.get("skills"), list):
                fail(f"{region.get('id')} {tier} missing skills")


def load_pages(pages_dir: Path | None) -> dict[str, str]:
    titles = [region["page"] for region in REGIONS]
    if pages_dir:
        pages: dict[str, str] = {}
        for title in titles:
            slug = title.replace(" ", "_").replace("&", "and")
            path = pages_dir / f"{slug}.wiki"
            if not path.exists():
                path = pages_dir / f"{title.replace(' ', '_')}.wiki"
            if not path.exists():
                fail(f"missing fixture {title}")
            pages[title] = path.read_text(encoding="utf-8")
        return pages
    return fetch_wiki_pages(titles)


def build(pages: dict[str, str]) -> dict[str, Any]:
    regions = []
    for region in REGIONS:
        text = pages.get(region["page"])
        if not text:
            fail(f"missing wiki page {region['page']}")
        regions.append(parse_region(region, text))
    data = {
        "title": "OSRS Achievement Diaries",
        "source": {
            "index_page": INDEX_PAGE,
            "region_pages": [region["page"] for region in REGIONS],
            "fetched_at": datetime.now(timezone.utc).isoformat(),
            "license": "CC BY-NC-SA 3.0 (oldschool.runescape.wiki)",
            "index_url": f"{WIKI_ORIGIN}/w/{INDEX_PAGE.replace(' ', '_')}",
        },
        "regions": regions,
    }
    validate(data)
    return data


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=default_output_path())
    parser.add_argument("--pages-dir", type=Path)
    args = parser.parse_args(argv)
    pages = load_pages(args.pages_dir)
    data = build(pages)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"wrote {args.output}")
    for region in data["regions"]:
        elite = region["tiers"]["elite"]
        print(
            f"{region['label']}: elite skills={len(elite['skills'])} quests={len(elite['quests'])} other={len(elite['other'])}"
        )
    return 0


if __name__ == "__main__":
    sys.exit(main())
