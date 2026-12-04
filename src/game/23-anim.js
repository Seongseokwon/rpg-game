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

// Opt-in inspection view; it never changes combat state or saved data.
function installAnimationDebug() {
  if (new URLSearchParams(location.search).get('animdebug') !== '1' || document.getElementById('anim-debug')) return;
  const panel = document.createElement('section');
  panel.id = 'anim-debug';
  panel.setAttribute('aria-label', '모션 검수');
  Object.assign(panel.style, {position:'fixed', right:'8px', bottom:'8px', zIndex:'10000', padding:'8px',
    background:'#132016', color:'#fff', border:'1px solid #c9a36a', borderRadius:'8px', font:'12px sans-serif'});
  const title = document.createElement('strong'); title.textContent = '로로 모션 검수';
  const picture = document.createElement('canvas'); picture.width = 160; picture.height = 160;
  Object.assign(picture.style, {display:'block', background:'#263a2c', margin:'6px 0'});
  const label = document.createElement('span'); label.id = 'anim-debug-frame';
  const speed = document.createElement('select'); speed.setAttribute('aria-label', '재생 속도');
  for (const n of [0, 0.5, 1]) { const opt = document.createElement('option'); opt.value = String(n); opt.textContent = n ? `${n}배` : '정지'; speed.append(opt); }
  speed.value = '1';
  const close = document.createElement('button'); close.type = 'button'; close.textContent = '닫기';
  Object.assign(close.style, {marginLeft:'8px'});
  panel.append(title, picture, label, document.createTextNode(' '), speed, close); document.body.append(panel);
  const ctx = picture.getContext('2d');
  let elapsed = 0, previous = null, alive = true;
  close.onclick = () => { alive = false; panel.remove(); };
  function render(now) {
    if (!alive) return;
    if (previous !== null && !combatMotion.matches) elapsed += Math.min(100, now-previous) * Number(speed.value) / 1000;
    previous = now;
    const anim = getHeroAnimation('roro'), clip = anim?.meta.anims?.atk1;
    ctx.clearRect(0,0,picture.width,picture.height);
    if (clip?.frames?.length) {
      const index = Math.floor(elapsed * clip.fps) % clip.frames.length, f = clip.frames[index];
      const scale = Math.min(140 / anim.meta.cell[0], 140 / anim.meta.cell[1]);
      const x = 80 + (f.ox - anim.meta.pivot[0]) * scale, y = 145 + (f.oy - anim.meta.pivot[1]) * scale;
      ctx.drawImage(anim.sheet, f.x, f.y, f.w, f.h, x, y, f.w*scale, f.h*scale);
      ctx.fillStyle = '#f22'; ctx.beginPath(); ctx.arc(80,145,3,0,Math.PI*2); ctx.fill();
      label.textContent = `기본 공격 ${index+1}/${clip.frames.length}`;
    } else label.textContent = '시트 불러오는 중';
    requestAnimationFrame(render);
  }
  requestAnimationFrame(render);
}
