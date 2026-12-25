/** Old School RuneScape experience needed to *reach* a level. Level 1 is 0. */

const XP_BY_LEVEL: number[] = (() => {
  const table = [0, 0];
  let points = 0;
  for (let level = 1; level < 126; level += 1) {
    points += Math.floor(level + 300 * 2 ** (level / 7));
    table[level + 1] = Math.floor(points / 4);
  }
  return table;
})();

export function xpForLevel(level: number): number {
  if (!Number.isFinite(level) || level <= 1) return 0;
  const clamped = Math.min(126, Math.max(1, Math.floor(level)));
  const xp = XP_BY_LEVEL[clamped];
  if (xp == null) throw new Error(`skill xp: missing table for level ${clamped}`);
  return xp;
}

export function remainingXp(currentXp: number, targetLevel: number): number {
  return Math.max(0, xpForLevel(targetLevel) - Math.max(0, currentXp));
}
