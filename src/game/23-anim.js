/* ===== optional battle animation atlas ===== */
// Asset metadata is bundled separately; a bad or missing sheet must leave the static art usable.
function getHeroAnimation(id) {
  const meta = window.__HERO_ANIM?.[id];
  const sheet = meta && getArt('anim/' + id);
  if (!sheet || meta.version !== 1 || !Array.isArray(meta.pivot) || !(meta.bodyHeight > 0)) return null;
  return { meta, sheet };
}
function heroAnimationFrame(hero) {
  if (!hero.mot || hero.mot.kind !== 'basic' || spriteKeyFor(hero.id) !== hero.id) return null;
  const anim = getHeroAnimation(hero.id);
  const clip = anim?.meta.anims?.atk1;
  if (!clip || !Array.isArray(clip.frames) || !clip.frames.length || !(clip.fps > 0)) return null;
  const time = hero.poseFreeze > 0 && !combatMotion.matches ? hero.poseTime : hero.mot.t;
  let index = Math.min(clip.frames.length - 1, Math.max(0, Math.floor(time * clip.fps)));
  // Keep the visible contact frame aligned with the existing rule-time impact, without changing damage timing.
  const impactFrame = clip.events?.hit;
  const timing = MOTION_TUNING[hero.mot.role];
  if (Number.isInteger(impactFrame) && impactFrame > 0 && impactFrame < clip.frames.length && timing) {
    const impactTime = hero.mot.role === 'melee' ? timing.ant + timing.rel * 0.8 : timing.ant;
    if (time < impactTime && index >= impactFrame) index = impactFrame - 1;
    if (time >= impactTime && index < impactFrame) index = impactFrame;
  }
  if (combatMotion.matches) index = Number.isInteger(impactFrame) && impactFrame >= 0 && impactFrame < clip.frames.length ? impactFrame : 0;
  const frame = clip.frames[index];
  if (!frame || ![frame.x, frame.y, frame.w, frame.h, frame.ox, frame.oy].every(Number.isFinite) ||
      frame.x < 0 || frame.y < 0 || frame.w <= 0 || frame.h <= 0 ||
      frame.x + frame.w > anim.sheet.width || frame.y + frame.h > anim.sheet.height) return null;
  return { ...anim, frame, index };
}
