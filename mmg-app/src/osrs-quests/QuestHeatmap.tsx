import { useEffect, useMemo, useState } from "react";
import { interpolateRgb } from "d3";

import type { CharacterProfile } from "../osrs-character/types";
import { skillIconUrl } from "../osrs-mmg/skillIconUrl";
import { seriesIconUrl } from "./questFilters";
import {
  gapsForTargets,
  profileSkillMap,
  rankGoal,
  requirementSetForQuests,
  sortGoalRanks,
  type GoalRank,
} from "./requirements";
import {
  buildSkillHeatmap,
  heatmapCellAt,
  hitsForSelection,
  sortHeatmap,
  type HeatmapHit,
  type SkillHeatmap,
} from "./skillHeatmap";
import type {
  GapMetric,
  HeatmapColumnMode,
  HeatmapMetric,
  HeatmapSort,
  QuestGraph,
  QuestGraphNode,
  QuestPlayerStatus,
} from "./types";

const LEVEL_FILL = interpolateRgb("#f4ead0", "#3f5a28");
const GAP_FILL = interpolateRgb("#f0d48a", "#8a3030");
const EMPTY_FILL = "rgba(244, 234, 208, 0.28)";
const MET_FILL = "#cfe4b8";

type Selection =
  | { kind: "cell"; skillId: string; columnId: string }
  | { kind: "row"; skillId: string }
  | { kind: "column"; columnId: string };

type QuestLine = {
  quest: QuestGraphNode;
  levels: { skillLabel: string; level: number; boostable: boolean; ironmanOnly: boolean }[];
};

type Props = {
  graph: QuestGraph;
  visibleQuestIds: Set<string>;
  statusById: Record<string, QuestPlayerStatus>;
  profile: CharacterProfile | null;
  completed: Set<string>;
  columnMode: HeatmapColumnMode;
  metric?: HeatmapMetric;
  columnSort: HeatmapSort;
  rowSort: HeatmapSort;
  onNodeMenu: (nodeId: string, point: { clientX: number; clientY: number }) => void;
  onNodeFocus: (nodeId: string) => void;
};

function statusClass(status: QuestPlayerStatus): string {
  if (status === "done") return "osrs-quest__dot--done";
  if (status === "ready") return "osrs-quest__dot--ready";
  if (status === "locked") return "osrs-quest__dot--locked";
  return "";
}

function cellPaint(
  level: number,
  max: number,
  current: number | null,
): { fill: string; ink: string; mark: string } {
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

function questLinesFromHits(hits: HeatmapHit[]): QuestLine[] {
  const byId = new Map<string, QuestLine>();
  for (const hit of hits) {
    const existing = byId.get(hit.quest.id);
    if (!existing) {
      byId.set(hit.quest.id, {
        quest: hit.quest,
        levels: [
          {
            skillLabel: hit.skillLabel,
            level: hit.level,
            boostable: hit.boostable,
            ironmanOnly: hit.ironmanOnly,
          },
        ],
      });
      continue;
    }
    existing.levels.push({
      skillLabel: hit.skillLabel,
      level: hit.level,
      boostable: hit.boostable,
      ironmanOnly: hit.ironmanOnly,
    });
  }
  return [...byId.values()].sort((left, right) => left.quest.label.localeCompare(right.quest.label));
}

function selectionEquals(left: Selection | null, right: Selection): boolean {
  if (!left || left.kind !== right.kind) return false;
  if (left.kind === "cell" && right.kind === "cell") {
    return left.skillId === right.skillId && left.columnId === right.columnId;
  }
  if (left.kind === "row" && right.kind === "row") return left.skillId === right.skillId;
  if (left.kind === "column" && right.kind === "column") return left.columnId === right.columnId;
  return false;
}

function selectionTitle(matrix: SkillHeatmap, selection: Selection): string {
  if (selection.kind === "row") {
    const row = matrix.rows.find((item) => item.skillId === selection.skillId);
    if (!row) throw new Error(`quest heatmap: missing row ${selection.skillId}`);
    return `${row.skillLabel} · max needed`;
  }
  if (selection.kind === "column") {
    const column = matrix.columns.find((item) => item.id === selection.columnId);
    if (!column) throw new Error(`quest heatmap: missing column ${selection.columnId}`);
    return `${column.label} · all skills`;
  }
  const row = matrix.rows.find((item) => item.skillId === selection.skillId);
  const column = matrix.columns.find((item) => item.id === selection.columnId);
  if (!row) throw new Error(`quest heatmap: missing row ${selection.skillId}`);
  if (!column) throw new Error(`quest heatmap: missing column ${selection.columnId}`);
  return `${row.skillLabel} × ${column.label}`;
}

function columnHeaderIcon(columnLabel: string, mode: HeatmapColumnMode): string | null {
  if (mode !== "series") return null;
  return seriesIconUrl(columnLabel);
}

function formatXp(value: number | null): string {
  if (value == null) return "unknown";
  return Math.round(value).toLocaleString("en-GB");
}

export function QuestHeatmap({
  graph,
  visibleQuestIds,
  statusById,
  profile,
  completed,
  columnMode,
  columnSort,
  rowSort,
  onNodeMenu,
  onNodeFocus,
}: Props) {
  const ironman =
    profile?.playerType === "ironman" || profile?.playerType === "hardcore" || profile?.playerType === "ultimate";
  const raw = useMemo(
    () => buildSkillHeatmap(graph, visibleQuestIds, columnMode, ironman),
    [columnMode, graph, ironman, visibleQuestIds],
  );
  const matrix = useMemo(() => sortHeatmap(raw, columnSort, rowSort), [columnSort, raw, rowSort]);
  const [selection, setSelection] = useState<Selection | null>(null);
  const [gapMetric, setGapMetric] = useState<GapMetric>("xp");
  const skillMap = useMemo(() => profileSkillMap(profile), [profile]);
  const hasProfile = Boolean(profile) && Object.keys(skillMap).length > 0;

  useEffect(() => {
    setSelection(null);
  }, [columnMode, visibleQuestIds]);

  const selectionSet = useMemo(
    () => requirementSetForQuests(graph, "selection", "Current filters", visibleQuestIds, ironman),
    [graph, ironman, visibleQuestIds],
  );
  const selectionGaps = useMemo(() => gapsForTargets(selectionSet.skills, profile), [profile, selectionSet.skills]);

  const ranks = useMemo(() => {
    const unfinished = graph.nodes.filter(
      (node) => visibleQuestIds.has(node.id) && !completed.has(node.id) && (node.category === "quest" || node.category === "miniquest"),
    );
    const built: GoalRank[] = unfinished.map((node) =>
      rankGoal(requirementSetForQuests(graph, node.id, node.label, [node.id], ironman), profile, completed, graph),
    );
    return sortGoalRanks(built, gapMetric).slice(0, 12);
  }, [completed, gapMetric, graph, ironman, profile, visibleQuestIds]);

  const lines = useMemo(
    () => (selection ? questLinesFromHits(hitsForSelection(matrix, selection)) : []),
    [matrix, selection],
  );

  function toggle(next: Selection) {
    setSelection((prev) => (selectionEquals(prev, next) ? null : next));
  }

  if (matrix.rows.length === 0) {
    return (
      <p className="osrs-quest__empty">
        No skill requirements in the current filters. Relax type, members, series, or difficulty.
      </p>
    );
  }

  return (
    <div className="osrs-quest__heatmap">
      <div className="osrs-quest__heatmap-scroll">
        <table className="osrs-quest__heatmap-table">
          <thead>
            <tr>
              <th className="osrs-quest__heatmap-corner">Skill</th>
              {matrix.columns.map((column) => {
                const icon = columnHeaderIcon(column.label, column.mode);
                const selected = selection?.kind === "column" && selection.columnId === column.id;
                return (
                  <th key={column.id} className={selected ? "osrs-quest__heatmap-head--on" : undefined}>
                    <button
                      type="button"
                      className="osrs-quest__heatmap-colbtn"
                      onClick={() => toggle({ kind: "column", columnId: column.id })}
                      title={`${column.label}: max required level ${column.maxLevel}`}
                    >
                      <span className="osrs-quest__heatmap-colbtn-inner">
                        {icon ? <img src={icon} alt="" width={14} height={14} /> : null}
                        <span
                          className="osrs-quest__heatmap-colswatch"
                          style={{ background: column.color }}
                          aria-hidden
                        />
                        {column.label}
                      </span>
                    </button>
                  </th>
                );
              })}
              <th className="osrs-quest__heatmap-total">Max needed</th>
            </tr>
          </thead>
          <tbody>
            {matrix.rows.map((row) => {
              const rowSelected = selection?.kind === "row" && selection.skillId === row.skillId;
              const current = hasProfile ? (skillMap[row.skillKey]?.level ?? 1) : null;
              return (
                <tr key={row.skillId}>
                  <th className={rowSelected ? "osrs-quest__heatmap-row--on" : undefined} scope="row">
                    <button
                      type="button"
                      className="osrs-quest__heatmap-rowbtn"
                      onClick={() => toggle({ kind: "row", skillId: row.skillId })}
                      title={`${row.skillLabel}: max ${row.maxLevel}`}
                    >
                      <img src={skillIconUrl(row.skillKey)} alt="" width={16} height={16} />
                      {row.skillLabel}
                    </button>
                  </th>
                  {matrix.columns.map((column) => {
                    const cell = heatmapCellAt(matrix, row.skillId, column.id);
                    const value = cell?.maxLevel ?? 0;
                    const paint = cellPaint(value, matrix.totals.maxLevel, current);
                    const selected =
                      selection?.kind === "cell" &&
                      selection.skillId === row.skillId &&
                      selection.columnId === column.id;
                    const gap = selectionGaps.find((item) => item.skillKey === row.skillKey);
                    return (
                      <td key={column.id}>
                        <button
                          type="button"
                          className={`osrs-quest__heatmap-cell${selected ? " osrs-quest__heatmap-cell--on" : ""}`}
                          style={{ background: paint.fill, color: paint.ink }}
                          onClick={() => toggle({ kind: "cell", skillId: row.skillId, columnId: column.id })}
                          aria-label={`${row.skillLabel} × ${column.label}: ${value || 0}`}
                          title={
                            value
                              ? `${row.skillLabel} ${value}${current != null ? ` · you ${current}` : ""}${
                                  gap?.missingLevels ? ` · gap ${gap.missingLevels}` : ""
                                }`
                              : `${row.skillLabel} × ${column.label}: no requirement`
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
                  <td className="osrs-quest__heatmap-total">{row.maxLevel || ""}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <section className="osrs-quest__goals" aria-label="Closest next goals">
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
            <p className="osrs-quest__heatmap-panel-hint">Look up a Wise Old Man character to rank unfinished quests by remaining XP or missing levels.</p>
          ) : ranks.length === 0 ? (
            <p className="osrs-quest__empty">No unfinished quests in the current filters.</p>
          ) : (
            <ol className="osrs-quest__goals-list">
              {ranks.map((rank) => (
                <li key={rank.id}>
                  <button type="button" className="osrs-quest__list-btn" onClick={() => onNodeFocus(rank.id)}>
                    <span>
                      <span className="osrs-quest__heatmap-quest">{rank.label}</span>
                      <span className="osrs-quest__heatmap-quest-meta">
                        {rank.incomplete
                          ? "Requirements incomplete on the wiki snapshot"
                          : `${gapMetric === "xp" ? `${formatXp(rank.remainingXp)} XP` : `${rank.missingLevels ?? "?"} levels`} · ${
                              rank.skillReady ? "skills ready" : "skills short"
                            }${rank.outstandingQuests.length ? ` · needs ${rank.outstandingQuests.join(", ")}` : ""}${
                              rank.other.length ? ` · ${rank.other.join("; ")}` : ""
                            }`}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ol>
          )}
        </section>
      </div>
      <aside className="osrs-quest__heatmap-panel" aria-label="Matching quests">
        {selection ? (
          <>
            <p className="osrs-quest__heatmap-panel-title">{selectionTitle(matrix, selection)}</p>
            <p className="osrs-quest__heatmap-panel-meta">
              {selection.kind === "column"
                ? `max ${matrix.columns.find((column) => column.id === selection.columnId)?.maxLevel ?? 0}`
                : selection.kind === "row"
                  ? `max ${matrix.rows.find((row) => row.skillId === selection.skillId)?.maxLevel ?? 0}`
                  : `max ${heatmapCellAt(matrix, selection.skillId, selection.columnId)?.maxLevel ?? 0}`}
            </p>
            {selection.kind === "column"
              ? (matrix.columns.find((column) => column.id === selection.columnId)?.set.started ?? []).map((name) => (
                  <p key={name} className="osrs-quest__heatmap-panel-meta">
                    Started only: {name}
                  </p>
                ))
              : null}
            {lines.length === 0 ? (
              <p className="osrs-quest__empty">No quests set this requirement.</p>
            ) : (
              <ul className="osrs-quest__heatmap-list">
                {lines.map((line) => {
                  const status = statusById[line.quest.id] ?? "unknown";
                  const levelText = line.levels
                    .map((item) => {
                      const tags = `${item.boostable ? "*" : ""}${item.ironmanOnly ? " IM" : ""}`;
                      return `${item.skillLabel} ${item.level}${tags}`;
                    })
                    .join(", ");
                  return (
                    <li key={line.quest.id}>
                      <button
                        type="button"
                        className="osrs-quest__list-btn"
                        onClick={() => onNodeFocus(line.quest.id)}
                        onContextMenu={(event) => {
                          event.preventDefault();
                          onNodeMenu(line.quest.id, { clientX: event.clientX, clientY: event.clientY });
                        }}
                        onDoubleClick={() => onNodeFocus(line.quest.id)}
                      >
                        <span className={`osrs-quest__dot ${statusClass(status)}`} />
                        <span>
                          <span className="osrs-quest__heatmap-quest">{line.quest.label}</span>
                          <span className="osrs-quest__heatmap-quest-meta">
                            {[line.quest.difficulty, line.quest.series, levelText].filter(Boolean).join(" · ")}
                          </span>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </>
        ) : (
          <p className="osrs-quest__heatmap-panel-hint">
            Click a cell to see which quests set that skill level. Max needed is the highest requirement in the current
            filters, including prerequisite quests. Click a name to open its neighborhood.
          </p>
        )}
      </aside>
    </div>
  );
}
