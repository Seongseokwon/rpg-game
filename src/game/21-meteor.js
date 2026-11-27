/* ===== meteor presentation, shared by battle and the skill preview ===== */
function meteorGlow(ctx, x, y, radius, center, edge) {
  const glow = ctx.createRadialGradient(x, y, 0, x, y, radius);
  glow.addColorStop(0, center);
  glow.addColorStop(0.42, edge);
  glow.addColorStop(1, 'transparent');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fill();
}

function drawMeteorGround(ctx, effect, x, y, scale) {
  const impact = effect.typ === 'meteor-impact';
  const t = effect.t / effect.life;
  const radius = effect.radius;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  ctx.globalAlpha = impact ? (1 - t) : 1;
  const glow = ctx.createLinearGradient(0, -radius * 0.32, 0, radius * 0.32);
  glow.addColorStop(0, 'rgba(178,48,20,.15)');
  glow.addColorStop(0.5, 'rgba(255,82,18,.34)');
  glow.addColorStop(1, 'rgba(255,163,48,.55)');
  ctx.fillStyle = impact ? 'rgba(54,21,18,.65)' : glow;
  ctx.strokeStyle = impact ? '#f46a32' : '#ffcb70';
  ctx.lineWidth = impact ? 2 : 1.8;
  ctx.beginPath();
  ctx.ellipse(0, 0, radius, radius * 0.32, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  if (!impact) {
    ctx.strokeStyle = '#fff0b1';
    ctx.lineWidth = 3;
    ctx.beginPath();
    const progress = effect.reduced ? 1 : Math.max(0.04, t);
    ctx.ellipse(0, 0, radius - 5, (radius - 5) * 0.32, 0, -Math.PI / 2, -Math.PI / 2 + progress * Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();
}

function drawMeteorDescent(ctx, effect, x, y, scale, height) {
  if (effect.t < METEOR_WARNING) return;
  const t = (effect.t - METEOR_WARNING) / (METEOR_DROP - METEOR_WARNING);
  const distance = 1 - t * t;
  const startX = Math.min(96 * scale, Math.max(0, ctx.canvas.width - x - 18 * scale));
  const startY = Math.min(y + 36 * scale, height * 0.84);
  const headX = x + startX * distance, headY = y - 9 * scale - startY * distance;
  const angle = Math.atan2(startY, -startX);
  ctx.save();
  ctx.translate(headX, headY);
  ctx.rotate(angle);
  ctx.scale(scale, scale);
  if (!effect.reduced) {
    const tail = ctx.createLinearGradient(-132, 0, 14, 0);
    tail.addColorStop(0, 'rgba(213,62,29,0)');
    tail.addColorStop(0.42, 'rgba(255,78,25,.72)');
    tail.addColorStop(0.78, '#ff9c32');
    tail.addColorStop(1, '#fff2ae');
    ctx.fillStyle = tail;
    for (let i = 0; i < 3; i++) {
      const width = 10 + i * 5, bend = Math.sin(effect.t * 29 + i) * 10;
      ctx.beginPath();
      ctx.moveTo(-132 + i * 19, bend);
      ctx.quadraticCurveTo(-56, -width - bend, 7, -width * 0.5);
      ctx.quadraticCurveTo(26, 0, 5, width * 0.62);
      ctx.quadraticCurveTo(-44, width + bend, -132 + i * 19, bend);
      ctx.fill();
    }
    meteorGlow(ctx, 0, 0, 36, '#fff8bf', 'rgba(255,127,35,.7)');
    ctx.strokeStyle = 'rgba(255,216,124,.72)';
    ctx.lineWidth = 1.7;
    ctx.beginPath();
    ctx.moveTo(-83, -21); ctx.lineTo(-19, -19);
    ctx.moveTo(-104, 22); ctx.lineTo(-31, 16);
    ctx.stroke();
  }
  ctx.fillStyle = '#432a30';
  ctx.strokeStyle = '#ffab4c';
  ctx.lineWidth = 2.8;
  ctx.beginPath();
  ctx.moveTo(-15, -10);
  ctx.lineTo(-3, -17);
  ctx.lineTo(11, -13);
  ctx.lineTo(18, -2);
  ctx.lineTo(11, 12);
  ctx.lineTo(-2, 16);
  ctx.lineTo(-15, 8);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.strokeStyle = '#ffd77e';
  ctx.lineWidth = 2.1;
  ctx.beginPath();
  ctx.moveTo(-2, -15);
  ctx.lineTo(-5, -5);
  ctx.lineTo(4, 1);
  ctx.lineTo(1, 13);
  ctx.moveTo(4, 1);
  ctx.lineTo(14, -2);
  ctx.stroke();
  ctx.restore();
}

function drawMeteorImpact(ctx, effect, x, y, scale) {
  const t = effect.t / effect.life;
  const spread = 1 - (1 - t) ** 5;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  const rings = effect.reduced ? 1 : 2;
  for (let i = 0; i < rings; i++) {
    const r = (effect.radius + 26 - i * 20) * (0.14 + 0.86 * spread);
    ctx.strokeStyle = i === 0 ? '#ffe69c' : '#ff8234';
    ctx.globalAlpha = (1 - t) ** (i + 2);
    ctx.lineWidth = (i === 0 ? 6 : 4) * (1 - t) + 1;
    ctx.beginPath();
    ctx.ellipse(0, 0, r, r * 0.32, 0, 0, Math.PI * 2);
    ctx.stroke();
  }
  if (!effect.reduced) {
    // Smoke rolls out after the flash and fades behind the embers.
    ctx.globalAlpha = Math.sin(Math.PI * t) * 0.74;
    for (let i = 0; i < 5; i++) {
      const side = (i - 2) * 24 * spread;
      meteorGlow(ctx, side, -(18 + i % 3 * 15) * spread, 13 + spread * 21,
        '#472620', 'rgba(111,57,43,.8)');
    }
    ctx.globalAlpha = (1 - t) ** 3;
    meteorGlow(ctx, 0, -36 * spread, 32 + spread * 88, '#fff3bd', 'rgba(255,105,31,.9)');
    const height = 24 + spread * 77, width = 12 + spread * 40;
    const plume = ctx.createLinearGradient(0, 0, 0, -height);
    plume.addColorStop(0, '#fffce5');
    plume.addColorStop(0.35, '#ffcb57');
    plume.addColorStop(1, 'rgba(242,59,27,0)');
    ctx.fillStyle = plume;
    ctx.beginPath();
    ctx.moveTo(-width, 3);
    ctx.quadraticCurveTo(-width, -height * 0.5, -width * 0.49, -height * 0.64);
    ctx.lineTo(-width * 0.22, -height * 0.46);
    ctx.quadraticCurveTo(width * 0.16, -height * 0.64, width * 0.05, -height);
    ctx.quadraticCurveTo(width * 0.47, -height * 0.64, width * 0.34, -height * 0.38);
    ctx.lineTo(width * 0.73, -height * 0.63);
    ctx.quadraticCurveTo(width * 0.96, -height * 0.33, width, 3);
    ctx.closePath();
    ctx.fill();
    for (let i = 0; i < 7; i++) {
      const offset = (i - 3) * 12;
      const lift = (i % 3 + 2) * 14 * spread;
      meteorGlow(ctx, offset * spread, -lift, 15 + spread * 24, '#fff3b0', 'rgba(251,87,27,.76)');
    }
    for (let i = 0; i < 22; i++) {
      const angle = i * 2.39996;
      const dx = Math.cos(angle) * (40 + (i % 8) * 10);
      const dy = Math.sin(angle) * 18 - 20 - (i % 7) * 9;
      const px = dx * spread, py = dy * spread + t * t * 72;
      ctx.globalAlpha = 1 - t;
      ctx.strokeStyle = i % 3 === 0 ? '#fff0ac' : '#ff9840';
      ctx.lineWidth = i % 3 === 0 ? 2.5 : 1.5;
      ctx.beginPath();
      ctx.moveTo(px - dx * 0.13 * (1 - t), py - dy * 0.13 * (1 - t));
      ctx.lineTo(px, py);
      ctx.stroke();
    }
  }
  ctx.restore();
}

function drawMeteorPreview(ctx, t, reduced) {
  const impact = t >= METEOR_DROP;
  const effect = {
    typ: impact ? 'meteor-impact' : 'meteor',
    t: impact ? t - METEOR_DROP : t,
    life: impact ? METEOR_BLAST : METEOR_DROP,
    radius: 70,
    reduced,
  };
  if (effect.t >= effect.life) return;
  const x = ctx.canvas.width * 0.68, y = ctx.canvas.height * 0.79;
  drawMeteorGround(ctx, effect, x, y, 0.69);
  if (impact) drawMeteorImpact(ctx, effect, x, y, 0.69);
  else drawMeteorDescent(ctx, effect, x, y, 0.69, ctx.canvas.height);
}
