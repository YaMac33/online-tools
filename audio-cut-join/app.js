(() => {
  'use strict';
  const $ = s => document.querySelector(s);
  const BASE_RATE = 44100;   // 読み込み・表示用のサンプリングレート
  const PEAK_BLOCK = 256;    // 波形表示用のまとめ単位（サンプル数）

  /** 読み込んだファイル @type {Map<number,{id,file,name,buffer:AudioBuffer,rate,duration,pmin:Float32Array,pmax:Float32Array}>} */
  const sources = new Map();
  /** 並び順のクリップ @type {{id,srcId,start,end,ph,v0,v1}[]} */
  let clips = [];
  let selId = null, seq = 0, busy = false;

  // ===================== ユーティリティ =====================
  function fmt(t, d = 2) {
    if (!isFinite(t)) t = 0;
    const neg = t < 0; t = Math.abs(t);
    const p = Math.pow(10, d);
    t = Math.round(t * p) / p;
    const h = Math.floor(t / 3600), m = Math.floor(t % 3600 / 60), s = t % 60;
    const ss = s.toFixed(d).padStart(d ? d + 3 : 2, '0');
    return (neg ? '-' : '') + (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + ss;
  }
  function parseTime(str) {
    const parts = String(str).trim().replace(/：/g, ':').split(':');
    if (parts.length > 3 || parts.some(p => p === '' || isNaN(+p))) return NaN;
    return parts.reduce((acc, p) => acc * 60 + +p, 0);
  }
  function fmtSize(n) {
    return n >= 1073741824 ? (n / 1073741824).toFixed(2) + ' GB'
         : n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.ceil(n / 1024) + ' KB';
  }
  function esc(s) { return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
  const tick = () => new Promise(r => setTimeout(r, 0));
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const css = name => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const selClip = () => clips.find(c => c.id === selId) || null;
  const srcOf = c => sources.get(c.srcId);
  const clipDur = c => Math.max(0, c.end - c.start);

  // ===================== ファイル読み込み =====================
  const drop = $('#drop'), fileInput = $('#file');
  drop.addEventListener('click', () => fileInput.click());
  drop.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileInput.click(); } });
  fileInput.addEventListener('change', () => { addFiles([...fileInput.files]); fileInput.value = ''; });
  // ページのどこにドロップしても追加できるようにする（並べ替えのドラッグは除く）
  let dragDepth = 0;
  const isFileDrag = e => e.dataTransfer && [...e.dataTransfer.types].includes('Files');
  window.addEventListener('dragenter', e => { if (isFileDrag(e)) { dragDepth++; document.body.classList.add('dragging'); } });
  window.addEventListener('dragleave', e => { if (isFileDrag(e) && --dragDepth <= 0) { dragDepth = 0; document.body.classList.remove('dragging'); } });
  window.addEventListener('dragover', e => e.preventDefault());
  window.addEventListener('drop', e => {
    e.preventDefault(); dragDepth = 0; document.body.classList.remove('dragging');
    if (isFileDrag(e) && e.dataTransfer.files.length) addFiles([...e.dataTransfer.files]);
  });

  async function decodeFile(file, rate) {
    const buf = await file.arrayBuffer();
    const ctx = new OfflineAudioContext(1, 1, rate); // 指定レートに自動変換してデコード
    return await ctx.decodeAudioData(buf);
  }

  function buildPeaks(buf) {
    const n = Math.ceil(buf.length / PEAK_BLOCK);
    const pmin = new Float32Array(n), pmax = new Float32Array(n);
    const chs = [];
    for (let i = 0; i < Math.min(2, buf.numberOfChannels); i++) chs.push(buf.getChannelData(i));
    for (let b = 0; b < n; b++) {
      let lo = 0, hi = 0;
      const s = b * PEAK_BLOCK, e = Math.min(buf.length, s + PEAK_BLOCK);
      for (const d of chs) for (let i = s; i < e; i++) { const v = d[i]; if (v < lo) lo = v; else if (v > hi) hi = v; }
      pmin[b] = lo; pmax[b] = hi;
    }
    return { pmin, pmax };
  }

  async function addFiles(files) {
    const msg = $('#loading');
    for (const [i, file] of files.entries()) {
      msg.innerHTML = `読み込み中（${i + 1}/${files.length}）：${esc(file.name)}`;
      await tick();
      try {
        const buffer = await decodeFile(file, BASE_RATE);
        const id = ++seq;
        sources.set(id, { id, file, name: file.name, buffer, rate: buffer.sampleRate, duration: buffer.duration, ...buildPeaks(buffer) });
        const clip = newClip(id, 0, buffer.duration);
        clips.push(clip);
        if (selId === null) selId = clip.id;
        if (clips.length === 1) $('#oName').value = file.name.replace(/\.[^.]+$/, '') + '_編集';
        renderList(); renderEditor();
      } catch (err) {
        console.error(err);
        msg.innerHTML = `<span class="ng">読み込めませんでした：${esc(file.name)}（音声がない、または未対応の形式の可能性があります）</span>`;
        await new Promise(r => setTimeout(r, 2500));
      }
    }
    if (!/ng/.test(msg.innerHTML)) msg.textContent = '';
  }

  function newClip(srcId, start, end) {
    return { id: ++seq, srcId, start, end, ph: start, v0: 0, v1: sources.get(srcId).duration };
  }

  // ===================== クリップ一覧 =====================
  const listEl = $('#clips');
  function renderList() {
    if (!clips.length) {
      listEl.innerHTML = '<div class="empty">ファイルを追加すると、ここにクリップが並びます</div>';
    } else {
      listEl.innerHTML = clips.map((c, i) => {
        const s = srcOf(c);
        const whole = c.start <= 0.0001 && c.end >= s.duration - 0.0001;
        return `<div class="clip ${c.id === selId ? 'sel' : ''}" draggable="true" data-id="${c.id}">
          <span class="grip" title="ドラッグで並べ替え">⋮⋮</span>
          <span class="no">${i + 1}</span>
          <span class="cname">${esc(s.name)}<small>${whole ? 'ファイル全体' : fmt(c.start, 1) + ' 〜 ' + fmt(c.end, 1)}</small></span>
          <span class="clen">${fmt(clipDur(c), 1)}</span>
          <span class="cbtns">
            <button class="icon" data-act="up" title="上へ" ${i === 0 ? 'disabled' : ''}>↑</button>
            <button class="icon" data-act="down" title="下へ" ${i === clips.length - 1 ? 'disabled' : ''}>↓</button>
            <button class="icon" data-act="del" title="削除">×</button>
          </span>
        </div>`;
      }).join('');
    }
    updateTotal();
  }

  listEl.addEventListener('click', e => {
    const row = e.target.closest('.clip'); if (!row) return;
    const id = +row.dataset.id, i = clips.findIndex(c => c.id === id);
    const act = e.target.closest('button')?.dataset.act;
    if (act === 'up' && i > 0) [clips[i - 1], clips[i]] = [clips[i], clips[i - 1]];
    else if (act === 'down' && i < clips.length - 1) [clips[i + 1], clips[i]] = [clips[i], clips[i + 1]];
    else if (act === 'del') { removeClip(id); return; }
    else if (!act) { if (selId !== id) { stopPlay(); selId = id; renderEditor(); } }
    renderList();
  });

  function removeClip(id) {
    if (play && (play.kind === 'all' || play.clip?.id === id)) stopPlay();
    const i = clips.findIndex(c => c.id === id); if (i < 0) return;
    const [c] = clips.splice(i, 1);
    if (!clips.some(x => x.srcId === c.srcId)) sources.delete(c.srcId); // 使われなくなったファイルはメモリから解放
    if (selId === id) selId = clips[Math.min(i, clips.length - 1)]?.id ?? null;
    renderList(); renderEditor();
  }

  // ドラッグで並べ替え
  let dragId = null;
  listEl.addEventListener('dragstart', e => {
    const row = e.target.closest('.clip'); if (!row) return;
    dragId = +row.dataset.id; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', 'clip');
  });
  listEl.addEventListener('dragover', e => {
    if (dragId === null) return;
    e.preventDefault();
    listEl.querySelectorAll('.dragover').forEach(r => r.classList.remove('dragover'));
    e.target.closest('.clip')?.classList.add('dragover');
  });
  listEl.addEventListener('drop', e => {
    if (dragId === null) return;
    e.preventDefault(); e.stopPropagation();
    const row = e.target.closest('.clip');
    const from = clips.findIndex(c => c.id === dragId);
    if (row && from >= 0) {
      const [c] = clips.splice(from, 1);
      const to = clips.findIndex(x => x.id === +row.dataset.id);
      clips.splice(to < 0 ? clips.length : to, 0, c);
    }
    dragId = null; renderList();
  });
  listEl.addEventListener('dragend', () => { dragId = null; listEl.querySelectorAll('.dragover').forEach(r => r.classList.remove('dragover')); });

  // ===================== 書き出し設定・合計 =====================
  const oFmt = $('#oFmt'), oBitrate = $('#oBitrate'), oCh = $('#oCh'), oRate = $('#oRate'), oGap = $('#oGap'), oFade = $('#oFade');
  const PRESETS = {
    voice: { fmt: 'mp3', bitrate: 64, ch: 1, rate: 22050 },
    std:   { fmt: 'mp3', bitrate: 128, ch: 2, rate: 44100 },
    high:  { fmt: 'mp3', bitrate: 256, ch: 2, rate: 44100 },
  };
  document.querySelectorAll('[data-preset]').forEach(b => b.addEventListener('click', () => {
    const p = PRESETS[b.dataset.preset];
    oFmt.value = p.fmt; oBitrate.value = p.bitrate; oCh.value = p.ch; oRate.value = p.rate; updateTotal();
  }));
  [oFmt, oBitrate, oCh, oRate, oGap, oFade].forEach(el => el.addEventListener('input', updateTotal));

  function getSettings() {
    const rate = +oRate.value;
    let bitrate = +oBitrate.value;
    if (rate < 32000 && bitrate > 160) bitrate = 160; // MPEG-2は最大160kbps
    return { fmt: oFmt.value, bitrate, channels: +oCh.value, rate,
      gap: clamp(+oGap.value || 0, 0, 60), fade: +oFade.value };
  }
  function totalDuration(gap = getSettings().gap) {
    return clips.reduce((a, c) => a + clipDur(c), 0) + gap * Math.max(0, clips.length - 1);
  }
  function updateTotal() {
    const s = getSettings(), T = totalDuration(s.gap);
    $('#total').innerHTML = clips.length ? `合計 <b>${fmt(T, 1)}</b>（${clips.length} クリップ）` : '';
    oBitrate.disabled = s.fmt !== 'mp3' || busy;
    const bytes = s.fmt === 'mp3' ? T * s.bitrate * 1000 / 8 : T * s.rate * s.channels * 2;
    let est = clips.length ? `出力サイズの目安：約 ${fmtSize(bytes)}` : '';
    if (s.fmt === 'mp3' && s.bitrate !== +oBitrate.value) est += `（このサンプリングレートでは ${s.bitrate} kbps で出力されます）`;
    $('#estimate').textContent = est;
    $('#bExport').disabled = busy || !clips.length || T <= 0;
  }

  // ===================== 再生 =====================
  let actx = null, play = null, raf = 0;
  function ac() {
    if (!actx) actx = new (window.AudioContext || window.webkitAudioContext)();
    if (actx.state === 'suspended') actx.resume();
    return actx;
  }
  function curPos() { return play ? play.from + (actx.currentTime - play.t0) : 0; }

  function stopPlay() {
    if (!play) return;
    if (play.kind === 'clip') play.clip.ph = clamp(curPos(), play.clip.start, play.clip.end);
    const nodes = play.nodes; play = null;
    nodes.forEach(n => { try { n.stop(); } catch (e) {} });
    cancelAnimationFrame(raf);
    $('#prevStatus').textContent = '';
    listEl.querySelectorAll('.playing').forEach(r => r.classList.remove('playing'));
    drawWave();
  }

  function playClipRange(clip, from, to, resetTo) {
    stopPlay();
    if (to - from < 0.01) return;
    const ctx = ac(), n = ctx.createBufferSource();
    n.buffer = srcOf(clip).buffer; n.connect(ctx.destination);
    const t0 = ctx.currentTime + 0.03;
    n.start(t0, from, to - from);
    const me = { kind: 'clip', clip, nodes: [n], t0, from, to };
    play = me;
    n.onended = () => { if (play === me) { play = null; clip.ph = resetTo ?? to; cancelAnimationFrame(raf); drawWave(); } };
    loop();
  }

  function playAll() {
    stopPlay();
    if (!clips.length) return;
    const { gap, fade } = getSettings();
    const ctx = ac(), nodes = [], marks = [];
    let t = ctx.currentTime + 0.05;
    const t0 = t;
    for (const c of clips) {
      const d = clipDur(c); if (d <= 0) continue;
      const n = ctx.createBufferSource(), g = ctx.createGain();
      n.buffer = srcOf(c).buffer; n.connect(g); g.connect(ctx.destination);
      const f = Math.min(fade, d / 2);
      if (f > 0) {
        g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(1, t + f);
        g.gain.setValueAtTime(1, t + d - f); g.gain.linearRampToValueAtTime(0, t + d);
      }
      n.start(t, c.start, d);
      marks.push({ id: c.id, s: t - t0, e: t - t0 + d });
      nodes.push(n); t += d + gap;
    }
    const me = { kind: 'all', nodes, t0, from: 0, total: t - gap - t0, marks };
    play = me;
    nodes[nodes.length - 1].onended = () => { if (play === me) stopPlay(); };
    loop();
  }

  function loop() {
    cancelAnimationFrame(raf);
    const step = () => {
      if (!play) return;
      const pos = curPos();
      if (play.kind === 'clip') {
        const c = play.clip;
        c.ph = clamp(pos, play.from, play.to);
        if (c.id === selId) {
          const span = c.v1 - c.v0, s = srcOf(c);
          if (c.ph > c.v1 || c.ph < c.v0) { c.v0 = clamp(c.ph - span * 0.05, 0, s.duration - span); c.v1 = c.v0 + span; }
          drawWave();
        }
      } else {
        const p = Math.max(0, pos);
        const m = play.marks.find(m => p >= m.s && p < m.e);
        $('#prevStatus').textContent = `${fmt(Math.min(p, play.total), 1)} / ${fmt(play.total, 1)}` + (m ? `（${clips.findIndex(c => c.id === m.id) + 1} 番目）` : '');
        listEl.querySelectorAll('.clip').forEach(r => r.classList.toggle('playing', !!m && +r.dataset.id === m.id));
      }
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
  }

  $('#bPrev').addEventListener('click', playAll);
  $('#bPrevStop').addEventListener('click', stopPlay);
  $('#bPlay').addEventListener('click', () => {
    const c = selClip(); if (!c) return;
    if (play && play.kind === 'clip' && play.clip === c) { stopPlay(); return; }
    const from = (c.ph >= c.start && c.ph < c.end - 0.05) ? c.ph : c.start;
    playClipRange(c, from, c.end, c.start);
  });
  $('#bStop').addEventListener('click', stopPlay);
  $('#bHead').addEventListener('click', () => { const c = selClip(); if (c) playClipRange(c, c.start, Math.min(c.end, c.start + 3), c.start); });
  $('#bTail').addEventListener('click', () => { const c = selClip(); if (c) playClipRange(c, Math.max(c.start, c.end - 3), c.end, c.end); });

  document.addEventListener('keydown', e => {
    if (e.code !== 'Space') return;
    if (/^(INPUT|SELECT|TEXTAREA|BUTTON)$/.test(e.target.tagName)) return;
    if (!selClip() && !play) return;
    e.preventDefault();
    if (play) stopPlay(); else $('#bPlay').click();
  });

  // ===================== 波形エディタ =====================
  const editor = $('#editor'), cv = $('#wave'), g2 = cv.getContext('2d'), pan = $('#pan');
  const iStart = $('#iStart'), iEnd = $('#iEnd');
  const RULER = 18;
  let wfCache = { key: '', canvas: document.createElement('canvas') };

  function renderEditor() {
    const c = selClip();
    editor.hidden = !c;
    if (!c) return;
    const s = srcOf(c);
    $('#eName').textContent = `${clips.indexOf(c) + 1}. ${s.name}`;
    updateEditorFields();
    wfCache.key = '';
    drawWave();
  }

  function updateEditorFields() {
    const c = selClip(); if (!c) return;
    const s = srcOf(c);
    if (document.activeElement !== iStart) iStart.value = fmt(c.start);
    if (document.activeElement !== iEnd) iEnd.value = fmt(c.end);
    $('#eInfo').textContent = `使う長さ ${fmt(clipDur(c), 2)} ／ ファイル全体 ${fmt(s.duration, 2)}`;
  }

  function setRange(c, start, end, { fromInput = false } = {}) {
    const s = srcOf(c);
    start = clamp(start, 0, s.duration); end = clamp(end, 0, s.duration);
    if (end - start < 0.01) { if (fromInput) return false; }
    c.start = Math.min(start, end); c.end = Math.max(start, end);
    if (c.end - c.start < 0.01) c.end = Math.min(s.duration, c.start + 0.01);
    updateEditorFields(); renderList(); drawWave();
    return true;
  }

  function sizeCanvas() {
    const dpr = window.devicePixelRatio || 1, w = cv.clientWidth, h = cv.clientHeight;
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) {
      cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); wfCache.key = '';
    }
    return { w, h, dpr };
  }
  new ResizeObserver(() => drawWave()).observe(cv);

  // 波形本体（表示範囲が変わったときだけ描き直す）
  function renderWaveImage(s, v0, v1, w, h, dpr) {
    const key = [s.id, v0.toFixed(6), v1.toFixed(6), w, h, dpr, css('--wave')].join('|');
    if (wfCache.key === key) return wfCache.canvas;
    const oc = wfCache.canvas; oc.width = Math.round(w * dpr); oc.height = Math.round(h * dpr);
    const x2 = oc.getContext('2d'); x2.setTransform(dpr, 0, 0, dpr, 0, 0); x2.clearRect(0, 0, w, h);
    const top = RULER, hh = h - RULER, mid = top + hh / 2, amp = hh / 2 - 4;
    const rate = s.rate, spp = (v1 - v0) * rate / w;
    const chs = [];
    for (let i = 0; i < Math.min(2, s.buffer.numberOfChannels); i++) chs.push(s.buffer.getChannelData(i));
    x2.fillStyle = css('--wave');
    const len = s.buffer.length;
    for (let x = 0; x < w; x++) {
      const a = Math.floor(v0 * rate + x * spp), b = Math.max(a + 1, Math.floor(v0 * rate + (x + 1) * spp));
      if (a >= len) break;
      let lo = 0, hi = 0;
      if (spp >= PEAK_BLOCK) {
        const b0 = Math.floor(a / PEAK_BLOCK), b1 = Math.min(s.pmin.length, Math.ceil(b / PEAK_BLOCK));
        for (let k = b0; k < b1; k++) { if (s.pmin[k] < lo) lo = s.pmin[k]; if (s.pmax[k] > hi) hi = s.pmax[k]; }
      } else {
        const e = Math.min(len, b);
        for (const d of chs) for (let i = Math.max(0, a); i < e; i++) { const v = d[i]; if (v < lo) lo = v; if (v > hi) hi = v; }
      }
      const y1 = mid - hi * amp, y2 = mid - lo * amp;
      x2.fillRect(x, y1, 1, Math.max(1, y2 - y1));
    }
    wfCache.key = key;
    return oc;
  }

  function niceStep(span, w) {
    const steps = [0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600];
    const minSec = span * 80 / w;
    return steps.find(s => s >= minSec) || 7200;
  }

  function drawWave() {
    const c = selClip();
    if (!c || editor.hidden) return;
    const s = srcOf(c);
    const { w, h, dpr } = sizeCanvas();
    if (!w) return;
    const v0 = c.v0, v1 = c.v1, span = v1 - v0;
    const X = t => (t - v0) / span * w;
    g2.setTransform(dpr, 0, 0, dpr, 0, 0);
    g2.clearRect(0, 0, w, h);

    // 選択範囲の背景
    const xs = X(c.start), xe = X(c.end);
    g2.fillStyle = css('--sel'); g2.fillRect(xs, RULER, xe - xs, h - RULER);
    // 波形（範囲外は薄く）
    const img = renderWaveImage(s, v0, v1, w, h, dpr);
    g2.save(); g2.beginPath(); g2.rect(xs, 0, xe - xs, h); g2.clip();
    g2.drawImage(img, 0, 0, w, h); g2.restore();
    g2.save(); g2.globalAlpha = 0.28; g2.beginPath();
    g2.rect(0, 0, Math.max(0, xs), h); g2.rect(xe, 0, Math.max(0, w - xe), h); g2.clip();
    g2.drawImage(img, 0, 0, w, h); g2.restore();

    // 目盛り
    g2.fillStyle = css('--muted'); g2.strokeStyle = css('--line');
    g2.font = '10px "Segoe UI",sans-serif'; g2.textBaseline = 'top';
    const st = niceStep(span, w), d = st < 0.1 ? 2 : st < 1 ? 1 : 0;
    g2.beginPath(); g2.moveTo(0, RULER - 0.5); g2.lineTo(w, RULER - 0.5); g2.stroke();
    for (let t = Math.ceil(v0 / st) * st; t <= v1; t += st) {
      const x = Math.round(X(t)) + 0.5;
      g2.beginPath(); g2.moveTo(x, RULER - 5); g2.lineTo(x, RULER); g2.stroke();
      g2.fillText(fmt(t, d), x + 3, 3);
    }

    // 開始・終了ハンドル
    g2.fillStyle = css('--accent');
    for (const x of [xs, xe]) {
      if (x < -2 || x > w + 2) continue;
      g2.fillRect(Math.round(x) - 1, RULER, 2, h - RULER);
      g2.fillRect(Math.round(x) - 5, RULER, 10, 8);
    }
    // 再生位置
    const xp = X(c.ph);
    if (xp >= 0 && xp <= w) {
      g2.fillStyle = css('--ph'); g2.fillRect(Math.round(xp) - 0.5, 0, 1.5, h);
      g2.beginPath(); g2.moveTo(xp - 5, 0); g2.lineTo(xp + 5, 0); g2.lineTo(xp, 6); g2.fill();
    }
    $('#tPh').textContent = fmt(c.ph);
    $('#bPlay').textContent = (play && play.kind === 'clip' && play.clip === c) ? '❚❚ 一時停止' : '▶ 再生';

    // 横スクロール
    const zoomed = span < s.duration - 1e-6;
    pan.hidden = !zoomed;
    if (zoomed) pan.value = Math.round(v0 / (s.duration - span) * 1000);
  }

  function setView(c, v0, v1) {
    const s = srcOf(c), minSpan = Math.max(0.05, 200 / s.rate * 10);
    let span = clamp(v1 - v0, minSpan, s.duration);
    v0 = clamp(v0, 0, s.duration - span);
    c.v0 = v0; c.v1 = v0 + span; drawWave();
  }
  function zoom(factor, center) {
    const c = selClip(); if (!c) return;
    const span = c.v1 - c.v0;
    if (center === undefined) center = (c.ph >= c.v0 && c.ph <= c.v1) ? c.ph : c.v0 + span / 2;
    const r = (center - c.v0) / span, ns = span * factor;
    setView(c, center - ns * r, center - ns * r + ns);
  }
  $('#zIn').addEventListener('click', () => zoom(0.5));
  $('#zOut').addEventListener('click', () => zoom(2));
  $('#zAll').addEventListener('click', () => { const c = selClip(); if (c) setView(c, 0, srcOf(c).duration); });
  $('#zSel').addEventListener('click', () => {
    const c = selClip(); if (!c) return;
    const m = clipDur(c) * 0.04; setView(c, c.start - m, c.end + m);
  });
  pan.addEventListener('input', () => {
    const c = selClip(); if (!c) return;
    const span = c.v1 - c.v0, s = srcOf(c);
    const v0 = +pan.value / 1000 * (s.duration - span); setView(c, v0, v0 + span);
  });
  cv.addEventListener('wheel', e => {
    const c = selClip(); if (!c) return;
    e.preventDefault();
    const r = cv.getBoundingClientRect();
    if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) { // 横スクロール
      const span = c.v1 - c.v0, dv = e.deltaX / r.width * span; setView(c, c.v0 + dv, c.v1 + dv); return;
    }
    const t = c.v0 + (e.clientX - r.left) / r.width * (c.v1 - c.v0);
    zoom(e.deltaY < 0 ? 0.8 : 1.25, t);
  }, { passive: false });

  // マウス操作：ドラッグで範囲選択、端をつかんで調整、クリックで再生位置
  let drag = null;
  cv.addEventListener('pointerdown', e => {
    const c = selClip(); if (!c) return;
    const r = cv.getBoundingClientRect(), x = e.clientX - r.left;
    const T = x => c.v0 + x / r.width * (c.v1 - c.v0);
    const xs = (c.start - c.v0) / (c.v1 - c.v0) * r.width, xe = (c.end - c.v0) / (c.v1 - c.v0) * r.width;
    let mode = 'new';
    if (Math.abs(x - xs) <= 7 && Math.abs(x - xs) <= Math.abs(x - xe)) mode = 'start';
    else if (Math.abs(x - xe) <= 7) mode = 'end';
    drag = { mode, x0: x, t0: T(x), T, moved: false };
    cv.setPointerCapture(e.pointerId);
  });
  cv.addEventListener('pointermove', e => {
    const c = selClip(); if (!c) return;
    const r = cv.getBoundingClientRect(), x = e.clientX - r.left;
    if (!drag) {
      const xs = (c.start - c.v0) / (c.v1 - c.v0) * r.width, xe = (c.end - c.v0) / (c.v1 - c.v0) * r.width;
      cv.style.cursor = (Math.abs(x - xs) <= 7 || Math.abs(x - xe) <= 7) ? 'ew-resize' : 'crosshair';
      return;
    }
    if (Math.abs(x - drag.x0) > 3) drag.moved = true;
    if (!drag.moved) return;
    const t = clamp(drag.T(x), 0, srcOf(c).duration);
    if (drag.mode === 'start') { if (t < c.end - 0.01) { c.start = t; } }
    else if (drag.mode === 'end') { if (t > c.start + 0.01) { c.end = t; } }
    else { c.start = Math.min(drag.t0, t); c.end = Math.max(drag.t0, t); }
    updateEditorFields(); drawWave();
  });
  cv.addEventListener('pointerup', e => {
    const c = selClip(); if (!c || !drag) return;
    if (!drag.moved) {
      const t = clamp(drag.t0, 0, srcOf(c).duration);
      const wasPlaying = play && play.kind === 'clip' && play.clip === c;
      c.ph = t;
      if (wasPlaying) playClipRange(c, clamp(t, c.start, c.end), c.end, c.start); else { stopPlay(); drawWave(); }
    } else {
      if (c.end - c.start < 0.01) c.end = Math.min(srcOf(c).duration, c.start + 0.01);
      c.ph = c.start;
      stopPlay(); renderList(); drawWave();
    }
    drag = null;
  });

  // 時刻の直接入力
  function commitInput(which) {
    const c = selClip(); if (!c) return;
    const el = which === 'start' ? iStart : iEnd;
    const t = parseTime(el.value);
    if (isNaN(t) || !(which === 'start' ? setRange(c, t, c.end, { fromInput: true }) : setRange(c, c.start, t, { fromInput: true }))) {
      el.value = fmt(which === 'start' ? c.start : c.end);
      el.style.borderColor = css('--ng'); setTimeout(() => el.style.borderColor = '', 900);
    } else el.value = fmt(which === 'start' ? c.start : c.end);
  }
  iStart.addEventListener('change', () => commitInput('start'));
  iEnd.addEventListener('change', () => commitInput('end'));
  [iStart, iEnd].forEach(el => el.addEventListener('keydown', e => { if (e.key === 'Enter') el.blur(); }));

  document.querySelectorAll('[data-nudge]').forEach(b => b.addEventListener('click', () => {
    const c = selClip(); if (!c) return;
    const [which, d] = b.dataset.nudge.split(',');
    if (which === 'start') setRange(c, Math.min(c.start + +d, c.end - 0.01), c.end);
    else setRange(c, c.start, Math.max(c.end + +d, c.start + 0.01));
  }));
  $('#bSetStart').addEventListener('click', () => {
    const c = selClip(); if (!c) return;
    if (c.ph >= c.end - 0.01) { alert('現在位置が終了位置より後ろにあります。'); return; }
    setRange(c, c.ph, c.end);
  });
  $('#bSetEnd').addEventListener('click', () => {
    const c = selClip(); if (!c) return;
    if (c.ph <= c.start + 0.01) { alert('現在位置が開始位置より前にあります。'); return; }
    setRange(c, c.start, c.ph);
  });
  $('#bSplit').addEventListener('click', () => {
    const c = selClip(); if (!c) return;
    stopPlay();
    const t = c.ph;
    if (t <= c.start + 0.01 || t >= c.end - 0.01) {
      alert('分割したい位置を、使う範囲（青い部分）の中でクリックしてから押してください。'); return;
    }
    const n = newClip(c.srcId, t, c.end);
    n.v0 = c.v0; n.v1 = c.v1; n.ph = t;
    c.end = t;
    clips.splice(clips.indexOf(c) + 1, 0, n);
    renderList(); renderEditor();
  });
  $('#bDup').addEventListener('click', () => {
    const c = selClip(); if (!c) return;
    stopPlay();
    const n = newClip(c.srcId, c.start, c.end);
    n.v0 = c.v0; n.v1 = c.v1;
    clips.splice(clips.indexOf(c) + 1, 0, n);
    selId = n.id; renderList(); renderEditor();
  });
  $('#bReset').addEventListener('click', () => { const c = selClip(); if (c) { setRange(c, 0, srcOf(c).duration); setView(c, 0, srcOf(c).duration); } });

  // ===================== 書き出し =====================
  window.addEventListener('beforeunload', e => { if (clips.length || busy) { e.preventDefault(); e.returnValue = ''; } });

  let lastUrl = null;
  $('#bExport').addEventListener('click', async () => {
    stopPlay();
    busy = true; updateTotal();
    document.querySelectorAll('button, select, input').forEach(el => { if (!el.disabled) { el.dataset.wasEnabled = '1'; el.disabled = true; } });
    const prog = $('#exportProg'), bar = $('#exportBar'), msg = $('#exportMsg');
    prog.hidden = false; $('#result').innerHTML = '';
    try {
      const blob = await exportAudio(getSettings(), (p, text) => { bar.value = p; msg.textContent = text; });
      if (lastUrl) URL.revokeObjectURL(lastUrl);
      lastUrl = URL.createObjectURL(blob);
      const s = getSettings();
      const name = ($('#oName').value.trim() || '編集済み音声').replace(/[\\/:*?"<>|]/g, '_') + '.' + s.fmt;
      $('#result').innerHTML = `<div class="bar"><a class="dl" href="${lastUrl}" download="${esc(name)}">保存：${esc(name)}</a>
        <span class="ok small">完了 ${fmt(totalDuration(s.gap), 1)} ／ ${fmtSize(blob.size)}</span></div>
        <audio controls src="${lastUrl}"></audio>`;
    } catch (err) {
      console.error(err);
      const m = /memory|allocation/i.test(err && err.message) || err.name === 'RangeError'
        ? 'メモリが不足しました。モノラル・低めのサンプリングレートにするか、他のアプリを閉じて再試行してください。'
        : (err && err.message) || String(err);
      $('#result').innerHTML = `<p class="ng">書き出しに失敗しました：${esc(m)}</p>`;
    } finally {
      prog.hidden = true; busy = false;
      document.querySelectorAll('[data-was-enabled]').forEach(el => { el.disabled = false; delete el.dataset.wasEnabled; });
      renderList(); updateTotal();
    }
  });

  async function exportAudio({ fmt: format, bitrate, channels, rate, gap, fade }, onProgress) {
    const order = clips.filter(c => clipDur(c) > 0);
    // 出力レートと読み込み時のレートが違うファイルは、出力レートで読み直す
    const bufs = new Map();
    const need = [...new Set(order.map(c => c.srcId))];
    for (const [i, id] of need.entries()) {
      const s = sources.get(id);
      if (s.rate === rate) { bufs.set(id, s.buffer); continue; }
      onProgress(0, `サンプリングレートを変換中（${i + 1}/${need.length}）…`); await tick();
      bufs.set(id, await decodeFile(s.file, rate));
    }

    const gapN = Math.round(gap * rate);
    const parts = order.map(c => {
      const b = bufs.get(c.srcId);
      const s0 = clamp(Math.round(c.start * rate), 0, b.length), s1 = clamp(Math.round(c.end * rate), s0, b.length);
      return { b, s0, s1, f: Math.min(Math.round(fade * rate), Math.floor((s1 - s0) / 2)) };
    });
    const totalN = parts.reduce((a, p) => a + p.s1 - p.s0, 0) + gapN * Math.max(0, parts.length - 1);

    const CH = channels;
    const FRAME = 1152 * 20;
    const L = new Int16Array(FRAME), R = new Int16Array(FRAME);
    const out = [];
    let enc = null;
    if (format === 'mp3') enc = new lamejs.Mp3Encoder(CH, rate, bitrate);
    else out.push(wavHeader(totalN, CH, rate));

    const toI16 = v => (v = v < -1 ? -1 : v > 1 ? 1 : v, v < 0 ? v * 0x8000 : v * 0x7FFF);
    const emit = n => {
      const l = n === FRAME ? L : L.subarray(0, n), r = n === FRAME ? R : R.subarray(0, n);
      if (enc) {
        const m = CH === 2 ? enc.encodeBuffer(l, r) : enc.encodeBuffer(l);
        if (m.length) out.push(new Uint8Array(m));
      } else if (CH === 2) {
        const il = new Int16Array(n * 2);
        for (let i = 0; i < n; i++) { il[i * 2] = l[i]; il[i * 2 + 1] = r[i]; }
        out.push(il);
      } else out.push(l.slice());
    };

    let done = 0, last = 0;
    const report = async (label) => {
      const now = performance.now();
      if (now - last > 120) { last = now; onProgress(done / totalN, `${label}… ${Math.floor(done / totalN * 100)}%`); await tick(); }
    };
    const label = format === 'mp3' ? 'MP3に変換中' : 'WAVを作成中';

    for (const [pi, p] of parts.entries()) {
      const { b, s0, s1, f } = p;
      const c0 = b.getChannelData(0), c1 = b.numberOfChannels > 1 ? b.getChannelData(1) : c0;
      const stereoSrc = b.numberOfChannels > 1;
      const len = s1 - s0;
      for (let pos = 0; pos < len; pos += FRAME) {
        const n = Math.min(FRAME, len - pos);
        for (let i = 0; i < n; i++) {
          const k = pos + i, si = s0 + k;
          let gain = 1;
          if (f > 0) { if (k < f) gain = k / f; else if (k >= len - f) gain = (len - 1 - k) / f; }
          if (CH === 2) { L[i] = toI16(c0[si] * gain); R[i] = toI16(c1[si] * gain); }
          else L[i] = toI16((stereoSrc ? (c0[si] + c1[si]) * 0.5 : c0[si]) * gain);
        }
        emit(n); done += n;
        await report(label);
      }
      if (pi < parts.length - 1 && gapN > 0) {
        L.fill(0); R.fill(0);
        for (let pos = 0; pos < gapN; pos += FRAME) { const n = Math.min(FRAME, gapN - pos); emit(n); done += n; await report(label); }
      }
    }
    if (enc) { const m = enc.flush(); if (m.length) out.push(new Uint8Array(m)); }
    bufs.clear();
    onProgress(1, '仕上げ中…');
    return new Blob(out, { type: format === 'mp3' ? 'audio/mpeg' : 'audio/wav' });
  }

  function wavHeader(frames, ch, rate) {
    const dataLen = frames * ch * 2, h = new DataView(new ArrayBuffer(44));
    const str = (o, s) => { for (let i = 0; i < s.length; i++) h.setUint8(o + i, s.charCodeAt(i)); };
    str(0, 'RIFF'); h.setUint32(4, 36 + dataLen, true); str(8, 'WAVE');
    str(12, 'fmt '); h.setUint32(16, 16, true); h.setUint16(20, 1, true); h.setUint16(22, ch, true);
    h.setUint32(24, rate, true); h.setUint32(28, rate * ch * 2, true); h.setUint16(32, ch * 2, true); h.setUint16(34, 16, true);
    str(36, 'data'); h.setUint32(40, dataLen, true);
    return h.buffer;
  }

  updateTotal();
})();
