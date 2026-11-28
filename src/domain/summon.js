// GS-060 (#148): summon rolls as pure functions. Input: hero pool, pity and a random source; output: a result
// object. The game script (src/game/50-skills-summon.js) applies the result to S and draws it.
// The loaders put these exports on window, like rules.js and game-data.js, so names must not clash with the game script.
import { GACHA_RATE, PITY_SOFT, PITY_STEP } from '../game-data.js';

// Grade odds (percent) for the next roll when `pity` non-legend rolls have happened since the last legend.
export function gachaOdds(pity) {
  const n = (pity||0) + 1;
  const legend = n > PITY_SOFT ? Math.min(100, GACHA_RATE[4] + PITY_STEP * (n - PITY_SOFT)) : GACHA_RATE[4];
  const k = (100 - legend) / (100 - GACHA_RATE[4]);   // other grades keep 58:30:10
  return { 1: GACHA_RATE[1]*k, 2: GACHA_RATE[2]*k, 3: GACHA_RATE[3]*k, 4: legend };
}

// A copy of a random hero of grade `rare` (the first hero if the grade is empty).
export function pickHero(pool, rare, rand = Math.random) {
  const graded = pool.filter(x => x.rare===rare);
  return { ...(graded[Math.floor(rand()*graded.length)] || pool[0]) };
}

// `n` rolls starting from `pity`. A 10-pull with no hero or better turns its last card into a hero; that does not
// touch the legend pity counter. Returns { units, pity } with pity after the rolls.
export function rollSummon(pool, n, pity, rand = Math.random) {
  const units = [];
  for (let i=0;i<n;i++) {
    const odds = gachaOdds(pity);
    let r = rand()*100, rare = 1; // float leftover falls to the commonest grade
    for (const g of [4,3,2,1]) { if (r < odds[g]) { rare = g; break; } r -= odds[g]; }
    pity = rare===4 ? 0 : (pity||0) + 1;
    units.push(pickHero(pool, rare, rand));
  }
  if (n===10 && !units.some(u => u.rare>=3)) units[9] = pickHero(pool, 3, rand);
  return { units, pity };
}
