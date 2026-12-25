import { useEffect, useMemo, useState } from "react";
import { interpolateRgb } from "d3";

import type { CharacterProfile } from "../osrs-character/types";
import { skillIconUrl } from "../osrs-mmg/skillIconUrl";
import {
  buildSkillMethodHeatmap,
  heatmapCellAt,
  hitsForSelection,
  type SkillHeatmapHit,
  type SkillMethodHeatmap,
} from "./skillMethodHeatmap";
import {
  profileSkillMap,
  rankMethod,
  sortMethodRanks,
  type MethodRank,
} from "./skillRequirements";
import type { SkillGapMetric, SkillGraph, SkillGraphNode, SkillHeatmapColumns, SkillPlayerStatus } from "./types";

const LEVEL_FILL = interpolateRgb("#f4ead0", "#3f5a28");
const GAP_FILL = interpolateRgb("#f0d48a", "#8a3030");
const EMPTY_FILL = "rgba(244, 234, 208, 0.28)";
const MET_FILL = "#cfe4b8";

type Selection =
  | { kind: "cell"; skillKey: string; columnId: string }
  | { kind: "row"; skillKey: string }
  | { kind: "column"; columnId: string };

type Props = {
  graph: SkillGraph;
  methods: SkillGraphNode[];
  statusById: Record<string, SkillPlayerStatus>;
  profile: CharacterProfile | null;
  columnMode: SkillHeatmapColumns;
  onNodeFocus: (nodeId: string) => void;
};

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

function selectionEquals(left: Selection | null, right: Selection): boolean {
  if (!left || left.kind !== right.kind) return false;
  if (left.kind === "cell" && right.kind === "cell") {
    return left.skillKey === right.skillKey && left.columnId === right.columnId;
  }
  if (left.kind === "row" && right.kind === "row") return left.skillKey === right.skillKey;
  if (left.kind === "column" && right.kind === "column") return left.columnId === right.columnId;
  return false;
}

function selectionTitle(matrix: SkillMethodHeatmap, selection: Selection): string {
  if (selection.kind === "row") return `${selection.skillKey} · max needed`;
  if (selection.kind === "column") {
    const column = matrix.columns.find((item) => item.id === selection.columnId);
    if (!column) throw new Error(`skill heatmap: missing column ${selection.columnId}`);
    return `${column.label} · all skills`;
  }
  return `${selection.skillKey} × ${matrix.columns.find((column) => column.id === selection.columnId)?.label ?? selection.columnId}`;
}

function formatXp(value: number | null): string {
  if (value == null) return "unknown";
  return Math.round(value).toLocaleString("en-GB");
}

function uniqueHits(hits: SkillHeatmapHit[]): SkillHeatmapHit[] {
  const byId = new Map<string, SkillHeatmapHit>();
  for (const hit of hits) {
    const existing = byId.get(hit.method.id);
    if (!existing || hit.level > existing.level) byId.set(hit.method.id, hit);
  }
  return [...byId.values()].sort((left, right) => left.method.label.localeCompare(right.method.label));
}

export function SkillHeatmap({ graph, methods, statusById, profile, columnMode, onNodeFocus }: Props) {
  const matrix = useMemo(() => buildSkillMethodHeatmap(graph, methods, columnMode), [columnMode, graph, methods]);
  const [selection, setSelection] = useState<Selection | null>(null);
  const [gapMetric, setGapMetric] = useState<SkillGapMetric>("xp");
  const skillMap = useMemo(() => profileSkillMap(profile), [profile]);
  const hasProfile = Boolean(profile) && Object.keys(skillMap).length > 0;

  useEffect(() => {
    setSelection(null);
  }, [columnMode, methods]);

  const ranks = useMemo(() => {
    const built: MethodRank[] = methods
      .filter((method) => method.category === "method")
      .map((method) => rankMethod(graph, method, profile))
      .filter((rank) => rank.incomplete || rank.skillReady !== true);
    return sortMethodRanks(built, gapMetric).slice(0, 12);
  }, [gapMetric, graph, methods, profile]);

  const lines = useMemo(() => (selection ? uniqueHits(hitsForSelection(matrix, selection)) : []), [matrix, selection]);

  function toggle(next: Selection) {
    setSelection((prev) => (selectionEquals(prev, next) ? null : next));
  }

  if (matrix.rows.length === 0) {
    return <p className="osrs-quest__empty">No skill requirements in the current filters. Relax members, skill, or cross-skill.</p>;
  }

  return (
    <div className="osrs-quest__heatmap">
      <div className="osrs-quest__heatmap-scroll">
        <table className="osrs-quest__heatmap-table">
          <thead>
            <tr>
              <th className="osrs-quest__heatmap-corner">Skill</th>
              {matrix.columns.map((column) => {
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
                        {columnMode === "skill" ? <img src={skillIconUrl(column.label)} alt="" width={14} height={14} /> : null}
                        <span className="osrs-quest__heatmap-colswatch" style={{ background: column.color }} aria-hidden />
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
              const rowSelected = selection?.kind === "row" && selection.skillKey === row.skillKey;
              const current = hasProfile ? (skillMap[row.skillKey]?.level ?? 1) : null;
              return (
                <tr key={row.skillKey}>
                  <th className={rowSelected ? "osrs-quest__heatmap-row--on" : undefined} scope="row">
                    <button
                      type="button"
                      className="osrs-quest__heatmap-rowbtn"
                      onClick={() => toggle({ kind: "row", skillKey: row.skillKey })}
                      title={`${row.skillLabel}: max ${row.maxLevel}`}
                    >
                      <img src={skillIconUrl(row.skillKey)} alt="" width={16} height={16} />
                      {row.skillLabel}
                    </button>
                  </th>
                  {matrix.columns.map((column) => {
                    const cell = heatmapCellAt(matrix, row.skillKey, column.id);
                    const value = cell?.maxLevel ?? 0;
                    const paint = cellPaint(value, matrix.totals.maxLevel, current);
                    const selected =
                      selection?.kind === "cell" && selection.skillKey === row.skillKey && selection.columnId === column.id;
                    return (
                      <td key={column.id}>
                        <button
                          type="button"
                          className={`osrs-quest__heatmap-cell${selected ? " osrs-quest__heatmap-cell--on" : ""}`}
                          style={{ background: paint.fill, color: paint.ink }}
                          onClick={() => toggle({ kind: "cell", skillKey: row.skillKey, columnId: column.id })}
                          aria-label={`${row.skillLabel} × ${column.label}: ${value || 0}`}
                          title={
                            value
                              ? `${row.skillLabel} ${value}${current != null ? ` · you ${current}` : ""}`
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
        <section className="osrs-quest__goals" aria-label="Closest next methods">
          <div className="osrs-quest__goals-head">
            <h2>Closest next</h2>
            <label>
              Rank by
              <select value={gapMetric} onChange={(event) => setGapMetric(event.target.value as SkillGapMetric)}>
                <option value="xp">Remaining XP</option>
                <option value="levels">Missing levels</option>
              </select>
            </label>
          </div>
          {!hasProfile ? (
            <p className="osrs-quest__heatmap-panel-hint">
              Look up a Wise Old Man character to rank locked methods by remaining XP or missing levels.
            </p>
          ) : ranks.length === 0 ? (
            <p className="osrs-quest__empty">Every method in the current filters is ready.</p>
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
      <aside className="osrs-quest__heatmap-panel" aria-label="Matching methods">
        {selection ? (
          <>
            <p className="osrs-quest__heatmap-panel-title">{selectionTitle(matrix, selection)}</p>
            <p className="osrs-quest__heatmap-panel-meta">
              {selection.kind === "column"
                ? `max ${matrix.columns.find((column) => column.id === selection.columnId)?.maxLevel ?? 0}`
                : selection.kind === "row"
                  ? `max ${matrix.rows.find((row) => row.skillKey === selection.skillKey)?.maxLevel ?? 0}`
                  : `max ${heatmapCellAt(matrix, selection.skillKey, selection.columnId)?.maxLevel ?? 0}`}
            </p>
            {lines.length === 0 ? (
              <p className="osrs-quest__empty">No methods set this requirement.</p>
            ) : (
              <ul className="osrs-quest__heatmap-list">
                {lines.map((line) => {
                  const status = statusById[line.method.id] ?? "unknown";
                  return (
                    <li key={line.method.id}>
                      <button type="button" className="osrs-quest__list-btn" onClick={() => onNodeFocus(line.method.id)}>
                        <span className={`osrs-quest__dot osrs-quest__dot--${status}`} />
                        <span>
                          <span className="osrs-quest__heatmap-quest">{line.method.label}</span>
                          <span className="osrs-quest__heatmap-quest-meta">
                            {[line.method.primary_skill, line.method.method_type, `${line.skillLabel} ${line.level}`]
                              .filter(Boolean)
                              .join(" · ")}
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
            Click a cell to see which methods set that skill level. Max needed is the highest requirement in the current
            filters. Click a method to open its guide.
          </p>
        )}
      </aside>
    </div>
  );
}
