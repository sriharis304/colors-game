// Sound and voice: one shared AudioContext, recorded clips in IndexedDB,
// and a fallback to the device's text-to-speech for anything not recorded yet.
(() => {
  // ---------- audio context ----------
  let ctx = null, master = null;
  function getCtx() {
    if (!ctx) {
      const C = window.AudioContext || window.webkitAudioContext;
      if (!C) return null;
      ctx = new C();
      master = ctx.createGain();
      master.gain.value = 1;
      master.connect(ctx.destination);
    }
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    return ctx;
  }
  window.Snd = { ctx: getCtx, out: () => (getCtx(), master) };

  // ---------- storage (IndexedDB) ----------
  const DB = 'colorgame-voice', ST = 'clips';
  let dbp = null;
  function idb() {
    if (!dbp) dbp = new Promise((res, rej) => {
      const r = indexedDB.open(DB, 1);
      r.onupgradeneeded = () => r.result.createObjectStore(ST);
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
    return dbp;
  }
  async function idbAll() {
    const db = await idb();
    return new Promise((res, rej) => {
      const out = [];
      const rq = db.transaction(ST).objectStore(ST).openCursor();
      rq.onsuccess = () => { const c = rq.result; if (c) { out.push([c.key, c.value]); c.continue(); } else res(out); };
      rq.onerror = () => rej(rq.error);
    });
  }
  async function idbWrite(fn) {
    const db = await idb();
    return new Promise((res, rej) => {
      const tx = db.transaction(ST, 'readwrite');
      fn(tx.objectStore(ST));
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error);
    });
  }

  const buffers = new Map();
  async function init() {
    const c = getCtx();
    if (!c) return;
    try {
      for (const [key, blob] of await idbAll()) {
        try { buffers.set(key, await c.decodeAudioData(await blob.arrayBuffer())); } catch (e) {}
      }
    } catch (e) {}
  }

  // ---------- text-to-speech fallback ----------
  let ttsVoice = null;
  function pickVoice() {
    const vs = speechSynthesis.getVoices();
    ttsVoice = vs.find(v => /^en[-_]US/i.test(v.lang) && /google|samantha|female/i.test(v.name))
            || vs.find(v => /^en[-_]US/i.test(v.lang))
            || vs.find(v => /^en/i.test(v.lang)) || null;
  }
  if ('speechSynthesis' in window) { pickVoice(); speechSynthesis.onvoiceschanged = pickVoice; }

  function tts(text, my) {
    return new Promise(res => {
      if (!('speechSynthesis' in window) || my !== token) return res();
      let done = false;
      const fin = () => { if (!done) { done = true; res(); } };
      try {
        const u = new SpeechSynthesisUtterance(text);
        if (ttsVoice) u.voice = ttsVoice;
        u.lang = ttsVoice ? ttsVoice.lang : 'en-US';
        u.rate = 0.85; u.pitch = 1.15;
        u.onend = fin; u.onerror = fin;
        speechSynthesis.speak(u);
      } catch (e) { fin(); }
      setTimeout(fin, 1500 + text.length * 110);
    });
  }

  // ---------- playback ----------
  let token = 0, current = null;
  function stop() {
    token++;
    if (current) { try { current.stop(); } catch (e) {} current = null; }
    try { speechSynthesis.cancel(); } catch (e) {}
  }
  function playBuf(buf, my) {
    return new Promise(res => {
      const c = getCtx();
      if (!c || my !== token) return res();
      const s = c.createBufferSource();
      s.buffer = buf;
      s.connect(master);
      s.onended = () => { if (current === s) current = null; res(); };
      current = s;
      s.start();
    });
  }
  function pick(keys) {
    const have = [].concat(keys).filter(k => buffers.has(k));
    return have.length ? have[Math.floor(Math.random() * have.length)] : null;
  }
  // parts: [{ key: 'q:blue' | ['yay:1','yay:2'], text: 'Where is blue?' }, ...]
  async function say(parts) {
    stop();
    const my = token;
    for (const p of parts) {
      if (my !== token) return;
      const k = pick(p.key);
      if (k) await playBuf(buffers.get(k), my);
      else await tts(p.text, my);
    }
  }

  // ---------- recording ----------
  let stream = null, rec = null, recTimer = 0;
  const canRecord = () => !!(window.isSecureContext && navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.MediaRecorder);

  async function ensureMic() {
    if (stream) return stream;
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
    return stream;
  }
  function releaseMic() {
    if (rec && rec.state === 'recording') rec.stop();
    if (stream) stream.getTracks().forEach(t => t.stop());
    stream = null;
  }

  // Trim quiet start/end and even out loudness.
  function processClip(raw) {
    const c = getCtx();
    const n = raw.length, ch = raw.numberOfChannels;
    const mono = new Float32Array(n);
    for (let i = 0; i < ch; i++) { const d = raw.getChannelData(i); for (let j = 0; j < n; j++) mono[j] += d[j] / ch; }
    let peak = 0;
    for (let j = 0; j < n; j++) peak = Math.max(peak, Math.abs(mono[j]));
    if (peak < 0.003) throw new Error('silent');
    const thr = Math.max(0.012, peak * 0.1);
    let a = 0, b = n - 1;
    while (a < n && Math.abs(mono[a]) < thr) a++;
    while (b > a && Math.abs(mono[b]) < thr) b--;
    const sr = raw.sampleRate;
    a = Math.max(0, a - Math.round(sr * 0.06));
    b = Math.min(n - 1, b + Math.round(sr * 0.15));
    const len = b - a + 1;
    const gain = Math.min(0.9 / peak, 8);
    const out = c.createBuffer(1, len, sr);
    const o = out.getChannelData(0);
    const fade = Math.min(Math.round(sr * 0.01), len >> 2);
    for (let j = 0; j < len; j++) {
      let v = mono[a + j] * gain;
      if (j < fade) v *= j / fade;
      if (j > len - fade) v *= (len - j) / fade;
      o[j] = v;
    }
    return out;
  }
  function toWav(buf) {
    const d = buf.getChannelData(0), sr = buf.sampleRate, n = d.length;
    const ab = new ArrayBuffer(44 + n * 2), v = new DataView(ab);
    const w = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
    w(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); w(8, 'WAVE'); w(12, 'fmt ');
    v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, sr, true); v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
    w(36, 'data'); v.setUint32(40, n * 2, true);
    for (let i = 0; i < n; i++) { const s = Math.max(-1, Math.min(1, d[i])); v.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true); }
    return new Blob([ab], { type: 'audio/wav' });
  }

  // Starts recording `key`. onDone(ok, errorCode) runs after the clip is processed and saved.
  async function startRec(key, onDone) {
    await ensureMic();
    stop();
    getCtx();
    const chunks = [];
    const r = new MediaRecorder(stream);
    rec = r;
    r.ondataavailable = e => { if (e.data && e.data.size) chunks.push(e.data); };
    r.onstop = async () => {
      clearTimeout(recTimer);
      if (rec === r) rec = null;
      try {
        const blob = new Blob(chunks, { type: r.mimeType || 'audio/webm' });
        const raw = await getCtx().decodeAudioData(await blob.arrayBuffer());
        const buf = processClip(raw);
        buffers.set(key, buf);
        await idbWrite(st => st.put(toWav(buf), key));
        onDone(true);
      } catch (e) {
        onDone(false, e && e.message === 'silent' ? 'silent' : 'failed');
      }
    };
    r.start();
    recTimer = setTimeout(stopRec, 5000);
  }
  function stopRec() { if (rec && rec.state === 'recording') rec.stop(); }
  const isRecording = () => !!(rec && rec.state === 'recording');

  async function remove(key) {
    buffers.delete(key);
    try { await idbWrite(st => st.delete(key)); } catch (e) {}
  }
  function playKey(key) {
    stop();
    const my = token;
    return buffers.has(key) ? playBuf(buffers.get(key), my) : Promise.resolve();
  }

  window.Voice = {
    init, say, stop, playKey, has: k => buffers.has(k),
    canRecord, startRec, stopRec, isRecording, releaseMic, remove,
  };
})();
