/* ===== Forest chapter finale ===== */
const FOREST_KING_BACKDROP = 'forest-king-sanctuary';
const FOREST_KING_GROUND = 'forest-king-ground';
const forestKingMotion = matchMedia('(prefers-reduced-motion: reduce)');
const KING_SPLIT_WINDUP = 0.18;

function isForestKingWave(stage = S.stage, step = S.step, wave = S.wave) {
  return !battle.dungeon && stage === 20 && step === stageStepCount(stage) && wave === 3;
}

function isForestKingScene(stage) {
  if (battle.stageClear?.fromStage === stage) return isForestKingWave(stage, stageStepCount(stage), 3);
  return isForestKingWave(stage);
}

function cueForestKingSplit(boss) {
  const phase = regionBossPhase(regionBossPattern(20, stageStepCount(20)), boss.hp / boss.maxhp);
  if (phase <= (boss.splitPhase || 0)) return;
  boss.splitPhase = phase;
  // A single heavy hit can cross both thresholds, and only one cue plays at a time.
  if (battle.parts.some(part => part.typ === 'king-split' && part.boss === boss)) return;
  addPart({typ:'king-split', boss, t:0, life:0.96, reduced:forestKingMotion.matches});
}

function drawForestKingSplit(ctx, effect, x, y, scale) {
  if (effect.t < KING_SPLIT_WINDUP) return;
  const t = (effect.t - KING_SPLIT_WINDUP) / (effect.life - KING_SPLIT_WINDUP);
  const ease = 1 - (1 - t) ** 2;
  const slime = getArt('slime');
  const opacity = 1 - Math.max(0, (t - 0.60) / 0.40);
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  ctx.strokeStyle = '#fff1a3';
  ctx.globalAlpha *= opacity;
  if (!effect.reduced) {
    ctx.save();
    ctx.globalAlpha *= (1 - t) * 0.78;
    ctx.lineWidth = 2.2 * (1 - t) + 0.5;
    ctx.beginPath();
    ctx.ellipse(0, -3, 15 + ease * 63, 5 + ease * 16, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#dcf16b';
    for (let i = 0; i < 8; i++) {
      const angle = i * Math.PI / 4;
      ctx.beginPath();
      ctx.arc(Math.cos(angle) * (24 + ease * 60), -14 + Math.sin(angle) * (8 + ease * 25), 3.8 - 2.3 * t, 0, 7);
      ctx.fill();
    }
    ctx.restore();
  }
  for (const side of [-1, 1]) {
    const px = side * (effect.reduced ? 49 : 16 + ease * 47);
    const ground = side === -1 ? 9 : -12;
    const lift = effect.reduced ? 0 : 61 * Math.sin(Math.PI * Math.min(1, t / 0.74));
    const py = ground - lift;
    const h = effect.reduced ? 29 : 22 + 12 * Math.min(1, t * 8);
    const w = slime ? h * slime.width / slime.height : h * 0.9;
    ctx.fillStyle = 'rgba(35,48,23,.32)';
    ctx.beginPath();
    ctx.ellipse(px, ground, w * 0.37, 3.6, 0, 0, 7);
    ctx.fill();
    if (slime) {
      ctx.drawImage(slime, px - w / 2, py - h, w, h);
    } else {
      ctx.fillStyle = '#b5db5e';
      ctx.beginPath();
      ctx.ellipse(px, py - h * 0.38, w / 2, h * 0.38, 0, 0, 7);
      ctx.fill();
    }
  }
  ctx.restore();
}
