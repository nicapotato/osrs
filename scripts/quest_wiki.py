"""Parse OSRS Wiki quest detail requirements into Questreq-shaped records."""

from __future__ import annotations

import json
import re
import time
import urllib.parse
import urllib.request
from typing import Any

WIKI_ORIGIN = "https://oldschool.runescape.wiki"
WIKI_API = f"{WIKI_ORIGIN}/api.php"
USER_AGENT = "osrs-nicapotato-quest-graph/1.0 (+https://osrs.nicapotato.com)"

SKILL_NAMES = {
    "Attack",
    "Strength",
    "Defence",
    "Ranged",
    "Prayer",
    "Magic",
    "Runecraft",
    "Construction",
    "Hitpoints",
    "Agility",
    "Herblore",
    "Thieving",
    "Crafting",
    "Fletching",
    "Slayer",
    "Hunter",
    "Mining",
    "Smithing",
    "Fishing",
    "Cooking",
    "Firemaking",
    "Woodcutting",
    "Farming",
    "Sailing",
    "Combat",
    "Quest",
    "Quest point",
}

QUEST_PAGE_ALIASES = {
    "Learning the Ropes": "Learning the Ropes",
    "Tutorial Island": "Learning the Ropes",
    "Vale Totems": "Vale Totems (miniquest)",
    "The Fractured Archive": "The Fractured Archive (miniquest)",
}

QUESTREQ_KEY_ALIASES = {
    "Learning the Ropes": "Tutorial Island",
}

LINK_RE = re.compile(r"\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|[^\]]+)?\]\]")
SCP_RE = re.compile(
    r"\{\{SCP\|([^}|]+)\|([0-9]+)(?:\|[^}]*)?\}\}",
    re.IGNORECASE,
)
BOOSTABLE_RE = re.compile(r"\{\{Boostable\|([^}]*)\}\}", re.IGNORECASE)
STARTED_RE = re.compile(r"Started\s+\[\[([^\]|#]+)", re.IGNORECASE)


def wiki_request(params: dict[str, str], *, timeout: float = 60.0) -> dict[str, Any]:
    query = urllib.parse.urlencode(params)
    req = urllib.request.Request(f"{WIKI_API}?{query}", headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        payload = json.loads(resp.read().decode("utf-8"))
    if not isinstance(payload, dict):
        raise RuntimeError(f"wiki API returned {type(payload).__name__}")
    if "error" in payload:
        raise RuntimeError(f"wiki API error: {payload['error']}")
    return payload


def fetch_wiki_pages(titles: list[str], *, pause: float = 0.8) -> dict[str, str]:
    found: dict[str, str] = {}
    unique = [title for title in dict.fromkeys(titles) if title]
    for index in range(0, len(unique), 10):
        chunk = unique[index : index + 10]
        payload = wiki_request(
            {
                "action": "query",
                "prop": "revisions",
                "rvprop": "content",
                "rvslots": "main",
                "titles": "|".join(chunk),
                "format": "json",
                "formatversion": "2",
                "redirects": "1",
            }
        )
        query = payload.get("query", {})
        redirects = {
            item["from"]: item["to"]
            for item in query.get("redirects", [])
            if isinstance(item, dict) and "from" in item and "to" in item
        }
        normalized = {
            item["from"]: item["to"]
            for item in query.get("normalized", [])
            if isinstance(item, dict) and "from" in item and "to" in item
        }
        pages_by_title = {page.get("title"): page for page in query.get("pages", [])}
        for requested in chunk:
            resolved = redirects.get(normalized.get(requested, requested), normalized.get(requested, requested))
            page = pages_by_title.get(resolved) or pages_by_title.get(requested)
            if not page or page.get("missing"):
                continue
            revisions = page.get("revisions") or []
            if not revisions:
                continue
            text = revisions[0].get("slots", {}).get("main", {}).get("content")
            if isinstance(text, str) and text.strip():
                found[requested] = text
                found[page.get("title") or requested] = text
        if index + 10 < len(unique):
            time.sleep(pause)
    return found


def wiki_title_for_quest(name: str) -> str:
    return QUEST_PAGE_ALIASES.get(name, name)


def questreq_key_for_list_name(name: str) -> str:
    return QUESTREQ_KEY_ALIASES.get(name, name)


def extract_template_param(wikitext: str, template: str, param: str) -> str | None:
    pattern = re.compile(r"\{\{" + re.escape(template) + r"\b", re.IGNORECASE)
    match = pattern.search(wikitext)
    if not match:
        return None
    start = match.start()
    depth = 0
    i = start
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
        return None
    body = wikitext[start:end]
    param_re = re.compile(r"^\|" + re.escape(param) + r"\s*=\s*", re.IGNORECASE | re.MULTILINE)
    param_match = param_re.search(body)
    if not param_match:
        return None
    rest = body[param_match.end() :]
    next_param = re.search(r"^\|[A-Za-z][A-Za-z0-9_ ]*\s*=", rest, re.MULTILINE)
    value = rest[: next_param.start()] if next_param else rest
    return value.strip()


def _clean_link_name(raw: str) -> str:
    name = raw.strip()
    name = re.sub(r"\s+", " ", name)
    if name.endswith(" (miniquest)"):
        name = name[: -len(" (miniquest)")]
    return name


def parse_quest_details_requirements(wikitext: str, quest_name: str) -> dict[str, Any]:
    raw = extract_template_param(wikitext, "Quest details", "requirements")
    notes: list[str] = []
    quests: list[str] = []
    skills: list[list[Any]] = []
    if raw is None:
        return {
            "quests": [],
            "skills": [],
            "notes": [f"{quest_name}: wiki page has no Quest details requirements"],
            "complete": False,
            "source": wiki_title_for_quest(quest_name),
        }

    text = raw.strip()
    if not text or text.lower() in {"none", "n/a"}:
        return {
            "quests": [],
            "skills": [],
            "notes": [],
            "complete": True,
            "source": wiki_title_for_quest(quest_name),
        }

    seen_quests: set[str] = set()
    seen_skills: set[tuple[str, int, bool]] = set()
    list_mode: str | None = None
    list_base = 0

    for started in STARTED_RE.findall(text):
        name = _clean_link_name(started)
        token = f"Started: {name}"
        if token not in seen_quests:
            quests.append(token)
            seen_quests.add(token)

    for line in text.splitlines():
        stripped = line.strip()
        if not stripped:
            continue
        stars = len(stripped) - len(stripped.lstrip("*"))
        body = stripped.lstrip("*").strip()
        lower = body.lower()
        skill_hits = SCP_RE.findall(body)
        links = [_clean_link_name(link) for link in LINK_RE.findall(body)]
        started_here = bool(STARTED_RE.search(body))

        if list_mode == "nested_only" and stars > list_base:
            continue
        if list_mode == "direct_next":
            if stars == list_base + 1:
                if links and not skill_hits and not started_here:
                    for name in links:
                        if name.lower() in {"quest", "miniquest", "miniquests"}:
                            continue
                        if name not in seen_quests:
                            quests.append(name)
                            seen_quests.add(name)
                continue
            if stars > list_base + 1:
                continue
            list_mode = None
        if list_mode == "nested_only" and stars <= list_base:
            list_mode = None

        if skill_hits:
            boost_match = BOOSTABLE_RE.search(body)
            boost_raw = (boost_match.group(1).strip().lower() if boost_match else "")
            boostable = boost_raw in {"yes", "y", "true"}
            ironman = "ironman" in lower and " or " not in lower
            for skill_name, level_text in skill_hits:
                skill = skill_name.strip()
                if skill == "Quest":
                    skill = "Quest point"
                level = int(level_text)
                key = (skill, level, ironman)
                if key in seen_skills:
                    continue
                seen_skills.add(key)
                entry: list[Any] = [skill, level]
                if boostable:
                    entry.append("boostable")
                if ironman:
                    entry.append("ironman")
                skills.append(entry)
            continue

        if started_here:
            continue

        following = "following quest" in lower
        named_expansion = bool(links) and ("which requires" in lower or "requires the following" in lower)
        if named_expansion:
            for name in links:
                if name.lower() in {"quest", "miniquest", "miniquests"}:
                    continue
                if name not in seen_quests:
                    quests.append(name)
                    seen_quests.add(name)
            list_mode = "nested_only"
            list_base = stars
            continue
        if following:
            list_mode = "direct_next"
            list_base = stars
            continue

        if stars >= 3:
            continue

        quest_line = (
            stars == 2
            or lower.startswith("completion of")
            or lower.startswith("completions of")
            or lower.startswith("completed")
            or lower.startswith("complete ")
        )
        if quest_line and links:
            for name in links:
                if name.lower() in {"quest", "miniquest", "miniquests"}:
                    continue
                if name not in seen_quests:
                    quests.append(name)
                    seen_quests.add(name)
            continue

        cleaned = re.sub(r"\{\{[^}]+\}\}", "", body).strip(" .")
        if cleaned and cleaned.lower() not in {"none", "n/a"}:
            notes.append(body)

    ironman_raw = extract_template_param(wikitext, "Quest details", "ironman") or ""
    ironman_note = "Ironman alternatives or extra gates are listed on the wiki page"
    if ironman_raw.strip():
        notes.append(ironman_note)

    unresolved = [note for note in notes if note != ironman_note]
    return {
        "quests": quests,
        "skills": skills,
        "notes": notes,
        "complete": len(unresolved) == 0,
        "source": wiki_title_for_quest(quest_name),
    }
