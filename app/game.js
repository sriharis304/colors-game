(() => {
  // Crayon-box colors. `ink` is a darker shade used for small color marks on paper.
  const COLORS = [
    { id: 'red',    hex: '#E04B3F', ink: '#D23F33' },
    { id: 'blue',   hex: '#3B78C9', ink: '#2F6AB8' },
    { id: 'yellow', hex: '#F4C631', ink: '#C9950C' },
    { id: 'green',  hex: '#4BA65A', ink: '#3C934B' },
    { id: 'orange', hex: '#F08A2C', ink: '#DB7417' },
    { id: 'purple', hex: '#8A5CC2', ink: '#7A4DB3' },
    { id: 'pink',   hex: '#EE7FB0', ink: '#DB5E97' },
    { id: 'brown',  hex: '#8D5B34', ink: '#7E4F2B' },
    { id: 'black',  hex: '#35302B', ink: '#35302B' },
  ];
  const byId = Object.fromEntries(COLORS.map(c => [c.id, c]));
  const KINDS = ['circle', 'square', 'triangle', 'star', 'heart'];
  const DEFAULTS = { mode: 'ask', count: 3, kind: 'circle', focus: null, colors: ['red', 'blue', 'yellow', 'green', 'orange', 'purple'] };
  const WATCH_TIMES = 5;   // tutorial: how many times the color is named before the question
  const WATCH_GAP_MS = 650; // tutorial: pause between names
  const FOCUS_SHARE = 0.75; // with a focus color, how often it is the one asked about
  const REASK_MS = 6000;   // repeat the question this often until a tap
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const cap = s => s[0].toUpperCase() + s.slice(1);

  const $ = id => document.getElementById(id);
  const stage = $('stage');

  // ---------- settings ----------
  const SKEY = 'colorgame.settings.v2';
  let settings = { ...DEFAULTS };
  try {
    const saved = JSON.parse(localStorage.getItem(SKEY) || 'null');
    if (saved && typeof saved === 'object') settings = { ...DEFAULTS, ...saved };
  } catch (e) {}
  settings.colors = (settings.colors || []).filter(id => byId[id]);
  if (settings.colors.length < 2) settings.colors = DEFAULTS.colors.slice();
  if (!['ask', 'learn', 'free'].includes(settings.mode)) settings.mode = 'ask';
  const save = () => { try { localStorage.setItem(SKEY, JSON.stringify(settings)); } catch (e) {} };
  const shownCount = () => Math.min(settings.count, settings.colors.length);
  // The focus color counts only while it is one of the colors turned on.
  const focusColor = () => (settings.focus && settings.colors.includes(settings.focus) ? settings.focus : null);

  // ---------- helpers ----------
  const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const rnd = (a, b) => a + Math.random() * (b - a);
  function shadeHex(hex, f) {
    const n = parseInt(hex.slice(1), 16);
    const ch = s => Math.round(((n >> s) & 255) * f);
    return '#' + [16, 8, 0].map(s => ch(s).toString(16).padStart(2, '0')).join('');
  }

  // ---------- hand-drawn shapes ----------
  // Closed Catmull-Rom spline through the points, as SVG cubic curves.
  function smoothPath(pts) {
    const n = pts.length;
    let d = `M${pts[0][0].toFixed(1)} ${pts[0][1].toFixed(1)}`;
    for (let i = 0; i < n; i++) {
      const p0 = pts[(i - 1 + n) % n], p1 = pts[i], p2 = pts[(i + 1) % n], p3 = pts[(i + 2) % n];
      const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
      const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
      d += ` C${c1[0].toFixed(1)} ${c1[1].toFixed(1)} ${c2[0].toFixed(1)} ${c2[1].toFixed(1)} ${p2[0].toFixed(1)} ${p2[1].toFixed(1)}`;
    }
    return d + 'Z';
  }
  function alongEdges(verts, fracs) {
    const out = [];
    verts.forEach((a, i) => {
      const b = verts[(i + 1) % verts.length];
      fracs.forEach(f => out.push([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]));
    });
    return out;
  }
  function shapePoints(kind) {
    const C = 100, R = 82;
    let pts = [], j = 2.2;
    if (kind === 'circle') {
      const n = 11, off = Math.random() * 6.28;
      for (let i = 0; i < n; i++) { const a = off + i / n * Math.PI * 2; const r = R * rnd(0.95, 1.03); pts.push([C + r * Math.cos(a), C + r * Math.sin(a)]); }
      j = 0;
    } else if (kind === 'square') {
      for (let i = 0; i < 24; i++) {
        const a = i / 24 * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
        pts.push([C + R * 0.9 * Math.sign(c) * Math.abs(c) ** 0.4, C + R * 0.9 * Math.sign(s) * Math.abs(s) ** 0.4]);
      }
    } else if (kind === 'triangle') {
      const v = [-90, 30, 150].map(deg => { const a = deg * Math.PI / 180; return [C + R * 1.08 * Math.cos(a), C + 12 + R * 1.08 * Math.sin(a)]; });
      pts = alongEdges(v, [0.1, 0.3, 0.5, 0.7, 0.9]);
    } else if (kind === 'star') {
      const v = [];
      for (let i = 0; i < 10; i++) { const a = (-90 + i * 36) * Math.PI / 180, r = i % 2 ? R * 0.48 : R * 1.06; v.push([C + r * Math.cos(a), C + 6 + r * Math.sin(a)]); }
      pts = alongEdges(v, [0.12, 0.5, 0.88]);
      j = 1.5;
    } else if (kind === 'heart') {
      for (let i = 0; i < 28; i++) {
        const t = i / 28 * Math.PI * 2;
        const x = 16 * Math.sin(t) ** 3, y = 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t);
        pts.push([C + x * R / 16.5, C - 4 - y * R / 16.5]);
      }
      j = 1.4;
    }
    return pts.map(([x, y]) => [x + rnd(-j, j), y + rnd(-j, j)]);
  }
  const HIGHLIGHT = {
    circle: 'M52 70 Q60 50 82 42', square: 'M44 62 Q48 48 64 44', heart: 'M42 56 Q48 40 66 40',
    triangle: 'M84 66 Q90 54 98 46', star: 'M82 72 Q88 62 96 56',
  };
  function shapeSVG(kind, color) {
    const d1 = smoothPath(shapePoints(kind)), d2 = smoothPath(shapePoints(kind));
    const dark = shadeHex(color.hex, 0.68);
    return `<svg viewBox="0 0 200 200" aria-hidden="true">
      <g filter="url(#crayon)">
        <path d="${d1}" fill="${color.hex}"/>
        <path d="${d1}" fill="none" stroke="${dark}" stroke-width="6" stroke-linejoin="round"/>
        <path d="${d2}" fill="none" stroke="${dark}" stroke-width="2.5" stroke-linejoin="round" opacity="0.7"/>
        <path d="${HIGHLIGHT[kind]}" fill="none" stroke="#FFFDF5" stroke-width="9" stroke-linecap="round" opacity="${color.id === 'yellow' ? 0.55 : 0.4}"/>
      </g>
    </svg>`;
  }
  function crayonText(el, text, colors) {
    el.innerHTML = '';
    let k = 0;
    [...text].forEach((ch, i) => {
      const s = document.createElement('span');
      s.textContent = ch;
      s.style.setProperty('--i', i);
      s.style.setProperty('--r', rnd(-6, 6).toFixed(1) + 'deg');
      if (ch.trim()) s.style.color = colors[k++ % colors.length].ink; else s.style.width = '0.25em';
      el.appendChild(s);
    });
  }

  // ---------- sounds ----------
  let noise = null;
  function noiseBuf(c) {
    if (!noise) {
      noise = c.createBuffer(1, c.sampleRate, c.sampleRate);
      const d = noise.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    return noise;
  }
  function clap(c, t, vol, freq) {
    const src = c.createBufferSource(); src.buffer = noiseBuf(c);
    const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = freq; bp.Q.value = 0.9;
    const hp = c.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 450;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol * 0.7, t + 0.001);
    g.gain.exponentialRampToValueAtTime(vol * 0.08, t + 0.008);
    g.gain.linearRampToValueAtTime(vol * 0.85, t + 0.009);
    g.gain.exponentialRampToValueAtTime(vol * 0.08, t + 0.017);
    g.gain.linearRampToValueAtTime(vol, t + 0.018);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.14);
    src.connect(bp); bp.connect(hp); hp.connect(g); g.connect(Snd.out());
    src.start(t, Math.random() * 0.6, 0.18);
    sounds.push(src);
  }
  // Scheduled sounds, so pausing can silence them.
  let sounds = [];
  function stopSounds() { sounds.forEach(s => { try { s.stop(); } catch (e) {} }); sounds = []; }
  // A few people clapping at their own pace, swelling in and fading out.
  function applause(dur) {
    const c = Snd.ctx(); if (!c) return;
    if (sounds.length > 300) sounds = sounds.slice(-100); // old ones have finished; keep the list small
    const t0 = c.currentTime + 0.03;
    for (let p = 0; p < 4; p++) {
      const period = rnd(0.2, 0.3), freq = rnd(900, 1900), base = p === 0 ? 0.9 : 0.45;
      for (let t = t0 + rnd(0, 0.2); t < t0 + dur; t += period * rnd(0.9, 1.1)) {
        const x = (t - t0) / dur;
        const env = x < 0.15 ? 0.5 + x / 0.3 : x > 0.6 ? Math.max(0, (1 - x) / 0.4) : 1;
        clap(c, t, base * env, freq * rnd(0.95, 1.05));
      }
    }
  }
  function tone(freq, t, dur, vol, type) {
    const c = Snd.ctx();
    const o = c.createOscillator(), g = c.createGain();
    o.type = type || 'triangle'; o.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(Snd.out()); o.start(t); o.stop(t + dur + 0.05);
    sounds.push(o);
  }
  function chime() { const c = Snd.ctx(); if (!c) return; const t = c.currentTime + 0.02; [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(f, t + i * 0.09, 0.5, 0.12)); }
  function blip(i) { const c = Snd.ctx(); if (!c) return; const sc = [392, 440, 523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.66]; tone(sc[i % sc.length], c.currentTime + 0.01, 0.35, 0.14); }
  function boop() { const c = Snd.ctx(); if (!c) return; const t = c.currentTime + 0.01; tone(330, t, 0.18, 0.1, 'sine'); tone(262, t + 0.12, 0.25, 0.1, 'sine'); }

  // ---------- paper-scrap confetti ----------
  const cv = $('confetti'), cx = cv.getContext('2d');
  let parts = [], raf = 0;
  function sizeCanvas() {
    const dpr = window.devicePixelRatio || 1;
    cv.width = Math.round(innerWidth * dpr); cv.height = Math.round(innerHeight * dpr);
    cx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  // Clear every pixel of the canvas, whatever transform is set.
  function clearCanvas() { cx.save(); cx.setTransform(1, 0, 0, 1, 0, 0); cx.clearRect(0, 0, cv.width, cv.height); cx.restore(); }
  function stopConfetti() { parts = []; if (raf) cancelAnimationFrame(raf); raf = 0; clearCanvas(); }
  function confetti(colors) {
    sizeCanvas();
    for (let i = 0; i < 110; i++) {
      const s = rnd(9, 18);
      parts.push({
        x: rnd(0, innerWidth), y: rnd(-innerHeight * 0.35, -20), vy: rnd(4, 7), sway: rnd(0, 6.28), sw: rnd(0.8, 2.2),
        r: rnd(0, 6.28), vr: rnd(-0.08, 0.08), c: colors[i % colors.length],
        poly: [[-s, -s * rnd(0.3, 0.6)], [s * rnd(0.6, 1), -s * rnd(0.4, 0.7)], [s, s * rnd(0.3, 0.6)], [-s * rnd(0.6, 1), s * rnd(0.4, 0.7)]],
        life: 0,
      });
    }
    if (!raf) raf = requestAnimationFrame(tick);
  }
  function tick() {
    clearCanvas();
    parts = parts.filter(p => p.y < innerHeight + 40 && p.life < 400);
    for (const p of parts) {
      p.life++; p.y += p.vy; p.x += Math.sin(p.sway + p.life * 0.05) * p.sw; p.r += p.vr;
      cx.save(); cx.translate(p.x, p.y); cx.rotate(p.r); cx.scale(1, Math.abs(Math.cos(p.life * 0.06)) * 0.7 + 0.3);
      cx.beginPath(); p.poly.forEach(([x, y], i) => i ? cx.lineTo(x, y) : cx.moveTo(x, y)); cx.closePath();
      cx.fillStyle = p.c; cx.fill();
      cx.restore();
    }
    raf = parts.length ? requestAnimationFrame(tick) : 0;
    if (!raf) clearCanvas();
  }

  // ---------- board ----------
  let items = [], target = null, lastTarget = null, locked = false, started = false, paused = false;
  let idleTimer = 0, repeats = 0, celebrateT = 0, resumeNewRound = false;
  let learnIdx = 0, learnPhase = 'watch';
  // Listen first: while the game is talking, taps do nothing and the shapes look asleep.
  // askSeq goes up with every new thing said, so an older, interrupted line can't wake the shapes.
  let listening = false, askSeq = 0;
  const watching = () => settings.mode === 'learn' && learnPhase === 'watch';

  function setAsleep(on) { stage.classList.toggle('asleep', on); }
  async function speakThenWake(parts) {
    const my = ++askSeq;
    listening = true; setAsleep(true);
    await Voice.say(parts);
    if (my !== askSeq) return false;
    listening = false; setAsleep(false);
    return true;
  }
  function hush() { ++askSeq; listening = false; setAsleep(false); }

  function layout() {
    const w = stage.clientWidth, h = stage.clientHeight;
    if (watching()) {
      const size = Math.max(120, Math.min(h * 0.72, w * 0.8, 620));
      stage.style.setProperty('--size', size + 'px');
      stage.style.gridTemplateColumns = '';
      return;
    }
    const n = items.length || 3;
    let best = 0, bestCols = 1;
    for (let cols = 1; cols <= n; cols++) {
      const rows = Math.ceil(n / cols);
      const size = Math.min(w / (cols + (cols - 1) * 0.16), h / (rows + (rows - 1) * 0.16));
      if (size > best) { best = size; bestCols = cols; }
    }
    const size = Math.max(90, Math.min(best * 0.9, 460));
    stage.style.setProperty('--size', size + 'px');
    stage.style.gridTemplateColumns = `repeat(${bestCols}, var(--size))`;
  }

  function makeShape(c, kind, i) {
    const b = document.createElement('button');
    b.className = 'shape-btn'; b.dataset.id = c.id;
    b.style.setProperty('--i', i);
    b.style.setProperty('--tilt', rnd(-5, 5).toFixed(1) + 'deg');
    b.setAttribute('aria-label', c.id);
    b.innerHTML = shapeSVG(kind, c);
    b.addEventListener('pointerdown', e => { e.preventDefault(); onTap(c, b); });
    b.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onTap(c, b); } });
    return b;
  }

  function render() {
    stage.innerHTML = '';
    if (watching()) {
      const kind = settings.kind === 'mixed' ? KINDS[learnIdx % KINDS.length] : 'circle';
      stage.appendChild(makeShape(items[0], kind, 0));
    } else {
      const kinds = settings.kind === 'mixed' ? shuffle(KINDS) : [];
      items.forEach((c, i) => stage.appendChild(makeShape(c, kinds.length ? kinds[i % kinds.length] : 'circle', i)));
    }
    layout();
  }

  // Which color to ask about. With a focus color, it's that one most of the time.
  function pickTarget() {
    const all = settings.colors;
    const f = focusColor();
    if (f && Math.random() < FOCUS_SHARE) return byId[f];
    let pool = all.filter(id => id !== lastTarget && (!f || id !== f));
    if (!pool.length) pool = all.filter(id => id !== f);
    if (!pool.length) pool = all;
    return byId[pool[Math.floor(Math.random() * pool.length)]];
  }

  function newRound(silent) {
    clearTimeout(idleTimer); hush(); repeats = 0; locked = false;
    if (settings.mode === 'learn') {
      const f = focusColor();
      learnIdx = learnIdx % settings.colors.length;
      target = byId[f || settings.colors[learnIdx]];
      learnPhase = 'watch';
      items = [target];
    } else if (settings.mode === 'ask') {
      target = pickTarget();
      lastTarget = target.id;
      const others = shuffle(settings.colors.filter(id => id !== target.id)).slice(0, shownCount() - 1).map(id => byId[id]);
      items = shuffle([target, ...others]);
    } else {
      target = null;
      items = shuffle(settings.colors.map(id => byId[id])).slice(0, shownCount());
    }
    render();
    ask(silent);
  }

  // Tutorial, part 1: show one big shape and name it a few times. Taps are ignored.
  async function watchSequence() {
    const my = ++askSeq;
    listening = true; setAsleep(false);
    const c = target;
    for (let i = 0; i < WATCH_TIMES; i++) {
      if (my !== askSeq) return;
      const el = stage.querySelector('.shape-btn');
      if (el) retrigger(el, 'boing');
      await Voice.say([{ key: 'n:' + c.id, text: cap(c.id) + '!' }]);
      if (my !== askSeq) return;
      await sleep(WATCH_GAP_MS);
    }
    if (my !== askSeq) return;
    startQuiz();
  }
  // Tutorial, part 2: the same color next to one other color, then the question.
  function startQuiz() {
    learnPhase = 'quiz';
    const others = settings.colors.filter(id => id !== target.id);
    const other = byId[others[Math.floor(Math.random() * others.length)]];
    items = shuffle([target, other]);
    render();
    ask();
  }

  // Says the current prompt, then wakes the shapes. Questions repeat until a tap or a pause.
  async function ask(silent) {
    clearTimeout(idleTimer);
    if (paused) return;
    if (silent) { hush(); return; }
    if (watching()) { watchSequence(); return; }
    if (target) {
      const done = await speakThenWake([{ key: 'q:' + target.id, text: `Where is ${target.id}?` }]);
      if (done && started && !paused) idleTimer = setTimeout(onIdle, REASK_MS);
    } else {
      speakThenWake([{ key: 'tap', text: 'Tap a color!' }]);
    }
  }
  function onIdle() {
    if (locked || !started || paused || listening) return;
    repeats++;
    ask();
    if (repeats >= 2) {
      const el = stage.querySelector(`[data-id="${target.id}"]`);
      if (el) retrigger(el, 'hint');
    }
  }
  function retrigger(el, cls) { el.classList.remove('shake', 'boing', 'hint'); void el.offsetWidth; el.classList.add(cls); }

  function onTap(c, el) {
    if (!started || locked || paused || listening) return;
    Snd.ctx();
    if (settings.mode === 'free') {
      retrigger(el, 'boing'); blip(COLORS.indexOf(c));
      speakThenWake([{ key: 'n:' + c.id, text: cap(c.id) + '!' }]);
      return;
    }
    if (c.id === target.id) return correct(el);
    // Wrong tap: a gentle "no", then the same question again. Never name the tapped color.
    locked = true;
    clearTimeout(idleTimer);
    retrigger(el, 'shake'); boop();
    setTimeout(() => {
      if (paused) return;
      locked = false; repeats = 0;
      ask();
    }, 650);
  }

  const CELEBRATE_MS = 3000;
  function correct(el) {
    locked = true; clearTimeout(idleTimer); hush();
    stage.querySelectorAll('.shape-btn').forEach(b => b.classList.add(b === el ? 'win' : 'dim'));

    const cel = $('celebrate'), inner = $('celebrateInner'), img = $('clapImg');
    crayonText($('yay'), 'Yay! Correct!', COLORS.filter(x => !['yellow', 'black', 'brown'].includes(x.id)));
    img.src = 'assets/clap.webp?' + Date.now(); // restart the animation from the first frame
    cel.hidden = false;
    inner.classList.remove('go'); void inner.offsetWidth; inner.classList.add('go');

    chime();
    applause(2.6);
    Voice.say([{ key: 'yay:1', text: 'Yay! Correct!' }]);
    confetti(settings.colors.map(id => byId[id].hex));

    celebrateT = setTimeout(endCelebration, CELEBRATE_MS);
  }
  function endCelebration() {
    clearTimeout(celebrateT);
    $('celebrate').hidden = true; $('celebrateInner').classList.remove('go');
    stopConfetti();
    if (settings.mode === 'learn' && !focusColor()) learnIdx = (learnIdx + 1) % settings.colors.length;
    newRound();
  }

  // ---------- start, pause, resume ----------
  crayonText($('logo'), 'Colors!', COLORS.filter(x => x.id !== 'black' && x.id !== 'brown'));
  async function keepAwake() { try { await navigator.wakeLock.request('screen'); } catch (e) {} }
  function goFullscreen() {
    try { const p = document.documentElement.requestFullscreen && document.documentElement.requestFullscreen({ navigationUI: 'hide' }); if (p && p.catch) p.catch(() => {}); } catch (e) {}
  }
  $('play').addEventListener('click', () => {
    Snd.ctx(); goFullscreen(); keepAwake();
    $('start').hidden = true;
    started = true;
    newRound();
  });

  function pause() {
    if (!started || paused) return;
    paused = true;
    clearTimeout(idleTimer);
    hush(); Voice.stop(); stopSounds();
    if (!$('celebrate').hidden) {   // paused mid-celebration: skip to a fresh round on resume
      clearTimeout(celebrateT);
      $('celebrate').hidden = true; $('celebrateInner').classList.remove('go');
      stopConfetti();
      if (settings.mode === 'learn' && !focusColor()) learnIdx = (learnIdx + 1) % settings.colors.length;
      resumeNewRound = true;
    }
    $('paused').hidden = false;
  }
  function resume() {
    Snd.ctx(); goFullscreen(); keepAwake();
    $('paused').hidden = true;
    paused = false;
    if (resumeNewRound) { resumeNewRound = false; newRound(); return; }
    locked = false; repeats = 0;
    ask();
  }
  $('resume').addEventListener('click', resume);
  $('repeat').addEventListener('click', () => { if (started && !locked && !paused && !listening) { Snd.ctx(); repeats = 0; ask(); } });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      if (started && $('settings').hidden && $('recorder').hidden) pause();
      else { clearTimeout(idleTimer); Voice.stop(); }
    }
  });
  document.addEventListener('contextmenu', e => e.preventDefault());
  function onResize() { stopConfetti(); sizeCanvas(); layout(); }
  addEventListener('resize', onResize);
  addEventListener('orientationchange', onResize);

  // ---------- press-and-hold buttons (pause, settings) ----------
  function holdButton(btn, action) {
    let t = 0;
    const cancel = () => { clearTimeout(t); btn.classList.remove('holding'); };
    btn.addEventListener('pointerdown', e => {
      e.preventDefault(); btn.classList.add('holding');
      t = setTimeout(() => { cancel(); action(); }, 1200);
    });
    ['pointerup', 'pointerleave', 'pointercancel'].forEach(ev => btn.addEventListener(ev, cancel));
    btn.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); action(); } });
  }
  holdButton($('pause'), pause);
  holdButton($('gear'), openSettings);

  // ---------- grown-up settings ----------
  function voiceStatus() {
    const need = requiredKeys(), have = need.filter(k => Voice.has(k)).length;
    return { need: need.length, have };
  }
  function paintSettings() {
    for (const [group, key] of [['setMode', 'mode'], ['setCount', 'count'], ['setKind', 'kind']]) {
      $(group).querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === String(settings[key]))));
    }
    $('setColors').querySelectorAll('.chip').forEach(b => b.setAttribute('aria-pressed', String(settings.colors.includes(b.dataset.v))));
    // Focus color: "Any" plus one chip per color that's turned on.
    const f = focusColor();
    const fr = $('setFocus');
    fr.innerHTML = '';
    [null, ...settings.colors].forEach(id => {
      const b = document.createElement('button');
      b.className = 'sketchy fchip';
      b.id = 'focus-' + (id || 'any');
      b.innerHTML = id ? `<i style="--c:${byId[id].hex}"></i>${id}` : 'Any';
      b.setAttribute('aria-pressed', String(id === f));
      b.addEventListener('click', () => { settings.focus = id; save(); paintSettings(); });
      fr.appendChild(b);
    });
    const n = settings.colors.length;
    $('colorNote').textContent = n < settings.count
      ? `Only ${n} colors are on, so ${n} shapes will show. Turn on more colors to show ${settings.count}.`
      : `${n} colors on. Keep at least 2.`;
    const v = voiceStatus();
    $('voiceNote').textContent = v.have === v.need
      ? `All ${v.need} phrases are recorded in your voice.`
      : v.have
        ? `${v.have} of ${v.need} phrases recorded. The rest use the tablet's voice for now.`
        : `Nothing recorded yet, so the game uses the tablet's voice.`;
  }
  COLORS.forEach(c => {
    const b = document.createElement('button');
    b.className = 'chip sketchy'; b.id = 'color-' + c.id; b.dataset.v = c.id;
    b.innerHTML = `<i style="--c:${c.hex}"></i>${c.id}`;
    b.addEventListener('click', () => {
      const on = settings.colors.includes(c.id);
      if (on && settings.colors.length <= 2) return;
      settings.colors = COLORS.map(x => x.id).filter(x => (x === c.id ? !on : settings.colors.includes(x)));
      if (!focusColor()) settings.focus = null;
      save(); paintSettings();
    });
    $('setColors').appendChild(b);
  });
  for (const [group, key] of [['setMode', 'mode'], ['setCount', 'count'], ['setKind', 'kind']]) {
    $(group).addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return;
      settings[key] = key === 'count' ? Number(b.dataset.v) : b.dataset.v;
      save(); paintSettings();
    });
  }
  function openSettings() {
    clearTimeout(idleTimer); locked = true;
    hush(); Voice.stop();
    paintSettings(); $('settings').hidden = false;
  }
  $('done').addEventListener('click', () => {
    $('settings').hidden = true;
    learnIdx = 0;
    newRound(!started);
  });

  // ---------- recorder ----------
  function requiredKeys() {
    const keys = ['yay:1', 'tap'];
    settings.colors.forEach(id => keys.push('q:' + id, 'n:' + id));
    return keys;
  }
  function phraseList() {
    const rows = [{ section: 'Correct answer' }, { key: 'yay:1', html: 'Yay! Correct!' }, { section: 'Colors' }];
    settings.colors.forEach(id => {
      const c = byId[id];
      rows.push({ key: 'q:' + id, html: `Where is <b style="--c:${c.ink}">${id}</b>?` });
      rows.push({ key: 'n:' + id, html: `<b style="--c:${c.ink}">${cap(id)}!</b>` });
    });
    rows.push({ section: 'Free play' }, { key: 'tap', html: 'Tap a color!' });
    return rows;
  }
  const ICON = {
    rec: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="7" fill="currentColor"/></svg>',
    stop: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor"/></svg>',
    play: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l10.5-6.5z" fill="currentColor"/></svg>',
    tick: '<svg class="tick" viewBox="0 0 24 24" aria-hidden="true"><path d="M4.5 12.5l5 5 10-11" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  };
  let recordingRow = null;

  function showRecError(msg) { const e = $('recError'); e.textContent = msg; e.hidden = !msg; }
  function paintRecorder() {
    const list = $('recList');
    list.innerHTML = '';
    for (const r of phraseList()) {
      if (r.section) {
        const h = document.createElement('div'); h.className = 'rec-section'; h.textContent = r.section; list.appendChild(h);
        continue;
      }
      const row = document.createElement('div');
      row.className = 'rec-row'; row.dataset.key = r.key;
      const has = Voice.has(r.key);
      row.innerHTML = `
        <span class="phrase">${r.html}</span>
        <button class="rbtn rec sketchy" id="rec-${r.key.replace(':', '-')}" aria-label="Record">${ICON.rec}</button>
        <button class="rbtn play-clip sketchy" aria-label="Play" ${has ? '' : 'disabled'}>${ICON.play}</button>
        ${has ? ICON.tick : ICON.tick.replace('class="tick"', 'class="tick missing"')}`;
      row.querySelector('.rec').addEventListener('click', () => toggleRec(r.key, row));
      row.querySelector('.play-clip').addEventListener('click', () => Voice.playKey(r.key));
      list.appendChild(row);
    }
    const v = voiceStatus();
    const badge = $('recCount');
    badge.textContent = `${v.have} of ${v.need} recorded`;
    badge.classList.toggle('full', v.have === v.need);
  }
  async function toggleRec(key, row) {
    showRecError('');
    if (recordingRow === row) { Voice.stopRec(); return; }
    if (recordingRow) return; // one at a time
    const btn = row.querySelector('.rec');
    try {
      recordingRow = row;
      btn.classList.add('on'); btn.innerHTML = ICON.stop; btn.setAttribute('aria-label', 'Stop');
      await Voice.startRec(key, (ok, err) => {
        recordingRow = null;
        if (!ok) showRecError(err === 'silent'
          ? "That one came out silent. Check the tablet isn't muted and try again a little closer."
          : "Couldn't save that recording. Try again.");
        paintRecorder();
        if (ok) Voice.playKey(key);
      });
    } catch (e) {
      recordingRow = null;
      paintRecorder();
      showRecError(e && e.name === 'NotAllowedError'
        ? 'The microphone is blocked. Allow it for this page in Chrome (tap the icon left of the address), then try again.'
        : "Couldn't start the microphone. Make sure no other app is using it.");
    }
  }
  $('openRecorder').addEventListener('click', () => {
    $('settings').hidden = true;
    $('recorder').hidden = false;
    showRecError(Voice.canRecord() ? '' :
      'Recording needs the game to be opened from its https address. The game still works with the tablet voice.');
    paintRecorder();
  });
  $('recDone').addEventListener('click', () => {
    Voice.stopRec(); Voice.releaseMic(); Voice.stop();
    $('recorder').hidden = true;
    openSettings();
  });

  // First frame: a real board behind the Play button. Load saved clips in the background.
  newRound(true);
  Voice.init();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
})();
