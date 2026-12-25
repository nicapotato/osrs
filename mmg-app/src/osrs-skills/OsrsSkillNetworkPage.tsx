import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { toast } from "sonner";

import { getActiveRankingsProfile, patchActiveProfileWomPlayer } from "../osrs-mmg/kphPreferences";
import type { CharacterProfile } from "../osrs-character/types";
import { loadWomPlayer, refreshWomPlayer, WomApiError } from "../osrs-character/womClient";
import { useQuestGraphSelection } from "../osrs-quests/graphInteraction";
import { SKILLS_PATH, skillPath } from "../routes";
import { SkillChordSvg } from "./SkillChordSvg";
import { SkillGraphLegend } from "./SkillGraphLegend";
import { SkillHeatmap } from "./SkillHeatmap";
import { SkillNetworkSvg } from "./SkillNetworkSvg";
import { SkillNodeMenu } from "./SkillNodeMenu";
import { SkillSankeySvg } from "./SkillSankeySvg";
import { indexSkillGraph } from "./graphIndex";
import { FORCE_DEFAULT_SKILL, forceScopeReady, skillNetworkSubgraph } from "./layoutNetwork";
import { loadSkillGraph } from "./loadGraph";
import { playerContextFromProfile, statusForNode } from "./playerState";
import { EMPTY_SKILL_FILTERS, methodMatchesFilters, uniquePrimarySkills, type SkillFilters } from "./skillFilters";
import type {
  CrossSkillFilter,
  MembersFilter,
  SkillGraph,
  SkillHeatmapColumns,
  SkillNetworkView,
  SkillPlayerStatus,
} from "./types";

function wikiCreditDate(iso: string): string {
  return new Date(iso).toLocaleString("en-GB", { dateStyle: "medium" });
}

export default function OsrsSkillNetworkPage() {
  const navigate = useNavigate();
  const [graph, setGraph] = useState<SkillGraph | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filters, setFilters] = useState<SkillFilters>(EMPTY_SKILL_FILTERS);
  const sharedFiltersRef = useRef(EMPTY_SKILL_FILTERS);
  const [view, setView] = useState<SkillNetworkView>("heatmap");
  const [heatmapColumns, setHeatmapColumns] = useState<SkillHeatmapColumns>("skill");
  const [profile, setProfile] = useState<CharacterProfile | null>(() => getActiveRankingsProfile().wom_player);
  const [usernameInput, setUsernameInput] = useState(profile?.displayName ?? "");
  const [womLoading, setWomLoading] = useState(false);
  const [isolatedId, setIsolatedId] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    loadSkillGraph()
      .then((loaded) => {
        if (!cancelled) setGraph(loaded);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : "Failed to load skill graph");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const indexed = useMemo(() => (graph ? indexSkillGraph(graph) : null), [graph]);
  const playerCtx = useMemo(() => playerContextFromProfile(profile), [profile]);
  const statusById = useMemo(() => {
    const result: Record<string, SkillPlayerStatus> = {};
    if (!graph || !indexed) return result;
    for (const node of graph.nodes) {
      result[node.id] = statusForNode(graph, node, playerCtx, indexed.incoming);
    }
    return result;
  }, [graph, indexed, playerCtx]);
  const skillOptions = useMemo(() => (graph ? uniquePrimarySkills(graph.nodes) : []), [graph]);
  const visible = useMemo(
    () => (graph ? skillNetworkSubgraph(graph, filters, isolatedId) : null),
    [filters, graph, isolatedId],
  );
  const heatmapMethods = useMemo(() => {
    if (!graph) return [];
    return graph.nodes.filter((node) => node.category === "method" && methodMatchesFilters(node, filters));
  }, [filters, graph]);

  const focusNode = useCallback(
    (nodeId: string) => {
      navigate(skillPath(nodeId));
    },
    [navigate],
  );
  const selection = useQuestGraphSelection(focusNode);

  function onNetworkNodeClick(nodeId: string) {
    selection.closeMenu();
    setIsolatedId((prev) => (prev === nodeId ? null : nodeId));
  }

  useEffect(() => {
    setIsolatedId(null);
    selection.clear();
  }, [filters, view]);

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
      const message =
        err instanceof WomApiError ? err.message : err instanceof Error ? err.message : "WOM lookup failed";
      toast.error(message);
    } finally {
      setWomLoading(false);
    }
  }

  if (error) {
    return (
      <div className="osrs-mmg osrs-mmg--fill osrs-quest">
        <header className="osrs-mmg__header osrs-mmg__header--compact">
          <h1>Skill network</h1>
        </header>
        <p className="osrs-quest__error">{error}</p>
      </div>
    );
  }

  if (!graph || !indexed || !visible) {
    return (
      <div className="osrs-mmg osrs-mmg--fill osrs-quest">
        <p>Loading skill graph…</p>
      </div>
    );
  }

  const menu = selection.menu;
  const menuNode = menu ? indexed.nodesById.get(menu.nodeId) : null;
  if (menu && !menuNode) {
    throw new Error(`skill network: menu missing ${menu.nodeId}`);
  }

  const shownCount = view === "heatmap" ? heatmapMethods.length : visible.nodes.filter((node) => node.category === "method").length;
  const forceReady = forceScopeReady(filters.skill, isolatedId);

  return (
    <div className="osrs-mmg osrs-quest">
      <div className="osrs-quest__stage">
        <header className="osrs-mmg__header osrs-mmg__header--compact">
          <div className="osrs-mmg__header-row">
            <h1>Skill network</h1>
            <nav className="osrs-mmg__header-nav" aria-label="Page links">
              <a href="/">Home</a>
              <Link to="/mmg">Money makers</Link>
              <Link to="/quests">Quests</Link>
              <Link to={SKILLS_PATH}>Guide</Link>
            </nav>
          </div>
        </header>

        <div className="osrs-quest__toolbar">
          <label className="osrs-mmg__field osrs-quest__field">
            View
            <select
              value={view}
              onChange={(event) => {
                const next = event.target.value as SkillNetworkView;
                if (next === "force" && view !== "force") {
                  sharedFiltersRef.current = filters;
                  setFilters((prev) => (prev.skill ? prev : { ...prev, skill: FORCE_DEFAULT_SKILL }));
                } else if (view === "force" && next !== "force") {
                  setFilters(sharedFiltersRef.current);
                }
                setView(next);
              }}
            >
              <option value="heatmap">Skill heatmap</option>
              <option value="force">Force network</option>
              <option value="chord">Chord</option>
              <option value="sankey">Sankey</option>
            </select>
          </label>
          {view === "heatmap" ? (
            <label className="osrs-mmg__field osrs-quest__field">
              Columns
              <select
                value={heatmapColumns}
                onChange={(event) => setHeatmapColumns(event.target.value as SkillHeatmapColumns)}
              >
                <option value="skill">Primary skill</option>
                <option value="methodType">Method type</option>
              </select>
            </label>
          ) : null}
          <label className="osrs-mmg__field osrs-quest__field">
            Cross-skill
            <select
              value={String(filters.minCross)}
              onChange={(event) =>
                setFilters((prev) => ({ ...prev, minCross: Number(event.target.value) as CrossSkillFilter }))
              }
            >
              <option value="1">All methods</option>
              <option value="2">2+ skills</option>
              <option value="3">3+ skills</option>
            </select>
          </label>
          <label className="osrs-mmg__field osrs-quest__field">
            Members
            <select
              value={filters.members}
              onChange={(event) => setFilters((prev) => ({ ...prev, members: event.target.value as MembersFilter }))}
            >
              <option value="all">All</option>
              <option value="members">Members</option>
              <option value="f2p">Free-to-play</option>
            </select>
          </label>
          <label className="osrs-mmg__field osrs-quest__field">
            Primary skill
            <select value={filters.skill} onChange={(event) => setFilters((prev) => ({ ...prev, skill: event.target.value }))}>
              <option value="">{view === "force" ? "Choose a skill" : "All skills"}</option>
              {skillOptions.map((skill) => (
                <option key={skill} value={skill}>
                  {skill}
                </option>
              ))}
            </select>
          </label>
          <p className="osrs-mmg__search-count osrs-quest__field">{shownCount} methods</p>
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

        <div className={`osrs-quest__canvas${view === "heatmap" ? " osrs-quest__canvas--heatmap" : ""}`}>
          {view !== "heatmap" && visible.nodes.length === 0 ? (
            <p className="osrs-quest__empty">Nothing matches these filters.</p>
          ) : view === "heatmap" ? (
            heatmapMethods.length === 0 ? (
              <p className="osrs-quest__empty">Nothing matches these filters.</p>
            ) : (
              <SkillHeatmap
                graph={graph}
                methods={heatmapMethods}
                statusById={statusById}
                profile={profile}
                columnMode={heatmapColumns}
                onNodeFocus={selection.onNodeFocus}
              />
            )
          ) : view === "force" ? (
            !forceReady ? (
              <p className="osrs-quest__empty">
                Force network needs one skill. Woodcutting is the default; pick another skill or isolate a method.
              </p>
            ) : (
              <SkillNetworkSvg
                graph={graph}
                filters={filters}
                isolatedId={isolatedId}
                highlightId={isolatedId}
                statusById={statusById}
                onNodeClick={onNetworkNodeClick}
                onNodeMenu={selection.onNodeMenu}
                onNodeFocus={selection.onNodeFocus}
                onBackgroundClick={() => {
                  setIsolatedId(null);
                  selection.clear();
                }}
              />
            )
          ) : view === "chord" ? (
            <SkillChordSvg
              graph={graph}
              filters={filters}
              isolatedId={isolatedId}
              onSkillClick={(skill) => navigate(skillPath(`skill:${skill.toLowerCase()}`))}
            />
          ) : (
            <SkillSankeySvg
              graph={graph}
              filters={filters}
              isolatedId={isolatedId}
              onSkillClick={(skill) => navigate(skillPath(`skill:${skill.toLowerCase()}`))}
            />
          )}
          {menu && menuNode ? (
            <SkillNodeMenu
              node={menuNode}
              x={menu.x}
              y={menu.y}
              onFocus={() => selection.onNodeFocus(menu.nodeId)}
              onClose={selection.closeMenu}
            />
          ) : null}
        </div>
      </div>

      <SkillGraphLegend variant={view === "heatmap" ? "heatmap" : "network"} />
      <p className="osrs-quest__credit">
        Wiki data {wikiCreditDate(graph.source.fetched_at)}. {graph.source.license}. Cross-skill methods from wiki
        Bucket recipes plus item feeds between gathering and processing.
        {view === "heatmap"
          ? " Cells show the highest required level for that skill. Max needed is the highest requirement in the current filters. With a character, green means the requirement is met. Click a cell to see which methods set it."
          : view === "force"
            ? " Force network opens on Woodcutting. Higher-level methods sit above lower ones. Skill chips show an icon and the highest required level. Click a node to isolate its neighborhood."
            : " Click a skill to open its guide."}
      </p>
    </div>
  );
}
