import { useEffect, useMemo, useRef } from "react";
import { attachQuestGraphZoom } from "../osrs-quests/graphInteraction";
import { SkillNodeMark } from "./SkillNodeMark";
import { layoutSkillNeighborhood, layoutSkillTimeline } from "./layoutTimeline";
import type { SkillGraph, SkillGraphEdge, SkillPlayerStatus } from "./types";

type Props = {
  graph: SkillGraph;
  focusId: string;
  highlightId: string | null;
  statusById: Record<string, SkillPlayerStatus>;
  currentLevel: number | null;
  onNodeClick: (nodeId: string) => void;
  onNodeMenu: (nodeId: string, point: { clientX: number; clientY: number }) => void;
  onNodeFocus: (nodeId: string) => void;
  onBackgroundClick: () => void;
};

function edgePath(
  edge: SkillGraphEdge,
  nodesById: Map<string, { x: number; y: number; width: number; height: number }>,
): string {
  const from = nodesById.get(edge.from_node_id);
  const to = nodesById.get(edge.to_node_id);
  if (!from || !to) throw new Error(`skill timeline: missing endpoints for ${edge.id}`);
  const x1 = from.x + from.width;
  const y1 = from.y + from.height / 2;
  const x2 = to.x;
  const y2 = to.y + to.height / 2;
  const mid = (x1 + x2) / 2;
  return `M ${x1} ${y1} C ${mid} ${y1}, ${mid} ${y2}, ${x2} ${y2}`;
}

export function SkillTimelineSvg({
  graph,
  focusId,
  highlightId,
  statusById,
  currentLevel,
  onNodeClick,
  onNodeMenu,
  onNodeFocus,
  onBackgroundClick,
}: Props) {
  const svgRef = useRef<SVGSVGElement>(null);
  const layout = useMemo(() => {
    const focus = graph.nodes.find((node) => node.id === focusId);
    if (!focus) throw new Error(`skill timeline: unknown focus ${focusId}`);
    return focus.category === "skill"
      ? layoutSkillTimeline(graph, focusId, currentLevel)
      : layoutSkillNeighborhood(graph, focusId);
  }, [currentLevel, focusId, graph]);
  const nodesById = new Map(layout.nodes.map((node) => [node.id, node]));
  const viewWidth = Math.max(layout.width + 40, 720);
  const fullHeight = Math.max(layout.height + 24, 420);
  const originY =
    layout.kind === "timeline" && layout.currentY != null ? Math.max(0, layout.currentY - 48) : 0;
  const viewHeight = layout.kind === "timeline" ? Math.min(640, fullHeight - originY) : fullHeight;
  const hotIds = useMemo(() => {
    if (!highlightId) return null;
    const ids = new Set<string>([highlightId]);
    for (const edge of layout.edges) {
      if (edge.from_node_id === highlightId) ids.add(edge.to_node_id);
      if (edge.to_node_id === highlightId) ids.add(edge.from_node_id);
    }
    return ids;
  }, [highlightId, layout.edges]);

  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    return attachQuestGraphZoom(svg, [0.25, 2.5], true);
  }, [currentLevel, focusId, layout.currentY, layout.height, layout.kind, layout.width]);

  return (
    <svg
      ref={svgRef}
      className="osrs-quest__svg"
      viewBox={`0 ${originY} ${viewWidth} ${viewHeight}`}
      preserveAspectRatio="xMinYMin meet"
      role="img"
      aria-label={layout.kind === "timeline" ? "Skill unlock timeline" : "Skill method neighborhood"}
      onClick={(event) => {
        const target = event.target as Element | null;
        if (target?.closest?.(".osrs-quest__node")) return;
        onBackgroundClick();
      }}
    >
      <g className="osrs-quest__zoom">
        {layout.kind === "timeline" ? (
          <g className="osrs-skill__rail">
            <line className="osrs-quest__rail-line" x1={80} y1={28} x2={80} y2={layout.height - 20} />
            {layout.rail.map((mark) => (
              <text
                key={mark.level}
                className={`osrs-quest__rail-level${mark.current ? " osrs-quest__rail-level--now" : ""}`}
                x={72}
                y={mark.y + 3}
                textAnchor="end"
              >
                {mark.level}
              </text>
            ))}
            {layout.currentY != null && currentLevel != null ? (
              <g>
                <line
                  className="osrs-quest__rail-now"
                  x1={88}
                  y1={layout.currentY - 6}
                  x2={viewWidth - 24}
                  y2={layout.currentY - 6}
                />
                <text className="osrs-skill__now-label" x={92} y={layout.currentY - 10}>
                  You {currentLevel}
                </text>
              </g>
            ) : null}
          </g>
        ) : (
          <g className="osrs-skill__headers">
            {layout.headers.map((header) => (
              <text key={header.label} className="osrs-skill__colhead" x={header.x} y={24}>
                {header.label}
              </text>
            ))}
          </g>
        )}
        <g className="osrs-quest__edges">
          {layout.edges.map((edge) => {
            const skillish = edge.relationship_type !== "feeds";
            const hot = highlightId ? edge.from_node_id === highlightId || edge.to_node_id === highlightId : false;
            const label =
              edge.relationship_type === "feeds"
                ? edge.item_name ?? ""
                : edge.level != null
                  ? String(edge.level)
                  : "";
            const from = nodesById.get(edge.from_node_id);
            const to = nodesById.get(edge.to_node_id);
            if (!from || !to) throw new Error(`skill timeline: missing endpoints for ${edge.id}`);
            return (
              <g key={edge.id}>
                <path
                  d={edgePath(edge, nodesById)}
                  className={[
                    "osrs-quest__edge",
                    skillish ? "osrs-quest__edge--skill" : "",
                    hot ? "osrs-quest__edge--highlight" : "",
                    highlightId && !hot ? "osrs-quest__edge--dim" : "",
                  ]
                    .filter(Boolean)
                    .join(" ")}
                />
                {label && (!highlightId || hot) ? (
                  <text
                    className="osrs-quest__edge-label"
                    x={(from.x + from.width + to.x) / 2}
                    y={(from.y + from.height / 2 + to.y + to.height / 2) / 2 - 6}
                    textAnchor="middle"
                  >
                    {label}
                  </text>
                ) : null}
              </g>
            );
          })}
        </g>
        <g className="osrs-quest__nodes">
          {layout.nodes.map((node) => (
            <SkillNodeMark
              key={node.id}
              node={node}
              status={statusById[node.id] ?? "unknown"}
              isFocus={node.id === focusId}
              isHighlight={node.id === highlightId}
              muted={Boolean(hotIds && !hotIds.has(node.id))}
              compactSkill={layout.kind === "timeline" && node.category === "skill"}
              onActivate={() => onNodeClick(node.id)}
              onMenu={(point) => onNodeMenu(node.id, point)}
              onFocus={() => onNodeFocus(node.id)}
            />
          ))}
        </g>
      </g>
    </svg>
  );
}
