export function SkillGraphLegend({ variant }: { variant: "timeline" | "network" | "heatmap" }) {
  return (
    <aside className="osrs-quest__legend" aria-label="Skill graph legend">
      <p className="osrs-quest__legend-title">Legend</p>
      <div className="osrs-quest__legend-groups">
        <div className="osrs-quest__legend-group">
          <span className="osrs-quest__legend-heading">Nodes</span>
          <ul>
            <li>
              <span className="osrs-quest__legend-swatch osrs-quest__legend-swatch--skill" />
              Skill
            </li>
            <li>
              <span className="osrs-quest__legend-swatch osrs-quest__legend-swatch--quest" />
              Method / unlock
            </li>
            <li>Left color bar is the method's primary skill</li>
            <li>Ready methods fill green; locked methods fill rose</li>
          </ul>
        </div>
        <div className="osrs-quest__legend-group">
          <span className="osrs-quest__legend-heading">{variant === "heatmap" ? "Cells" : "Lines"}</span>
          {variant === "heatmap" ? (
            <ul>
              <li>Columns are primary skills or method types</li>
              <li>Each cell is the highest required level, not a method count</li>
              <li>Max needed is the highest requirement in the current filters</li>
              <li>Without a character, darker green means a higher required level</li>
              <li>With a character, green means the requirement is met and warmer cells are larger level gaps</li>
            </ul>
          ) : (
            <ul>
              <li>
                <span className="osrs-quest__legend-line osrs-quest__legend-line--skill" aria-hidden />
                Dashed: skill unlock / extra requirement
              </li>
              <li>
                <span className="osrs-quest__legend-line" aria-hidden />
                Solid: item feeds another skill
              </li>
            </ul>
          )}
        </div>
        <div className="osrs-quest__legend-group">
          <span className="osrs-quest__legend-heading">
            {variant === "heatmap" ? "Heatmap" : variant === "network" ? "Map" : "Timeline"}
          </span>
          <ul>
            {variant === "heatmap" ? (
              <>
                <li>Click a cell to list the methods that set that level</li>
                <li>Closest next ranks locked methods by remaining XP, with a switch to missing levels</li>
                <li>Incomplete wiki requirements stay at the bottom of the ranking</li>
              </>
            ) : variant === "network" ? (
              <>
                <li>2+ / 3+ keeps methods that touch multiple skills</li>
                <li>Force network opens on one skill; Woodcutting is the default</li>
                <li>Higher-level methods sit above lower ones</li>
                <li>Click isolates a neighborhood</li>
              </>
            ) : (
              <>
                <li>Only levels that unlock something are drawn, packed top to bottom</li>
                <li>With a character, the view opens on your current level</li>
                <li>Click a method to see what it needs and what it feeds</li>
              </>
            )}
            <li>
              <span className="osrs-quest__legend-ring osrs-quest__legend-ring--ready" />
              Ready
            </li>
            <li>
              <span className="osrs-quest__legend-ring osrs-quest__legend-ring--locked" />
              Locked (WOM level too low)
            </li>
          </ul>
        </div>
      </div>
    </aside>
  );
}
