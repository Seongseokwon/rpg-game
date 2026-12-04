/* ===== optional battle animation atlas ===== */
// Asset metadata is bundled separately; a bad or missing sheet must leave the static art usable.
function getHeroAnimation(id) {
  const meta = window.__HERO_ANIM?.[id];
  const sheet = meta && getArt('anim/' + id);
  if (!sheet || meta.version !== 1 || !Array.isArray(meta.pivot) || !(meta.bodyHeight > 0)) return null;
  return { meta, sheet };
}
function heroAnimationFrame(hero) {
  const anim = getHeroAnimation(spriteKeyFor(hero.id));
  let name, time;
  if (hero.down > 0) { name = 'ko'; time = HERO_DOWN_SEC - hero.down; }
  else if (battle.stageClear) { name = 'victory'; time = battle.stageClear.elapsed; }
  else if (hero.mot) {
    name = hero.mot.kind === 'basic' ? (hero.mot.clip === 'atk2' ? 'atk2' : 'atk1') : 'skill';
    time = hero.poseFreeze > 0 && !combatMotion.matches ? hero.poseTime : hero.mot.t;
  } else if (hero.reviveT > 0) { name = 'revive'; time = 0.3 - hero.reviveT; }
  else if (hero.recoil > 0) { name = 'hit'; time = HERO_RECOIL_SEC - hero.recoil; }
  else { name = hero.fly ? 'fly' : battle.phase === 'advance' ? 'walk' : 'idle'; time = battle.time; }
  let clip = anim?.meta.anims?.[name];
  let sheet = clip?.sheet ? getArt(clip.sheet) : anim?.sheet;
  if (name === 'atk2' && (!clip || !sheet)) {
    name = 'atk1'; clip = anim?.meta.anims?.atk1; sheet = anim?.sheet;
  }
  if (!clip || !Array.isArray(clip.frames) || !clip.frames.length || !(clip.fps > 0)) return null;
  if (!sheet) return null;
  const step = Math.max(0, Math.floor(time * clip.fps));
  let index = clip.loop ? step % clip.frames.length : Math.min(clip.frames.length - 1, step);
  // Keep the visible contact frame aligned with the existing rule-time impact, without changing damage timing.
  const impactFrame = clip.events?.hit;
  const timing = (name === 'atk1' || name === 'atk2' || name === 'skill') && hero.mot && MOTION_TUNING[hero.mot.role];
  if (Number.isInteger(impactFrame) && impactFrame > 0 && impactFrame < clip.frames.length && timing) {
    const impactTime = hero.mot.kind === 'basic' && hero.mot.role === 'melee' ? timing.ant + timing.rel * 0.8 : timing.ant;
    if (time < impactTime && index >= impactFrame) index = impactFrame - 1;
    if (time >= impactTime && index < impactFrame) index = impactFrame;
  }
  if (combatMotion.matches) index = name === 'ko' || name === 'revive' ? clip.frames.length - 1 : timing && Number.isInteger(impactFrame) && impactFrame >= 0 && impactFrame < clip.frames.length ? impactFrame : 0;
  const frame = clip.frames[index];
  if (!frame || ![frame.x, frame.y, frame.w, frame.h, frame.ox, frame.oy].every(Number.isFinite) ||
      frame.x < 0 || frame.y < 0 || frame.w <= 0 || frame.h <= 0 ||
      frame.x + frame.w > sheet.width || frame.y + frame.h > sheet.height) return null;
  return { ...anim, sheet, frame, index, name, clipScale:clip.renderScale || 1 };
}

// Opt-in inspection view; selections never change combat state or saved data.
function installAnimationDebug() {
  if (new URLSearchParams(location.search).get('animdebug') !== '1' || document.getElementById('anim-debug')) return;
  const panel = document.createElement('section');
  panel.id = 'anim-debug';
  panel.setAttribute('aria-label', '모션 검수');
  Object.assign(panel.style, {position:'fixed', right:'8px', bottom:'8px', zIndex:'10000', padding:'8px',
    maxWidth:'calc(100vw - 32px)', background:'#132016', color:'#fff', border:'1px solid #c9a36a', borderRadius:'8px', font:'12px sans-serif'});
  const title = document.createElement('strong'); title.textContent = '모션 검수';
  const hero = document.createElement('select'); hero.setAttribute('aria-label', '동료');
  for (const [id, data] of Object.entries(HEROES)) hero.add(new Option(data.name, id));
  const skin = document.createElement('select'); skin.setAttribute('aria-label', '스킨');
  const motion = document.createElement('select'); motion.setAttribute('aria-label', '모션');
  const speed = document.createElement('select'); speed.setAttribute('aria-label', '재생 속도');
  for (const n of [0, 0.5, 1, 2]) speed.add(new Option(n ? `${n}배` : '정지', String(n)));
  speed.value = '1';
  const picture = document.createElement('canvas'); picture.width = 160; picture.height = 160;
  Object.assign(picture.style, {display:'block', background:'#263a2c', margin:'6px 0'});
  const label = document.createElement('span'); label.id = 'anim-debug-frame';
  const frame = document.createElement('input'); frame.type = 'range'; frame.min = '0'; frame.max = '0'; frame.value = '0'; frame.setAttribute('aria-label', '프레임');
  Object.assign(frame.style, {display:'block', width:'150px'});
  const close = document.createElement('button'); close.type = 'button'; close.textContent = '닫기';
  panel.append(title, document.createElement('br'), hero, skin, motion, picture, label, frame, speed, close); document.body.append(panel);
  const ctx = picture.getContext('2d');
  let elapsed = 0, previous = null, alive = true;
  function resetMotion() {
    motion.replaceChildren(new Option('정지 이미지', 'static'));
    const key = skin.value || hero.value;
    const labels = {idle:'대기', walk:'걷기', fly:'비행', atk1:'기본 공격 1', atk2:'기본 공격 2',
      skill:'스킬', hit:'피격', ko:'전투 불능', revive:'부활', victory:'승리'};
    for (const name of Object.keys(window.__HERO_ANIM?.[key]?.anims || {})) motion.add(new Option(labels[name] || name, name));
    if (motion.options.length > 1) motion.selectedIndex = 1;
    elapsed = 0;
  }
  function resetSkin() {
    skin.replaceChildren(new Option('기본', ''));
    for (const item of SKINS.filter(item => item.hero === hero.value && item.image)) skin.add(new Option(item.name, item.image));
    resetMotion();
  }
  hero.onchange = resetSkin;
  skin.onchange = resetMotion;
  motion.onchange = () => { elapsed = 0; };
  frame.oninput = () => {
    const clip = window.__HERO_ANIM?.[skin.value || hero.value]?.anims?.[motion.value];
    if (clip?.fps) { speed.value = '0'; elapsed = Number(frame.value) / clip.fps; }
  };
  close.onclick = () => { alive = false; panel.remove(); };
  resetSkin();
  function render(now) {
    if (!alive) return;
    if (previous !== null && !combatMotion.matches) elapsed += Math.min(100, now-previous) * Number(speed.value) / 1000;
    previous = now;
    const key = skin.value || hero.value, anim = getHeroAnimation(key), clip = anim?.meta.anims?.[motion.value];
    ctx.clearRect(0,0,picture.width,picture.height);
    const sheet = clip?.sheet ? getArt(clip.sheet) : anim?.sheet;
    if (clip?.frames?.length && sheet) {
      const index = Math.floor(elapsed * clip.fps) % clip.frames.length, f = clip.frames[index];
      const scale = Math.min(140 / anim.meta.cell[0], 140 / anim.meta.cell[1]) * (clip.renderScale || 1);
      const x = 80 + (f.ox - anim.meta.pivot[0]) * scale, y = 145 + (f.oy - anim.meta.pivot[1]) * scale;
      ctx.drawImage(sheet, f.x, f.y, f.w, f.h, x, y, f.w*scale, f.h*scale);
      ctx.fillStyle = '#f22'; ctx.beginPath(); ctx.arc(80,145,3,0,Math.PI*2); ctx.fill();
      frame.max = String(clip.frames.length - 1); frame.value = String(index); frame.disabled = false;
      label.textContent = `${motion.selectedOptions[0].textContent} ${index+1}/${clip.frames.length}${clip.events?.hit === index ? ' · 타격' : ''}`;
    } else {
      const image = getArt(key);
      if (image) {
        const scale = Math.min(140 / image.width, 140 / image.height);
        ctx.drawImage(image, 80 - image.width * scale / 2, 145 - image.height * scale, image.width * scale, image.height * scale);
      }
      frame.max = frame.value = '0'; frame.disabled = true;
      label.textContent = motion.value === 'static' ? '정지 이미지' : '시트 불러오는 중';
    }
    requestAnimationFrame(render);
  }
  requestAnimationFrame(render);
}
