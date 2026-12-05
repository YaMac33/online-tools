/* ==========================================================================
   tools 共通ヘルパー
   全ツールの index.html から  <script src="../common/js/common.js"></script>
   で読み込みます（各ツールの app.js より前）。グローバルに Tools を1つだけ作ります。
   ========================================================================== */
(function (global) {
  'use strict';

  const MSG_VARIANTS = ['ok', 'ng', 'warn', 'info', 'working'];

  const Tools = {
    /** document.querySelector の短縮形 */
    $: (selector, root = document) => root.querySelector(selector),
    $$: (selector, root = document) => Array.from(root.querySelectorAll(selector)),

    /** HTML に埋め込む文字列をエスケープする */
    esc(value) {
      return String(value ?? '').replace(/[&<>"']/g, (c) => (
        { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
      ));
    },

    clamp: (value, min, max) => Math.min(max, Math.max(min, value)),

    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),

    /** バイト数を B / KB / MB / GB で表示する */
    fmtSize(bytes) {
      return bytes >= 1073741824 ? (bytes / 1073741824).toFixed(2) + ' GB'
        : bytes >= 1048576 ? (bytes / 1048576).toFixed(1) + ' MB'
        : bytes >= 1024 ? (bytes / 1024).toFixed(1) + ' KB'
        : bytes + ' B';
    },

    /** 秒数を m:ss / h:mm:ss で表示する。digits は小数の桁数 */
    fmtTime(seconds, digits = 2) {
      let t = isFinite(seconds) ? seconds : 0;
      const negative = t < 0;
      t = Math.abs(t);
      const p = Math.pow(10, digits);
      t = Math.round(t * p) / p;
      const h = Math.floor(t / 3600);
      const m = Math.floor(t % 3600 / 60);
      const s = t % 60;
      const ss = s.toFixed(digits).padStart(digits ? digits + 3 : 2, '0');
      return (negative ? '-' : '') + (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + ss;
    },

    /** Blob をファイルとして保存（ダウンロード）する */
    downloadBlob(blob, fileName) {
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = fileName;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    },

    /**
     * メッセージ欄（.msg）に文字を出す。text が空なら隠す。
     * type は 'ok' | 'ng' | 'warn' | 'info' | 'working'
     */
    showMsg(element, text, type = 'info') {
      element.classList.add('msg');
      MSG_VARIANTS.forEach((v) => element.classList.remove(v));
      if (!text) {
        element.textContent = '';
        element.hidden = true;
        return;
      }
      element.textContent = text;
      element.classList.add(MSG_VARIANTS.includes(type) ? type : 'info');
      element.hidden = false;
    }
  };

  global.Tools = Tools;
})(window);
