/* ===== canvas render ===== */
const canvas = () => document.getElementById('field');
// Reuse each image's offscreen canvas and context across frames and resize only when needed.
const spriteSurfaces = new WeakMap();
function spriteSurface(img, width, height, tint, flash, frame) {
  let surfaces = spriteSurfaces.get(img);
  if (!surfaces) { surfaces = new Map(); spriteSurfaces.set(img, surfaces); }
  const key = `${width}x${height}`;
  let surface = surfaces.get(key);
  if (!surface) {
    const canvas = document.createElement('canvas');
    canvas.width = width; canvas.height = height;
    surface = { canvas, ctx:canvas.getContext('2d') };
    // Keep recent frame sizes without growing indefinitely after repeated resizes.
    if (surfaces.size >= 8) surfaces.delete(surfaces.keys().next().value);
    surfaces.set(key, surface);
  }
  const { canvas, ctx } = surface;
  ctx.clearRect(0, 0, width, height);
  if (frame) ctx.drawImage(img, frame.x, frame.y, frame.w, frame.h, 0, 0, width, height);
  else ctx.drawImage(img, 0, 0, width, height);
  ctx.globalCompositeOperation = 'source-atop';
  if (tint) { ctx.fillStyle = tint; ctx.fillRect(0, 0, width, height); }
  if (flash) {
    ctx.globalAlpha = Math.max(0, Math.min(1, flash));
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, width, height);
    ctx.globalAlpha = 1;
  }
  ctx.globalCompositeOperation = 'source-over';
  return canvas;
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x+r, y);
  ctx.arcTo(x+w, y, x+w, y+h, r);
  ctx.arcTo(x+w, y+h, x, y+h, r);
  ctx.arcTo(x, y+h, x, y, r);
  ctx.arcTo(x, y, x+w, y, r);
  ctx.closePath();
}
function relayoutCombat() {
  if (battle.party && battle.party.length) syncPartyCombat();
  for (const m of battle.mobs || []) {
    if (typeof m.groundT === 'number') m.y = groundY(m.groundT);
  }
}
function resizeCanvas() {
  const fw = document.getElementById('battle-scene') || document.getElementById('field-wrap');
  const c = canvas();
  if (!fw || !c) return false;
  const dpr = 2;
  const w = fw.clientWidth, h = fw.clientHeight;
  // Offscreen battles keep their last dimensions for combat positioning.
  if (!w || !h) return false;
  const changed = c.width !== w*dpr || c.height !== h*dpr;
  if (changed) {
    c.width = w * dpr; c.height = h * dpr;
  }
  battle.viewW = w; battle.viewH = h;
  if (changed) relayoutCombat();
  return true;
}
function world() {
  const c = canvas();
  const sx = c.width / 430;
  const yOff = Math.max(0, (c.height / sx) - 268);
  return { sx, yOff };
}
const landscapeCombat = matchMedia('(orientation: landscape) and (max-height: 599px) and (min-width: 600px)');
function battleSpriteScale() {
  const width = battle.viewW || 430, height = battle.viewH || 240;
  // In a wide, shallow field the width-based world scale would make sprites taller than the scene.
  if (landscapeCombat.matches && width / height > 1.35) return Math.min(1, height * 430 / (width * 240));
  return Math.max(1, Math.min(1.5, height / (width * 0.8)));
}
const LATE_FOREST_LOCATIONS = [
  { lastStage: 10, name: '깊은 숲', background: 'forest-deep' },
  { lastStage: 17, name: '뿌리 숲길', background: 'forest-roots' },
  { lastStage: 20, name: '왕슬라임의 공터', background: 'forest-clearing' },
];

const MINE_LOCATIONS = [
  { lastStage: 27, name: '갱도 입구', background: 'bgMine' },
  { lastStage: 34, name: '용광로', background: 'mine-forge' },
  { lastStage: 39, name: '깊은 광맥', background: 'mine-vein' },
  { lastStage: 40, name: '바위왕의 굴', background: 'mine-lair' },
];
const MINE_KING_BACKDROP = 'mine-king-arena';
const MINE_ON_DEMAND_ART = new Set([...MINE_LOCATIONS.slice(1).map(location => location.background), MINE_KING_BACKDROP]);

function campaignLocation(stage) {
  if (stage <= 20) return EARLY_FOREST_STAGES[stage] ?? LATE_FOREST_LOCATIONS.find(location => stage <= location.lastStage);
  return MINE_LOCATIONS.find(location => stage <= location.lastStage);
}

const FOREST_BOSS_NAMES = {
  slime: '큰 슬라임', mushroom: '우두머리 버섯', wolf: '우두머리 늑대',
};

const REGION_MONSTERS = {
  mine: { slime: 'bat', mushroom: 'goblin', wolf: 'golem' },
  sky: { slime: 'cloudslime', mushroom: 'batbird', wolf: 'wingwolf' },
};

function preferredMobArtKey(mob) {
  if (battle.dungeon) return mob.type;
  if (S.stage <= 20 && Object.hasOwn(FOREST_BOSS_NAMES, mob.type)) {
    const key = mob.boss ? `forest-boss-${mob.type}` : `forest-${mob.type}-elite`;
    if ((mob.boss || mob.elite) && Object.hasOwn(ART, key)) return key;
  }
  if (S.stage > 20) {
    const region = S.stage <= 40 ? 'mine' : 'sky';
    if (mob.boss && mob.type === 'kingslime') return `${region}-king`;
    const species = REGION_MONSTERS[region][mob.type];
    if (species) {
      if (mob.boss) return `${region}-boss-${region === 'mine' ? 'golem' : 'wingwolf'}`;
      const base = `${region}-${species}`;
      return mob.elite && Object.hasOwn(ART, `${base}-elite`) ? `${base}-elite` : base;
    }
  }
  return mob.type;
}

function mobArtKey(mob) {
  const key = preferredMobArtKey(mob);
  if (getArt(key)) return key;
  if (mob.elite && key.endsWith('-elite')) {
    const base = key.slice(0, -6);
    if (getArt(base)) return base;
  }
  return mob.type;
}

function backgroundArtKey(stage) {
  const ov = battle.bgOverride;
  if (ov==='mine') return 'bgMine';
  if (ov==='sky') return 'bgSky';
  if (ov==='forest') return 'bg';
  if (isForestKingScene(stage)) return FOREST_KING_BACKDROP;
  if (!battle.dungeon) {
    if (stage > 40 && (battle.stageClear?.fromStage === stage ||
        (S.stage === stage && isBossStep(stage, S.step) && S.wave === 3))) return 'sky-boss';
    if (stage === 40 && (battle.stageClear?.fromStage === stage || (S.stage === stage && S.step === 20 && S.wave === 3))) {
      return MINE_KING_BACKDROP;
    }
    const location = campaignLocation(stage);
    if (location) return location.background;
  }
  return stage <= 20 ? 'bg' : stage <= 40 ? 'bgMine' : 'bgSky';
}

function currentBgImg(stage = battle.stageClear?.fromStage ?? S.stage ?? 1) {
  const key = backgroundArtKey(stage);
  return getArt(key)
    || (key === FOREST_KING_BACKDROP && getArt('forest-clearing'))
    || (key === MINE_KING_BACKDROP && getArt('mine-lair'))
    || (key === 'sky-boss' && getArt('bgSky'))
    || (MINE_ON_DEMAND_ART.has(key) && getArt('bgMine'))
    || imgs.bg;
}

function draw() {
  if (!resizeCanvas()) return;
  const c = canvas();
  const ctx = c.getContext('2d');
  const W = c.width, H = c.height;
  const { sx, yOff } = world();
  const X = (x) => x * sx;
  const Y = (y) => (y + yOff) * sx;
  const meteorGround = p => H * (GROUND_TOP + p.groundT * (GROUND_BOT - GROUND_TOP));
  ctx.save();
  if (!combatMotion.matches && battle.shake && battle.shake.t < battle.shake.dur) {
    const strength = battle.shake.amp * Math.exp(-4*battle.shake.t/battle.shake.dur)*sx;
    ctx.translate((Math.random()-.5)*2*strength, (Math.random()-.5)*2*strength);
  }
  // background: mirror-tiled so left/right edges never show a seam
  const fromStage = battle.stageClear?.fromStage;
  const stage = fromStage ?? S.stage;
  const scroll = fromStage == null ? battle.bgx : battle.stageClear.fromScroll;
  const bg = currentBgImg(stage);
  if (bg) {
    const bh = H, bw = bg.width * (bh / bg.height);
    // Keep landmarks in view when the location changes on a narrow screen.
    const location = !battle.dungeon && !battle.bgOverride && campaignLocation(stage);
    const startOffset = location ? Math.max(0, bw - W) / 3 : 0;
    function tileBg(image, scroll, alpha) {
      // Cover a wide landscape field without putting a mirrored seam in its center.
      const naturalWidth = image.width * H / image.height;
      const cover = landscapeCombat.matches && naturalWidth < W;
      const tw = cover ? W : naturalWidth;
      const th = cover ? tw * image.height / image.width : H;
      const top = (H - th) / 2;
      ctx.save();
      ctx.globalAlpha = alpha;
      const start = Math.floor(scroll / tw) - 1;
      const end = Math.ceil((scroll + W) / tw) + 1;
      for (let i = start; i <= end; i++) {
        const sx = i * tw - scroll;
        if (i % 2 !== 0) {
          ctx.save();
          ctx.translate(sx + tw, 0);
          ctx.scale(-1, 1);
          ctx.drawImage(image, 0, top, tw, th);
          ctx.restore();
        } else {
          ctx.drawImage(image, sx, top, tw, th);
        }
      }
      ctx.restore();
    }
    if (bg === imgs[FOREST_KING_BACKDROP]) {
      const ground = getArt(FOREST_KING_GROUND);
      const still = forestKingMotion.matches;
      const fade = !still && battle.phase === 'advance' && !battle.stageClear
        ? 1 - Math.min(1, battle.advanceT / 0.42) : 1;
      const center = Math.max(0, bw - W) * 0.5;
      const clearing = fade < 1 && getArt('forest-clearing');
      if (clearing) tileBg(clearing, startOffset + scroll, 1);
      tileBg(bg, center + (still ? 0 : scroll * 0.22), clearing ? fade : 1);
      if (ground) tileBg(ground, center + (still ? 0 : scroll * 0.82), clearing ? fade : 1);
    } else if (bg === imgs[MINE_KING_BACKDROP]) {
      tileBg(bg, Math.max(0, bw - W) * 0.5, 1);
    } else {
      tileBg(bg, startOffset + scroll * 0.4, 0.55);
      tileBg(bg, startOffset + scroll, 1);
    }
  } else {
    ctx.fillStyle = '#426c48'; ctx.fillRect(0,0,W,H);
    ctx.fillStyle = '#718554'; ctx.fillRect(0,H*GROUND_TOP,W,H*(GROUND_BOT-GROUND_TOP));
  }
  // soft vignette bottom
  const g = ctx.createLinearGradient(0,H*0.7,0,H);
  g.addColorStop(0,'rgba(0,0,0,0)'); g.addColorStop(1,'rgba(0,40,10,0.25)');
  ctx.fillStyle = g; ctx.fillRect(0,0,W,H);

  for (const p of battle.parts) {
    if (p.typ === 'meteor' || p.typ === 'meteor-impact') drawMeteorGround(ctx, p, X(p.x), meteorGround(p), sx);
  }

  const scale = 2; // canvas is 2x css

  function shadow(x,y,w, sc) {
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,.30)';
    const ss = sc==null ? 1 : sc;
    ctx.beginPath(); ctx.ellipse(x, y, Math.max(10, w*0.28*ss), 6*(0.8+0.2*ss), 0, 0, Math.PI*2); ctx.fill();
    ctx.restore();
  }
  function drawSprite(img, x, y, h, flip, tint, acc, pose, fallbackColor, anim) {
    pose = pose || { sx:1, sy:1, rot:0, ox:0, oy:0, shadow:1 };
    const dscale = pose.scale || 1;
    h = h * sx / 2 * dscale * battleSpriteScale();
    const frame = anim?.frame;
    const frameScale = frame ? h / anim.meta.bodyHeight * (anim.clipScale || 1) : 0;
    const w = frame ? frame.w * frameScale : img ? img.width * (h/img.height) : h * 0.72;
    const drawX = frame ? (frame.ox - anim.meta.pivot[0]) * frameScale : -w/2;
    const drawY = frame ? (frame.oy - anim.meta.pivot[1]) * frameScale : -h;
    const drawH = frame ? frame.h * frameScale : h;
    const feetX = X(x + (pose.ox||0));
    const feetY = Y(y);
    const hover = (pose.hover||0) * sx;
    const bodyX = feetX;
    const bodyY = feetY + (pose.oy||0)*sx - hover;
    shadow(feetX, feetY, w, (pose.shadow==null?1:pose.shadow) * (0.85 + 0.15*dscale));
    ctx.save();
    ctx.translate(bodyX, bodyY);
    ctx.rotate(pose.rot||0);
    ctx.scale((flip?-1:1)*(pose.sx ?? 1), pose.sy ?? 1);
    if (!img) {
      ctx.fillStyle = fallbackColor;
      ctx.strokeStyle = '#273526';
      ctx.lineWidth = Math.max(2, sx * 1.2);
      roundRect(ctx, -w/2, -h*0.92, w, h*0.9, w*0.28);
      ctx.fill();
      ctx.stroke();
    } else if (tint || pose.flash) {
      const tw = Math.max(2, Math.ceil(w)), th = Math.max(2, Math.ceil(drawH));
      ctx.drawImage(spriteSurface(img, tw, th, tint, pose.flash, frame), drawX, drawY, w, drawH);
    } else {
      if (frame) ctx.drawImage(img, frame.x, frame.y, frame.w, frame.h, drawX, drawY, w, drawH);
      else ctx.drawImage(img, -w/2, -h, w, h);
    }
    if (acc) {
      ctx.filter = 'none';
      const u = sx;
      if (acc==='flame' || acc==='ember') {
        ctx.fillStyle = acc==='ember' ? 'rgba(255,140,40,0.9)' : 'rgba(255,90,20,0.9)';
        for (let i=0;i<3;i++) {
          ctx.beginPath();
          ctx.ellipse(-10*u + i*10*u, -h - 4*u, 4*u, 7*u, 0, 0, 7);
          ctx.fill();
        }
      } else if (acc==='star') {
        ctx.fillStyle = '#ffe9a0';
        ctx.beginPath();
        const r=7*u, oy=-h-2*u;
        for (let i=0;i<5;i++) {
          const a=-Math.PI/2 + i*Math.PI*2/5, b=a+Math.PI/5;
          if (!i) ctx.moveTo(Math.cos(a)*r, oy+Math.sin(a)*r);
          else ctx.lineTo(Math.cos(a)*r, oy+Math.sin(a)*r);
          ctx.lineTo(Math.cos(b)*r*0.4, oy+Math.sin(b)*r*0.4);
        }
        ctx.closePath(); ctx.fill();
      } else if (acc==='spark') {
        ctx.fillStyle = '#ffe37a';
        ctx.fillRect(-w*0.28, -h/2 -h*0.15, 5*u, 5*u);
        ctx.fillRect(w*0.18, -h/2 -h*0.28, 4*u, 4*u);
      } else if (acc==='hat') {
        ctx.fillStyle = '#c44a18';
        ctx.beginPath(); ctx.moveTo(-12*u, -h+8*u); ctx.lineTo(0, -h-6*u); ctx.lineTo(12*u, -h+8*u); ctx.fill();
      } else if (acc==='bow') {
        ctx.strokeStyle = '#5ad0ff'; ctx.lineWidth = 2*u;
        ctx.beginPath(); ctx.arc(0, -h+10*u, 11*u, 3.4, 6.0); ctx.stroke();
      }
    }
    ctx.restore();
    if (pose.glow) {
      ctx.save();
      ctx.globalAlpha = 0.45*pose.glow;
      const cx = bodyX, cy = bodyY - h/2;
      const grd = ctx.createRadialGradient(cx, cy, 4, cx, cy, 36*sx/2);
      grd.addColorStop(0, 'rgba(255,180,80,.9)');
      grd.addColorStop(1, 'rgba(255,180,80,0)');
      ctx.fillStyle = grd; ctx.beginPath(); ctx.arc(cx, cy, 36*sx/2, 0, 7); ctx.fill();
      ctx.restore();
    }
    if (pose.swing) {
      ctx.save();
      ctx.strokeStyle = 'rgba(255,230,140,'+(0.9-pose.swing*0.4)+')';
      ctx.lineWidth = 5*sx/2;
      ctx.beginPath();
      ctx.arc(bodyX+8*sx/2, bodyY - h/2, (22+pose.swing*16)*sx/2, -0.9, -0.9+1.8*pose.swing);
      ctx.stroke();
      ctx.restore();
    }
    return { feetX, feetY, bodyX, bodyY, w, h, hover };
  }

  // y-sort: lower on the screen (higher feet y) is drawn last (in front)
  function mobH(m) {
    let h = m.boss ? (m.type==='kingslime'? 200 : 160) : (m.elite? 110 : 92);
    if (m.type==='wolf' && !m.boss) h = 100;
    return h;
  }
  const drawUnits = [];
  for (const p of battle.party) {
    const pose = heroPose(p);
    drawUnits.push({ kind:'hero', u:p, pose, sortY: p.y });
  }
  for (const m of battle.mobs) {
    if (m.hp<=0 && m.dead>(m.boss ? 0.6 : 0.25)) continue;
    const pose = mobPose(m);
    pose.scale = m.scale || pose.scale || 1;
    drawUnits.push({ kind:'mob', u:m, pose, sortY: m.y });
  }
  drawUnits.sort((a,b) => a.sortY - b.sortY);
  for (const item of drawUnits) {
    if (item.kind==='hero') {
      const p = item.u, pose = item.pose;
      const sprKey = spriteKeyFor(p.id);
      const anim = heroAnimationFrame(p);
      // These sheets already contain the fall or rise; don't apply the static-art rotation a second time.
      if (anim?.name === 'ko' || anim?.name === 'revive') { pose.rot = 0; pose.sy = 1; pose.oy = 0; }
      if (anim?.name === 'victory') { pose.rot = 0; pose.sx = 1; pose.sy = 1; pose.ox = 0; pose.oy = 0; }
      const img = anim?.sheet || getArt(sprKey) || getArt(p.id);
      ctx.globalAlpha = p.down>0 ? 0.4 : 1;
      const sk = (p.id==='roro') ? null : equippedSkin(p.id);
      const sprH = (p.id==='tani' || (HEROES[p.id]&&HEROES[p.id].role==='방어')) ? 118 : 112;
      const laid = drawSprite(img, p.x, p.y, sprH, !!SPRITE_FLIP[p.id], sk && sk.tint, sk && sk.acc, pose, '#cdaa60', anim);
      ctx.globalAlpha = 1;
      if (!laid) continue;
      const nx = laid.feetX;
      if (S.showNames && HEROES[p.id]) {
        const nm = HEROES[p.id].name;
        ctx.font = '600 '+Math.round(11*sx)+'px '+GAME_FONT;
        ctx.textAlign = 'center';
        const tw = ctx.measureText(nm).width;
        const ny = laid.bodyY - laid.h - 8;
        ctx.fillStyle = 'rgba(30,22,12,.78)';
        roundRect(ctx, nx-tw/2-7, ny-14, tw+14, 18, 9); ctx.fill();
        ctx.fillStyle = '#fff';
        ctx.fillText(nm, nx, ny);
      }
      if (p.down<=0) {
        ctx.fillStyle = '#2a1a10'; ctx.fillRect(nx-28, laid.feetY+6, 56, 7);
        ctx.fillStyle = '#4cce63'; ctx.fillRect(nx-28, laid.feetY+6, 56*(p.hp/p.maxhp), 7);
      }
    } else {
      const m = item.u, pose = item.pose;
      const key = mobArtKey(m);
      const img = getArt(key) || getArt('slime');
      const h = mobH(m);
      const a = m.hp<=0 ? Math.max(0, 1-m.dead/(m.boss ? 0.6 : 0.25)) : 1;
      ctx.globalAlpha = a;
      const warningTint = pose.warning ? `rgba(255,40,40,${pose.warning})` : null;
      const laid = drawSprite(img, m.x, m.y, h, !!SPRITE_FLIP[key], warningTint, null, pose, '#925457');
      ctx.globalAlpha = 1;
      if (m.hp>0 && laid) {
        if (m.mineRole === 'king' && m.hp > m.maxhp * MINE_KING_ARMOR_HP) {
          ctx.save();
          ctx.strokeStyle = 'rgba(255,207,112,.8)'; ctx.lineWidth = 2 * sx / 2;
          ctx.fillStyle = 'rgba(255,190,70,.10)';
          ctx.beginPath(); ctx.ellipse(laid.bodyX, laid.bodyY - laid.h * 0.5, laid.w * 0.57, laid.h * 0.53, 0, 0, Math.PI * 2);
          ctx.fill(); ctx.stroke(); ctx.restore();
        }
        const bw = (m.boss ? 90 : 48) * sx/2;
        const bx = laid.feetX, by = laid.bodyY - laid.h - 10;
        ctx.fillStyle = '#2a1a10'; ctx.fillRect(bx-bw/2, by, bw, 7);
        ctx.fillStyle = m.boss ? '#e14b4b' : '#4cce63';
        ctx.fillRect(bx-bw/2, by, bw*(m.hp/m.maxhp), 7);
        if (m.elite && !key.endsWith('-elite')) {
          ctx.fillStyle = '#ffd76a'; ctx.font = '700 '+Math.round(12*sx/2)+'px '+GAME_FONT;
          ctx.textAlign='center'; ctx.strokeStyle='#3a2a10'; ctx.lineWidth=3;
          ctx.strokeText('엘리트', bx, by-8);
          ctx.fillText('엘리트', bx, by-8);
        }
      }
    }
  }
  // particles
  for (const p of battle.parts) {
    const k = p.t / p.life;
    if (p.typ === 'meteor') {
      drawMeteorDescent(ctx, p, X(p.x), meteorGround(p), sx, H);
    } else if (p.typ === 'meteor-impact') {
      drawMeteorImpact(ctx, p, X(p.x), meteorGround(p), sx);
    } else if (p.typ === 'king-split') {
      drawForestKingSplit(ctx, p, X(p.boss.x), Y(p.boss.y), sx);
    } else if (p.typ==='dust') {
      ctx.fillStyle = `rgba(200,180,130,${1-k})`;
      ctx.beginPath(); ctx.ellipse(X(p.x+p.vx*p.t), Y(p.y+p.vy*p.t), (7+k*8)*sx/2, (3+k*3)*sx/2, 0, 0, 7); ctx.fill();
    } else if (p.typ==='trail') {
      ctx.fillStyle = `rgba(${p.col||'255,220,120'},${1-k})`;
      ctx.beginPath(); ctx.arc(X(p.x+p.vx*p.t), Y(p.y+p.vy*p.t), (5*(1-k)+2)*sx/2, 0, 7); ctx.fill();
    } else if (p.typ==='swing') {
      if (drawSlashFx(ctx, p, X(p.x), Y(p.y), sx)) continue;
      ctx.save(); ctx.translate(X(p.x), Y(p.y)); ctx.rotate(p.angle || 0);
      const r = (20+20*Math.min(1,k*3))*sx/2;
      ctx.fillStyle = `rgba(${p.col||'255,230,140'},${1-k})`;
      ctx.beginPath(); ctx.moveTo(0,-r); ctx.quadraticCurveTo(r*1.2,0,0,r); ctx.quadraticCurveTo(r*0.55,0,0,-r); ctx.fill(); ctx.restore();
    } else if (p.typ==='hitSpark') {
      const sparkDrawn = drawHitSparkFx(ctx, p, X(p.x), Y(p.y), sx);
      ctx.save(); ctx.translate(X(p.x),Y(p.y)); ctx.strokeStyle = `rgba(${p.col},${1-k})`; ctx.lineWidth = 2*sx/2;
      if (!sparkDrawn) for (let i=0; i<(p.crit ? 10 : 8); i++) { const a=i*Math.PI*2/(p.crit ? 10 : 8); ctx.beginPath(); ctx.moveTo(Math.cos(a)*5*sx,Math.sin(a)*5*sx); ctx.lineTo(Math.cos(a)*(10+k*12)*sx,Math.sin(a)*(10+k*12)*sx); ctx.stroke(); }
      if (p.crit) { ctx.beginPath(); ctx.arc(0,0,(8+k*18)*sx,0,Math.PI*2); ctx.stroke(); } ctx.restore();
    } else if (p.typ==='castglow') {
      ctx.fillStyle = `rgba(${p.col||'255,160,60'},${0.45*(1-k)})`;
      ctx.beginPath(); ctx.arc(X(p.x), Y(p.y), (18+k*28)*sx/2, 0, 7); ctx.fill();
    } else if (p.typ==='slash') {
      ctx.fillStyle = `rgba(255,226,122,${1-k})`;
      ctx.beginPath(); ctx.arc(X(p.x) + p.vx*p.t*sx/2, Y(p.y) + p.vy*p.t*sx/2, (6*(1-k)+3)*sx/2, 0, 7); ctx.fill();
    } else if (p.typ==='arc') {
      ctx.strokeStyle = `rgba(255,244,176,${1-k})`;
      ctx.lineWidth = 10*(1-k)+2;
      ctx.beginPath(); ctx.arc(X(p.x), Y(p.y), (40+k*80)*sx/2, -0.6, 0.8); ctx.stroke();
    } else if (p.typ==='fire') {
      ctx.fillStyle = `rgba(255,${80+Math.random()*80},20,${1-k})`;
      ctx.beginPath(); ctx.arc(X(p.x)+p.vx*p.t*sx, Y(p.y)+p.vy*p.t*sx, (7*(1-k)+2)*sx/2, 0, 7); ctx.fill();
    } else if (p.typ==='smash') {
      ctx.strokeStyle = `rgba(255,140,40,${1-k})`;
      ctx.lineWidth = 8;
      ctx.beginPath(); ctx.arc(X(p.x), Y(p.y), (20+k*70)*sx/2, 0, 7); ctx.stroke();
    } else if (p.typ==='bolt') {
      ctx.strokeStyle = `rgba(220,230,255,${1-k})`;
      ctx.lineWidth = 4;
      ctx.beginPath();
      let bx = X(p.x), by = 20*sx/2;
      ctx.moveTo(bx, by);
      while (by < Y(p.y)) {
        bx += (Math.random()-.5)*28;
        by += 18;
        ctx.lineTo(bx, by);
      }
      ctx.stroke();
      ctx.fillStyle = `rgba(255,255,180,${0.7-k*0.7})`;
      ctx.beginPath(); ctx.arc(X(p.x), Y(p.y), (16*(1-k)+6)*sx/2, 0, 7); ctx.fill();
    } else if (p.typ==='spark') {
      ctx.fillStyle = `rgba(255,255,255,${1-k})`;
      ctx.beginPath(); ctx.arc(X(p.x), Y(p.y), 5*sx/2, 0, 7); ctx.fill();
    } else if (p.typ==='slashwave') {
      const px = p.x + p.vx * p.t, py = p.y;
      const u = sx/2;
      const fade = k < 0.8 ? 1 : Math.max(0, 1 - (k-0.8)/0.2);
      ctx.save();
      ctx.translate(X(px), Y(py));
      ctx.rotate(-0.28);
      ctx.shadowColor = 'rgba(255,230,80,0.95)';
      ctx.shadowBlur = 18*u;
      for (let i=0;i<3;i++) {
        const a = fade * (1 - i*0.28);
        const rx = (34 + k*28 - i*10)*u, ry = (22 + k*8 - i*4)*u;
        ctx.fillStyle = `rgba(255,236,120,${0.28*a})`;
        ctx.strokeStyle = `rgba(255,250,200,${0.95*a})`;
        ctx.lineWidth = (7 - i*1.5)*u;
        ctx.beginPath();
        ctx.ellipse(-i*10*u, 0, rx, ry, 0, -1.05, 1.05);
        ctx.fill(); ctx.stroke();
      }
      ctx.restore();
    } else if (p.typ==='shock') {
      const px = p.x + p.vx * p.t;
      const u = sx/2;
      const fade = k < 0.8 ? 1 : Math.max(0, 1 - (k-0.8)/0.2);
      ctx.save();
      for (let i=0;i<4;i++) {
        const back = i * 22;
        const a = fade * (1 - i*0.2);
        ctx.globalAlpha = a;
        ctx.fillStyle = `rgba(255,170,40,${0.28})`;
        ctx.strokeStyle = `rgba(255,220,120,${0.95})`;
        ctx.lineWidth = 5*u;
        ctx.shadowColor = 'rgba(255,140,30,0.8)';
        ctx.shadowBlur = 12*u;
        ctx.beginPath();
        ctx.ellipse(X(px - back), Y(p.y), (28+k*22-i*3)*u, (9+i*2)*u, 0, 0, 7);
        ctx.fill(); ctx.stroke();
      }
      ctx.globalAlpha = fade;
      ctx.fillStyle = 'rgba(255,240,180,0.85)';
      ctx.beginPath(); ctx.ellipse(X(px), Y(p.y), 10*u, 5*u, 0, 0, 7); ctx.fill();
      ctx.restore();
    } else if (p.typ==='mbolt') {
      const px = p.x0 + (p.x1-p.x0)*k, py = p.y0 + (p.y1-p.y0)*k;
      const u = sx/2;
      const fade = k < 0.8 ? 1 : Math.max(0, 1 - (k-0.8)/0.2);
      ctx.save();
      // trail
      for (let i=3;i>=1;i--) {
        const tk = Math.max(0, k - i*0.06);
        const tx = p.x0 + (p.x1-p.x0)*tk, ty = p.y0 + (p.y1-p.y0)*tk;
        ctx.fillStyle = `rgba(180,90,255,${fade*0.28})`;
        ctx.beginPath(); ctx.arc(X(tx), Y(ty), (10-i*2)*u, 0, 7); ctx.fill();
      }
      const rad = (10+Math.sin(p.t*28)*2)*u;
      const grd = ctx.createRadialGradient(X(px), Y(py), 1, X(px), Y(py), rad*2.4);
      grd.addColorStop(0, `rgba(255,245,200,${fade})`);
      grd.addColorStop(0.35, `rgba(210,90,255,${0.95*fade})`);
      grd.addColorStop(1, `rgba(80,20,180,0)`);
      ctx.fillStyle = grd;
      ctx.shadowColor = 'rgba(200,80,255,0.9)';
      ctx.shadowBlur = 16*u;
      ctx.beginPath(); ctx.arc(X(px), Y(py), rad*2.4, 0, 7); ctx.fill();
      ctx.restore();
    } else if (p.typ==='arrow') {
      const px = p.x0 + (p.x1-p.x0)*k, py = p.y0 + (p.y1-p.y0)*k;
      const ang = Math.atan2(p.y1-p.y0, p.x1-p.x0);
      const u = sx/2;
      const fade = k < 0.8 ? 1 : Math.max(0, 1 - (k-0.8)/0.2);
      ctx.save();
      ctx.translate(X(px), Y(py));
      ctx.rotate(ang);
      ctx.shadowColor = 'rgba(255,230,140,0.9)';
      ctx.shadowBlur = 10*u;
      // streak
      ctx.strokeStyle = `rgba(255,236,160,${0.55*fade})`;
      ctx.lineWidth = 3*u;
      ctx.beginPath(); ctx.moveTo(-22*u, 0); ctx.lineTo(6*u, 0); ctx.stroke();
      // shaft
      ctx.strokeStyle = `rgba(90,55,30,${0.95*fade})`;
      ctx.lineWidth = 3*u;
      ctx.beginPath(); ctx.moveTo(-16*u, 0); ctx.lineTo(10*u, 0); ctx.stroke();
      // head
      ctx.fillStyle = `rgba(255,245,200,${fade})`;
      ctx.beginPath(); ctx.moveTo(20*u, 0); ctx.lineTo(6*u, -6*u); ctx.lineTo(6*u, 6*u); ctx.closePath(); ctx.fill();
      // fletching
      ctx.fillStyle = `rgba(80,170,255,${0.9*fade})`;
      ctx.beginPath(); ctx.moveTo(-16*u, 0); ctx.lineTo(-22*u, -6*u); ctx.lineTo(-10*u, 0); ctx.lineTo(-22*u, 6*u); ctx.closePath(); ctx.fill();
      ctx.restore();
    }
  }

  // floats
  for (const f of battle.floats) {
    const life = f.crit ? 1 : 0.9;
    const a = f.t<life-0.3 ? 1 : 1-(f.t-(life-0.3))/0.3;
    ctx.save(); ctx.translate(X(f.x),Y(f.y)); const pop = f.t < 0.1 ? 1 + 0.5*(1-easeOutBack(f.t/0.1)) : 1; ctx.scale(pop,pop); if (f.crit) ctx.rotate(f.angle || 0);
    ctx.globalAlpha = Math.max(0,a);
    ctx.textAlign = 'center';
    if (f.crit) {
      const gradient = ctx.createLinearGradient(0,-26*sx,0,0); gradient.addColorStop(0,'#ffae35'); gradient.addColorStop(1,'#ef2020'); ctx.fillStyle = gradient;
      ctx.font = '900 '+Math.round(26*sx)+'px '+GAME_FONT;
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 5;
      ctx.strokeText(fmt(f.n)+'!', 0, 0);
      ctx.fillText(fmt(f.n)+'!', 0, 0);
      ctx.font = '700 '+Math.round(11*sx)+'px '+GAME_FONT;
      ctx.fillStyle = '#fff';
      ctx.fillText('치명타!', 0, -28);
    } else {
      const txt = f.text || (f.heal ? '+' : '') + fmt(f.n);   // #76: heals are green, buffs carry their own text
      ctx.fillStyle = f.heal ? '#7dff8a' : f.text ? '#ffd36b' : f.hurt ? '#ff7777' : '#fff8d0';
      ctx.font = '800 '+Math.round(16*sx)+'px '+GAME_FONT;
      ctx.strokeStyle = '#3a2a10'; ctx.lineWidth = 4;
      ctx.strokeText(txt, 0, 0);
      ctx.fillText(txt, 0, 0);
    }
    ctx.restore();
    ctx.globalAlpha = 1;
  }

  // loot
  for (const l of battle.loots) {
    if (l.t < l.delay) continue;
    if (l.typ === 'gear') { drawGearLoot(ctx, l, X, Y, sx); continue; }
    const im = l.typ==='gold' ? imgs.gold : imgs.stone;
    if (im) ctx.drawImage(im, X(l.cx)-16, Y(l.cy)-16, 32*sx/2, 32*sx/2);
  }

  ctx.restore();
}

const GEAR_GLOW = [null, '#dfe8e2', '#5aa8ff', '#c070ff', '#ffd040'];
const gearLootMotion = matchMedia('(prefers-reduced-motion: reduce)');
function drawGearLoot(ctx, l, X, Y, sx) {
  const it = l.item, col = GEAR_GLOW[it.grade];
  const held = Math.min(1, (l.t - l.delay) / Math.max(0.01, l.hold));
  const flying = l.t - l.delay > l.hold;
  const x = X(l.cx), y = Y(l.cy), u = sx / 2;
  if (!flying) {
    // light pillar: taller and brighter by grade; fades as the item lifts off
    const h = (130 + it.grade * 45) * u, w = (18 + it.grade * 7) * u;
    const a = Math.sin(Math.PI * Math.min(1, held * 1.1)) * (0.35 + it.grade * 0.13);
    ctx.save();
    ctx.globalAlpha = Math.max(0, a);
    ctx.globalCompositeOperation = 'lighter';
    const pillar = getArt(`grade-g${it.grade}-pillar_8f`);
    const gr = ctx.createLinearGradient(0, y - h, 0, y + 8 * u);
    gr.addColorStop(0, col + '00'); gr.addColorStop(0.7, col); gr.addColorStop(1, col + '00');
    ctx.save();
    if (pillar) ctx.globalAlpha *= 0.35;
    ctx.fillStyle = gr;
    ctx.fillRect(x - w / 2, y - h, w, h + 8 * u);
    ctx.restore();
    if (pillar) {
      const frame = gearLootMotion.matches ? 0 : Math.floor((l.t - l.delay) * 8) % 8;
      const frameWidth = pillar.naturalWidth / 8;
      ctx.drawImage(pillar, frame * frameWidth, 0, frameWidth, pillar.naturalHeight,
        x - w, y - h, w * 2, h + 8 * u);
    }
    if (it.grade >= 3) {
      ctx.beginPath(); ctx.ellipse(x, y + 4 * u, w * 1.6, w * 0.45, 0, 0, Math.PI * 2);
      ctx.fillStyle = col; ctx.fill();
    }
    if (it.grade === 4) {
      const sparkle = getArt('grade-g4-sparkle_6f');
      if (sparkle) {
        const frame = gearLootMotion.matches ? 3 : Math.floor((l.t - l.delay) * 6) % 6;
        const frameWidth = sparkle.naturalWidth / 6, size = 44 * u;
        ctx.drawImage(sparkle, frame * frameWidth, 0, frameWidth, sparkle.naturalHeight,
          x + 8 * u, y - h * 0.55, size, size);
      }
    }
    ctx.restore();
  }
  const bob = flying ? 0 : Math.sin(l.t * 6) * 3 * u - 18 * u * Math.min(1, held * 3);
  const r = 24 * u;
  ctx.save();
  ctx.shadowColor = col; ctx.shadowBlur = (6 + it.grade * 5) * u;
  ctx.beginPath(); ctx.arc(x, y + bob, r, 0, Math.PI * 2);
  ctx.lineWidth = 3 * u; ctx.strokeStyle = col; ctx.stroke();
  ctx.restore();
  const im = getArt(gearItemArtKey(it)) || getArt(it.slot);
  if (im) ctx.drawImage(im, x - r * 0.8, y + bob - r * 0.8, r * 1.6, r * 1.6);
}

function skillIconSpec(id) {
  const h = HEROES[id] || {};
  const pal = { '빛':['#d9a01a','#fff2b0'], '불':['#e24a1a','#ffb060'], '얼음':['#2a6aa8','#c8e8ff'], '번개':['#3a3aa8','#c8d8ff'] };
  const [a,b] = pal[h.el] || ['#888','#eee'];
  const mot = h.motion || motionRoleOf(id);
  const d = id === 'miri' ? 'meteor'
          : (id==='roro' || (mot==='melee' && h.role==='공격')) ? 'slash'
          : (mot==='melee') ? 'hammer'
          : (mot==='ranged') ? 'bolt'
          : 'fire';
  return { a, b, d };
}
function paintSkillIcons() {
  const ids = ['roro', ...(S.party||[]).filter(x => x!=='roro')];
  const specs = [0,1,2,3].map(i => {
    const id = ids[i];
    const sp = id ? skillIconSpec(id) : { a:'#8a7a60', b:'#d8c8a8', d:'slash' };
    return { id:'sk'+i, ...sp };
  });
  for (const s of specs) {
    const el = document.getElementById(s.id);
    const c = document.createElement('canvas');
    c.width = 108; c.height = 108;
    const x = c.getContext('2d');
    const grd = x.createRadialGradient(40,30,8,54,54,54);
    grd.addColorStop(0, s.b); grd.addColorStop(1, s.a);
    x.fillStyle = grd; x.beginPath(); x.arc(54,54,54,0,7); x.fill();
    x.strokeStyle = 'rgba(255,255,255,.4)'; x.lineWidth=3; x.stroke();
    x.strokeStyle = '#fff8d0'; x.fillStyle = '#fff8d0'; x.lineWidth = 6; x.lineCap='round';
    if (s.d==='slash') {
      x.beginPath(); x.moveTo(28,78); x.quadraticCurveTo(70,20,90,30); x.stroke();
      x.beginPath(); x.moveTo(24,60); x.quadraticCurveTo(64,16,86,40); x.lineWidth=3; x.stroke();
    } else if (s.d === 'meteor') {
      drawMeteorDescent(x, {t:0.49, reduced:false}, 45, 79, 0.95, c.height);
    } else if (s.d==='fire') {
      for (let i=0;i<7;i++) {
        x.beginPath();
        const fx=30+i*8, fy=30+((i%3)*6);
        x.moveTo(fx, fy); x.lineTo(fx-4, fy+28); x.lineTo(fx+4, fy+28); x.closePath(); x.fill();
      }
    } else if (s.d==='hammer') {
      x.fillStyle='#efe0c0';
      x.save(); x.translate(54,70); x.rotate(-0.4);
      x.fillRect(-5,-28,10,46);
      x.fillStyle='#6a6a72'; x.fillRect(-18,-40,36,16);
      x.restore();
    } else {
      x.beginPath(); x.moveTo(60,18); x.lineTo(44,54); x.lineTo(58,54); x.lineTo(48,90); x.lineTo(78,48); x.lineTo(60,48); x.closePath(); x.fill();
    }
    el.style.backgroundImage = 'url('+c.toDataURL()+')';
    el.style.backgroundSize = 'cover';
    el.style.width='100%'; el.style.height='100%'; el.style.borderRadius='50%';
  }
}

