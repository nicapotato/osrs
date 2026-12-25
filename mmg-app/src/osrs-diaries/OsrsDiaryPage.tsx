import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { interpolateRgb } from "d3";
import { toast } from "sonner";

import { getActiveRankingsProfile, patchActiveProfileWomPlayer } from "../osrs-mmg/kphPreferences";
import { skillIconUrl } from "../osrs-mmg/skillIconUrl";
import type { CharacterProfile } from "../osrs-character/types";
import { loadWomPlayer, refreshWomPlayer, WomApiError } from "../osrs-character/womClient";
import { loadQuestGraph } from "../osrs-quests/loadGraph";
import {
  gapsForTargets,
  profileSkillMap,
  rankGoal,
  requirementSetForQuests,
  sortGoalRanks,
  type GoalRank,
  type SkillTarget,
} from "../osrs-quests/requirements";
import { loadCompletedQuestIds } from "../osrs-quests/questProgress";
import type { DiaryTier, GapMetric, QuestGraph } from "../osrs-quests/types";
import { CHARACTER_PATH, DIARIES_PATH, MMG_PATH, QUESTS_NETWORK_PATH, QUESTS_PATH, SKILLS_PATH } from "../routes";
import { loadDiaryData } from "./loadDiaries";
import type { DiaryData, DiaryRegion } from "./types";

const LEVEL_FILL = interpolateRgb("#f4ead0", "#3f5a28");
const GAP_FILL = interpolateRgb("#f0d48a", "#8a3030");
const EMPTY_FILL = "rgba(244, 234, 208, 0.28)";
const MET_FILL = "#cfe4b8";
const TIERS: DiaryTier[] = ["easy", "medium", "hard", "elite"];

function wikiCreditDate(iso: string): string {
  return new Date(iso).toLocaleString("en-GB", { dateStyle: "medium" });
}

function cellPaint(level: number, max: number, current: number | null): { fill: string; ink: string; mark: string } {
  if (level <= 0) return { fill: EMPTY_FILL, ink: "#5c4a32", mark: "" };
  if (current == null) {
    const t = max <= 0 ? 0 : level / Math.max(max, 1);
    return { fill: LEVEL_FILL(t), ink: t > 0.55 ? "#f4ead0" : "#1a1208", mark: "" };
  }
  if (current >= level) return { fill: MET_FILL, ink: "#1a1208", mark: "✓" };
  const gap = level - current;
  const t = Math.min(1, gap / 20);
  return { fill: GAP_FILL(t), ink: t > 0.55 ? "#f4ead0" : "#1a1208", mark: `−${gap}` };
}

function diaryTargets(region: DiaryRegion, tier: DiaryTier): SkillTarget[] {
  return region.tiers[tier].skills.map((skill) => ({
    skillId: `skill:${skill.skill.toLowerCase()}`,
    skillKey: skill.skill,
    skillLabel: skill.skill,
    level: skill.level,
    boostable: skill.boostable,
    ironmanOnly: false,
    sources: [{ questId: region.id, questLabel: `${region.label} ${tier}`, level: skill.level, startedOnly: false }],
  }));
}

export default function OsrsDiaryPage() {
  const [data, setData] = useState<DiaryData | null>(null);
  const [graph, setGraph] = useState<QuestGraph | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tier, setTier] = useState<DiaryTier>("elite");
  const [profile, setProfile] = useState<CharacterProfile | null>(() => getActiveRankingsProfile().wom_player);
  const [usernameInput, setUsernameInput] = useState(profile?.displayName ?? "");
  const [womLoading, setWomLoading] = useState(false);
  const [gapMetric, setGapMetric] = useState<GapMetric>("xp");
  const [selectedRegion, setSelectedRegion] = useState<string | null>(null);
  const completed = useMemo(
    () => loadCompletedQuestIds(profile?.username),
    [profile],
  );

  useEffect(() => {
    let cancelled = false;
    Promise.all([loadDiaryData(), loadQuestGraph()])
      .then(([diaries, quests]) => {
        if (cancelled) return;
        setData(diaries);
        setGraph(quests);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : "Failed to load diaries");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const skillMap = useMemo(() => profileSkillMap(profile), [profile]);
  const hasProfile = Boolean(profile) && Object.keys(skillMap).length > 0;
  const ironman =
    profile?.playerType === "ironman" || profile?.playerType === "hardcore" || profile?.playerType === "ultimate";

  const rows = useMemo(() => {
    if (!data) return [];
    const bySkill = new Map<string, { skillKey: string; maxLevel: number }>();
    for (const region of data.regions) {
      for (const skill of region.tiers[tier].skills) {
        const row = bySkill.get(skill.skill) ?? { skillKey: skill.skill, maxLevel: 0 };
        row.maxLevel = Math.max(row.maxLevel, skill.level);
        bySkill.set(skill.skill, row);
      }
    }
    return [...bySkill.values()].sort((left, right) => right.maxLevel - left.maxLevel || left.skillKey.localeCompare(right.skillKey));
  }, [data, tier]);

  const maxLevel = rows.reduce((max, row) => Math.max(max, row.maxLevel), 0);

  const ranks = useMemo(() => {
    if (!data || !graph) return [];
    const built: GoalRank[] = data.regions.map((region) => {
      const diarySkills = diaryTargets(region, tier);
      const questIds = region.tiers[tier].quests
        .map((name) => graph.nodes.find((node) => node.label === name || node.quest_key === name)?.id)
        .filter((id): id is string => Boolean(id));
      const questSet = requirementSetForQuests(graph, `diary:${region.id}`, region.label, questIds, ironman);
      const merged = new Map<string, SkillTarget>();
      for (const skill of [...diarySkills, ...questSet.skills]) {
        const existing = merged.get(skill.skillKey);
        if (!existing || skill.level > existing.level) merged.set(skill.skillKey, skill);
      }
      const other = [
        ...region.tiers[tier].partial.map((name) => `Partial: ${name}`),
        ...region.tiers[tier].other,
        ...region.tiers[tier].notes,
        ...region.tiers[tier].quests.filter((name) => name === "All quests"),
      ];
      return rankGoal(
        {
          id: `diary:${region.id}`,
          label: `${region.label} ${tier}`,
          skills: [...merged.values()],
          started: region.tiers[tier].started,
          other,
          incomplete: false,
        },
        profile,
        completed,
        graph,
      );
    });
    return sortGoalRanks(built, gapMetric);
  }, [completed, data, gapMetric, graph, ironman, profile, tier]);

  async function runWom(mode: "load" | "refresh") {
    setWomLoading(true);
    try {
      const username = usernameInput.trim() || profile?.username || "";
      const result = mode === "refresh" ? await refreshWomPlayer(username) : await loadWomPlayer(username);
      patchActiveProfileWomPlayer(result.profile);
      setProfile(result.profile);
      setUsernameInput(result.profile.displayName);
      toast.success(mode === "refresh" ? "Character refreshed from WOM" : "Character loaded");
    } catch (err) {
      const message = err instanceof WomApiError ? err.message : err instanceof Error ? err.message : "WOM lookup failed";
      toast.error(message);
    } finally {
      setWomLoading(false);
    }
  }

  if (error) {
    return (
      <div className="osrs-mmg osrs-quest">
        <p className="osrs-quest__error">{error}</p>
      </div>
    );
  }
  if (!data || !graph) {
    return (
      <div className="osrs-mmg osrs-quest">
        <p>Loading diaries…</p>
      </div>
    );
  }

  const selected = data.regions.find((region) => region.id === selectedRegion) ?? null;

  return (
    <div className="osrs-mmg osrs-quest">
      <div className="osrs-quest__stage">
        <header className="osrs-mmg__header osrs-mmg__header--compact">
          <div className="osrs-mmg__header-row">
            <h1>Achievement diaries</h1>
            <nav className="osrs-mmg__header-nav" aria-label="Page links">
              <a href="/">Home</a>
              <Link to={MMG_PATH}>Money makers</Link>
              <Link to={CHARACTER_PATH}>Character</Link>
              <Link to={QUESTS_PATH}>Quests</Link>
              <Link to={QUESTS_NETWORK_PATH}>Quest network</Link>
              <Link to={SKILLS_PATH}>Skills</Link>
            </nav>
          </div>
        </header>
        <div className="osrs-quest__toolbar">
          <label className="osrs-mmg__field osrs-quest__field">
            Tier
            <select value={tier} onChange={(event) => setTier(event.target.value as DiaryTier)}>
              {TIERS.map((item) => (
                <option key={item} value={item}>
                  {item[0].toUpperCase() + item.slice(1)}
                </option>
              ))}
            </select>
          </label>
          <label className="osrs-mmg__field osrs-quest__field osrs-quest__field--grow">
            Wise Old Man
            <span className="osrs-quest__wom">
              <input
                className="osrs-mmg__search-input"
                maxLength={12}
                value={usernameInput}
                disabled={womLoading}
                onChange={(event) => setUsernameInput(event.target.value)}
                placeholder="RuneScape name"
              />
              <button type="button" className="osrs-mmg__btn" disabled={womLoading || !usernameInput.trim()} onClick={() => void runWom("load")}>
                {womLoading ? "…" : "Lookup"}
              </button>
              <button
                type="button"
                className="osrs-mmg__btn osrs-mmg__btn--ghost"
                disabled={womLoading || !usernameInput.trim()}
                onClick={() => void runWom("refresh")}
              >
                Refresh
              </button>
            </span>
          </label>
        </div>
        <div className="osrs-quest__canvas osrs-quest__canvas--heatmap">
          <div className="osrs-quest__heatmap">
            <div className="osrs-quest__heatmap-scroll">
              <table className="osrs-quest__heatmap-table">
                <thead>
                  <tr>
                    <th className="osrs-quest__heatmap-corner">Skill</th>
                    {data.regions.map((region) => (
                      <th key={region.id} className={selectedRegion === region.id ? "osrs-quest__heatmap-head--on" : undefined}>
                        <button type="button" className="osrs-quest__heatmap-colbtn" onClick={() => setSelectedRegion(region.id)}>
                          {region.label}
                        </button>
                      </th>
                    ))}
                    <th className="osrs-quest__heatmap-total">Max needed</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => {
                    const current = hasProfile ? (skillMap[row.skillKey]?.level ?? 1) : null;
                    return (
                      <tr key={row.skillKey}>
                        <th scope="row">
                          <span className="osrs-quest__heatmap-rowbtn">
                            <img src={skillIconUrl(row.skillKey)} alt="" width={16} height={16} />
                            {row.skillKey}
                          </span>
                        </th>
                        {data.regions.map((region) => {
                          const skill = region.tiers[tier].skills.find((item) => item.skill === row.skillKey);
                          const value = skill?.level ?? 0;
                          const paint = cellPaint(value, maxLevel, current);
                          return (
                            <td key={region.id}>
                              <button
                                type="button"
                                className="osrs-quest__heatmap-cell"
                                style={{ background: paint.fill, color: paint.ink }}
                                onClick={() => setSelectedRegion(region.id)}
                                title={
                                  value
                                    ? `${region.label} ${row.skillKey} ${value}${current != null ? ` · you ${current}` : ""}`
                                    : `${region.label}: no ${row.skillKey} requirement`
                                }
                              >
                                {value ? (
                                  <>
                                    {value}
                                    {paint.mark ? <span className="osrs-quest__heatmap-gap">{paint.mark}</span> : null}
                                  </>
                                ) : (
                                  ""
                                )}
                              </button>
                            </td>
                          );
                        })}
                        <td className="osrs-quest__heatmap-total">{row.maxLevel}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              <section className="osrs-quest__goals" aria-label="Closest diary goals">
                <div className="osrs-quest__goals-head">
                  <h2>Closest next</h2>
                  <label>
                    Rank by
                    <select value={gapMetric} onChange={(event) => setGapMetric(event.target.value as GapMetric)}>
                      <option value="xp">Remaining XP</option>
                      <option value="levels">Missing levels</option>
                    </select>
                  </label>
                </div>
                {!hasProfile ? (
                  <p className="osrs-quest__heatmap-panel-hint">Look up a character to rank diary regions by remaining XP or missing levels.</p>
                ) : (
                  <ol className="osrs-quest__goals-list">
                    {ranks.map((rank) => (
                      <li key={rank.id}>
                        <button type="button" className="osrs-quest__list-btn" onClick={() => setSelectedRegion(rank.id.replace("diary:", ""))}>
                          <span>
                            <span className="osrs-quest__heatmap-quest">{rank.label}</span>
                            <span className="osrs-quest__heatmap-quest-meta">
                              {gapMetric === "xp"
                                ? `${Math.round(rank.remainingXp ?? 0).toLocaleString("en-GB")} XP`
                                : `${rank.missingLevels ?? "?"} levels`}
                              {rank.skillReady ? " · skills ready" : " · skills short"}
                              {rank.other.length ? ` · ${rank.other.join("; ")}` : ""}
                            </span>
                          </span>
                        </button>
                      </li>
                    ))}
                  </ol>
                )}
              </section>
            </div>
            <aside className="osrs-quest__heatmap-panel" aria-label="Diary details">
              {selected ? (
                <>
                  <p className="osrs-quest__heatmap-panel-title">
                    {selected.label} {tier}
                  </p>
                  <p className="osrs-quest__heatmap-panel-meta">
                    Wiki totals already include lower tiers.{" "}
                    <a href={selected.wiki_url} target="_blank" rel="noreferrer">
                      Open {selected.label} Diary
                    </a>
                  </p>
                  <ul className="osrs-quest__heatmap-list">
                    {diaryTargets(selected, tier).map((skill) => {
                      const gap = gapsForTargets([skill], profile)[0];
                      return (
                        <li key={skill.skillKey}>
                          {skill.skillLabel} {skill.level}
                          {gap?.currentLevel != null ? ` · you ${gap.currentLevel}` : ""}
                          {gap?.met === false ? ` · gap ${gap.missingLevels}` : gap?.met ? " · met" : ""}
                        </li>
                      );
                    })}
                  </ul>
                  {selected.tiers[tier].quests.length ? (
                    <p className="osrs-quest__heatmap-panel-meta">Quests: {selected.tiers[tier].quests.join(", ")}</p>
                  ) : null}
                  {selected.tiers[tier].combat ? (
                    <p className="osrs-quest__heatmap-panel-meta">Combat {selected.tiers[tier].combat}</p>
                  ) : null}
                  {selected.tiers[tier].other.map((item) => (
                    <p key={item} className="osrs-quest__heatmap-panel-meta">
                      {item}
                    </p>
                  ))}
                  {selected.tiers[tier].notes.map((item) => (
                    <p key={item} className="osrs-quest__heatmap-panel-meta">
                      {item}
                    </p>
                  ))}
                </>
              ) : (
                <p className="osrs-quest__heatmap-panel-hint">
                  Elite is the default. Each cell is the wiki’s cumulative skill requirement through the selected tier. Click a
                  region for quests, combat, and other gates.
                </p>
              )}
            </aside>
          </div>
        </div>
      </div>
      <p className="osrs-quest__credit">
        Wiki data {wikiCreditDate(data.source.fetched_at)}. {data.source.license}. Requirements from{" "}
        <a href={data.source.index_url} target="_blank" rel="noreferrer">
          Achievement Diary
        </a>{" "}
        regional overviews. Skills via Wise Old Man.
      </p>
      <p className="osrs-quest__credit">
        <Link to={DIARIES_PATH}>Diaries</Link>
      </p>
    </div>
  );
}
