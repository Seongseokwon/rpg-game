// GS-060 (#148) / GS-064 (#149): who an attack hits, as pure functions. Input: the enemies already filtered to
// those in range, plus the rule; output: the picks. The game script (src/game/10-battle.js) decides what is in
// range (that reads `battle`) and deals the damage. The loaders put these exports on window, so names must not
// clash with the game script. The 06 audit doc §4 names 대상 선택 as a unit-test gap, which is why these are here.

const CLUSTER_RADIUS = 58;   // #95: how close two enemies count as the same clump for the 'cluster' rule

export function distSq(a, b) { const dx = a.x - b.x, dy = a.y - b.y; return dx * dx + dy * dy; }

// The enemy with the most neighbours within CLUSTER_RADIUS; ties go to the one furthest left (nearest the party),
// so the pick is stable rather than depending on spawn order.
export function densestCluster(mobs) {
  let best = mobs[0], bestN = -1;
  for (const m of mobs) {
    let n = 0;
    for (const o of mobs) if (distSq(m, o) < CLUSTER_RADIUS * CLUSTER_RADIUS) n++;
    if (n > bestN || (n === bestN && m.x < best.x)) { best = m; bestN = n; }
  }
  return best;
}

// The one enemy a basic attack hits, by the hero's rule: 'lowhp' the weakest by fraction of health, 'cluster' the
// middle of the biggest clump, anything else ('front') the one furthest left. Null when nothing is in range.
export function pickFrom(mobs, rule = 'front') {
  if (!mobs.length) return null;
  if (rule === 'lowhp') return mobs.reduce((a, b) => (a.hp / a.maxhp) < (b.hp / b.maxhp) ? a : (a.hp === b.hp && a.x < b.x ? a : b));
  if (rule === 'cluster') return densestCluster(mobs);
  return mobs.reduce((a, b) => a.x <= b.x ? a : b);
}

// The `n` enemies closest to `from`, nearest first. Does not touch the input array.
export function nearestMobs(from, mobs, n) {
  return mobs.slice().sort((a, b) => distSq(a, from) - distSq(b, from)).slice(0, n);
}

// `main` plus the enemies closest to it inside `radius`, `n` in all.
export function mobsAround(main, mobs, n, radius) {
  const near = mobs.filter(m => m !== main && distSq(m, main) <= radius * radius);
  return [main, ...nearestMobs(main, near, n - 1)];
}

// `n` different enemies picked at random (a Fisher-Yates shuffle, so no repeats).
export function randomMobs(mobs, n, rand = Math.random) {
  const pool = mobs.slice();
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, n);
}
