/* ===== optional combat effect strips ===== */
// A missing strip returns false so callers can draw the existing canvas effect.
function drawSlashFx(ctx, part, x, y, scale) {
  const image = getArt('fx/slash_crescent_A_5f');
  if (!image || !image.width || image.width % 5) return false;
  const frameWidth = image.width / 5;
  const progress = Math.max(0, Math.min(0.999, part.t / part.life));
  const index = combatMotion.matches ? 0 : Math.floor(progress * 5);
  const frame = {x:index * frameWidth, y:0, w:frameWidth, h:image.height};
  const w = 58 * scale, h = w * image.height / frameWidth;
  const tint = part.col ? `rgba(${part.col},0.35)` : null;
  ctx.save();
  ctx.translate(x, y); ctx.rotate(part.angle || 0);
  ctx.globalAlpha = (1 - progress) * (combatMotion.matches ? 0.4 : 0.85);
  ctx.globalCompositeOperation = 'lighter';
  ctx.drawImage(spriteSurface(image, frameWidth, image.height, tint, 0, frame), -w/2, -h/2, w, h);
  ctx.restore();
  return true;
}

// One neutral image can be tinted for each element; the effect stays visual only.
function drawHitSparkFx(ctx, part, x, y, scale) {
  const image = getArt('fx/hit_spark_1f');
  if (!image || !image.width || !image.height) return false;
  const progress = Math.max(0, Math.min(1, part.t / part.life));
  const expansion = combatMotion.matches ? 1 : 0.65 + 0.7 * Math.min(1, progress * 4);
  const size = (part.crit ? 44 : 32) * scale * expansion;
  const tint = part.col ? `rgba(${part.col},0.4)` : null;
  ctx.save();
  ctx.globalAlpha = (1-progress) * (combatMotion.matches ? 0.35 : 0.85);
  ctx.globalCompositeOperation = 'lighter';
  ctx.drawImage(spriteSurface(image, image.width, image.height, tint, 0), x-size/2, y-size/2, size, size);
  ctx.restore();
  return true;
}
