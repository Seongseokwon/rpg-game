// #74: sound effects and vibration. Loaded before game.js by both builds (vite-device.js, vite-main.js),
// and game.js only calls window.Sfx.play(name) at the moment something happens.
//
// - Sounds are short WebAudio synths, so the game ships no audio files. To use a recorded sound later,
//   call Sfx.useFile(name, url) with the same name; that file then plays instead of the synth.
// - Nothing plays before the first tap or key press (browser autoplay rules), while the page is hidden,
//   or when the player turns sound off. Vibration only runs where navigator.vibrate exists (not iOS Safari).
// - The same sound plays at most once per GAP seconds, so a crowded fight does not turn into a buzz.
// - On/off choices are kept on this device only (PREF_KEY), not in the game save: SAVE_VER stays as it is.

const PREF_KEY = 'goddess-sfx-v1';
const prefs = { sound: true, vibrate: true };
try { Object.assign(prefs, JSON.parse(localStorage.getItem(PREF_KEY) || '{}')); } catch (e) {}
const savePrefs = () => { try { localStorage.setItem(PREF_KEY, JSON.stringify(prefs)); } catch (e) {} };

const canVibrate = typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';
let ctx = null, master = null;
const files = {};    // name -> decoded AudioBuffer (Sfx.useFile)
const pending = {};  // name -> url waiting for the audio context
const last = {};     // name -> ctx time it last played
const recent = [];   // names asked for, newest last (checks read this; no audio needed)

const GAP = { tap: 0.05, hit: 0.07, crit: 0.09, hurt: 0.15, kill: 0.08, skill: 0.12 };
const DEFAULT_GAP = 0.25;

// Short patterns for the moments worth feeling in the hand.
const VIBES = {
  meteorImpact: [55, 35, 25],
  bossClear: [40, 50, 80], bossFail: [120],
  enhGreat: [40, 40, 100], enhSuccess: [30], enhBreak: [150, 60, 60],
  summon3: [60], summon4: [50, 40, 50, 40, 140],
};

function unlock() {
  if (ctx) { if (ctx.state === 'suspended' && !document.hidden && prefs.sound) ctx.resume(); return; }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  try { ctx = new AC(); } catch (e) { ctx = null; return; }
  // A compressor keeps overlapping hits from clipping when the master volume is up.
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -14; comp.ratio.value = 6;
  comp.connect(ctx.destination);
  master = ctx.createGain();
  master.gain.value = 1.0;
  master.connect(comp);
  for (const name of Object.keys(pending)) loadFile(name, pending[name]);
}

function tone(freq, dur, o = {}) {
  const t = ctx.currentTime + (o.delay || 0);
  const osc = ctx.createOscillator(), g = ctx.createGain();
  osc.type = o.type || 'sine';
  osc.frequency.setValueAtTime(freq, t);
  if (o.to) osc.frequency.exponentialRampToValueAtTime(o.to, t + dur);
  const v = o.vol == null ? 0.3 : o.vol;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(v, t + (o.attack || 0.005));
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  osc.connect(g); g.connect(master);
  osc.start(t); osc.stop(t + dur + 0.02);
}

let noiseBuf = null;
function noise(dur, o = {}) {
  if (!noiseBuf) {
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  const t = ctx.currentTime + (o.delay || 0);
  const src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
  src.buffer = noiseBuf;
  f.type = o.filter || 'lowpass';
  f.frequency.setValueAtTime(o.freq || 1200, t);
  if (o.to) f.frequency.exponentialRampToValueAtTime(o.to, t + dur);
  g.gain.setValueAtTime(o.vol == null ? 0.3 : o.vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f); f.connect(g); g.connect(master);
  src.start(t); src.stop(t + dur + 0.02);
}

const arp = (notes, step, o) => notes.forEach((n, i) => tone(n, o.dur || 0.18, { ...o, delay: (o.delay || 0) + i * step }));

const SYNTHS = {
  tap()        { tone(900, 0.04, { type: 'triangle', vol: 0.06 }); },
  hit()        { noise(0.06, { freq: 1800, to: 500, vol: 0.16 }); tone(220, 0.06, { type: 'square', to: 120, vol: 0.05 }); },
  crit()       { noise(0.1, { freq: 3200, to: 600, vol: 0.24 }); tone(660, 0.12, { type: 'square', to: 220, vol: 0.08 }); },
  hurt()       { tone(160, 0.12, { type: 'sawtooth', to: 90, vol: 0.07 }); },
  kill()       { tone(520, 0.08, { type: 'triangle', to: 880, vol: 0.09 }); },
  skill()      { noise(0.25, { filter: 'bandpass', freq: 600, to: 3000, vol: 0.14 }); tone(440, 0.22, { type: 'triangle', to: 990, vol: 0.1 }); },
  meteorCast() { noise(0.46, { filter: 'bandpass', freq: 850, to: 260, vol: 0.16 }); tone(390, 0.44, { type: 'triangle', to: 110, vol: 0.09 }); },
  meteorImpact() { noise(0.46, { freq: 2400, to: 110, vol: 0.34 }); tone(118, 0.48, { to: 39, vol: 0.4 }); },
  kingSplit()  { tone(360, 0.13, { type: 'triangle', to: 595, vol: 0.14 }); tone(545, 0.19, { to: 312, vol: 0.12, delay: 0.07 }); },
  armorBreak() { noise(0.22, { freq: 2400, to: 450, vol: 0.16 }); tone(520, 0.18, { type: 'triangle', to: 230, vol: 0.1 }); },
  bossAppear() { tone(110, 0.6, { type: 'sawtooth', to: 70, vol: 0.12, attack: 0.05 }); tone(165, 0.6, { type: 'sawtooth', to: 104, vol: 0.08, attack: 0.05 }); },
  bossClear()  { arp([523, 659, 784, 1047], 0.09, { type: 'triangle', vol: 0.16, dur: 0.3 }); },
  bossFail()   { arp([392, 330, 262], 0.14, { type: 'triangle', vol: 0.12, dur: 0.3 }); },
  enhSuccess() { arp([660, 990], 0.08, { type: 'triangle', vol: 0.14, dur: 0.22 }); },
  enhGreat()   { arp([660, 880, 1100, 1320], 0.07, { type: 'triangle', vol: 0.15, dur: 0.3 }); noise(0.4, { filter: 'highpass', freq: 5000, vol: 0.05, delay: 0.2 }); },
  enhFail()    { tone(300, 0.25, { type: 'triangle', to: 200, vol: 0.12 }); },
  enhDrop()    { tone(330, 0.3, { type: 'sawtooth', to: 165, vol: 0.09 }); },
  enhBreak()   { noise(0.45, { freq: 2500, to: 200, vol: 0.28 }); tone(140, 0.4, { type: 'square', to: 60, vol: 0.08 }); },
  summon1()    { tone(700, 0.2, { type: 'triangle', vol: 0.1 }); },
  summon2()    { arp([700, 880], 0.08, { type: 'triangle', vol: 0.12, dur: 0.22 }); },
  summon3()    { arp([660, 830, 990, 1320], 0.08, { type: 'triangle', vol: 0.14, dur: 0.3 }); },
  summon4()    { arp([523, 659, 784, 1047, 1319, 1568], 0.08, { type: 'triangle', vol: 0.15, dur: 0.4 }); noise(0.8, { filter: 'highpass', freq: 6000, vol: 0.06, delay: 0.3 }); },
  reward()     { arp([880, 1175, 1568], 0.06, { type: 'sine', vol: 0.13, dur: 0.2 }); },
  levelUp()    { arp([523, 659, 784, 1047], 0.085, { type: 'triangle', vol: 0.12, dur: 0.25 }); },
};

async function loadFile(name, url) {
  try {
    const res = await fetch(url);
    files[name] = await ctx.decodeAudioData(await res.arrayBuffer());
    delete pending[name];
  } catch (e) {}
}

function play(name) {
  recent.push(name);
  if (recent.length > 50) recent.shift();
  if (prefs.vibrate && canVibrate && VIBES[name] && !document.hidden) { try { navigator.vibrate(VIBES[name]); } catch (e) {} }
  if (!prefs.sound || !ctx || ctx.state !== 'running' || document.hidden) return;
  const now = ctx.currentTime, gap = GAP[name] == null ? DEFAULT_GAP : GAP[name];
  if (last[name] != null && now - last[name] < gap) return;
  last[name] = now;
  try {
    if (files[name]) {
      const src = ctx.createBufferSource();
      src.buffer = files[name];
      src.connect(master);
      src.start();
    } else if (SYNTHS[name]) SYNTHS[name]();
  } catch (e) {}
}

function setSound(on) {
  prefs.sound = !!on; savePrefs();
  if (ctx) { if (prefs.sound && !document.hidden) ctx.resume(); else ctx.suspend(); }
}
function setVibrate(on) { prefs.vibrate = !!on; savePrefs(); }
function useFile(name, url) { pending[name] = url; if (ctx) loadFile(name, url); }

// The first gesture creates the audio context; every button press then clicks softly.
addEventListener('pointerdown', (e) => {
  unlock();
  if (e.target && e.target.closest && e.target.closest('button')) play('tap');
}, { capture: true, passive: true });
addEventListener('keydown', unlock, { capture: true, passive: true });
document.addEventListener('visibilitychange', () => {
  if (!ctx) return;
  if (document.hidden) ctx.suspend(); else if (prefs.sound) ctx.resume();
});

window.Sfx = {
  play, setSound, setVibrate, useFile, recent, canVibrate,
  get sound() { return prefs.sound; },
  get vibrate() { return prefs.vibrate; },
  get state() { return ctx ? ctx.state : 'locked'; },
};
