'use strict';
/* ═══════════════════════════════════════════════════════════════════════════════
   ALESKAT v4 — Deep Sea Survival
   ─────────────────────────────────────────────────────────────────────────────
   • Mondo: X avvolto (0…W), Y infinito verso il basso (↓ = più profondo)
   • Logica a timestep fisso (60 Hz) → stessa velocità su schermi 60/90/120/144 Hz
   • Rendering a strati: sfondo → pareti in parallasse → creature → buio abissale
     → luci bioluminescenti (blend additivo) → interfaccia
   • Audio 100% procedurale (Web Audio API): zero file, zero costi
   • Zero dipendenze
   ═══════════════════════════════════════════════════════════════════════════════ */

const CFG = {
  BASE_W       : 414,
  SEG_R        : 13,
  SPACING      : 0.42,     // distanza tra segmenti (× SEG_R)
  SPEED_BASE   : 3.2,
  SPEED_MAX    : 7.5,
  BOOST_MUL    : 1.85,
  INIT_LEN     : 8,
  ENERGY_MAX   : 100,
  ENERGY_DRAIN : 0.065,
  BOOST_DRAIN  : 0.2,
  FOOD_INT     : 70,
  PLANKTON_N   : 42,
  BUBBLE_N     : 22,
  SNOW_N       : 70,
  PARTICLE_MAX : 260,
  METER_PX     : 4,
  MAX_DEPTH_M  : 3000,
  LIVES        : 3,
  LEVEL_SCORE  : 300,
  LUMI_MIN_DEPTH : 30,
  LUMI_FORCE_MS  : 45000,
  LUMI_CHANCE    : 0.012,
  SHARK_LEVEL  : 2,
  SHARK_LIFE   : 1500,     // tick prima che lo squalo si stanchi
  SHARK_COOLDOWN: 2400,
  CAM_LERP     : 0.08,
  COMBO_WINDOW : 100,
  STEP_MS      : 1000 / 60,
};

const ZONES = [
  { from:0,    name:'EPIPELAGICA',    sub:'Zona della luce' },
  { from:200,  name:'MESOPELAGICA',   sub:'Zona crepuscolare' },
  { from:1000, name:'BATIPELAGICA',   sub:'Zona di mezzanotte' },
  { from:2000, name:'ABISSOPELAGICA', sub:'Gli abissi' },
  { from:3000, name:'ADOPELAGICA',    sub:'Le fosse' },
];

// Colori dell'acqua per profondità (metri)
const WATER = [
  [0,    [11,110,147]],
  [60,   [7, 83, 120]],
  [200,  [4, 48, 79]],
  [600,  [2, 31, 58]],
  [1000, [2, 20, 41]],
  [2000, [4, 10, 28]],
  [3000, [3, 3, 18]],
];

const WORM_PAL = [
  {h:175,s:100,l:58},{h:290,s:85,l:64},{h:150,s:100,l:55},{h:200,s:95,l:60}
];
const WORM_ENEMY_COLS = [
  {h:0,s:85,l:52},{h:28,s:100,l:52},{h:262,s:70,l:58},{h:338,s:95,l:54}
];

const FOODS = [
  {label:'krill',    col:'#ff7a45', glow:'#ff5a1f', r:7,  en:22, pts:10},
  {label:'jellyfish',col:'#ff4f9a', glow:'#ff2d78', r:12, en:35, pts:25},
  {label:'fish_egg', col:'#ffc233', glow:'#ff9500', r:6,  en:15, pts:8 },
  {label:'algae',    col:'#5dff3a', glow:'#22dd00', r:9,  en:18, pts:12},
  {label:'starfish', col:'#ff9ff3', glow:'#ff44cc', r:11, en:28, pts:18},
  {label:'shrimp',   col:'#ffd23f', glow:'#ff8a00', r:7,  en:20, pts:14},
];

const CREATURE_TYPES = [
  {name:'barracuda', label:'Barracuda',      col:'#9fb3c8', acc:'#ff8a3d', r:12, spd:2.3, pts:30, agg:false, minDepth:0,   size:14},
  {name:'pufferfish',label:'Pesce palla',    col:'#f9ca24', acc:'#8a5a00', r:12, spd:0.7, pts:20, agg:false, minDepth:60,  size:11},
  {name:'moray',     label:'Murena',         col:'#4f9e6b', acc:'#d9f26b', r:10, spd:1.8, pts:35, agg:true,  minDepth:250, size:24},
  {name:'anglerfish',label:'Rana pescatrice',col:'#4b3359', acc:'#7ffcff', r:17, spd:1.2, pts:50, agg:true,  minDepth:500, size:34},
  {name:'mantaray',  label:'Manta',          col:'#4c7fc7', acc:'#cfe6ff', r:20, spd:1.4, pts:40, agg:false, minDepth:800, size:44},
];

const POWERUPS = {
  shield: { label:'BOLLA',    col:'#7fd8ff', dur:420 },
  magnet: { label:'CALAMITA', col:'#ff8bd1', dur:540 },
  frenzy: { label:'FRENESIA', col:'#ffd23f', dur:360 },
};

// ─── STORAGE (sicuro anche in navigazione privata) ────────────────────────────
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
};
const settings = Object.assign({ sound:true, vibe:true }, store.get('aleskat_settings', {}));
const stats = Object.assign({ bestDepth:0, games:0, kills:0 }, store.get('aleskat_stats', {}));
let highScore = +store.get('aleskat_hs', 0) || 0;

// ─── STATO ────────────────────────────────────────────────────────────────────
let canvas, ctx, dpr = 1, dprCap = 2;
let W = 414, H = 736, sc = 1;
let camY = 0, depth = 0, runMaxDepth = 0;
let state = 'splash';           // splash | playing | paused | dying | gameover
let tick = 0, score = 0, energy = CFG.ENERGY_MAX;
let lives = CFG.LIVES, level = 1, levelScore = 0;
let worm = null, demo = null;
let foods = [], plankton = [], enemies = [], particles = [], bubbles = [], snow = [], floats = [], pickups = [];
let lumi = null, lastLumiAt = 0;
let powers = { shield:0, magnet:0, frenzy:0 };
let combo = 0, comboTimer = 0, maxCombo = 0, kills = 0;
let shakeT = 0, flashCol = '#ff2d78', flashA = 0, slowmo = 0;
let levelBanner = 0, zoneBanner = 0, zoneIdx = 0, dyingTimer = 0;
let encounter = { text:'', timer:0, color:'#00f5ff' };
let killer = null, deathReason = '', killerFocus = 0;
let sharkCooldown = 0, sharkSpawnedAtLevel = 0;
let nextPickupAt = 1200;
let hudBottom = 120;
const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

// ─── UTILITÀ ──────────────────────────────────────────────────────────────────
const TAU = Math.PI * 2;
const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const lerp = (a, b, t) => a + (b - a) * t;
const wrapX = x => ((x % W) + W) % W;
function wdx(a, b) { let d = a - b; if (d > W / 2) d -= W; else if (d < -W / 2) d += W; return d; }
function wdist(ax, ay, bx, by) { return Math.hypot(wdx(ax, bx), ay - by); }
function angleDiff(a, b) { let d = a - b; while (d > Math.PI) d -= TAU; while (d < -Math.PI) d += TAU; return d; }
function sy(wy) { return wy - camY; }
function forWrap(x, m, fn) { fn(x); if (x < m) fn(x + W); else if (x > W - m) fn(x - W); }
function depthRatio() { return Math.min(depth / CFG.MAX_DEPTH_M, 1); }
function hexToRgb(hex) { return [parseInt(hex.slice(1,3),16), parseInt(hex.slice(3,5),16), parseInt(hex.slice(5,7),16)]; }
function rgba(hex, a) { const [r,g,b] = hexToRgb(hex); return `rgba(${r},${g},${b},${a})`; }
function $(id) { return document.getElementById(id); }
function showEl(id, v) { $(id).classList.toggle('hidden', !v); }
function vibe(p) { if (settings.vibe && navigator.vibrate) try { navigator.vibrate(p); } catch {} }

function waterColor(m) {
  if (m <= WATER[0][0]) return WATER[0][1];
  for (let i = 1; i < WATER.length; i++) {
    if (m <= WATER[i][0]) {
      const [m0, c0] = WATER[i-1], [m1, c1] = WATER[i];
      const t = (m - m0) / (m1 - m0);
      return [lerp(c0[0],c1[0],t), lerp(c0[1],c1[1],t), lerp(c0[2],c1[2],t)];
    }
  }
  return WATER[WATER.length-1][1];
}
const rgbStr = (c, k = 1) => `rgb(${Math.round(c[0]*k)},${Math.round(c[1]*k)},${Math.round(c[2]*k)})`;

// ─── SPRITE IN CACHE (luci e sfere pre-renderizzate → prestazioni) ────────────
const spriteCache = new Map();
function glowSprite(color) {
  let s = spriteCache.get('g' + color);
  if (s) return s;
  s = document.createElement('canvas'); s.width = s.height = 128;
  const x = s.getContext('2d');
  const g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.18, 'rgba(255,255,255,.62)');
  g.addColorStop(0.45, 'rgba(255,255,255,.18)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, 128, 128);
  x.globalCompositeOperation = 'source-in';
  x.fillStyle = color; x.fillRect(0, 0, 128, 128);
  spriteCache.set('g' + color, s);
  return s;
}
function orbSprite(h, s, l) {
  const key = `o${h},${s},${l}`;
  let c = spriteCache.get(key);
  if (c) return c;
  c = document.createElement('canvas'); c.width = c.height = 64;
  const x = c.getContext('2d');
  const g = x.createRadialGradient(24, 21, 1, 32, 32, 32);
  g.addColorStop(0,    `hsla(${h},${s}%,${Math.min(96, l+32)}%,1)`);
  g.addColorStop(0.35, `hsla(${h},${s}%,${l+6}%,1)`);
  g.addColorStop(0.78, `hsla(${h},${s}%,${Math.max(8,l-20)}%,1)`);
  g.addColorStop(0.93, `hsla(${h},${s}%,${Math.max(4,l-32)}%,.9)`);
  g.addColorStop(1,    `hsla(${h},${s}%,${Math.max(2,l-36)}%,0)`);
  x.fillStyle = g; x.beginPath(); x.arc(32, 32, 32, 0, TAU); x.fill();
  spriteCache.set(key, c);
  return c;
}
function glow(x, y, r, color, a) {
  if (a <= 0.01 || r < 0.5) return;
  ctx.globalAlpha = Math.min(1, a);
  ctx.drawImage(glowSprite(color), x - r, y - r, r * 2, r * 2);
}

// ═══════════════════════════════════════════════════════════════════════════════
//  AUDIO PROCEDURALE
// ═══════════════════════════════════════════════════════════════════════════════
const Sound = (() => {
  let ac = null, master = null, amb = null, noiseBuf = null;
  let lastTick = {};

  function ensure() {
    if (!ac) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      try { ac = new AC(); } catch { return null; }
      master = ac.createGain();
      master.gain.value = settings.sound ? 0.8 : 0;
      const comp = ac.createDynamicsCompressor();
      master.connect(comp).connect(ac.destination);
      noiseBuf = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate);
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      buildAmbient();
    }
    if (ac.state === 'suspended') ac.resume().catch(() => {});
    return ac;
  }

  function buildAmbient() {
    const g = ac.createGain(); g.gain.value = 0;
    const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 480; lp.Q.value = 0.8;
    lp.connect(g).connect(master);
    [[55,'sine',.13],[82.4,'sine',.08],[110.6,'triangle',.035],[164.8,'sine',.02]].forEach(([f,t,v],i) => {
      const o = ac.createOscillator(); o.type = t; o.frequency.value = f; o.detune.value = (i - 1.5) * 5;
      const og = ac.createGain(); og.gain.value = v;
      const l = ac.createOscillator(); l.frequency.value = 0.05 + i * 0.03;
      const lg = ac.createGain(); lg.gain.value = v * 0.5;
      l.connect(lg).connect(og.gain); l.start();
      o.connect(og).connect(lp); o.start();
    });
    const ns = ac.createBufferSource(); ns.buffer = noiseBuf; ns.loop = true;
    const nf = ac.createBiquadFilter(); nf.type = 'lowpass'; nf.frequency.value = 520;
    const ng = ac.createGain(); ng.gain.value = 0.22;
    const lfo = ac.createOscillator(); lfo.frequency.value = 0.09;
    const lfg = ac.createGain(); lfg.gain.value = 0.14;
    lfo.connect(lfg).connect(ng.gain); lfo.start();
    ns.connect(nf).connect(ng).connect(lp); ns.start();
    amb = { g, lp };
  }

  function ambient(level, dr) {
    if (!amb) return;
    const t = ac.currentTime;
    amb.g.gain.setTargetAtTime(level, t, 0.9);
    amb.lp.frequency.setTargetAtTime(560 - dr * 380, t, 1.5);
  }

  function tone({ f = 440, f2 = 0, type = 'sine', dur = 0.15, vol = 0.2, at = 0.006, delay = 0 }) {
    if (!ac || !settings.sound) return;
    const t = ac.currentTime + delay;
    const o = ac.createOscillator(); o.type = type;
    o.frequency.setValueAtTime(f, t);
    if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + dur);
    const g = ac.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + at);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(master);
    o.start(t); o.stop(t + dur + 0.05);
  }
  function noise({ dur = 0.3, vol = 0.3, f = 900, f2 = 0, type = 'lowpass', delay = 0 }) {
    if (!ac || !settings.sound) return;
    const t = ac.currentTime + delay;
    const s = ac.createBufferSource(); s.buffer = noiseBuf;
    const fl = ac.createBiquadFilter(); fl.type = type; fl.frequency.setValueAtTime(f, t);
    if (f2) fl.frequency.exponentialRampToValueAtTime(f2, t + dur);
    const g = ac.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(fl).connect(g).connect(master);
    s.start(t, Math.random()); s.stop(t + dur + 0.05);
  }
  function throttle(name, ticks) {
    if (tick - (lastTick[name] ?? -999) < ticks) return false;
    lastTick[name] = tick; return true;
  }

  const sfx = {
    eat(c)    { const k = Math.pow(1.0595, Math.min(c, 14)); tone({ f:380*k, f2:760*k, dur:.09, vol:.14 }); tone({ f:1140*k, dur:.05, vol:.03, type:'triangle' }); },
    plankton(){ if (throttle('pl', 5)) tone({ f:rand(1500,2100), dur:.04, vol:.025, type:'triangle' }); },
    bite()    { noise({ dur:.12, vol:.25, f:2400, f2:400 }); tone({ f:180, f2:70, dur:.18, vol:.2, type:'square' }); },
    hurt()    { noise({ dur:.5, vol:.5, f:1800, f2:120 }); tone({ f:220, f2:40, dur:.55, vol:.32, type:'sawtooth' }); },
    level()   { [523, 659, 784, 1046].forEach((f,i) => tone({ f, dur:.22, vol:.12, type:'triangle', delay:i*.09 })); },
    power()   { tone({ f:300, f2:1400, dur:.35, vol:.12, type:'sawtooth' }); tone({ f:600, f2:2400, dur:.3, vol:.05, delay:.05 }); },
    shark()   { tone({ f:73, dur:.35, vol:.35, type:'sawtooth' }); tone({ f:78, dur:.5, vol:.35, type:'sawtooth', delay:.42 }); },
    zone()    { [392, 587, 784].forEach((f,i) => tone({ f, dur:1.2, vol:.05, delay:i*.18, at:.08 })); },
    lumi()    { [880, 1109, 1319, 1760].forEach((f,i) => tone({ f, dur:.3, vol:.06, type:'sine', delay:i*.06 })); },
    over()    { [392, 330, 262, 196].forEach((f,i) => tone({ f, dur:.45, vol:.12, type:'triangle', delay:i*.16 })); },
    click()   { tone({ f:900, f2:1300, dur:.05, vol:.06, type:'triangle' }); },
    boost()   { if (throttle('bo', 14)) noise({ dur:.25, vol:.06, f:500, f2:1800, type:'bandpass' }); },
  };

  return {
    ensure, ambient, sfx,
    setEnabled(v) {
      settings.sound = v; store.set('aleskat_settings', settings);
      if (master) master.gain.setTargetAtTime(v ? 0.8 : 0, ac.currentTime, 0.05);
    },
  };
})();

// ═══════════════════════════════════════════════════════════════════════════════
//  INIT & RESIZE
// ═══════════════════════════════════════════════════════════════════════════════
function init() {
  canvas = $('gameCanvas');
  ctx = canvas.getContext('2d', { alpha: false });
  resize();
  addEventListener('resize', resize, { passive: true });
  addEventListener('orientationchange', () => setTimeout(resize, 120), { passive: true });
  window.visualViewport?.addEventListener('resize', resize, { passive: true });

  setupInput();
  setupUI();
  initAmbientWorld();
  camY = 320;
  demo = makeWorm(W * 0.5, camY + H * 0.84, 26, WORM_PAL[0]);

  // Riprende l'audio al primo gesto
  const unlock = () => { Sound.ensure(); Sound.ambient(0.5, depthRatio()); };
  addEventListener('pointerdown', unlock, { once: true });
  addEventListener('keydown', unlock, { once: true });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden && state === 'playing') pauseGame(true);
  });
  addEventListener('blur', () => { if (state === 'playing') pauseGame(true); });

  requestAnimationFrame(frame);
}

function resize() {
  const vv = window.visualViewport;
  W = Math.max(1, Math.round(vv ? vv.width : innerWidth));
  H = Math.max(1, Math.round(vv ? vv.height : innerHeight));
  dpr = Math.min(window.devicePixelRatio || 1, dprCap);
  canvas.width = Math.round(W * dpr);
  canvas.height = Math.round(H * dpr);
  canvas.style.width = W + 'px';
  canvas.style.height = H + 'px';
  const wr = $('gameWrapper');
  wr.style.width = W + 'px';
  wr.style.height = H + 'px';
  sc = clamp(Math.min(W / CFG.BASE_W, H / 736), 0.72, 1.6);
  measureHud();
}
function measureHud() {
  const hud = $('hud');
  if (hud && !hud.classList.contains('hidden')) {
    const wr = $('gameWrapper').getBoundingClientRect();
    hudBottom = hud.getBoundingClientRect().bottom - wr.top;
  } else hudBottom = 120;
}

// ═══════════════════════════════════════════════════════════════════════════════
//  LOOP (timestep fisso + qualità adattiva)
// ═══════════════════════════════════════════════════════════════════════════════
let lastT = 0, acc = 0, perfAcc = 0, perfN = 0;
function frame(now) {
  requestAnimationFrame(frame);
  let dt = lastT ? now - lastT : CFG.STEP_MS;
  lastT = now;
  if (dt > 250) dt = 250;

  // Qualità adattiva: se il dispositivo arranca riduce la risoluzione
  perfAcc += dt; perfN++;
  if (perfN >= 90) {
    if (perfAcc / perfN > 24 && dprCap > 1) { dprCap = 1; resize(); }
    perfAcc = 0; perfN = 0;
  }

  if (state !== 'paused') {
    acc += dt * (slowmo > 0 ? 0.35 : 1);
    let n = 0;
    while (acc >= CFG.STEP_MS && n < 5) { update(); acc -= CFG.STEP_MS; n++; }
    if (n === 5) acc = 0;
  }
  render();
}

// ═══════════════════════════════════════════════════════════════════════════════
//  MONDO AMBIENTALE
// ═══════════════════════════════════════════════════════════════════════════════
function initAmbientWorld() {
  bubbles = []; for (let i = 0; i < CFG.BUBBLE_N; i++) bubbles.push(mkBubble(true));
  snow = [];
  for (let i = 0; i < CFG.SNOW_N; i++) snow.push({ x: Math.random(), y: Math.random() * 2000, p: rand(0.25, 0.9), r: rand(0.5, 1.7), vy: rand(0.08, 0.3), a: rand(0.15, 0.5) });
  plankton = []; for (let i = 0; i < CFG.PLANKTON_N; i++) plankton.push(mkPlankton());
}
function mkBubble(randomY) {
  return { x: Math.random() * W, y: randomY ? camY + Math.random() * H : camY + H + 10,
           r: rand(1.5, 6) * sc, spd: rand(0.3, 1.1) * sc, wob: Math.random() * TAU, a: rand(0.08, 0.26) };
}
function mkPlankton() {
  return { x: Math.random() * W, y: camY + Math.random() * H, r: rand(1.4, 3) * sc,
           vx: rand(-0.25, 0.25), vy: rand(-0.25, 0.25), hue: rand(160, 250), ph: Math.random() * TAU, dead: false };
}
function tickAmbient() {
  for (const b of bubbles) {
    b.y -= b.spd; b.wob += 0.03;
    b.x = wrapX(b.x + Math.sin(b.wob) * 0.4);
    if (b.y < camY - 30 || b.y > camY + H * 1.5) Object.assign(b, mkBubble(false));
  }
  for (const s of snow) s.y += s.vy;
  for (const p of plankton) {
    p.x = wrapX(p.x + p.vx); p.y += p.vy; p.ph += 0.04;
    if (p.dead || p.y < camY - H * 0.25 || p.y > camY + H * 1.25) {
      Object.assign(p, mkPlankton(), { y: camY + (Math.random() < 0.5 ? rand(-0.2, 0) : rand(1, 1.2)) * H });
    }
  }
  for (const p of particles) { p.x += p.vx; p.y += p.vy; p.vx *= 0.97; p.vy = p.vy * 0.97 + p.g; p.life -= p.decay; }
  particles = particles.filter(p => p.life > 0);
  if (particles.length > CFG.PARTICLE_MAX) particles.splice(0, particles.length - CFG.PARTICLE_MAX);
  for (const f of floats) { f.y -= 0.6; f.life -= 0.016; }
  floats = floats.filter(f => f.life > 0);
}

function addPart(x, y, col, r, decay, vx = rand(-.6, .6), vy = rand(-.6, .6)) {
  particles.push({ x, y, vx, vy, g: 0, life: 1, decay, r, col });
}
function burst(x, y, col, n, power = 1) {
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU + rand(-.2, .2), s = rand(1, 4.2) * sc * power;
    particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, g: 0.02, life: 1, decay: rand(0.025, 0.05), r: rand(2, 4.5) * sc, col });
  }
}
function addFloat(x, y, text, col, size = 16) { floats.push({ x, y, text, col, size, life: 1 }); }

// ═══════════════════════════════════════════════════════════════════════════════
//  LOMBRICHI (giocatore, demo, nemici) — corpo a segmenti equidistanti
// ═══════════════════════════════════════════════════════════════════════════════
function makeWorm(x, y, length, col) {
  const segs = [];
  const gap = CFG.SEG_R * CFG.SPACING * sc;
  for (let i = 0; i < length; i++) segs.push({ x, y: y + i * gap });
  return { x, y, angle: -Math.PI / 2, segs, length, col, speed: CFG.SPEED_BASE * sc,
           boosting: false, glow: Math.random() * TAU, invincible: 0, mouth: 0 };
}
function wormRadius(len) { return CFG.SEG_R * sc * (1 + Math.min(0.75, (len - CFG.INIT_LEN) / 110)); }
function updateBody(w) {
  const segs = w.segs;
  segs[0].x = w.x; segs[0].y = w.y;
  while (segs.length < w.length) { const t = segs[segs.length - 1]; segs.push({ x: t.x, y: t.y }); }
  while (segs.length > w.length) segs.pop();
  const gap = CFG.SEG_R * CFG.SPACING * sc * (1 + Math.min(0.75, (w.length - CFG.INIT_LEN) / 110));
  for (let i = 1; i < segs.length; i++) {
    const p = segs[i - 1], q = segs[i];
    const dx = wdx(q.x, p.x), dy = q.y - p.y, d = Math.hypot(dx, dy);
    if (d > gap) { q.x = wrapX(p.x + dx / d * gap); q.y = p.y + dy / d * gap; }
  }
}
function steer(w, target, rate) { w.angle += angleDiff(target, w.angle) * rate; }

// ─── START ────────────────────────────────────────────────────────────────────
function startGame() {
  Sound.ensure(); Sound.sfx.click();
  tick = 0; score = 0; lives = CFG.LIVES; level = 1; levelScore = 0; energy = CFG.ENERGY_MAX;
  camY = 0; depth = 0; runMaxDepth = 0; zoneIdx = 0;
  foods = []; enemies = []; particles = []; floats = []; pickups = [];
  lumi = null; lastLumiAt = 0;
  powers = { shield:0, magnet:0, frenzy:0 };
  combo = 0; comboTimer = 0; maxCombo = 0; kills = 0;
  killer = null; deathReason = ''; killerFocus = 0; encounter.timer = 0;
  sharkCooldown = 0; sharkSpawnedAtLevel = 0; nextPickupAt = 1200;
  levelBanner = 0; zoneBanner = 0; slowmo = 0; flashA = 0;
  initAmbientWorld();

  worm = makeWorm(W / 2, H * 0.35, CFG.INIT_LEN, WORM_PAL[Math.floor(Math.random() * WORM_PAL.length)]);
  worm.invincible = 120;

  state = 'playing';
  showEl('splash', false); showEl('gameOver', false); showEl('pause', false);
  showEl('hud', true); showEl('joystickZone', true);
  buildHearts(); renderPowerChips(true); measureHud();
  zoneBanner = 200;
  Sound.ambient(0.55, 0);
}

// ═══════════════════════════════════════════════════════════════════════════════
//  UPDATE
// ═══════════════════════════════════════════════════════════════════════════════
function update() {
  tick++;
  if (slowmo > 0) slowmo--;
  tickAmbient();

  if (state === 'splash' || state === 'gameover') { updateDemo(); return; }

  if (state === 'dying') {
    tickCreatures(); tickEnemyWorms();
    if (--dyingTimer <= 0) gameOver();
    return;
  }

  // ── playing ──
  updateInput();
  moveWorm();
  updateCamera();
  tickFood();
  tickCreatures();
  tickShark();
  tickEnemyWorms();
  tickLumi();
  tickPickups();
  checkCollisions();

  for (const k in powers) if (powers[k] > 0) powers[k]--;
  if (tick % 6 === 0) renderPowerChips(false);
  if (comboTimer > 0 && --comboTimer === 0) combo = 0;

  // Punti passivi + bonus profondità
  score += 0.05 * level; levelScore += 0.05 * level;
  if (depth > runMaxDepth + 10) { runMaxDepth = Math.floor(depth / 10) * 10; score += 2 * level; levelScore += 1; }

  // Zone
  let zi = 0; for (let i = 0; i < ZONES.length; i++) if (depth >= ZONES[i].from) zi = i;
  if (zi > zoneIdx) { zoneIdx = zi; zoneBanner = 200; Sound.sfx.zone(); }
  else if (zi < zoneIdx) zoneIdx = zi;

  energy = Math.max(0, energy - CFG.ENERGY_DRAIN * (1 + level * 0.04));
  if (energy <= 0) loseLife('Energia esaurita', null);

  if (levelScore >= CFG.LEVEL_SCORE) {
    levelScore = 0; level++; levelBanner = 180;
    Sound.sfx.level(); vibe([20, 40, 20]);
    if (level >= CFG.SHARK_LEVEL) spawnShark();
  }
  if (level >= CFG.SHARK_LEVEL && !enemies.some(e => e.kind === 'shark')) {
    if (sharkCooldown > 0) sharkCooldown--; else spawnShark();
  }

  const nowMs = tick * CFG.STEP_MS;
  const lumiReady = depth >= CFG.LUMI_MIN_DEPTH && !lumi;
  if (lumiReady && (lastLumiAt === 0 || nowMs - lastLumiAt >= CFG.LUMI_FORCE_MS || Math.random() < CFG.LUMI_CHANCE / 60)) spawnLumi();

  worm.invincible = Math.max(0, worm.invincible - 1);
  if (tick % 4 === 0) updateHUD();
  Sound.ambient(0.55, depthRatio());
}

function updateDemo() {
  if (!demo) return;
  camY += 0.35;
  if (camY > 6400) camY = 320;
  depth = camY / CFG.METER_PX;
  const t = tick * 0.006;
  const tx = W * 0.5 + Math.sin(t * 1.3) * W * 0.32;
  const ty = camY + H * (0.84 + Math.sin(t * 0.9) * 0.07);
  steer(demo, Math.atan2(ty - demo.y, wdx(tx, demo.x)), 0.035);
  demo.x = wrapX(demo.x + Math.cos(demo.angle) * 2.2 * sc);
  demo.y += Math.sin(demo.angle) * 2.2 * sc;
  demo.glow += 0.05;
  updateBody(demo);
}

// ─── CAMERA ───────────────────────────────────────────────────────────────────
function updateCamera() {
  const look = Math.sin(worm.angle) * H * 0.1;
  const target = Math.max(0, worm.y - H * 0.42 + look);
  camY += (target - camY) * CFG.CAM_LERP;
  depth = camY / CFG.METER_PX;
}

// ═══════════════════════════════════════════════════════════════════════════════
//  INPUT: touch (joystick), mouse (segue il puntatore), tastiera, gamepad
// ═══════════════════════════════════════════════════════════════════════════════
const input = { joyId: null, joyX: 0, joyY: 0, jdx: 0, jdy: 0, jmag: 0, boostTouch: null,
                mouse: false, mx: 0, my: 0, mouseDown: false, keys: {}, padStart: false };

function setupInput() {
  const zone = $('joystickZone'), wrapper = $('gameWrapper');
  const base = $('joystickBase'), knob = $('joystickKnob');
  const MR = 52;

  function rel(e) { const r = wrapper.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }
  function resetBase() {
    base.classList.remove('active', 'boost');
    knob.style.transform = '';
    base.style.left = ''; base.style.top = ''; base.style.bottom = ''; base.style.transform = '';
  }

  zone.addEventListener('pointerdown', e => {
    e.preventDefault();
    if (e.pointerType === 'mouse') {
      input.mouse = true; [input.mx, input.my] = rel(e);
      input.mouseDown = true;
      return;
    }
    if (input.joyId === null) {
      input.joyId = e.pointerId; input.mouse = false;
      zone.setPointerCapture?.(e.pointerId);
      [input.joyX, input.joyY] = rel(e);
      input.jdx = input.jdy = input.jmag = 0;
      base.classList.add('active');
      base.style.left = input.joyX + 'px'; base.style.top = input.joyY + 'px';
      base.style.bottom = 'auto'; base.style.transform = 'translate(-50%,-50%)';
    } else if (input.boostTouch === null) {
      input.boostTouch = e.pointerId;   // secondo dito = scatto
    }
  }, { passive: false });

  zone.addEventListener('pointermove', e => {
    if (e.pointerType === 'mouse') { input.mouse = true; [input.mx, input.my] = rel(e); return; }
    if (e.pointerId !== input.joyId) return;
    const [x, y] = rel(e);
    const dx = x - input.joyX, dy = y - input.joyY, d = Math.hypot(dx, dy);
    if (d > 4) { input.jdx = dx / d; input.jdy = dy / d; }
    input.jmag = Math.min(1, d / MR);
    const k = Math.min(d, MR) / (d || 1);
    knob.style.transform = `translate(${dx * k}px,${dy * k}px)`;
    base.classList.toggle('boost', input.jmag > 0.85);
  });

  const end = e => {
    if (e.pointerType === 'mouse') { input.mouseDown = false; return; }
    if (e.pointerId === input.joyId) { input.joyId = null; input.jmag = 0; resetBase(); }
    if (e.pointerId === input.boostTouch) input.boostTouch = null;
  };
  zone.addEventListener('pointerup', end);
  zone.addEventListener('pointercancel', end);
  zone.addEventListener('lostpointercapture', end);
  zone.addEventListener('contextmenu', e => e.preventDefault());

  addEventListener('keydown', e => {
    input.keys[e.code] = true;
    if (state === 'playing' && /^(Arrow|Space)/.test(e.code)) e.preventDefault();
    if (e.code === 'KeyP' || e.code === 'Escape') {
      if (state === 'playing') pauseGame(true); else if (state === 'paused') pauseGame(false);
      else if (!$('howto').classList.contains('hidden')) showEl('howto', false);
    }
    if (e.code === 'KeyM') toggleSound();
    if ((e.code === 'Enter' || e.code === 'Space') && (state === 'splash' || state === 'gameover') && $('howto').classList.contains('hidden') && document.activeElement?.tagName !== 'BUTTON') { e.preventDefault(); startGame(); }
  });
  addEventListener('keyup', e => { input.keys[e.code] = false; });
}

function updateInput() {
  const k = input.keys;
  let kx = 0, ky = 0;
  if (k.ArrowLeft || k.KeyA) kx -= 1;
  if (k.ArrowRight || k.KeyD) kx += 1;
  if (k.ArrowUp || k.KeyW) ky -= 1;
  if (k.ArrowDown || k.KeyS) ky += 1;
  let boost = !!(k.Space || k.ShiftLeft || k.ShiftRight);

  // Gamepad
  const pad = navigator.getGamepads ? [...navigator.getGamepads()].find(p => p) : null;
  if (pad) {
    const ax = pad.axes[0] || 0, ay = pad.axes[1] || 0;
    if (Math.hypot(ax, ay) > 0.25) { kx = ax; ky = ay; }
    if (pad.buttons[0]?.pressed || pad.buttons[7]?.pressed) boost = true;
    const st = !!pad.buttons[9]?.pressed;
    if (st && !input.padStart) pauseGame(true);
    input.padStart = st;
  }

  if (kx || ky) {
    steer(worm, Math.atan2(ky, kx), 0.15);
    input.mouse = false;
  } else if (input.joyId !== null && input.jmag > 0.12) {
    steer(worm, Math.atan2(input.jdy, input.jdx), 0.14);
    if (input.jmag > 0.85) boost = true;
  } else if (input.mouse) {
    const tx = input.mx, ty = input.my + camY;
    const dx = wdx(tx, worm.x), dy = ty - worm.y;
    if (Math.hypot(dx, dy) > 14 * sc) steer(worm, Math.atan2(dy, dx), 0.12);
    if (input.mouseDown) boost = true;
  }
  if (input.boostTouch !== null) boost = true;
  worm.boosting = boost && energy > 2;
}

// ─── MOVIMENTO GIOCATORE ──────────────────────────────────────────────────────
function moveWorm() {
  worm.glow += 0.05;
  const spd = worm.boosting ? Math.min(worm.speed * CFG.BOOST_MUL, CFG.SPEED_MAX * sc) : worm.speed;
  worm.x = wrapX(worm.x + Math.cos(worm.angle) * spd);
  worm.y += Math.sin(worm.angle) * spd;
  if (worm.y < 6 * sc) { worm.y = 6 * sc; worm.angle = Math.abs(worm.angle) || 0.3; }
  updateBody(worm);

  // Bocca: si apre vicino al cibo
  let near = 0;
  for (const f of foods) if (!f.dead && wdist(worm.x, worm.y, f.x, f.y) < 70 * sc) { near = 1; break; }
  worm.mouth += (near - worm.mouth) * 0.2;

  if (worm.boosting) {
    energy = Math.max(0, energy - CFG.BOOST_DRAIN);
    Sound.sfx.boost();
    if (tick % 2 === 0) {
      const tl = worm.segs[worm.segs.length - 1];
      addPart(tl.x, tl.y, `hsl(${worm.col.h},${worm.col.s}%,${worm.col.l + 10}%)`, rand(2, 3.5) * sc, 0.03);
    }
  }
}

// ═══════════════════════════════════════════════════════════════════════════════
//  CIBO
// ═══════════════════════════════════════════════════════════════════════════════
function tickFood() {
  if (tick % Math.max(28, CFG.FOOD_INT - level * 7) === 0 && foods.length < 26) {
    const t = FOODS[Math.floor(Math.random() * FOODS.length)];
    const above = Math.random() < 0.55;
    foods.push({
      x: Math.random() * W,
      y: above ? camY - rand(0.05, 0.4) * H : camY + rand(0.75, 1.15) * H,
      type: t, drift: rand(0.35, 0.9) * sc, wob: Math.random() * TAU, ph: Math.random() * TAU,
      rot: Math.random() * TAU, dead: false,
    });
  }
  const magnet = powers.magnet > 0;
  for (const f of foods) {
    f.y += f.drift;
    f.wob += 0.035; f.ph += 0.09; f.rot += 0.012;
    f.x = wrapX(f.x + Math.sin(f.wob) * 0.5);
    if (magnet) pull(f, 5);
    if (f.y > camY + H * 1.6 || f.y < camY - H * 1.2) f.dead = true;
  }
  if (magnet) for (const p of plankton) pull(p, 4);
  foods = foods.filter(f => !f.dead);
}
function pull(o, s) {
  const dx = wdx(worm.x, o.x), dy = worm.y - o.y, d = Math.hypot(dx, dy);
  if (d < 230 * sc && d > 1) { o.x = wrapX(o.x + dx / d * s * sc); o.y += dy / d * s * sc; }
}

// ═══════════════════════════════════════════════════════════════════════════════
//  CREATURE
// ═══════════════════════════════════════════════════════════════════════════════
function isEdible(e) {
  if (!worm) return false;
  if (e.kind === 'shark') return false;
  if (e.kind === 'creature' && e.type.name === 'pufferfish' && e.inflate > 0.5) return powers.frenzy > 0;
  if (powers.frenzy > 0) return true;
  const sz = e.kind === 'eworm' ? e.length : e.size;
  return worm.length >= sz + 3;
}

function spawnEdge(margin = 60) {
  for (let tries = 0; tries < 6; tries++) {
    const side = Math.floor(Math.random() * 4);
    let x, y, a;
    if (side === 0)      { x = Math.random() * W; y = camY - margin;          a = Math.PI / 2; }
    else if (side === 1) { x = W + margin;         y = camY + Math.random() * H; a = Math.PI; }
    else if (side === 2) { x = Math.random() * W; y = camY + H + margin;      a = -Math.PI / 2; }
    else                 { x = -margin;            y = camY + Math.random() * H; a = 0; }
    if (!worm || wdist(x, y, worm.x, worm.y) > 170 * sc) return { x: wrapX(x), y, a: a + rand(-.4, .4) };
  }
  return { x: Math.random() * W, y: camY + H + margin, a: -Math.PI / 2 };
}

function spawnCreature() {
  const eligible = CREATURE_TYPES.filter(t => depth >= t.minDepth);
  // Le creature più profonde diventano più frequenti man mano che si scende
  const weights = eligible.map((t, i) => 1 + i * 0.6);
  let r = Math.random() * weights.reduce((a, b) => a + b, 0), type = eligible[0];
  for (let i = 0; i < eligible.length; i++) { r -= weights[i]; if (r <= 0) { type = eligible[i]; break; } }
  const p = spawnEdge();
  const size = Math.round(type.size * rand(0.8, 1.25) * (1 + (level - 1) * 0.06));
  const scaleK = clamp(size / type.size, 0.8, 1.6);
  enemies.push({ kind: 'creature', type, x: p.x, y: p.y, angle: p.a, phase: Math.random() * TAU,
                 size, r: type.r * sc * Math.sqrt(scaleK), inflate: 0, trail: [], dead: false, wanderT: Math.random() * TAU });
}

function tickCreatures() {
  const maxC = Math.min(10, 3 + level);
  const count = enemies.filter(e => e.kind === 'creature').length;
  if (state === 'playing' && tick > 100 && tick % Math.max(70, 200 - level * 15) === 0 && count < maxC) spawnCreature();

  for (const e of enemies) {
    if (e.kind !== 'creature') continue;
    e.phase += 0.05; e.wanderT += 0.01;
    let spdMul = 1 + level * 0.07;
    if (worm && state === 'playing') {
      const dx = wdx(worm.x, e.x), dy = worm.y - e.y, d = Math.hypot(dx, dy);
      const edible = isEdible(e);
      if (e.type.name === 'pufferfish') e.inflate = clamp(e.inflate + (d < 120 * sc ? 0.06 : -0.015), 0, 1);
      if (!edible && e.type.agg && d < 250 * sc) steer(e, Math.atan2(dy, dx), 0.08);
      else if (edible && d < 190 * sc) { steer(e, Math.atan2(-dy, -dx), 0.07); spdMul *= 1.25; }
      else steer(e, e.angle + Math.sin(e.wanderT * 3 + e.phase) * 0.5, 0.04);
    } else steer(e, e.angle + Math.sin(e.wanderT * 3) * 0.5, 0.04);
    if (e.type.name === 'pufferfish') spdMul *= 1 - e.inflate * 0.6;

    const s = e.type.spd * sc * spdMul;
    e.x = wrapX(e.x + Math.cos(e.angle) * s);
    e.y += Math.sin(e.angle) * s;
    if (e.y < 10) { e.y = 10; e.angle = Math.abs(e.angle); }
    if (e.type.name === 'moray') { e.trail.unshift({ x: e.x, y: e.y }); if (e.trail.length > 44) e.trail.pop(); }
    if (Math.abs(e.y - (camY + H / 2)) > H * 2.2) e.dead = true;
  }
  enemies = enemies.filter(e => !e.dead);
}

// ─── SQUALO ───────────────────────────────────────────────────────────────────
function spawnShark() {
  if (enemies.some(e => e.kind === 'shark') || !worm) return;
  if (sharkSpawnedAtLevel === level && sharkCooldown > 0) return;
  const fromLeft = Math.random() < 0.5;
  const x = wrapX(worm.x + (fromLeft ? -1 : 1) * (W * 0.5 + 90));
  const y = worm.y + rand(-0.2, 0.2) * H;
  enemies.push({ kind: 'shark', x, y, angle: fromLeft ? 0 : Math.PI, phase: 0, r: 26 * sc, life: 0, leaving: false, dead: false });
  sharkSpawnedAtLevel = level;
  sharkCooldown = CFG.SHARK_COOLDOWN;
  encounter = { text: '⚠ SQUALO IN ARRIVO', timer: 160, color: '#ff5a7a' };
  Sound.sfx.shark(); vibe([60, 80, 60]);
}
function tickShark() {
  const s = enemies.find(e => e.kind === 'shark');
  if (!s) return;
  s.phase += 0.08; s.life++;
  if (s.life > CFG.SHARK_LIFE && !s.leaving) {
    s.leaving = true;
    encounter = { text: 'LO SQUALO SI ALLONTANA', timer: 110, color: '#8ea6ff' };
  }
  const dx = wdx(worm.x, s.x), dy = worm.y - s.y, d = Math.hypot(dx, dy);
  if (s.leaving) {
    steer(s, Math.atan2(-dy, -dx), 0.04);
    if (d > H * 1.4) s.dead = true;
  } else if (d < 650 * sc) steer(s, Math.atan2(dy, dx), powers.shield > 0 ? -0.02 : 0.045);
  else steer(s, s.angle + Math.sin(s.phase * 0.3) * 0.4, 0.02);
  const sp = 2.7 * sc * (1 + level * 0.05) * (s.leaving ? 1.3 : 1);
  s.x = wrapX(s.x + Math.cos(s.angle) * sp);
  s.y += Math.sin(s.angle) * sp;
  if (s.y < 30) { s.y = 30; s.angle = Math.abs(s.angle); }
  enemies = enemies.filter(e => !e.dead);
}

// ─── LOMBRICHI NEMICI ─────────────────────────────────────────────────────────
function spawnEnemyWorm() {
  const col = WORM_ENEMY_COLS[Math.floor(Math.random() * WORM_ENEMY_COLS.length)];
  const p = spawnEdge(80);
  const len = 10 + Math.floor(Math.random() * 8) + level * 2;
  const w = makeWorm(p.x, p.y, len, col);
  Object.assign(w, { kind: 'eworm', angle: p.a, speed: rand(1.4, 2.1) * sc, phase: Math.random() * TAU, dead: false });
  w.segs.forEach(sg => { sg.x = p.x; sg.y = p.y; });
  enemies.push(w);
}
function tickEnemyWorms() {
  if (level < 2) return;
  const maxWE = 1 + Math.floor(level / 2);
  if (state === 'playing' && tick % Math.max(360, 600 - level * 40) === 0 && enemies.filter(e => e.kind === 'eworm').length < maxWE) spawnEnemyWorm();

  for (const e of enemies) {
    if (e.kind !== 'eworm') continue;
    e.glow += 0.04; e.phase += 0.02;
    if (worm && state === 'playing') {
      const dx = wdx(worm.x, e.x), dy = worm.y - e.y, d = Math.hypot(dx, dy);
      if (isEdible(e) && d < 240 * sc) steer(e, Math.atan2(-dy, -dx), 0.07);
      else if (!isEdible(e) && d < 300 * sc) steer(e, Math.atan2(dy, dx), 0.07);
      else steer(e, e.angle + Math.sin(e.phase * 2) * 0.6, 0.04);
    }
    const sp = e.speed * (1 + level * 0.07);
    e.x = wrapX(e.x + Math.cos(e.angle) * sp);
    e.y += Math.sin(e.angle) * sp;
    if (e.y < 10) { e.y = 10; e.angle = Math.abs(e.angle); }
    updateBody(e);
    for (const f of foods) {
      if (!f.dead && wdist(e.x, e.y, f.x, f.y) < wormRadius(e.length) + f.type.r * sc) { f.dead = true; e.length = Math.min(e.length + 1, 60); }
    }
    if (Math.abs(e.y - (camY + H / 2)) > H * 2.4) e.dead = true;
  }
  enemies = enemies.filter(e => !e.dead);
}

// ─── LUMI (pesce guida amico) ─────────────────────────────────────────────────
function spawnLumi() {
  const fromLeft = Math.random() < 0.5;
  lumi = { x: fromLeft ? -50 : W + 50, y: camY + H * rand(0.28, 0.55), angle: fromLeft ? 0 : Math.PI,
           phase: 0, timer: 0, gifted: false, fromLeft, off: rand(-0.08, 0.08) * H };
  lastLumiAt = tick * CFG.STEP_MS;
  encounter = { text: 'LUMI TI VIENE INCONTRO', timer: 110, color: '#ffd166' };
}
function tickLumi() {
  if (!lumi) return;
  lumi.phase += 0.09; lumi.timer++;
  let tx = lumi.fromLeft ? lumi.x + 200 : lumi.x - 200, ty = lumi.y;
  if (!lumi.gifted && lumi.timer < 240) {
    tx = worm.x + (lumi.fromLeft ? 100 : -100) * sc;
    ty = worm.y + lumi.off + Math.sin(lumi.phase) * 16 * sc;
  }
  const dx = wdx(tx, lumi.x), dy = ty - lumi.y, d = Math.hypot(dx, dy) || 1;
  steer(lumi, Math.atan2(dy, dx), 0.12);
  const sp = Math.min(d, 2.1 * sc * (lumi.timer > 240 || lumi.gifted ? 1.4 : 1));
  lumi.x = wrapX(lumi.x + Math.cos(lumi.angle) * sp);
  lumi.y += Math.sin(lumi.angle) * sp;
  if (tick % 3 === 0) addPart(lumi.x - Math.cos(lumi.angle) * 18 * sc, lumi.y - Math.sin(lumi.angle) * 18 * sc, '#ffd166', rand(1.5, 2.5) * sc, 0.03);

  if (!lumi.gifted && wdist(worm.x, worm.y, lumi.x, lumi.y) < 90 * sc) {
    lumi.gifted = true;
    energy = Math.min(CFG.ENERGY_MAX, energy + 30);
    const pts = Math.round(20 * Math.max(1, level * 0.5));
    score += pts;
    burst(lumi.x, lumi.y, '#ffd166', 18);
    addFloat(lumi.x, lumi.y - 24 * sc, '+30 ENERGIA', '#ffd166', 18);
    Sound.sfx.lumi(); vibe(15);
  }
  if (lumi.timer >= 420) lumi = null;
}

// ─── POWER-UP ─────────────────────────────────────────────────────────────────
function tickPickups() {
  if (tick >= nextPickupAt && pickups.length === 0) {
    const kinds = Object.keys(POWERUPS);
    const kind = kinds[Math.floor(Math.random() * kinds.length)];
    pickups.push({ kind, x: rand(0.15, 0.85) * W, y: camY + rand(0.25, 0.8) * H, ph: 0, life: 720 });
    nextPickupAt = tick + Math.round(rand(900, 1500));
  }
  for (const p of pickups) {
    p.ph += 0.05; p.life--;
    p.y += Math.sin(p.ph) * 0.3;
    if (wdist(worm.x, worm.y, p.x, p.y) < wormRadius(worm.length) + 18 * sc) {
      p.life = 0;
      powers[p.kind] = POWERUPS[p.kind].dur;
      burst(p.x, p.y, POWERUPS[p.kind].col, 24, 1.3);
      addFloat(p.x, p.y - 20 * sc, POWERUPS[p.kind].label, POWERUPS[p.kind].col, 20);
      Sound.sfx.power(); vibe(25);
      renderPowerChips(true);
    }
    if (p.y < camY - H * 0.6 || p.y > camY + H * 1.6) p.life = 0;
  }
  pickups = pickups.filter(p => p.life > 0);
}

// ═══════════════════════════════════════════════════════════════════════════════
//  COLLISIONI
// ═══════════════════════════════════════════════════════════════════════════════
function registerEat() {
  combo = comboTimer > 0 ? combo + 1 : 1;
  comboTimer = CFG.COMBO_WINDOW;
  if (combo > maxCombo) maxCombo = combo;
}
function comboMul() { return Math.min(4, 1 + Math.floor((combo - 1) / 3) * 0.5) * (powers.frenzy > 0 ? 2 : 1); }

function checkCollisions() {
  const hr = wormRadius(worm.length);

  for (const f of foods) {
    if (f.dead) continue;
    if (wdist(worm.x, worm.y, f.x, f.y) < hr + f.type.r * sc) {
      f.dead = true;
      registerEat();
      const pts = Math.round(f.type.pts * level * comboMul());
      energy = Math.min(CFG.ENERGY_MAX, energy + f.type.en);
      score += pts; levelScore += f.type.pts;
      worm.length += 2;
      worm.speed = Math.min(CFG.SPEED_MAX * sc * 0.8, worm.speed + 0.025 * sc);
      burst(f.x, f.y, f.type.col, 12);
      addFloat(f.x, f.y - 10 * sc, '+' + pts, f.type.col, 14 + Math.min(8, combo));
      Sound.sfx.eat(combo);
    }
  }
  for (const p of plankton) {
    if (p.dead) continue;
    if (wdist(worm.x, worm.y, p.x, p.y) < hr + p.r) {
      p.dead = true;
      energy = Math.min(CFG.ENERGY_MAX, energy + 6);
      score += 2 * level;
      Sound.sfx.plankton();
    }
  }

  const inv = worm.invincible > 0 || powers.shield > 0;

  for (const e of enemies) {
    if (e.dead) continue;
    if (e.kind === 'creature') {
      const rr = e.type.name === 'pufferfish' ? e.r * (1 + 0.55 * e.inflate) : e.r;
      if (wdist(worm.x, worm.y, e.x, e.y) < hr + rr * 0.9) {
        if (isEdible(e)) eatEnemy(e, e.type.pts, 3, e.type.col, e.type.label);
        else if (!inv) { killer = { label: e.type.label, x: e.x, y: e.y, color: '#ff3b5c', r: rr * 2 }; loseLife('Divorato: ' + e.type.label); }
      }
    } else if (e.kind === 'eworm') {
      if (wdist(worm.x, worm.y, e.x, e.y) < hr + wormRadius(e.length) * 0.9) {
        if (isEdible(e)) eatEnemy(e, e.length * 3, Math.floor(e.length / 3), `hsl(${e.col.h},${e.col.s}%,${e.col.l}%)`, 'Lombrico');
        else if (!inv) { killer = { label: 'Lombrico gigante', x: e.x, y: e.y, color: '#ff3b5c', r: wormRadius(e.length) * 2 }; loseLife('Divorato da un lombrico più grosso'); }
      }
    } else if (e.kind === 'shark' && !inv) {
      const hx = e.x + Math.cos(e.angle) * e.r * 1.4, hy = e.y + Math.sin(e.angle) * e.r * 1.4;
      if (wdist(worm.x, worm.y, hx, hy) < hr + e.r * 0.9 || wdist(worm.x, worm.y, e.x, e.y) < hr + e.r * 0.8) {
        killer = { label: 'Squalo', x: e.x, y: e.y, color: '#ff3b5c', r: e.r * 2.6 };
        shakeT = 1;
        loseLife('Lo squalo ti ha preso!');
      }
    }
    if (state !== 'playing') return;
  }
}

function eatEnemy(e, basePts, grow, col, label) {
  e.dead = true;
  registerEat();
  kills++;
  const pts = Math.round(basePts * level * comboMul());
  score += pts; levelScore += basePts;
  worm.length += grow;
  energy = Math.min(CFG.ENERGY_MAX, energy + 20);
  burst(e.x, e.y, col, 22, 1.2);
  addFloat(e.x, e.y - 16 * sc, `+${pts}  ${label.toUpperCase()}`, '#ffffff', 16);
  shakeT = Math.max(shakeT, 0.35);
  Sound.sfx.bite(); vibe(20);
}

// ─── VITE / GAME OVER ─────────────────────────────────────────────────────────
function loseLife(reason) {
  if (state !== 'playing') return;
  deathReason = reason;
  killerFocus = 120; flashA = 0.55; flashCol = '#ff2d78';
  shakeT = Math.max(shakeT, 0.9); slowmo = 40;
  lives--;
  buildHearts(true);
  Sound.sfx.hurt(); vibe([90, 50, 140]);
  const col = `hsl(${worm.col.h},${worm.col.s}%,${worm.col.l}%)`;
  for (let i = 0; i < worm.segs.length; i += 2) burst(worm.segs[i].x, worm.segs[i].y, col, 3, 0.8);
  combo = 0; comboTimer = 0;

  if (lives <= 0) {
    state = 'dying'; dyingTimer = 75;
    worm.dead = true;
    showEl('joystickZone', false);
    return;
  }
  // Respawn al centro, allontanando i pericoli vicini
  const ny = camY + H * 0.45;
  const newLen = Math.max(CFG.INIT_LEN, Math.floor(worm.length * 0.7));
  const col2 = worm.col;
  worm = makeWorm(W / 2, ny, newLen, col2);
  worm.invincible = 180;
  for (const e of enemies) if (!isEdible(e) && wdist(e.x, e.y, worm.x, worm.y) < 240 * sc) {
    if (e.kind === 'shark') { e.leaving = true; e.life = CFG.SHARK_LIFE + 1; } else e.dead = true;
  }
  energy = Math.max(energy, 55);
  encounter = { text: reason.toUpperCase(), timer: 100, color: '#ff6b8f' };
}

function gameOver() {
  state = 'gameover';
  Sound.sfx.over();
  Sound.ambient(0.35, depthRatio());
  showEl('hud', false); showEl('joystickZone', false);
  const fs = Math.floor(score), isRecord = fs > highScore;
  highScore = Math.max(highScore, fs);
  store.set('aleskat_hs', highScore);
  stats.bestDepth = Math.max(stats.bestDepth, Math.floor(runMaxDepth));
  stats.games++; stats.kills += kills;
  store.set('aleskat_stats', stats);

  $('goScore').textContent = fs.toLocaleString('it-IT');
  $('goLevel').textContent = level;
  $('goLength').textContent = worm ? worm.length : 0;
  $('goDepth').textContent = Math.floor(runMaxDepth) + 'm';
  $('goKills').textContent = kills;
  $('goCombo').textContent = maxCombo > 1 ? '×' + maxCombo : '—';
  $('goHS').textContent = highScore.toLocaleString('it-IT');
  $('goReason').textContent = deathReason || 'Sei stato divorato';
  showEl('goBadge', isRecord && fs > 0);
  showEl('gameOver', true);
  setTimeout(() => $('btnRestart').focus({ preventScroll: true }), 50);
  if (isRecord) vibe([30, 60, 30, 60, 80]);
  demo = makeWorm(W * 0.5, camY + H * 0.6, 26, worm ? worm.col : WORM_PAL[0]);
  worm = null;
  enemies = enemies.filter(e => e.kind !== 'shark');
}

function pauseGame(p) {
  if (p && state === 'playing') {
    state = 'paused'; showEl('pause', true);
    Sound.ambient(0.2, depthRatio());
    input.keys = {};
  } else if (!p && state === 'paused') {
    state = 'playing'; showEl('pause', false);
    lastT = 0; acc = 0;
  }
}

// ═══════════════════════════════════════════════════════════════════════════════
//  RENDER
// ═══════════════════════════════════════════════════════════════════════════════
function render() {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
  ctx.save();
  if (shakeT > 0 && !reducedMotion) {
    ctx.translate((Math.random() - .5) * shakeT * 10 * sc, (Math.random() - .5) * shakeT * 7 * sc);
  }
  shakeT = Math.max(0, shakeT - 0.05);
  const dr = depthRatio();

  drawBackground(dr);
  drawWalls(0.3, 0.11, 7.1, 0.55);
  drawSnow(dr);
  drawWalls(0.62, 0.075, 2.3, 0.85);
  drawBubbles();
  drawFood();
  drawPickups();
  drawCreatures();
  drawEnemyWorms();
  if (lumi) drawLumi();
  if (state === 'splash' || state === 'gameover') { if (demo) drawWorm(demo, false); }
  else if (worm && !worm.dead) drawWorm(worm, true);
  drawRings();

  drawDarkness(dr);
  drawLights(dr);
  drawShield();
  drawFloats();
  drawThreats();
  drawKillerFocus();
  ctx.restore();

  if (state === 'playing' || state === 'paused' || state === 'dying') drawBanners();
  if (flashA > 0) {
    ctx.globalAlpha = flashA; ctx.fillStyle = flashCol; ctx.fillRect(0, 0, W, H);
    ctx.globalAlpha = 1; flashA = Math.max(0, flashA - 0.035);
  }
  drawVignette();
}

// ─── SFONDO ───────────────────────────────────────────────────────────────────
function drawBackground(dr) {
  const top = waterColor(camY / CFG.METER_PX), bot = waterColor((camY + H) / CFG.METER_PX);
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, rgbStr(top, 1.05));
  g.addColorStop(1, rgbStr(bot, 0.72));
  ctx.fillStyle = g; ctx.fillRect(-20, -20, W + 40, H + 40);

  // Raggi di luce dalla superficie
  const rayA = clamp(1 - depth / 380, 0, 1);
  if (rayA > 0) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 7; i++) {
      const base = (i / 7) * W * 1.3 - W * 0.15 + Math.sin(tick * 0.004 + i * 1.7) * 40 * sc;
      const w = (30 + (i % 3) * 22) * sc;
      const len = H * (0.75 + (i % 2) * 0.25);
      const yTop = -camY * 0.5;
      const rg = ctx.createLinearGradient(0, yTop, 0, yTop + len);
      const a = rayA * (0.07 + 0.04 * Math.sin(tick * 0.01 + i));
      rg.addColorStop(0, `rgba(170,240,255,${a})`);
      rg.addColorStop(1, 'rgba(170,240,255,0)');
      ctx.fillStyle = rg;
      ctx.beginPath();
      ctx.moveTo(base, yTop); ctx.lineTo(base + w, yTop);
      ctx.lineTo(base + w * 2.6 + 60 * sc, yTop + len); ctx.lineTo(base + 60 * sc, yTop + len);
      ctx.fill();
    }
    ctx.restore();
  }

  // Superficie
  if (camY < H * 0.35) {
    const a = 1 - camY / (H * 0.35);
    const sY = sy(0);
    ctx.save();
    ctx.globalAlpha = a;
    const sg = ctx.createLinearGradient(0, sY, 0, sY + 46 * sc);
    sg.addColorStop(0, 'rgba(190,245,255,.45)'); sg.addColorStop(1, 'rgba(190,245,255,0)');
    ctx.fillStyle = sg; ctx.fillRect(0, sY, W, 46 * sc);
    ctx.strokeStyle = 'rgba(220,250,255,.55)'; ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (let x = 0; x <= W; x += 8) {
      const y = sY + 3 * sc + Math.sin(x * 0.035 + tick * 0.05) * 3 * sc + Math.sin(x * 0.09 - tick * 0.03) * 1.5 * sc;
      x === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.restore();
  }
}

function wallProfile(y, seed) {
  return 0.55 + 0.22 * Math.sin(y * 0.0042 + seed) + 0.14 * Math.sin(y * 0.0117 + seed * 2.1) + 0.07 * Math.sin(y * 0.031 + seed * 3.3);
}
function drawWalls(par, wf, seed, dark) {
  const c = waterColor((camY + H * 0.5) / CFG.METER_PX);
  const step = 22;
  const off = camY * par;
  ctx.fillStyle = rgbStr(c, 1 - dark * 0.72);
  for (const side of [0, 1]) {
    ctx.beginPath();
    ctx.moveTo(side ? W : 0, -30);
    for (let y = -30; y <= H + 30; y += step) {
      const wy = y + off;
      const fade = clamp((camY + y) / (H * 0.6), 0, 1);
      const w = W * wf * wallProfile(wy, seed + side * 4.7) * fade;
      ctx.lineTo(side ? W - w : w, y);
    }
    ctx.lineTo(side ? W : 0, H + 30);
    ctx.closePath();
    ctx.fill();
  }
}

function drawSnow(dr) {
  ctx.fillStyle = `rgba(200,235,255,1)`;
  const span = H + 40;
  for (const s of snow) {
    const y = (((s.y - camY * s.p) % span) + span) % span - 20;
    const x = (s.x * W + Math.sin(s.y * 0.01) * 10) % W;
    ctx.globalAlpha = s.a * (0.6 + dr * 0.4);
    ctx.fillRect(x, y, s.r * sc, s.r * sc);
  }
  ctx.globalAlpha = 1;
}

function drawBubbles() {
  ctx.lineWidth = 1;
  for (const b of bubbles) {
    const y = sy(b.y);
    if (y < -20 || y > H + 20) continue;
    ctx.strokeStyle = `rgba(190,240,255,${b.a})`;
    ctx.beginPath(); ctx.arc(b.x, y, b.r, 0, TAU); ctx.stroke();
    ctx.fillStyle = `rgba(255,255,255,${b.a * 1.5})`;
    ctx.beginPath(); ctx.arc(b.x - b.r * 0.35, y - b.r * 0.35, b.r * 0.28, 0, TAU); ctx.fill();
  }
}

// ─── CIBO ─────────────────────────────────────────────────────────────────────
function drawFood() {
  for (const f of foods) {
    const y = sy(f.y);
    if (y < -40 || y > H + 40) continue;
    const r = f.type.r * sc, pl = (Math.sin(f.ph) + 1) * 0.5;
    forWrap(f.x, r * 3, x => drawFoodShape(f, x, y, r, pl));
  }
}
function drawFoodShape(f, x, y, r, pl) {
  const c = f.type.col;
  ctx.save(); ctx.translate(x, y);
  switch (f.type.label) {
    case 'jellyfish': {
      const pulse = 1 + Math.sin(f.ph * 0.7) * 0.08;
      ctx.scale(pulse, 2 - pulse);
      const g = ctx.createRadialGradient(0, -r * 0.3, 0, 0, 0, r * 1.1);
      g.addColorStop(0, rgba('#ffffff', .75)); g.addColorStop(0.4, rgba(c, .55)); g.addColorStop(1, rgba(c, .12));
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(0, 0, r, Math.PI, 0);
      ctx.quadraticCurveTo(r * 0.5, r * 0.35, 0, r * 0.2); ctx.quadraticCurveTo(-r * 0.5, r * 0.35, -r, 0); ctx.fill();
      ctx.strokeStyle = rgba(c, .5); ctx.lineWidth = 1.3;
      for (let i = 0; i < 5; i++) {
        const tx = (i - 2) * r * 0.38;
        ctx.beginPath(); ctx.moveTo(tx, r * 0.2);
        ctx.bezierCurveTo(tx + Math.sin(tick * 0.06 + i) * r * 0.4, r * 1.2, tx - Math.sin(tick * 0.05 + i) * r * 0.5, r * 2, tx, r * 2.6);
        ctx.stroke();
      }
      break;
    }
    case 'starfish': {
      ctx.rotate(f.rot);
      ctx.fillStyle = c;
      ctx.beginPath();
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * TAU - Math.PI / 2, rr = i % 2 ? r * 0.42 : r;
        ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
      }
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,.55)';
      for (let i = 0; i < 5; i++) { const a = (i / 5) * TAU - Math.PI / 2; ctx.beginPath(); ctx.arc(Math.cos(a) * r * .5, Math.sin(a) * r * .5, r * .09, 0, TAU); ctx.fill(); }
      break;
    }
    case 'fish_egg': {
      [[0, 0], [r * .9, r * .35], [-r * .2, r * 1]].forEach(([ex, ey], i) => {
        const g = ctx.createRadialGradient(ex - r * .3, ey - r * .3, 0, ex, ey, r);
        g.addColorStop(0, '#fff8d8'); g.addColorStop(.6, rgba(c, .9)); g.addColorStop(1, rgba(c, .35));
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(ex, ey, r * (1 - i * .12), 0, TAU); ctx.fill();
        ctx.fillStyle = 'rgba(60,20,0,.6)'; ctx.beginPath(); ctx.arc(ex + r * .2, ey + r * .1, r * .22, 0, TAU); ctx.fill();
      });
      break;
    }
    case 'algae': {
      ctx.rotate(Math.sin(f.wob) * 0.4);
      ctx.fillStyle = c;
      for (let i = -1; i <= 1; i++) {
        ctx.save(); ctx.rotate(i * 0.7);
        ctx.beginPath(); ctx.moveTo(0, r * .6);
        ctx.quadraticCurveTo(r * .7, -r * .2, 0, -r * 1.3);
        ctx.quadraticCurveTo(-r * .7, -r * .2, 0, r * .6); ctx.fill();
        ctx.restore();
      }
      ctx.strokeStyle = 'rgba(220,255,200,.6)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(0, r * .6); ctx.lineTo(0, -r); ctx.stroke();
      break;
    }
    default: { // krill / shrimp
      const dir = Math.sin(f.wob) > 0 ? 1 : -1;
      ctx.scale(dir, 1);
      ctx.fillStyle = c;
      for (let i = 0; i < 5; i++) {
        const a = -0.9 + i * 0.42, rr = r * (1 - i * 0.14);
        ctx.beginPath(); ctx.arc(Math.cos(a) * r * 0.9 - r * .2, Math.sin(a) * r * 0.9, rr * 0.55, 0, TAU); ctx.fill();
      }
      ctx.strokeStyle = rgba(c, .8); ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(r * .5, -r * .6); ctx.quadraticCurveTo(r * 1.6, -r * 1.4, r * 2, -r * .4); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(r * .5, -r * .5); ctx.quadraticCurveTo(r * 1.4, -r * 1.7, r * 1.4, -r * 1.9); ctx.stroke();
      ctx.fillStyle = '#111'; ctx.beginPath(); ctx.arc(r * .55, -r * .55, r * .14, 0, TAU); ctx.fill();
    }
  }
  ctx.restore();
}

function drawPickups() {
  for (const p of pickups) {
    const y = sy(p.y);
    if (y < -40 || y > H + 40) continue;
    const def = POWERUPS[p.kind], r = 15 * sc;
    const blink = p.life < 150 && Math.floor(p.life / 8) % 2 === 0;
    if (blink) continue;
    ctx.save(); ctx.translate(p.x, y);
    const g = ctx.createRadialGradient(-r * .3, -r * .3, 0, 0, 0, r);
    g.addColorStop(0, 'rgba(255,255,255,.9)'); g.addColorStop(.5, rgba(def.col, .55)); g.addColorStop(1, rgba(def.col, .15));
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.fill();
    ctx.strokeStyle = def.col; ctx.lineWidth = 2;
    ctx.setLineDash([5 * sc, 4 * sc]); ctx.lineDashOffset = -tick * 0.4;
    ctx.beginPath(); ctx.arc(0, 0, r * 1.35, 0, TAU); ctx.stroke(); ctx.setLineDash([]);
    ctx.strokeStyle = '#0a1a2a'; ctx.fillStyle = '#0a1a2a'; ctx.lineWidth = 2.4 * sc; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    const k = r * 0.5;
    if (p.kind === 'shield') {
      ctx.beginPath(); ctx.moveTo(0, -k); ctx.lineTo(k * .85, -k * .55); ctx.lineTo(k * .7, k * .35); ctx.lineTo(0, k); ctx.lineTo(-k * .7, k * .35); ctx.lineTo(-k * .85, -k * .55); ctx.closePath(); ctx.stroke();
    } else if (p.kind === 'magnet') {
      ctx.beginPath(); ctx.arc(0, -k * .05, k * .65, Math.PI, 0, true); ctx.moveTo(-k * .65, -k * .05); ctx.lineTo(-k * .65, -k * .75); ctx.moveTo(k * .65, -k * .05); ctx.lineTo(k * .65, -k * .75); ctx.stroke();
    } else {
      ctx.beginPath(); ctx.moveTo(k * .25, -k); ctx.lineTo(-k * .45, k * .1); ctx.lineTo(0, k * .1); ctx.lineTo(-k * .25, k); ctx.lineTo(k * .45, -k * .1); ctx.lineTo(0, -k * .1); ctx.closePath(); ctx.fill();
    }
    ctx.restore();
  }
}

// ─── CREATURE ─────────────────────────────────────────────────────────────────
function localToWorld(e, lx, ly) {
  const flip = Math.cos(e.angle) < 0 ? -1 : 1;
  ly *= flip;
  const c = Math.cos(e.angle), s = Math.sin(e.angle);
  return [e.x + lx * c - ly * s, e.y + lx * s + ly * c];
}

function drawCreatures() {
  for (const e of enemies) {
    if (e.kind !== 'creature' && e.kind !== 'shark') continue;
    const y = sy(e.y);
    if (y < -150 || y > H + 150) continue;
    if (e.kind === 'creature' && e.type.name === 'moray') { drawMoray(e); continue; }
    const r = e.r;
    forWrap(e.x, r * 3.5, x => {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(e.angle);
      if (e.kind === 'shark' || e.type.name !== 'mantaray') { if (Math.cos(e.angle) < 0) ctx.scale(1, -1); }
      if (e.kind === 'shark') drawShark(r, e.phase);
      else if (e.type.name === 'barracuda') drawBarracuda(r, e.phase, e.type);
      else if (e.type.name === 'pufferfish') drawPuffer(r, e.phase, e.inflate, e.type);
      else if (e.type.name === 'anglerfish') drawAngler(r, e.phase, e.type);
      else if (e.type.name === 'mantaray') drawManta(r, e.phase, e.type);
      ctx.restore();
    });
  }
}

function eye(x, y, r, iris = '#111') {
  ctx.fillStyle = '#f4fbff'; ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
  ctx.fillStyle = iris; ctx.beginPath(); ctx.arc(x + r * .25, y, r * .55, 0, TAU); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,.9)'; ctx.beginPath(); ctx.arc(x + r * .05, y - r * .3, r * .22, 0, TAU); ctx.fill();
}

function drawBarracuda(r, ph, t) {
  const wag = Math.sin(ph * 2.2) * r * 0.35;
  const g = ctx.createLinearGradient(0, -r * .5, 0, r * .45);
  g.addColorStop(0, '#3f5873'); g.addColorStop(.45, t.col); g.addColorStop(1, '#eef6ff');
  // coda
  ctx.fillStyle = '#5d7690';
  ctx.beginPath(); ctx.moveTo(-r * 1.55, 0); ctx.lineTo(-r * 2.35, -r * .6 + wag); ctx.lineTo(-r * 2.05, wag * .5); ctx.lineTo(-r * 2.35, r * .6 + wag); ctx.closePath(); ctx.fill();
  // pinne
  ctx.fillStyle = t.acc;
  ctx.beginPath(); ctx.moveTo(-r * .3, -r * .36); ctx.lineTo(-r * .75, -r * .8); ctx.lineTo(-r * .85, -r * .3); ctx.fill();
  ctx.beginPath(); ctx.moveTo(r * .4, r * .25); ctx.lineTo(r * .05, r * .6); ctx.lineTo(-r * .05, r * .25); ctx.fill();
  // corpo
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.moveTo(r * 2, r * .05);
  ctx.bezierCurveTo(r * 1.2, -r * .55, -r * .8, -r * .5, -r * 1.6, 0);
  ctx.bezierCurveTo(-r * .8, r * .45, r * 1.2, r * .45, r * 2, r * .05); ctx.fill();
  // strisce
  ctx.strokeStyle = 'rgba(30,45,70,.35)'; ctx.lineWidth = r * .1;
  for (let i = 0; i < 5; i++) { const x = r * (0.9 - i * .45); ctx.beginPath(); ctx.moveTo(x, -r * .4); ctx.lineTo(x - r * .2, r * .05); ctx.stroke(); }
  // bocca + denti
  ctx.strokeStyle = '#1c2634'; ctx.lineWidth = 1.2;
  ctx.beginPath(); ctx.moveTo(r * 2, r * .08); ctx.lineTo(r * 1.3, r * .14); ctx.stroke();
  eye(r * 1.25, -r * .1, r * .17);
}

function drawPuffer(r, ph, inf, t) {
  const R = r * (1 + 0.55 * inf);
  const fin = Math.sin(ph * 3) * r * .2;
  ctx.fillStyle = rgba(t.col, .8);
  ctx.beginPath(); ctx.moveTo(-R * .9, 0); ctx.lineTo(-R * 1.45, -r * .45 + fin); ctx.lineTo(-R * 1.45, r * .45 + fin); ctx.closePath(); ctx.fill();
  // spine
  ctx.strokeStyle = '#7a5300'; ctx.lineWidth = 1.4; ctx.lineCap = 'round';
  const sl = r * (0.12 + 0.42 * inf);
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * TAU;
    ctx.beginPath(); ctx.moveTo(Math.cos(a) * R * .92, Math.sin(a) * R * .92); ctx.lineTo(Math.cos(a) * (R + sl), Math.sin(a) * (R + sl)); ctx.stroke();
  }
  const g = ctx.createRadialGradient(-R * .2, -R * .35, 0, 0, 0, R);
  g.addColorStop(0, '#fff4c2'); g.addColorStop(.5, t.col); g.addColorStop(1, '#b8860b');
  ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(0, 0, R, R * (0.82 + 0.18 * inf), 0, 0, TAU); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,240,.8)'; ctx.beginPath(); ctx.ellipse(0, R * .35, R * .7, R * .4, 0, 0, Math.PI); ctx.fill();
  ctx.fillStyle = 'rgba(110,70,0,.5)';
  for (let i = 0; i < 6; i++) { ctx.beginPath(); ctx.arc(-R * .5 + i * R * .2, -R * .3 + (i % 2) * R * .2, R * .07, 0, TAU); ctx.fill(); }
  ctx.fillStyle = rgba(t.col, .9);
  ctx.beginPath(); ctx.ellipse(-R * .1, R * .1, R * .32, R * .14, 0.6 + fin * .02, 0, TAU); ctx.fill();
  eye(R * .45, -R * .25, R * .2);
  ctx.strokeStyle = '#6a3d00'; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.arc(R * .92, R * .1, R * .1, -1, 1); ctx.stroke();
}

function drawAngler(r, ph, t) {
  const wag = Math.sin(ph * 1.6) * r * .25;
  // coda
  ctx.fillStyle = '#2d1d38';
  ctx.beginPath(); ctx.moveTo(-r * .9, 0); ctx.lineTo(-r * 1.7, -r * .55 + wag); ctx.lineTo(-r * 1.55, wag); ctx.lineTo(-r * 1.7, r * .55 + wag); ctx.closePath(); ctx.fill();
  // corpo
  const g = ctx.createRadialGradient(-r * .2, -r * .5, 0, 0, 0, r * 1.3);
  g.addColorStop(0, '#7a5a8c'); g.addColorStop(.6, t.col); g.addColorStop(1, '#1a0f22');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.ellipse(0, 0, r * 1.15, r * .95, 0, 0, TAU); ctx.fill();
  // bocca
  const open = 0.35 + Math.sin(ph) * 0.1;
  ctx.fillStyle = '#0a0410';
  ctx.beginPath(); ctx.moveTo(r * .1, r * .05); ctx.lineTo(r * 1.25, -r * open); ctx.lineTo(r * 1.25, r * (open + .25)); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#f2efe6';
  for (let i = 0; i < 5; i++) {
    const x = r * (0.45 + i * .17);
    ctx.beginPath(); ctx.moveTo(x, -r * open * (x / (r * 1.25)) + 1); ctx.lineTo(x + r * .05, -r * open * (x / (r * 1.25)) + r * .2); ctx.lineTo(x + r * .1, -r * open * (x / (r * 1.25))); ctx.fill();
    ctx.beginPath(); ctx.moveTo(x, r * (open + .25) * (x / (r * 1.25)) - 1); ctx.lineTo(x + r * .05, r * (open + .25) * (x / (r * 1.25)) - r * .2); ctx.lineTo(x + r * .1, r * (open + .25) * (x / (r * 1.25))); ctx.fill();
  }
  // antenna
  ctx.strokeStyle = '#4b3359'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(r * .3, -r * .85); ctx.quadraticCurveTo(r * .9, -r * 2 + Math.sin(ph) * r * .2, r * 1.55, -r * 1.3 + Math.sin(ph) * r * .15); ctx.stroke();
  ctx.fillStyle = '#dfffff'; ctx.beginPath(); ctx.arc(r * 1.55, -r * 1.3 + Math.sin(ph) * r * .15, r * .16, 0, TAU); ctx.fill();
  eye(r * .55, -r * .45, r * .13, '#c62828');
}

function drawManta(r, ph, t) {
  const flap = Math.sin(ph * 1.4);
  ctx.strokeStyle = rgba(t.col, .8); ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.moveTo(-r * .7, 0); ctx.quadraticCurveTo(-r * 1.6, Math.sin(ph) * r * .3, -r * 2.6, Math.sin(ph * 1.3) * r * .4); ctx.stroke();
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r * 1.6);
  g.addColorStop(0, '#9cc4f5'); g.addColorStop(.5, t.col); g.addColorStop(1, '#1d3a66');
  ctx.fillStyle = g;
  const wy = r * 1.6 * (0.8 + 0.2 * flap), wx = -r * .1 + flap * r * .15;
  ctx.beginPath();
  ctx.moveTo(r * .85, 0);
  ctx.quadraticCurveTo(r * .5, -wy * .7, wx, -wy);
  ctx.quadraticCurveTo(-r * .3, -wy * .45, -r * .75, 0);
  ctx.quadraticCurveTo(-r * .3, wy * .45, wx, wy);
  ctx.quadraticCurveTo(r * .5, wy * .7, r * .85, 0);
  ctx.fill();
  ctx.fillStyle = 'rgba(207,230,255,.35)';
  ctx.beginPath(); ctx.ellipse(r * .05, 0, r * .5, r * .22, 0, 0, TAU); ctx.fill();
  ctx.fillStyle = '#16305a';
  ctx.beginPath(); ctx.ellipse(r * .9, -r * .22, r * .22, r * .07, .3, 0, TAU); ctx.fill();
  ctx.beginPath(); ctx.ellipse(r * .9, r * .22, r * .22, r * .07, -.3, 0, TAU); ctx.fill();
  ctx.fillStyle = 'rgba(10,20,40,.35)';
  for (let i = 0; i < 4; i++) { ctx.beginPath(); ctx.arc(-r * .1 + (i % 2) * r * .2, (i - 1.5) * r * .3, r * .06, 0, TAU); ctx.fill(); }
}

function drawShark(r, ph) {
  const wag = Math.sin(ph) * r * .45;
  const g = ctx.createLinearGradient(0, -r * .7, 0, r * .55);
  g.addColorStop(0, '#2f3f57'); g.addColorStop(.5, '#6f86a3'); g.addColorStop(.62, '#dfe7f0'); g.addColorStop(1, '#f5f8fb');
  // coda
  ctx.fillStyle = '#34465f';
  ctx.beginPath(); ctx.moveTo(-r * 1.8, 0); ctx.lineTo(-r * 2.9, -r * 1.05 + wag); ctx.lineTo(-r * 2.45, wag * .4); ctx.lineTo(-r * 2.7, r * .65 + wag); ctx.closePath(); ctx.fill();
  // pinna dorsale e pettorale
  ctx.beginPath(); ctx.moveTo(r * .15, -r * .52); ctx.quadraticCurveTo(-r * .2, -r * 1.05, -r * .5, -r * 1.3); ctx.quadraticCurveTo(-r * .55, -r * .8, -r * .75, -r * .45); ctx.fill();
  ctx.beginPath(); ctx.moveTo(-r * 1.3, -r * .3); ctx.lineTo(-r * 1.5, -r * .62); ctx.lineTo(-r * 1.6, -r * .22); ctx.fill();
  // corpo
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.moveTo(r * 2.3, r * .05);
  ctx.bezierCurveTo(r * 1.9, -r * .62, r * .2, -r * .7, -r * 1.85, -r * .05);
  ctx.bezierCurveTo(-r * .6, r * .5, r * 1.4, r * .62, r * 2.3, r * .05); ctx.fill();
  ctx.fillStyle = '#4a5e7a';
  ctx.beginPath(); ctx.moveTo(r * .7, r * .3); ctx.quadraticCurveTo(r * .3, r * .9, -r * .2, r * 1.05); ctx.quadraticCurveTo(r * .1, r * .6, r * .1, r * .3); ctx.fill();
  // branchie
  ctx.strokeStyle = 'rgba(30,40,55,.55)'; ctx.lineWidth = 1.2;
  for (let i = 0; i < 4; i++) { const x = r * (1.15 - i * .14); ctx.beginPath(); ctx.moveTo(x, -r * .2); ctx.quadraticCurveTo(x - r * .06, 0, x, r * .2); ctx.stroke(); }
  // bocca
  ctx.strokeStyle = '#1a2230'; ctx.lineWidth = 1.6;
  ctx.beginPath(); ctx.moveTo(r * 2.05, r * .2); ctx.quadraticCurveTo(r * 1.7, r * .38, r * 1.4, r * .25); ctx.stroke();
  ctx.fillStyle = '#0b0f16'; ctx.beginPath(); ctx.arc(r * 1.72, -r * .14, r * .085, 0, TAU); ctx.fill();
}

function drawMoray(e) {
  const t = e.trail, r = e.r;
  if (t.length < 3) return;
  ctx.save();
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  for (let pass = 0; pass < 2; pass++) {
    for (let i = t.length - 1; i > 0; i -= 1) {
      const a = t[i], b = t[i - 1];
      if (Math.abs(a.x - b.x) > W / 2) continue;
      const k = 1 - i / t.length;
      ctx.lineWidth = r * (0.45 + 1.15 * Math.sqrt(k)) * (pass ? 0.45 : 1);
      ctx.strokeStyle = pass ? 'rgba(217,242,107,.35)' : e.type.col;
      ctx.beginPath(); ctx.moveTo(a.x, sy(a.y) + (pass ? -r * .15 : 0)); ctx.lineTo(b.x, sy(b.y) + (pass ? -r * .15 : 0)); ctx.stroke();
    }
  }
  ctx.translate(e.x, sy(e.y)); ctx.rotate(e.angle);
  if (Math.cos(e.angle) < 0) ctx.scale(1, -1);
  ctx.fillStyle = '#3c8556';
  ctx.beginPath(); ctx.ellipse(r * .6, 0, r * 1.1, r * .72, 0, 0, TAU); ctx.fill();
  const open = (Math.sin(e.phase * 1.5) + 1) * 0.25;
  ctx.fillStyle = '#10200f';
  ctx.beginPath(); ctx.moveTo(r * .6, r * .05); ctx.lineTo(r * 1.75, -r * open); ctx.lineTo(r * 1.75, r * (open + .1)); ctx.fill();
  eye(r * 1.0, -r * .35, r * .17, '#2a2a00');
  ctx.restore();
}

// ─── LUMI ─────────────────────────────────────────────────────────────────────
function drawLumi() {
  const y = sy(lumi.y), r = 15 * sc;
  if (y < -60 || y > H + 60) return;
  forWrap(lumi.x, r * 4, x => {
    ctx.save(); ctx.translate(x, y); ctx.rotate(lumi.angle);
    if (Math.cos(lumi.angle) < 0) ctx.scale(1, -1);
    const wag = Math.sin(lumi.phase * 2) * r * .4;
    ctx.fillStyle = 'rgba(255,214,102,.45)';
    ctx.beginPath(); ctx.moveTo(-r * .9, 0); ctx.quadraticCurveTo(-r * 1.8, -r * .9 + wag, -r * 2.5, -r * .6 + wag); ctx.quadraticCurveTo(-r * 1.9, wag * .5, -r * 2.5, r * .6 + wag); ctx.quadraticCurveTo(-r * 1.8, r * .9 + wag, -r * .9, 0); ctx.fill();
    ctx.beginPath(); ctx.moveTo(r * .2, -r * .6); ctx.quadraticCurveTo(-r * .5, -r * 1.6 + wag * .3, -r * 1.1, -r * .5); ctx.fill();
    const g = ctx.createLinearGradient(0, -r * .8, 0, r * .8);
    g.addColorStop(0, '#ffb703'); g.addColorStop(.5, '#ffd166'); g.addColorStop(1, '#fff3c4');
    ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(0, 0, r * 1.15, r * .72, 0, 0, TAU); ctx.fill();
    ctx.strokeStyle = 'rgba(40,200,220,.75)'; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(-r * .8, 0); ctx.quadraticCurveTo(0, -r * .25, r * .9, 0); ctx.stroke();
    eye(r * .62, -r * .15, r * .2, '#0b3b4a');
    ctx.restore();
  });
}

// ─── LOMBRICHI ────────────────────────────────────────────────────────────────
function drawWorm(w, isPlayer) {
  const segs = w.segs, n = segs.length, R = wormRadius(w.length);
  const { h, s, l } = w.col;
  const spr = orbSprite(h, s, l);
  ctx.save();
  if (isPlayer && w.invincible > 0 && Math.floor(tick / 6) % 2 === 0) ctx.globalAlpha = 0.45;
  for (let i = n - 1; i >= 1; i--) {
    const y = sy(segs[i].y);
    if (y < -40 || y > H + 40) continue;
    const t = 1 - i / n;
    const r = R * (0.32 + 0.68 * Math.pow(t, 0.55)) * (1 + 0.05 * Math.sin(w.glow * 2 - i * 0.5));
    forWrap(segs[i].x, r, x => ctx.drawImage(spr, x - r, y - r, r * 2, r * 2));
  }
  // testa
  const hd = segs[0], hy = sy(hd.y);
  const hr = R * 1.08;
  forWrap(hd.x, hr * 2, x => {
    ctx.drawImage(spr, x - hr, hy - hr, hr * 2, hr * 2);
    ctx.save(); ctx.translate(x, hy); ctx.rotate(w.angle);
    // bocca
    if (w.mouth > 0.05) {
      ctx.fillStyle = 'rgba(0,10,20,.85)';
      ctx.beginPath(); ctx.moveTo(hr * .35, 0);
      ctx.arc(hr * .35, 0, hr * .62, -0.55 * w.mouth, 0.55 * w.mouth); ctx.closePath(); ctx.fill();
    }
    // occhi
    const blink = (tick + (isPlayer ? 0 : 97)) % 260 < 7 ? 0.15 : 1;
    const enemyEye = w.kind === 'eworm';
    for (const side of [-1, 1]) {
      ctx.save(); ctx.translate(hr * .25, side * hr * .48); ctx.scale(1, blink);
      ctx.fillStyle = enemyEye ? '#ffe3e3' : '#ffffff';
      ctx.beginPath(); ctx.arc(0, 0, hr * .3, 0, TAU); ctx.fill();
      ctx.fillStyle = enemyEye ? '#c40018' : '#001a2e';
      ctx.beginPath(); ctx.arc(hr * .1, 0, hr * .17, 0, TAU); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(hr * .02, -hr * .08, hr * .06, 0, TAU); ctx.fill();
      ctx.restore();
      if (enemyEye) {
        ctx.strokeStyle = '#2a0006'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(hr * .05, side * hr * .82); ctx.lineTo(hr * .55, side * hr * .55); ctx.stroke();
      }
    }
    ctx.restore();
  });
  ctx.restore();
}
function drawEnemyWorms() { for (const e of enemies) if (e.kind === 'eworm') drawWorm(e, false); }

// Anelli preda/predatore
function drawRings() {
  if (!worm || state !== 'playing') return;
  ctx.save(); ctx.lineWidth = 2;
  for (const e of enemies) {
    const y = sy(e.y);
    if (y < -30 || y > H + 30) continue;
    const d = wdist(worm.x, worm.y, e.x, e.y);
    if (d > 300 * sc) continue;
    const edible = isEdible(e);
    const a = clamp(1 - d / (300 * sc), 0, 1) * 0.75;
    const rr = (e.kind === 'eworm' ? wormRadius(e.length) : e.kind === 'shark' ? e.r * 2 : e.r * (e.type.name === 'pufferfish' ? 1 + .55 * e.inflate : 1)) * 1.55;
    ctx.strokeStyle = edible ? `rgba(61,255,160,${a})` : `rgba(255,59,92,${a})`;
    ctx.setLineDash(edible ? [] : [6, 5]);
    ctx.lineDashOffset = tick * 0.5;
    ctx.beginPath(); ctx.arc(e.x, y, rr + Math.sin(tick * 0.15) * 2, 0, TAU); ctx.stroke();
  }
  ctx.setLineDash([]); ctx.restore();
}

// ─── BUIO ABISSALE & LUCI ─────────────────────────────────────────────────────
function drawDarkness(dr) {
  const dark = clamp((depth - 150) / 1500, 0, 1) * 0.9;
  if (dark <= 0.01) return;
  const src = (state === 'playing' || state === 'dying') && worm ? worm : demo;
  const hx = src ? src.x : W / 2, hy = src ? sy(src.y) : H / 2;
  const R = lerp(Math.max(W, H) * 0.9, 210 * sc, dark) * (powers.frenzy > 0 ? 1.25 : 1);
  const g = ctx.createRadialGradient(hx, hy, R * 0.18, hx, hy, R);
  g.addColorStop(0, `rgba(0,2,10,0)`);
  g.addColorStop(0.55, `rgba(0,2,10,${dark * 0.55})`);
  g.addColorStop(1, `rgba(0,2,10,${dark})`);
  ctx.fillStyle = g;
  ctx.fillRect(-20, -20, W + 40, H + 40);
}

function drawLights(dr) {
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const deep = clamp((depth - 150) / 1200, 0, 1);

  // Plancton
  for (const p of plankton) {
    if (p.dead) continue;
    const y = sy(p.y);
    if (y < -20 || y > H + 20) continue;
    const g = (Math.sin(p.ph) + 1) * 0.5;
    const col = `hsl(${p.hue | 0},90%,65%)`;
    glow(p.x, y, p.r * (4 + deep * 3), col, 0.25 + g * 0.35 + deep * 0.25);
    glow(p.x, y, p.r * 1.2, '#ffffff', 0.5 + g * 0.3);
  }
  // Cibo
  for (const f of foods) {
    const y = sy(f.y);
    if (y < -40 || y > H + 40) continue;
    const pl = (Math.sin(f.ph) + 1) * 0.5;
    glow(f.x, y, f.type.r * sc * (3 + deep * 1.5), f.type.glow, 0.22 + pl * 0.18 + deep * 0.3);
  }
  // Power-up
  for (const p of pickups) glow(p.x, sy(p.y), 50 * sc, POWERUPS[p.kind].col, 0.55 + Math.sin(p.ph * 2) * 0.15);
  // Creature: occhi e lanterne
  for (const e of enemies) {
    const y = sy(e.y);
    if (y < -120 || y > H + 120) continue;
    if (e.kind === 'creature' && e.type.name === 'anglerfish') {
      const [lx, ly] = localToWorld(e, e.r * 1.55, -e.r * 1.3 + Math.sin(e.phase) * e.r * .15);
      const fl = 0.75 + Math.sin(tick * 0.2) * 0.1 + Math.random() * 0.05;
      glow(lx, sy(ly), e.r * 4.5, '#7ffcff', fl * 0.8);
      glow(lx, sy(ly), e.r * 1.2, '#ffffff', fl);
    }
    if (deep > 0.2 && e.kind !== 'eworm') {
      const [ex, ey] = localToWorld(e, e.kind === 'shark' ? e.r * 1.72 : e.r * 0.7, -e.r * 0.25);
      glow(ex, sy(ey), e.r * 0.9, '#ff3b1f', deep * 0.6);
    }
    if (e.kind === 'eworm') {
      const { h, s, l } = e.col, n = e.segs.length;
      for (let i = 2; i < n; i += 4) {
        const sg = e.segs[i];
        glow(sg.x, sy(sg.y), wormRadius(e.length) * 1.4, `hsl(${h + 30},${s}%,${l + 15}%)`, (0.18 + 0.15 * Math.sin(e.glow + i * 0.3)) * (0.6 + deep));
      }
      glow(e.x, sy(e.y), wormRadius(e.length) * 3, `hsl(${h},${s}%,${l}%)`, 0.25 + deep * 0.25);
    }
  }
  // Lombrico giocatore / demo
  const w = (state === 'splash' || state === 'gameover') ? demo : (worm && !worm.dead ? worm : null);
  if (w) {
    const { h, s, l } = w.col, n = w.segs.length, R = wormRadius(w.length);
    const spotCol = `hsl(${h + 30},${s}%,${Math.min(85, l + 20)}%)`;
    for (let i = 3; i < n; i += 3) {
      const sg = w.segs[i];
      const y = sy(sg.y);
      if (y < -30 || y > H + 30) continue;
      glow(sg.x, y, R * (1.1 + deep * 0.6), spotCol, (0.22 + 0.18 * Math.sin(w.glow + i * 0.35)) * (0.7 + deep * 0.8));
    }
    glow(w.x, sy(w.y), R * (4 + deep * 3), `hsl(${h},${s}%,${l}%)`, 0.28 + deep * 0.3 + (w.boosting ? 0.2 : 0));
  }
  if (lumi) glow(lumi.x, sy(lumi.y), 70 * sc, '#ffd166', 0.45 + deep * 0.3);

  // Particelle
  for (const p of particles) {
    const y = sy(p.y);
    if (y < -20 || y > H + 20) continue;
    glow(p.x, y, p.r * 2.6 * (0.5 + p.life * 0.5), p.col, p.life);
  }
  ctx.restore();
}

function drawShield() {
  if (!worm || worm.dead || state !== 'playing' || powers.shield <= 0) return;
  const R = wormRadius(worm.length) * 2.6, y = sy(worm.y);
  const ending = powers.shield < 90 && Math.floor(tick / 6) % 2 === 0;
  if (ending) return;
  ctx.save();
  const g = ctx.createRadialGradient(worm.x - R * .3, y - R * .3, R * .1, worm.x, y, R);
  g.addColorStop(0, 'rgba(255,255,255,.05)'); g.addColorStop(.8, 'rgba(127,216,255,.12)'); g.addColorStop(1, 'rgba(127,216,255,.5)');
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(worm.x, y, R, 0, TAU); ctx.fill();
  ctx.strokeStyle = 'rgba(200,240,255,.7)'; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.arc(worm.x, y, R, -2.4, -1.4); ctx.stroke();
  ctx.restore();
}

function drawFloats() {
  ctx.save(); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  for (const f of floats) {
    const y = sy(f.y);
    ctx.globalAlpha = Math.min(1, f.life * 1.6);
    ctx.font = `700 ${f.size * sc}px Orbitron, monospace`;
    ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,10,20,.6)';
    ctx.strokeText(f.text, f.x, y);
    ctx.fillStyle = f.col; ctx.fillText(f.text, f.x, y);
  }
  ctx.restore();
}

// Frecce di pericolo fuori schermo
function drawThreats() {
  if (!worm || state !== 'playing') return;
  const top = hudBottom + 18, bot = H - 22;
  for (const e of enemies) {
    if (isEdible(e)) continue;
    const y = sy(e.y);
    const dx = wdx(e.x, worm.x);
    if (y >= 0 && y <= H) continue;
    const dist = Math.abs(y < 0 ? y : y - H);
    if (e.kind !== 'shark' && dist > H * 0.6) continue;
    const ax = clamp(worm.x + dx, 24, W - 24);
    const ay = y < 0 ? top : bot;
    const a = clamp(1 - dist / (H * 1.2), 0.3, 1) * (0.65 + 0.35 * Math.sin(tick * 0.25));
    const col = e.kind === 'shark' ? '255,59,92' : '255,140,80';
    ctx.save(); ctx.translate(ax, ay); if (y < 0) ctx.rotate(Math.PI);
    const k = (e.kind === 'shark' ? 13 : 9) * sc;
    ctx.fillStyle = `rgba(${col},${a})`;
    ctx.shadowColor = `rgba(${col},1)`; ctx.shadowBlur = 12;
    ctx.beginPath(); ctx.moveTo(0, k); ctx.lineTo(-k, -k * .4); ctx.lineTo(k, -k * .4); ctx.closePath(); ctx.fill();
    ctx.restore();
  }
}

function drawKillerFocus() {
  if (!killer || killerFocus <= 0) return;
  const y = sy(killer.y), a = Math.min(1, killerFocus / 60);
  const r = killer.r * (1 + Math.sin(tick * .3) * .08);
  ctx.save();
  ctx.strokeStyle = `rgba(255,59,92,${a})`; ctx.lineWidth = 3 * sc;
  ctx.shadowColor = '#ff3b5c'; ctx.shadowBlur = 16;
  ctx.beginPath(); ctx.arc(killer.x, y, r, 0, TAU); ctx.stroke();
  for (let i = 0; i < 4; i++) {
    const an = i * Math.PI / 2;
    ctx.beginPath();
    ctx.moveTo(killer.x + Math.cos(an) * (r + 4), y + Math.sin(an) * (r + 4));
    ctx.lineTo(killer.x + Math.cos(an) * (r + 18 * sc), y + Math.sin(an) * (r + 18 * sc));
    ctx.stroke();
  }
  ctx.restore();
  killerFocus--;
}

// ─── BANNER ───────────────────────────────────────────────────────────────────
function drawBanners() {
  ctx.save(); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  if (encounter.timer > 0) {
    ctx.globalAlpha = Math.min(1, encounter.timer / 20);
    ctx.font = `700 ${Math.max(13, 16 * sc)}px Orbitron, monospace`;
    ctx.fillStyle = encounter.color; ctx.shadowColor = encounter.color; ctx.shadowBlur = 16;
    ctx.fillText(encounter.text, W / 2, hudBottom + 34 * sc);
    if (state === 'playing') encounter.timer--;
  }
  if (combo >= 3 && comboTimer > 0 && state === 'playing') {
    const m = comboMul();
    ctx.globalAlpha = Math.min(1, comboTimer / 30);
    ctx.shadowBlur = 14; ctx.shadowColor = '#ffd23f';
    ctx.font = `900 ${(20 + Math.min(14, combo)) * sc}px Orbitron, monospace`;
    ctx.fillStyle = '#ffd23f';
    ctx.fillText(`COMBO ×${combo}`, W / 2, hudBottom + 70 * sc);
    ctx.font = `700 ${11 * sc}px Orbitron, monospace`; ctx.fillStyle = 'rgba(255,255,255,.8)'; ctx.shadowBlur = 0;
    ctx.fillText(`PUNTI ×${m}`, W / 2, hudBottom + 92 * sc);
  }
  if (zoneBanner > 0) {
    const z = ZONES[zoneIdx];
    const a = Math.min(1, zoneBanner / 40, (200 - zoneBanner) / 25);
    ctx.globalAlpha = a; ctx.shadowBlur = 0;
    ctx.font = `500 ${11 * sc}px Orbitron, monospace`; ctx.fillStyle = 'rgba(200,245,255,.75)';
    ctx.fillText(`${z.from} m`, W / 2, H * 0.62);
    ctx.font = `900 ${Math.min(30 * sc, W / 13)}px Orbitron, monospace`; ctx.fillStyle = '#e9ffff';
    ctx.shadowColor = '#00f5ff'; ctx.shadowBlur = 20;
    ctx.fillText(z.name, W / 2, H * 0.62 + 30 * sc);
    ctx.shadowBlur = 0;
    ctx.font = `500 ${17 * sc}px Rajdhani, sans-serif`; ctx.fillStyle = 'rgba(200,245,255,.8)';
    ctx.fillText(z.sub, W / 2, H * 0.62 + 58 * sc);
    if (state === 'playing') zoneBanner--;
  }
  if (levelBanner > 0) {
    ctx.globalAlpha = Math.min(1, levelBanner / 30, (180 - levelBanner) / 15);
    ctx.font = `900 ${42 * sc}px Orbitron, monospace`;
    ctx.fillStyle = '#00f5ff'; ctx.shadowColor = '#00f5ff'; ctx.shadowBlur = 28;
    ctx.fillText('LIVELLO ' + level, W / 2, H * 0.4);
    const msgs = ['', 'Buona fortuna!', 'Attento allo squalo!', 'I predatori si fanno furbi…', 'Negli abissi nessuno ti sente…', 'Solo i più forti sopravvivono'];
    ctx.font = `500 ${18 * sc}px Rajdhani, sans-serif`; ctx.fillStyle = 'rgba(255,255,255,.85)'; ctx.shadowBlur = 8;
    ctx.fillText(msgs[Math.min(level - 1, msgs.length - 1)] || 'Forza!', W / 2, H * 0.4 + 40 * sc);
    if (state === 'playing') levelBanner--;
  }
  ctx.restore();
}

function drawVignette() {
  const g = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.max(W, H) * 0.75);
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(1, 'rgba(0,0,8,.5)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
}

// ═══════════════════════════════════════════════════════════════════════════════
//  HUD & UI
// ═══════════════════════════════════════════════════════════════════════════════
const hudCache = {};
function setText(id, v) { if (hudCache[id] !== v) { hudCache[id] = v; $(id).textContent = v; } }
function updateHUD() {
  setText('scoreVal', Math.floor(score).toLocaleString('it-IT'));
  setText('depthVal', Math.floor(depth) + 'm');
  setText('levelVal', 'LV ' + level);
  setText('zoneVal', ZONES[zoneIdx].name);
  const pct = energy / CFG.ENERGY_MAX;
  const fill = $('energyFill');
  fill.style.transform = `scaleX(${pct.toFixed(3)})`;
  const low = pct < 0.25;
  if (hudCache.low !== low) { hudCache.low = low; fill.classList.toggle('low', low); }
}
function buildHearts(animate) {
  const el = $('livesVal');
  el.innerHTML = '';
  for (let i = 0; i < CFG.LIVES; i++) {
    const s = document.createElement('span');
    s.className = 'heart' + (i >= lives ? ' lost' : '') + (animate && i === lives ? ' beat' : '');
    el.appendChild(s);
  }
}
let chipKey = '';
function renderPowerChips(force) {
  const el = $('powerups');
  const active = Object.keys(powers).filter(k => powers[k] > 0);
  const key = active.join(',');
  if (force || key !== chipKey) {
    chipKey = key;
    el.innerHTML = active.map(k => `<div class="pu-chip pu-${k}">${POWERUPS[k].label}<i><b id="pu-${k}"></b></i></div>`).join('');
  }
  for (const k of active) { const b = $('pu-' + k); if (b) b.style.transform = `scaleX(${(powers[k] / POWERUPS[k].dur).toFixed(3)})`; }
}

const ICON_SOUND_ON = '<svg viewBox="0 0 24 24" width="18" height="18"><path d="M4 9h4l5-4v14l-5-4H4z"/><path d="M16 8.5a5 5 0 0 1 0 7M18.5 6a8.5 8.5 0 0 1 0 12" fill="none" stroke-width="2" stroke-linecap="round"/></svg>';
const ICON_SOUND_OFF = '<svg viewBox="0 0 24 24" width="18" height="18"><path d="M4 9h4l5-4v14l-5-4H4z"/><path d="M16.5 9.5l5 5M21.5 9.5l-5 5" fill="none" stroke-width="2" stroke-linecap="round"/></svg>';
const ICON_VIBE = '<svg viewBox="0 0 24 24" width="18" height="18"><rect x="8" y="3" width="8" height="18" rx="2" fill="none" stroke-width="2"/><path d="M4 8v8M20 8v8M1.5 10v4M22.5 10v4" fill="none" stroke-width="2" stroke-linecap="round"/></svg>';

function refreshToggles() {
  for (const id of ['btnSound', 'btnSoundSplash']) {
    const b = $(id); b.innerHTML = settings.sound ? ICON_SOUND_ON : ICON_SOUND_OFF;
    b.classList.toggle('off', !settings.sound);
    b.setAttribute('aria-pressed', String(settings.sound));
  }
  const v = $('btnVibe'); v.innerHTML = ICON_VIBE; v.classList.toggle('off', !settings.vibe);
  v.setAttribute('aria-pressed', String(settings.vibe));
  if (!navigator.vibrate) v.classList.add('hidden');
}
function toggleSound() { Sound.ensure(); Sound.setEnabled(!settings.sound); refreshToggles(); if (settings.sound) Sound.sfx.click(); }

function refreshSplash() {
  $('splashHS').textContent = highScore.toLocaleString('it-IT');
  $('splashDepth').textContent = stats.bestDepth + 'm';
  $('splashGames').textContent = stats.games;
}

function toast(msg, ms = 2200) {
  const t = $('toast'); t.textContent = msg; showEl('toast', true);
  clearTimeout(toast._t); toast._t = setTimeout(() => showEl('toast', false), ms);
}

function setupUI() {
  refreshSplash(); refreshToggles(); buildHearts();
  const click = (id, fn) => $(id).addEventListener('click', e => { e.stopPropagation(); fn(); });
  click('btnPlay', startGame);
  click('btnRestart', startGame);
  click('btnMenu', () => { Sound.sfx.click(); showEl('gameOver', false); showEl('splash', true); refreshSplash(); state = 'splash'; });
  click('btnHowTo', () => { Sound.ensure(); Sound.sfx.click(); showEl('howto', true); });
  click('btnHowToClose', () => { Sound.sfx.click(); showEl('howto', false); store.set('aleskat_seen_howto', true); });
  click('btnSound', toggleSound);
  click('btnSoundSplash', toggleSound);
  click('btnVibe', () => { settings.vibe = !settings.vibe; store.set('aleskat_settings', settings); refreshToggles(); vibe(30); });
  click('btnPause', () => pauseGame(true));
  click('btnResume', () => pauseGame(false));
  click('btnQuit', () => {
    showEl('pause', false); showEl('hud', false); showEl('joystickZone', false);
    state = 'splash'; worm = null; enemies = []; foods = []; pickups = []; lumi = null;
    demo = makeWorm(W * 0.5, camY + H * 0.6, 26, WORM_PAL[0]);
    showEl('splash', true); refreshSplash();
  });
  click('btnShare', shareScore);
  $('toast').addEventListener('click', () => showEl('toast', false));

  // Al primo avvio mostra il tutorial
  if (!store.get('aleskat_seen_howto', false)) {
    $('btnPlay').addEventListener('click', () => store.set('aleskat_seen_howto', true), { once: true });
  }
  if (document.fonts?.load) {
    Promise.all(['900 20px Orbitron', '700 20px Orbitron', '500 20px Rajdhani'].map(f => document.fonts.load(f))).catch(() => {});
  }
}

async function shareScore() {
  const pts = Math.floor(score).toLocaleString('it-IT');
  const text = `Ho fatto ${pts} punti su ALESKAT scendendo a ${Math.floor(runMaxDepth)} m di profondità. Riesci a battermi? 🌊🪱`;
  const url = location.href.split('#')[0];
  try {
    if (navigator.share) { await navigator.share({ title: 'ALESKAT', text, url }); return; }
    await navigator.clipboard.writeText(`${text} ${url}`);
    toast('Copiato negli appunti!');
  } catch (e) {
    if (e?.name !== 'AbortError') toast('Condivisione non disponibile');
  }
}

// ═══════════════════════════════════════════════════════════════════════════════
//  AVVIO + SERVICE WORKER
// ═══════════════════════════════════════════════════════════════════════════════
window.addEventListener('DOMContentLoaded', init);

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').then(reg => {
      document.addEventListener('visibilitychange', () => { if (!document.hidden) reg.update().catch(() => {}); });
    }).catch(err => console.warn('SW non registrato', err));
  });
}
