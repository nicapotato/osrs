export function QuestGraphLegend({
  variant = "neighborhood",
}: {
  variant?: "neighborhood" | "network" | "pack" | "heatmap";
}) {
  return (
    <aside className="osrs-quest__legend" aria-label="Quest graph legend">
      <p className="osrs-quest__legend-title">Legend</p>
      <div className="osrs-quest__legend-groups">
        <div className="osrs-quest__legend-group">
          <span className="osrs-quest__legend-heading">Nodes</span>
          <ul>
            <li>
              <span className="osrs-quest__legend-swatch osrs-quest__legend-swatch--quest" />
              Quest
            </li>
            <li>
              <span className="osrs-quest__legend-swatch osrs-quest__legend-swatch--miniquest" />
              Miniquest
            </li>
            <li>
              <span className="osrs-quest__legend-swatch osrs-quest__legend-swatch--diary" />
              Achievement diary
            </li>
            <li>
              <span className="osrs-quest__legend-swatch osrs-quest__legend-swatch--skill" />
              Skill / level
            </li>
            <li>
              <span className="osrs-quest__legend-swatch osrs-quest__legend-swatch--other" />
              QP, kudos, other
            </li>
          </ul>
        </div>
        <div className="osrs-quest__legend-group">
          <span className="osrs-quest__legend-heading">Quest chain</span>
          {variant === "heatmap" ? (
            <ul>
              <li>Columns are quests, storylines, or difficulty bands</li>
              <li>Each cell is the highest required level for that skill, including prerequisite quests</li>
              <li>Max needed is the highest level across the current selection</li>
            </ul>
          ) : (
          <ul>
            <li>
              <span className="osrs-quest__legend-stripe" aria-hidden />
              {variant === "pack"
                ? "Circle size is the family; color is the storyline"
                : variant === "network"
                  ? "Storyline icon + shaded hull"
                  : "Colored left bar is the storyline / series"}
            </li>
            {variant === "pack" ? <li>Zoomed-in quest fill is difficulty</li> : <li>Subtitle shows the chain name and chapter</li>}
            {variant === "pack" || variant === "network" ? (
              <>
                <li>
                  <span className="osrs-quest__legend-swatch osrs-quest__legend-swatch--novice" />
                  Novice
                </li>
                <li>
                  <span className="osrs-quest__legend-swatch osrs-quest__legend-swatch--intermediate" />
                  Intermediate
                </li>
                <li>
                  <span className="osrs-quest__legend-swatch osrs-quest__legend-swatch--experienced" />
                  Experienced
                </li>
                <li>
                  <span className="osrs-quest__legend-swatch osrs-quest__legend-swatch--master" />
                  Master
                </li>
                <li>
                  <span className="osrs-quest__legend-swatch osrs-quest__legend-swatch--grandmaster" />
                  Grandmaster
                </li>
                <li>
                  <span className="osrs-quest__legend-swatch osrs-quest__legend-swatch--special" />
                  Special
                </li>
              </>
            ) : null}
          </ul>
          )}
        </div>
        <div className="osrs-quest__legend-group">
          <span className="osrs-quest__legend-heading">{variant === "heatmap" ? "Cells" : "Lines"}</span>
          {variant === "pack" ? (
            <ul>
              <li>Click a family to zoom in; click the background to zoom out</li>
              <li>Zoomed-in circles are individual quests, miniquests, diaries, or skills</li>
            </ul>
          ) : variant === "heatmap" ? (
            <ul>
              <li>Numbers are absolute required levels, not quest counts</li>
              <li>Without a character, darker green means a higher required level</li>
              <li>With a character, green means the requirement is met and warmer cells are larger level gaps</li>
            </ul>
          ) : (
            <ul>
              <li>
                <span className="osrs-quest__legend-line" aria-hidden />
                Solid: required quest
              </li>
              <li>
                <span className="osrs-quest__legend-line osrs-quest__legend-line--skill" aria-hidden />
                Dashed: skill or other level
              </li>
              <li>
                <span className="osrs-quest__legend-line osrs-quest__legend-line--arrow" aria-hidden />
                Arrow points at the quest that needs the requirement
              </li>
              {variant === "network" ? (
                <>
                  <li>Prerequisites sit below the quests they unlock; arrows point upward</li>
                  <li>Skill chips show an icon and the required level</li>
                  <li>A numbered badge counts prerequisites outside the current storyline</li>
                </>
              ) : null}
            </ul>
          )}
        </div>
        <div className="osrs-quest__legend-group">
          <span className="osrs-quest__legend-heading">Progress</span>
          <ul>
            <li>
              <span className="osrs-quest__legend-ring osrs-quest__legend-ring--done" />
              Done
            </li>
            <li>
              <span className="osrs-quest__legend-ring osrs-quest__legend-ring--ready" />
              Ready
            </li>
            <li>
              <span className="osrs-quest__legend-ring osrs-quest__legend-ring--locked" />
              Locked
            </li>
            <li>
              <span className="osrs-quest__legend-swatch osrs-quest__legend-swatch--focus" />
              Focused node
            </li>
            <li>
              <span className="osrs-quest__legend-ring osrs-quest__legend-ring--highlight" />
              {variant === "pack"
                ? "Click: zoom into a family"
                : variant === "network"
                  ? "Click: isolate neighborhood"
                  : variant === "heatmap"
                    ? "Click a cell: list those quests"
                    : "Click: focus node and connections"}
            </li>
            <li>Right-click: wiki and complete</li>
            <li>Double-click: open neighborhood</li>
          </ul>
        </div>
      </div>
    </aside>
  );
}
