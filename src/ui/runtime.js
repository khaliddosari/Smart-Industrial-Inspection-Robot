/* ---- NCC panel runtime: small helpers shared by every dashboard panel (inlined into each panel at build time) ---- */
var NCC = (function () {
  var ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  var EMOJI = { NORMAL: '🟢', WARNING: '🟡', CRITICAL: '🔴', INFO: '🟢', RESOLVED: '🟢' };
  var STATE_TONE = { 'MOVING': 'RUN', 'INSPECTING': 'RUN', 'RETURNING': 'RUN', 'CHARGING': 'NORMAL', 'HALTED': 'WARNING', 'EMERGENCY HALT': 'CRITICAL' };

  function esc(v) { return String(v === null || v === undefined ? '' : v).replace(/[&<>"']/g, function (c) { return ESC[c]; }); }
  function $(root, sel) { return root.querySelector(sel); }
  function ref(root, name) { return root.querySelector('[data-ref="' + name + '"]'); }
  function text(el, value) {
    if (!el) { return; }
    var s = String(value === null || value === undefined ? '' : value);
    if (el.textContent !== s) { el.textContent = s; }
  }
  function attr(el, name, value) {
    if (!el) { return; }
    var s = String(value);
    if (el.getAttribute(name) !== s) { el.setAttribute(name, s); }
  }
  function show(el, flag) { if (el) { if (flag) { el.removeAttribute('hidden'); } else { el.setAttribute('hidden', ''); } } }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function clock(iso) {
    var d = new Date(iso);
    if (isNaN(d.getTime())) { return '--:--:--'; }
    return pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds());
  }
  function num(v, digits) {
    if (v === null || v === undefined || isNaN(v)) { return '–'; }
    return digits === undefined ? String(v) : Number(v).toFixed(digits);
  }
  function stateTone(state) { return STATE_TONE[state] || 'IDLE'; }
  function pct(v, lo, hi) { return Math.max(0, Math.min(100, ((v - lo) / (hi - lo)) * 100)); }
  return { esc: esc, $: $, ref: ref, text: text, attr: attr, show: show, clock: clock, num: num, stateTone: stateTone, pct: pct, EMOJI: EMOJI };
})();
/* ---- end of NCC runtime ---- */
