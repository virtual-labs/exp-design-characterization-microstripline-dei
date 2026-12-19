/* presentation.js -- pure presentation helpers (no DOM, no engine calls).  UMD: CommonJS (tests) or browser global MicrostripPresentation.
 * Phase 4.4 rules are registered in acceptance_criteria_4_4_REGISTERED.json (display_rules).  Nothing here changes numerical data: it only
 * formats values, applies the -200 dB display floor to PRESENTATION, and decides which phase values are meaningful. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) { module.exports = factory(); } else { root.MicrostripPresentation = factory(); }
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var FLOOR_DB = -200;               // A12 display floor (presentation only)
  var PHASE_MIN_MAG = 1e-12;         // phase is shown only where |S| >= 1e-12 (approved cross-environment policy threshold)
  var MINUS = '−';
  var NUM_RE = /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/;

  // text field -> value forwarded to the validation module: undefined (empty -> key omitted), a Number (plain decimal), or the raw string (module rejects it)
  function parseText(s) {
    s = String(s === undefined || s === null ? '' : s).trim();
    if (s === '') { return undefined; }
    if (NUM_RE.test(s)) { var v = Number(s); return v; }       // may be Infinity for 1e999: the module rejects non-finite numbers
    return s;
  }
  function fixed(v, d) { return (typeof v === 'number' && isFinite(v)) ? v.toFixed(d).replace('-', MINUS) : null; }
  // n significant digits, no exponent unless the magnitude is outside 1e-3 .. 1e6
  function sig(v, n) {
    if (typeof v !== 'number' || !isFinite(v)) { return null; }
    if (v === 0) { return '0'; }
    var a = Math.abs(v), s;
    if (a >= 1e-3 && a < 1e6) { s = String(Number(v.toPrecision(n))); if (/e/.test(s)) { s = v.toPrecision(n); } }
    else { s = v.toExponential(n - 1).replace('e+', 'e'); }
    return s.charAt(0) === '-' ? MINUS + s.slice(1) : s;
  }
  // complex S value {re, im} -> presentation record.  magnitude and dB are computed here from the unaltered complex value.
  function sInfo(z) {
    if (!z || typeof z.re !== 'number' || typeof z.im !== 'number' || !isFinite(z.re) || !isFinite(z.im)) { return { available: false }; }
    var mag = Math.hypot(z.re, z.im), exactZero = (mag === 0);
    var dB = exactZero ? -Infinity : 20 * Math.log10(mag);
    var below = exactZero || dB < FLOOR_DB;
    var phase = (!exactZero && mag >= PHASE_MIN_MAG) ? Math.atan2(z.im, z.re) * 180 / Math.PI : null;
    return { available: true, mag: mag, exactZero: exactZero, dB: dB, belowFloor: below, phase: phase,
             plotDB: below ? FLOOR_DB : dB };            // drawing position only; the data are not changed
  }
  function dBText(info) {
    if (!info.available) { return 'Unavailable'; }
    if (info.exactZero) { return '0 (exactly zero; below the ' + MINUS + '200 dB display floor)'; }
    if (info.belowFloor) { return '< ' + MINUS + '200 dB (below display floor)'; }
    return fixed(info.dB, 4) + ' dB';
  }
  function phaseText(info) {
    if (!info.available) { return 'Unavailable'; }
    if (info.phase === null) { return 'undefined (|S| ' + (info.exactZero ? '= 0' : '< 1e-12') + ')'; }
    return fixed(info.phase, 2) + '°';
  }
  // indices of contiguous runs of non-null (finite) entries
  function segments(arr) {
    var segs = [], cur = null, i;
    for (i = 0; i < arr.length; i++) {
      var ok = (typeof arr[i] === 'number' && isFinite(arr[i]));
      if (ok) { if (!cur) { cur = [i, i]; segs.push(cur); } else { cur[1] = i; } } else { cur = null; }
    }
    return segs;
  }
  // unwrap phase (degrees) independently inside each contiguous segment; entries outside segments stay null (presentation only, pure arithmetic)
  function unwrapDeg(a) {
    var out = [], off = 0, i;
    for (i = 0; i < a.length; i++) { if (i > 0) { off -= 360 * Math.round((a[i] - a[i - 1]) / 360); } out.push(a[i] + off); }
    return out;
  }
  function unwrapSegments(arr) {
    var out = arr.map(function () { return null; });
    segments(arr).forEach(function (s) {
      var u = unwrapDeg(arr.slice(s[0], s[1] + 1)), k;
      for (k = 0; k < u.length; k++) { out[s[0] + k] = u[k]; }
    });
    return out;
  }
  // SVG path data for a series with gaps: one subpath per contiguous segment; 'brk' additionally breaks at jumps larger than 180 (wrapped phase)
  function pathData(vals, X, Y, brk) {
    var d = '', dots = [], segs = segments(vals), si, i;
    for (si = 0; si < segs.length; si++) {
      var a = segs[si][0], b = segs[si][1], run = 0;
      if (a === b) { dots.push([X(a), Y(vals[a])]); continue; }
      for (i = a; i <= b; i++) {
        var jump = brk && i > a && Math.abs(vals[i] - vals[i - 1]) > 180;
        d += ((i === a || jump) ? 'M' : 'L') + X(i).toFixed(1) + ',' + Y(vals[i]).toFixed(1) + ' ';
        run++;
      }
    }
    return { d: d.trim(), dots: dots, nSegments: segs.length };
  }
  function niceStep(r, n) { var raw = r / n, p = Math.pow(10, Math.floor(Math.log10(raw))), f = raw / p; return (f < 1.5 ? 1 : f < 3 ? 2 : f < 7 ? 5 : 10) * p; }
  function axis(lo, hi) {
    var st = niceStep(hi - lo || 1, 4), a = Math.floor(lo / st + 1e-9) * st, b = Math.ceil(hi / st - 1e-9) * st, t = [], n = Math.round((b - a) / st), k;
    for (k = 0; k <= n; k++) { var v = a + k * st; if (Math.abs(v) < st * 1e-9) { v = 0; } t.push(v); }   // 4.4 closure (I03): no fixed-decimal rounding, so spans down to ~1e-13 of the value keep distinct ticks
    return { lo: a, hi: b, t: t, step: st };
  }
  // ---- I03: adaptive, distinguishable tick labels. Plain labels use the fewest significant digits that keep all ticks distinct and within 0.1 % of the tick spacing;
  //      when that needs more than 8 characters, "offset notation" is used (labels are offsets from a short base value, which the chart prints).
  function stepOf(ticks) { var m = Infinity, i; for (i = 1; i < ticks.length; i++) { var d = Math.abs(ticks[i] - ticks[i - 1]); if (d > 0 && d < m) { m = d; } } return isFinite(m) ? m : 0; }
  function plainLabel(v, n) { var x = Number(v.toPrecision(n)); return (x === 0 ? 0 : x).toString(); }
  function tickLabels(ticks) {
    var step = stepOf(ticks), n, labs, ok, maxLen = 0;
    if (ticks.length < 2 || step === 0) { return { labels: ticks.map(function (v) { return plainLabel(v, 6); }), offset: null }; }
    for (n = 1; n <= 17; n++) {
      labs = ticks.map(function (v) { return plainLabel(v, n); });
      ok = new Set(labs).size === labs.length && ticks.every(function (v, i) { return Math.abs(Number(labs[i]) - v) <= step * 1e-3; });
      if (ok) { break; }
    }
    if (ok) { labs.forEach(function (l) { maxLen = Math.max(maxLen, l.length); }); if (maxLen <= 8) { return { labels: labs, offset: null }; } }
    var mid = (ticks[0] + ticks[ticks.length - 1]) / 2, span = Math.abs(ticks[ticks.length - 1] - ticks[0]), m, base = mid;
    for (m = 1; m <= 17; m++) { base = Number(mid.toPrecision(m)); if (Math.abs(base - mid) <= span) { break; } }
    var offs = ticks.map(function (v) { return v - base; }), e, L;
    for (e = 1; e <= 8; e++) {
      L = offs.map(function (x) { return x === 0 ? '0' : Number(x.toExponential(e - 1)).toExponential().replace('e+', 'e').replace(/e(-?)0*(\d)/, 'e$1$2'); });
      if (new Set(L).size === L.length && offs.every(function (x, i) { return Math.abs(Number(L[i]) - x) <= step * 1e-3; })) { break; }
    }
    L = L.map(function (l) { return (l[0] === '-' || l === '0') ? l : '+' + l; });
    return { labels: L, offset: base === 0 ? null : String(base) };
  }
  // ---- I03: marker/readout frequency text with enough digits to separate neighbouring sweep points (never fewer than 6 significant digits)
  function fmtF(f, step) {
    var n = 6, s = Math.abs(step) || 0;
    if (s > 0) { for (; n < 17; n++) { if (Math.abs(Number(f.toPrecision(n)) - f) <= s * 0.1) { break; } } }
    return String(Number(f.toPrecision(n)));
  }
  // student-facing message for one issue of MicrostripValidation.validateStudentInputs
  function fmtR(n) { if (n >= 1e5) { return n.toExponential().replace('e+', 'e'); } return String(Number(n.toPrecision(6))); }
  function issueMessage(iss, ctx) {
    ctx = ctx || {};
    switch (iss.code) {
      case 'missing_input': return 'Enter a value.';
      case 'not_a_number': case 'not_finite': return 'Enter a plain number with a decimal point (for example 4.4 or 5.8e7).';
      case 'out_of_range':
        if (iss.field === 'W_mm') {
          if (iss.min_W_over_h !== undefined) {
            return ctx.h_mm !== undefined ? 'Must be between ' + fmtR(0.1 * ctx.h_mm) + ' and ' + fmtR(10 * ctx.h_mm) + ' mm (0.1h to 10h for h = ' + fmtR(ctx.h_mm) + ' mm).' : 'Must be between 0.1h and 10h.';
          }
          return 'Must be greater than 0 mm.';
        }
        if (iss.min !== undefined && iss.max !== undefined) { return 'Must be between ' + fmtR(iss.min) + ' and ' + fmtR(iss.max) + (ctx.unit ? ' ' + ctx.unit : '') + '.'; }
        return iss.message;
      case 'sweep_start_not_below_stop': return 'Stop frequency must be greater than the start frequency.';
      default: return iss.message;
    }
  }
  var BAD_TEXT = /\b(NaN|Infinity|undefined|null)\b/;
  return { FLOOR_DB: FLOOR_DB, PHASE_MIN_MAG: PHASE_MIN_MAG, MINUS: MINUS, parseText: parseText, fixed: fixed, sig: sig, sInfo: sInfo, dBText: dBText, phaseText: phaseText,
           segments: segments, unwrapDeg: unwrapDeg, unwrapSegments: unwrapSegments, pathData: pathData, axis: axis, tickLabels: tickLabels, fmtF: fmtF, issueMessage: issueMessage, fmtR: fmtR, BAD_TEXT: BAD_TEXT };
}));
