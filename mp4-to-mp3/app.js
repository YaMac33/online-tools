(() => {
  'use strict';
  const $ = s => document.querySelector(s);
  const drop = $('#drop'), fileInput = $('#file'), list = $('#list');
  const runBtn = $('#run'), dlAllBtn = $('#dlAll'), clearBtn = $('#clear');
  const selBitrate = $('#bitrate'), selCh = $('#channels'), selRate = $('#rate');

  /** @type {{id:number,file:File,el:HTMLElement,state:'wait'|'busy'|'done'|'error',url?:string,outName?:string}[]} */
  let items = [];
  let seq = 0, running = false;

  // ---------- 設定 ----------
  const PRESETS = {
    voice: { bitrate: 64,  channels: 1, rate: 22050 },
    std:   { bitrate: 128, channels: 2, rate: 44100 },
    high:  { bitrate: 256, channels: 2, rate: 44100 },
  };
  document.querySelectorAll('[data-preset]').forEach(b => b.addEventListener('click', () => {
    const p = PRESETS[b.dataset.preset];
    selBitrate.value = p.bitrate; selCh.value = p.channels; selRate.value = p.rate;
    updateEstimate();
  }));
  [selBitrate, selCh, selRate].forEach(s => s.addEventListener('change', updateEstimate));

  function getSettings() {
    const rate = +selRate.value;
    let bitrate = +selBitrate.value;
    // MPEG-2（32kHz未満）は最大160kbpsまで
    if (rate < 32000 && bitrate > 160) bitrate = 160;
    return { bitrate, channels: +selCh.value, rate };
  }
  function updateEstimate() {
    const s = getSettings();
    const mbPerMin = s.bitrate * 1000 / 8 * 60 / 1024 / 1024;
    let msg = `出力サイズの目安：1分あたり約 ${mbPerMin.toFixed(1)} MB（1時間で約 ${(mbPerMin * 60).toFixed(0)} MB）`;
    if (s.bitrate !== +selBitrate.value) msg += ` ／ ※このサンプリングレートでは ${s.bitrate} kbps で出力されます`;
    $('#estimate').textContent = msg;
  }
  updateEstimate();

  // ---------- ファイル追加 ----------
  drop.addEventListener('click', () => fileInput.click());
  drop.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileInput.click(); } });
  fileInput.addEventListener('change', () => { addFiles(fileInput.files); fileInput.value = ''; });
  ['dragenter', 'dragover'].forEach(t => drop.addEventListener(t, e => { e.preventDefault(); drop.classList.add('over'); }));
  ['dragleave', 'drop'].forEach(t => drop.addEventListener(t, e => { e.preventDefault(); drop.classList.remove('over'); }));
  drop.addEventListener('drop', e => addFiles(e.dataTransfer.files));
  // ページ外へのドロップでファイルが開かれてしまうのを防止
  window.addEventListener('dragover', e => e.preventDefault());
  window.addEventListener('drop', e => e.preventDefault());

  function addFiles(files) {
    for (const f of files) {
      const el = document.createElement('div');
      el.className = 'item';
      const it = { id: ++seq, file: f, el, state: 'wait' };
      items.push(it);
      render(it);
    }
    refresh();
  }

  function fmtSize(n) {
    return n >= 1073741824 ? (n / 1073741824).toFixed(2) + ' GB'
         : n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB'
         : (n / 1024).toFixed(0) + ' KB';
  }
  function fmtTime(sec) {
    sec = Math.round(sec);
    const h = Math.floor(sec / 3600), m = Math.floor(sec % 3600 / 60), s = sec % 60;
    return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(s).padStart(2, '0');
  }
  function esc(s) { return s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

  function render(it, status = '', cls = '', progress = null) {
    let html = `<div class="row">
      <div class="name">${esc(it.file.name)}</div>
      <span class="meta">${fmtSize(it.file.size)}</span>`;
    if (it.state === 'done') html += `<a class="dl" href="${it.url}" download="${esc(it.outName)}">保存</a>`;
    if (it.state !== 'busy') html += `<button class="x" title="一覧から外す" data-remove="${it.id}">×</button>`;
    html += `</div>`;
    html += `<div class="status ${cls}">${status || (it.state === 'wait' ? '待機中' : '')}</div>`;
    if (progress !== null) html += `<progress max="1" value="${progress}"></progress>`;
    if (it.state === 'done') html += `<audio controls preload="none" src="${it.url}"></audio>`;
    it.el.innerHTML = html;
    if (!it.el.isConnected) {
      const empty = list.querySelector('.empty'); if (empty) empty.remove();
      list.appendChild(it.el);
    }
  }

  list.addEventListener('click', e => {
    const id = e.target.dataset && e.target.dataset.remove;
    if (!id) return;
    const i = items.findIndex(x => x.id === +id);
    if (i < 0) return;
    if (items[i].url) URL.revokeObjectURL(items[i].url);
    items[i].el.remove();
    items.splice(i, 1);
    refresh();
  });

  clearBtn.addEventListener('click', () => {
    items.forEach(it => { if (it.url) URL.revokeObjectURL(it.url); });
    items = [];
    list.innerHTML = '<div class="empty">ファイルが選択されていません</div>';
    refresh();
  });

  dlAllBtn.addEventListener('click', async () => {
    for (const it of items.filter(x => x.state === 'done')) {
      const a = document.createElement('a');
      a.href = it.url; a.download = it.outName;
      document.body.appendChild(a); a.click(); a.remove();
      await new Promise(r => setTimeout(r, 400)); // 連続ダウンロードのブロック回避
    }
  });

  function refresh() {
    const hasWait = items.some(x => x.state === 'wait' || x.state === 'error');
    runBtn.disabled = running || !hasWait;
    dlAllBtn.disabled = running || !items.some(x => x.state === 'done');
    clearBtn.disabled = running || items.length === 0;
    [selBitrate, selCh, selRate].forEach(s => s.disabled = running);
    document.querySelectorAll('[data-preset]').forEach(b => b.disabled = running);
  }

  // 処理中にページを閉じそうになったら警告
  window.addEventListener('beforeunload', e => { if (running) { e.preventDefault(); e.returnValue = ''; } });

  // ---------- 変換 ----------
  runBtn.addEventListener('click', async () => {
    running = true; refresh();
    const settings = getSettings();
    for (const it of items) {
      if (it.state !== 'wait' && it.state !== 'error') continue;
      it.state = 'busy';
      try {
        await convert(it, settings);
      } catch (err) {
        console.error(err);
        it.state = 'error';
        render(it, 'エラー：' + explain(err), 'ng');
      }
    }
    running = false; refresh();
  });

  function explain(err) {
    const name = err && err.name;
    if (name === 'EncodingError' || name === 'NotSupportedError' || /decode/i.test(err && err.message))
      return '音声を読み取れませんでした（音声トラックがない、または未対応の形式の可能性があります）';
    if (name === 'RangeError' || /memory|allocation/i.test(err && err.message))
      return 'メモリが不足しました。「会議・講義向け」設定にするか、他のアプリを閉じて再試行してください';
    return (err && err.message) || String(err);
  }

  const tick = () => new Promise(r => setTimeout(r, 0));

  async function convert(it, { bitrate, channels, rate }) {
    render(it, 'ファイルを読み込み中…', '', 0);
    const buf = await it.file.arrayBuffer();

    render(it, '音声をデコード中…（数十秒かかることがあります）', '', 0);
    await tick();
    // OfflineAudioContext は指定したサンプリングレートに自動変換してデコードする
    const ctx = new OfflineAudioContext(Math.max(channels, 1), 1, rate);
    const audio = await ctx.decodeAudioData(buf);

    const srcCh = audio.numberOfChannels;
    const outCh = (channels === 2 && srcCh >= 2) ? 2 : 1;
    const len = audio.length;
    const L = audio.getChannelData(0);
    const R = srcCh > 1 ? audio.getChannelData(1) : L;

    const enc = new lamejs.Mp3Encoder(outCh, rate, bitrate);
    const chunks = [];
    const FRAME = 1152 * 20;
    const left = new Int16Array(FRAME), right = new Int16Array(FRAME);
    const toI16 = v => (v = v < -1 ? -1 : v > 1 ? 1 : v, v < 0 ? v * 0x8000 : v * 0x7FFF);

    let lastPaint = 0;
    for (let pos = 0; pos < len; pos += FRAME) {
      const n = Math.min(FRAME, len - pos);
      if (outCh === 2) {
        for (let i = 0; i < n; i++) { left[i] = toI16(L[pos + i]); right[i] = toI16(R[pos + i]); }
      } else if (srcCh > 1) {
        // ステレオ→モノラルに混合
        for (let i = 0; i < n; i++) left[i] = toI16((L[pos + i] + R[pos + i]) * 0.5);
      } else {
        for (let i = 0; i < n; i++) left[i] = toI16(L[pos + i]);
      }
      const l = n === FRAME ? left : left.subarray(0, n);
      const out = outCh === 2 ? enc.encodeBuffer(l, n === FRAME ? right : right.subarray(0, n)) : enc.encodeBuffer(l);
      if (out.length) chunks.push(new Uint8Array(out));

      const now = performance.now();
      if (now - lastPaint > 150) {
        lastPaint = now;
        const p = (pos + n) / len;
        render(it, `MP3に変換中… ${Math.floor(p * 100)}%（長さ ${fmtTime(audio.duration)}）`, '', p);
        await tick();
      }
    }
    const tail = enc.flush();
    if (tail.length) chunks.push(new Uint8Array(tail));

    const blob = new Blob(chunks, { type: 'audio/mpeg' });
    it.url = URL.createObjectURL(blob);
    it.outName = it.file.name.replace(/\.[^.]+$/, '') + '.mp3';
    it.state = 'done';
    render(it, `完了：${fmtTime(audio.duration)} ／ ${fmtSize(blob.size)}（${bitrate}kbps・${outCh === 2 ? 'ステレオ' : 'モノラル'}・${rate}Hz）`, 'ok');
  }
})();
