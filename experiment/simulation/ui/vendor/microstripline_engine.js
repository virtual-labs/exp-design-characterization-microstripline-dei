/*
 * microstripline_engine.js  --  v4.2.3 (Phase 7.1B) standalone mathematical engine (validated public API + unchecked helpers) (Design and Characterization of Microstripline)
 * Microwave Virtual Lab, Virtual Labs, Ministry of Education, Government of India.
 *
 * HJ statics and finite thickness, KJ dispersion, Wheeler differential conductor loss with HJ air-line
 * statics, and a real-Z0 uniform line. Dielectric attenuation uses KJ effective permittivity at f
 * per Steer sections 3.5 and 4.3.1. See MATHEMATICAL_SPEC.md. Conductors are smooth.
 *
 * Properties: no DOM, no timers, no randomness, no external dependencies, SI units internally (m, Hz, S/m, ohm, rad, Np/m),
 * deterministic.  Runs in Node.js (CommonJS) and in a browser (global `MicrostripEngine`).
 *
 * API CONTRACT (Phase 4.2).  Supported, validated entry points are listed in `publicApi` (analyzePoint, designWidth, sweep,
 * networkChecked, rlgcEquivalent, conductorLossStatus, singleModeLimits, evaluateAtFrequency, designLine, analyzeLine): they validate
 * their arguments explicitly and return structured statuses.  `guard()` remains only as defence-in-depth (counter
 * `_internal.counters.guardTriggers`, asserted to be 0 by the tests); it is NOT a substitute for validation.  Everything under
 * `unchecked` (tline.*, linspace, unwrapDegrees, dB, phaseDeg, cabs) is a pure mathematical helper with PRECONDITIONS and is NOT
 * exception-safe.  Student-facing ranges (A19) live in the separate module microstripline_validation.js; this file keeps the research-layer
 * model-domain validation only.
 *
 * Complex numbers are plain objects {re, im}.  Public functions return plain JSON-serialisable objects (except that failed
 * calculations carry no numerical fields).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) { module.exports = factory(); }
  else { root.MicrostripEngine = factory(); }
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var VERSION = '4.2.3';
  var SPEC = 'Phase 7.1B v4.2.3 (V2 with frequency-dependent dielectric attenuation), Python reference mslib_v2/msvalid/mslib/wheeler_hj';

  // ------------------------------------------------------------------ constants (same values as scipy.constants in the reference)
  var C0 = 299792458.0;
  var MU0 = 1.25663706127e-06;
  var EPS0 = 8.8541878188e-12;
  var ZF0 = Math.sqrt(MU0 / EPS0);
  var NP_TO_DB = 20.0 / Math.log(10.0);
  var OK = 'ok';

  // Phase 2.1 policy (unchanged) and V2 conductor-loss policy (frozen)
  var POLICY = {
    er_min: 2.0, er_max: 18.0, u_min: 0.1, u_max: 10.0, tn_max: 0.10, tw_max: 0.50, hlam_max: 0.10, slab_derate: 0.8, rel_tol: 1e-12
  };
  var POLICY_V2 = {
    tn_min: 0.005, skin_factor: 5.0, narrow_u: 0.2, narrow_tn: 0.01, recession_limit: 0.01, jet_order: 24, rel_tol: 1e-12,
    tand_max: 0.05, max_freqs: 100000     // 4.2: low-loss dielectric formula domain (= approved ceiling); sweep length cap
  };
  var LOSS_MODES = ['ideal', 'low_loss'];
  var LOSS_KEYS = ['loss_status', 'loss_reason', 'loss_message', 'loss_checks', 'delta', 'Rs', 't_over_delta', 'recession_deviation'];

  // ------------------------------------------------------------------ small helpers
  function isNum(x) { return typeof x === 'number' && isFinite(x); }
  function issue(code, message) { return { code: code, message: message }; }
  function res(status, issues, extra) {
    var o = { status: status, issues: issues || [] };
    if (extra) { for (var k in extra) { if (Object.prototype.hasOwnProperty.call(extra, k)) { o[k] = extra[k]; } } }
    return o;
  }
  function describe(v) {      // safe, bounded description of an arbitrary value for diagnostic messages (never serialises objects)
    if (typeof v === 'string') { return JSON.stringify(v.length > 40 ? v.slice(0, 40) + '...' : v); }
    if (v === null) { return 'null'; }
    if (v === undefined) { return 'undefined'; }
    if (Array.isArray(v)) { return 'array'; }
    if (typeof v === 'number') { return String(v); }
    return typeof v;
  }
  function allFinite(o, depth) {   // deep check that no calculated number in an engine-produced result is NaN or +/-Infinity
    var k;
    depth = depth || 0;
    if (typeof o === 'number') { return isFinite(o); }
    if (o === null || typeof o !== 'object' || depth > 8) { return true; }
    for (k in o) { if (Object.prototype.hasOwnProperty.call(o, k) && !allFinite(o[k], depth + 1)) { return false; } }
    return true;
  }
  function nullifyNonFinite(o, depth) {   // failure results: calculated diagnostic metadata is finite or explicitly null (never NaN/Infinity)
    var k;
    depth = depth || 0;
    if (o === null || typeof o !== 'object' || depth > 8) { return o; }
    for (k in o) {
      if (Object.prototype.hasOwnProperty.call(o, k)) {
        if (typeof o[k] === 'number') { if (!isFinite(o[k])) { o[k] = null; } }
        else { nullifyNonFinite(o[k], depth + 1); }
      }
    }
    return o;
  }
  // solver options are NOT public: production values are fixed (residual tolerance 1e-9 ohm, 100 iterations); defined values are rejected, never ignored
  function solverOptionIssues(inp) {
    var iss = [];
    if (inp && (inp.tol_res !== undefined || inp.max_iter !== undefined)) {
      iss.push(issue('solver_option_not_supported', 'tol_res and max_iter are fixed by the approved acceptance criteria (1e-9 ohm, 100 iterations) and cannot be set'));
    }
    return iss;
  }
  function g6(x) { return isFinite(x) ? String(Number(x.toPrecision(6))) : 'overflow'; }     // never prints Infinity/NaN in diagnostic text
  function le(a, b) { return a <= b * (1.0 + POLICY.rel_tol); }
  function ge2(a, b) { return a >= b * (1.0 - POLICY_V2.rel_tol); }
  function lt2(a, b) { return a < b * (1.0 - POLICY_V2.rel_tol); }
  function degrees(x) { return x * (180.0 / Math.PI); }
  function guard(fn) {        // defence-in-depth only (counted, tests require 0 triggers); correct validation is done explicitly in each entry point
    return function () {
      try { return fn.apply(null, arguments); }
      catch (e) {
        if (typeof _counters === 'object') { _counters.guardTriggers++; }
        return res('internal_error', [issue('unexpected_exception', String(e && e.message ? e.message : e))]);
      }
    };
  }

  // ------------------------------------------------------------------ complex arithmetic (CPython semantics for * and /)
  function cmul(a, b) { return { re: a.re * b.re - a.im * b.im, im: a.re * b.im + a.im * b.re }; }
  function cdiv(a, b) {
    var abr = Math.abs(b.re), abi = Math.abs(b.im), ratio, denom;
    if (abr >= abi) {
      if (abr === 0) { return { re: NaN, im: NaN }; }
      ratio = b.im / b.re; denom = b.re + b.im * ratio;
      return { re: (a.re + a.im * ratio) / denom, im: (a.im - a.re * ratio) / denom };
    }
    ratio = b.re / b.im; denom = b.re * ratio + b.im;
    return { re: (a.re * ratio + a.im) / denom, im: (a.im * ratio - a.re) / denom };
  }
  function cabs(a) { return Math.hypot(a.re, a.im); }
  function cexpNeg(g) { var ea = Math.exp(-g.re), b = -g.im; return { re: ea * Math.cos(b), im: ea * Math.sin(b) }; }
  function isFiniteC(z) { return isFinite(z.re) && isFinite(z.im); }
  function dB(z) { return 20 * Math.log10(Math.max(cabs(z), 1e-300)); }          // reference convention (floor 1e-300 in magnitude)
  function phaseDeg(z) { return degrees(Math.atan2(z.im, z.re)); }

  // ------------------------------------------------------------------ Hammerstad-Jensen statics (mslib.py)
  function hjAB(u, er) {
    var a = 1.0 + Math.log((Math.pow(u, 4) + Math.pow(u / 52.0, 2)) / (Math.pow(u, 4) + 0.432)) / 49.0 + Math.log(1.0 + Math.pow(u / 18.1, 3)) / 18.7;
    var b = 0.564 * Math.pow((er - 0.9) / (er + 3.0), 0.053);
    return [a, b];
  }
  function hjEr(u, er) {
    var ab = hjAB(u, er), a = ab[0], b = ab[1];
    return (er + 1.0) / 2.0 + (er - 1.0) / 2.0 * Math.pow(1.0 + 10.0 / u, -a * b);
  }
  function hjZ1(u) {
    var fu = 6.0 + (2.0 * Math.PI - 6.0) * Math.exp(-Math.pow(30.666 / u, 0.7528));
    return ZF0 / (2.0 * Math.PI) * Math.log(fu / u + Math.sqrt(1.0 + Math.pow(2.0 / u, 2)));
  }
  function hjDw(u, er, tn) {
    if (tn === 0.0) { return [0.0, 0.0]; }
    var th = Math.tanh(Math.sqrt(6.517 * u));
    var du1 = tn / Math.PI * Math.log(1.0 + 4.0 * Math.E / tn * th * th);
    var dur = du1 * (1.0 + 1.0 / Math.cosh(Math.sqrt(er - 1.0))) / 2.0;
    return [du1, dur];
  }
  function staticLine(u, er, tn) {
    var d = hjDw(u, er, tn), u1 = u + d[0], ur = u + d[1];
    var zr = hjZ1(ur), z1 = hjZ1(u1), e0 = hjEr(ur, er), q = z1 / zr;
    return { z: zr / Math.sqrt(e0), e: e0 * (q * q), ur: ur, u1: u1 };
  }

  // ------------------------------------------------------------------ Kirschning-Jansen (mslib.py, Qucs convention: physical W, static-Z loss, r2 = 0.267, no cap, r8 'code')
  function kjEr(u, fn, er, ee) {
    var p1 = 0.27488 + (0.6315 + 0.525 / Math.pow(1.0 + 0.0157 * fn, 20)) * u - 0.065683 * Math.exp(-8.7513 * u);
    var p2 = 0.33622 * (1.0 - Math.exp(-0.03442 * er));
    var p3 = 0.0363 * Math.exp(-4.6 * u) * (1.0 - Math.exp(-Math.pow(fn / 38.7, 4.97)));
    var p4 = 1.0 + 2.751 * (1.0 - Math.exp(-Math.pow(er / 15.916, 8)));
    var p = p1 * p2 * Math.pow((0.1844 + p3 * p4) * fn, 1.5763);
    return er - (er - ee) / (1.0 + p);
  }
  function kjZl(u, fn, er, ee, eeF, z) {
    var r1 = 0.03891 * Math.pow(er, 1.4);
    var r2 = 0.267 * Math.pow(u, 7);
    var r6 = 22.20 * Math.pow(u, 1.92);
    var r3 = 4.766 * Math.exp(-3.228 * Math.pow(u, 0.641));
    var r4 = 0.016 + Math.pow(0.0514 * er, 4.524);
    var r5 = Math.pow(fn / 28.843, 12);
    var r7 = 1.206 - 0.3144 * Math.exp(-r1) * (1.0 - Math.exp(-r2));
    var r8 = 1.0 + 1.275 * (1.0 - Math.exp(-0.004625 * r3 * Math.pow(er, 1.674) * Math.pow(fn / 18.365, 2.745)));
    var r9 = 5.086 * r4 * r5 / (0.3838 + 0.386 * r4) * Math.exp(-r6) / (1.0 + 1.2992 * r5) *
      Math.pow(er - 1.0, 6) / (1.0 + 10.0 * Math.pow(er - 1.0, 6));
    var r10 = 0.00044 * Math.pow(er, 2.136) + 0.0184;
    var r11 = Math.pow(fn / 19.47, 6) / (1.0 + 0.0962 * Math.pow(fn / 19.47, 6));
    var r12 = 1.0 / (1.0 + 0.00245 * Math.pow(u, 2));
    var base13 = 0.9408 * Math.pow(eeF, r8) - 0.9603;
    var base14 = (0.9408 - r9) * Math.pow(ee, r8) - 0.9603;
    var r15 = 0.707 * r10 * Math.pow(fn / 12.3, 1.097);
    var r16 = 1.0 + 0.0503 * Math.pow(er, 2) * r11 * (1.0 - Math.exp(-Math.pow(u / 15.0, 6)));
    var r17 = r7 * (1.0 - 1.1241 * r12 / r16 * Math.exp(-0.026 * Math.pow(fn, 1.15656) - r15));
    var ratio = base13 / base14;
    var zf = ratio > 0.0 ? z * Math.pow(ratio, r17) : NaN;
    return { z: zf, ratio: ratio, base13: base13, base14: base14, r8: r8, r17: r17, r9: r9 };
  }

  // ------------------------------------------------------------------ skin effect
  function skin(f, sigma) {
    var rho = 1.0 / sigma, rs = Math.sqrt(Math.PI * f * MU0 * rho);
    return [rs, rho / rs];
  }

  // ------------------------------------------------------------------ algebras for z_air: plain float, forward-mode dual, truncated Taylor jet
  // Float (used ONLY by the direct-difference cross-check; the loss path uses the dual and jet algebras -- _counters.floatLog counts any float use)
  var _counters = { floatLog: 0, adEval: 0, jetEval: 0, guardTriggers: 0 };
  var FloatA = {
    add: function (a, b) { return a + b; }, sub: function (a, b) { return a - b; }, mul: function (a, b) { return a * b; },
    div: function (a, b) { return a / b; }, neg: function (a) { return -a; }, powc: function (a, p) { return Math.pow(a, p); },
    exp: Math.exp, log: function (x) { _counters.floatLog++; return Math.log(x); }, sqrt: Math.sqrt, tanh: Math.tanh
  };
  // Dual (value, derivative)
  function Dc(x) { return (typeof x === 'number') ? { v: x, d: 0.0 } : x; }
  var DualA = {
    add: function (a, b) { a = Dc(a); b = Dc(b); return { v: a.v + b.v, d: a.d + b.d }; },
    sub: function (a, b) { a = Dc(a); b = Dc(b); return { v: a.v - b.v, d: a.d - b.d }; },
    mul: function (a, b) { a = Dc(a); b = Dc(b); return { v: a.v * b.v, d: a.v * b.d + a.d * b.v }; },
    div: function (a, b) { a = Dc(a); b = Dc(b); return { v: a.v / b.v, d: (a.d * b.v - a.v * b.d) / Math.pow(b.v, 2) }; },
    neg: function (a) { a = Dc(a); return { v: -a.v, d: -a.d }; },
    powc: function (a, p) { a = Dc(a); return { v: Math.pow(a.v, p), d: p * Math.pow(a.v, p - 1) * a.d }; },
    exp: function (x) { x = Dc(x); var v = Math.exp(x.v); return { v: v, d: v * x.d }; },
    log: function (x) { x = Dc(x); return { v: Math.log(x.v), d: x.d / x.v }; },
    sqrt: function (x) { x = Dc(x); var v = Math.sqrt(x.v); return { v: v, d: 0.5 * x.d / v }; },
    tanh: function (x) { x = Dc(x); var t = Math.tanh(x.v); return { v: t, d: (1 - t * t) * x.d }; }
  };
  // Jet: coefficient arrays c[0..N]
  var N = POLICY_V2.jet_order;
  function jconst(v) { var c = new Array(N + 1), i; c[0] = +v; for (i = 1; i <= N; i++) { c[i] = 0.0; } return c; }
  function jvar() { var c = jconst(0.0); c[1] = 1.0; return c; }
  function J(o) { return (typeof o === 'number') ? jconst(o) : o; }
  var JetA = {
    add: function (a, b) { a = J(a); b = J(b); var r = new Array(N + 1), i; for (i = 0; i <= N; i++) { r[i] = a[i] + b[i]; } return r; },
    sub: function (a, b) { a = J(a); b = J(b); var r = new Array(N + 1), i; for (i = 0; i <= N; i++) { r[i] = a[i] - b[i]; } return r; },
    neg: function (a) { var r = new Array(N + 1), i; for (i = 0; i <= N; i++) { r[i] = -a[i]; } return r; },
    mul: function (a, b) {
      var i, j, r, ai;
      if (typeof b === 'number' && typeof a !== 'number') { r = new Array(N + 1); for (i = 0; i <= N; i++) { r[i] = a[i] * b; } return r; }
      if (typeof a === 'number' && typeof b !== 'number') { r = new Array(N + 1); for (i = 0; i <= N; i++) { r[i] = b[i] * a; } return r; }
      a = J(a); b = J(b); r = new Array(N + 1);
      for (i = 0; i <= N; i++) { r[i] = 0.0; }
      for (i = 0; i <= N; i++) {
        ai = a[i]; if (ai === 0.0) { continue; }
        for (j = 0; j <= N - i; j++) { r[i + j] += ai * b[j]; }
      }
      return r;
    },
    div: function (a, b) {
      var k, j, acc, r;
      if (typeof b === 'number') { r = new Array(N + 1); for (k = 0; k <= N; k++) { r[k] = a[k] / b; } return r; }
      a = J(a); r = new Array(N + 1);
      for (k = 0; k <= N; k++) {
        acc = a[k];
        for (j = 1; j <= k; j++) { acc -= b[j] * r[k - j]; }
        r[k] = acc / b[0];
      }
      return r;
    },
    powc: function (x, p) {
      var y = new Array(N + 1), k, j, acc;
      y[0] = Math.pow(x[0], p);
      for (k = 1; k <= N; k++) {
        acc = 0.0;
        for (j = 1; j <= k; j++) { acc += (p * j - (k - j)) * x[j] * y[k - j]; }
        y[k] = acc / (k * x[0]);
      }
      return y;
    },
    exp: function (x) {
      var y = new Array(N + 1), k, j, s;
      y[0] = Math.exp(x[0]);
      for (k = 1; k <= N; k++) { s = 0.0; for (j = 1; j <= k; j++) { s += j * x[j] * y[k - j]; } y[k] = s / k; }
      return y;
    },
    log: function (x) {
      var y = new Array(N + 1), k, j, s, acc;
      y[0] = Math.log(x[0]);
      for (k = 1; k <= N; k++) {
        s = 0.0; for (j = 1; j <= k - 1; j++) { s += j * y[j] * x[k - j]; }
        acc = x[k] - s / k; y[k] = acc / x[0];
      }
      return y;
    },
    sqrt: function (x) { return JetA.powc(x, 0.5); },
    tanh: function (x) {
      var y = new Array(N + 1), y2 = new Array(N + 1), k, j, i, m, acc, s;
      y[0] = Math.tanh(x[0]); y2[0] = y[0] * y[0];
      for (k = 1; k <= N; k++) {
        acc = 0.0;
        for (j = 1; j <= k; j++) { m = k - j; acc += j * x[j] * ((m === 0 ? 1.0 : 0.0) - y2[m]); }
        y[k] = acc / k;
        s = 0.0; for (i = 0; i <= k; i++) { s += y[i] * y[k - i]; }
        y2[k] = s;
      }
      return y;
    }
  };

  // HJ air-line impedance with thickness correction (wheeler_hj.z_air); generic over the algebra A
  function zAir(u, tn, A) {
    var th = A.tanh(A.sqrt(A.mul(6.517, u)));
    var du1 = A.mul(A.div(tn, Math.PI), A.log(A.add(1.0, A.mul(A.mul(A.div(A.mul(4.0, Math.E), tn), th), th))));
    var ue = A.add(u, du1);
    var fu = A.add(6.0, A.mul(2.0 * Math.PI - 6.0, A.exp(A.neg(A.powc(A.div(30.666, ue), 0.7528)))));
    return A.mul(ZF0 / (2.0 * Math.PI), A.log(A.add(A.div(fu, ue), A.sqrt(A.add(1.0, A.powc(A.div(2.0, ue), 2))))));
  }
  function shifted(u, tn, s, A) {
    return zAir(A.div(A.sub(u, A.mul(2.0, s)), A.add(1.0, A.mul(2.0, s))), A.div(A.sub(tn, A.mul(2.0, s)), A.add(1.0, A.mul(2.0, s))), A);
  }
  // forward-mode AD: Z_air and dZ_air/ds at s = 0 (s in units of h)
  function dZdsAD(u, tn) { _counters.adEval++; var z = shifted(u, tn, { v: 0.0, d: 1.0 }, DualA); return [z.v, z.d]; }
  // Geometry-dependent quantities (G and the jet series) depend only on (W/h, t/h): they are computed once per geometry and reused for every
  // frequency of a fixed-geometry sweep.  Pure memoisation: results are identical with a cold or a warm cache.
  var _geo = new Map();
  function geoEntry(u, tn) {
    var k = u + '|' + tn, e = _geo.get(k);
    if (e === undefined) { if (_geo.size >= 256) { _geo.clear(); } e = { G: null, series: null }; _geo.set(k, e); }
    return e;
  }
  function geometryFactor(u, tn) {          // G = (1/eta0) dZ_air/ds with s = recession/h: G is DIMENSIONLESS; the dimensional derivative carries a separate 1/h factor (applied in alphaCWheeler)
    var e = geoEntry(u, tn);
    if (e.G === null) { e.G = dZdsAD(u, tn)[1] / ZF0; }
    return e.G;
  }
  function zAirSeries(u, tn) {
    var e = geoEntry(u, tn);
    if (e.series === null) { _counters.jetEval++; e.series = shifted(u, tn, jvar(), JetA); }
    return e.series;
  }
  // R_finite/R_differential - 1 for a literal recession of delta/2 on every metal surface, by the order-24 Taylor series (no subtraction)
  function recessionDeviationJet(u, tn, deltaOverH) {
    var c = zAirSeries(u, tn), s = 0.5 * deltaOverH, c1 = c[1], dev = 0.0, last = 0.0, k, term;
    for (k = N; k >= 2; k--) {
      term = c[k] * Math.pow(s, k - 1) / c1;
      dev += term;
      if (k === N) { last = Math.abs(term); }
    }
    return [dev, last];
  }
  // direct finite difference -- cancellation-prone, kept ONLY as a cross-check / demonstration; never used in the loss path
  var _internal = {};
  function recessionDeviationDirect(u, tn, deltaOverH) {
    var s = 0.5 * deltaOverH, zd = dZdsAD(u, tn), z0 = zd[0], dz = zd[1];
    var z1 = shifted(u, tn, s, FloatA);
    return (z1 - z0) / (s * dz) - 1.0;
  }
  _internal.recessionDeviationDirect = recessionDeviationDirect;

  // ------------------------------------------------------------------ conductor-loss (V2) -- uses the jet; looks the function up through _internal so that tests can install a trap
  function alphaCWheeler(u, tn, z0Static, h, rs) { return rs / (2.0 * z0Static * h) * geometryFactor(u, tn); }
  _internal.alphaCWheeler = alphaCWheeler;
  _internal.recessionDeviationJet = recessionDeviationJet;

  function conductorLossStatus(W, h, t, f, sigma) {
    var P = POLICY_V2, u = W / h, tn = t / h, sd = skin(f, sigma), rs = sd[0], delta = sd[1];
    var chk = {};
    chk.zero_thickness = (t > 0.0);
    chk.t_over_h_min = (t > 0.0) && ge2(tn, P.tn_min);
    chk.narrow_thin_excluded = !(lt2(u, P.narrow_u) && lt2(tn, P.narrow_tn));
    chk.t_ge_5delta = ge2(t, P.skin_factor * delta);
    var dev = null, nfDev = false;
    chk.finite_recession_le_1pct = null;               // null = not evaluated (an earlier check failed)
    if (chk.zero_thickness && chk.t_over_h_min && chk.t_ge_5delta && isFinite(delta)) {
      var d = _internal.recessionDeviationJet(u, tn, delta / h)[0];
      if (isFinite(d)) { dev = d; chk.finite_recession_le_1pct = Math.abs(d) <= P.recession_limit; }
      else { nfDev = true; }                           // metadata never carries NaN/Infinity
    }
    var nfIn = !(isFinite(rs) && isFinite(delta) && rs > 0 && delta > 0 && isFinite(t / delta));
    if (nfIn) { chk.t_ge_5delta = null; chk.finite_recession_le_1pct = null; dev = null; }
    var out = { delta: nfIn ? null : delta, Rs: nfIn ? null : rs, t_over_delta: nfIn ? null : t / delta, recession_deviation: dev, checks: chk };
    function fail(code, message) { out.ok = false; out.code = code; out.message = message; return out; }
    if (!chk.zero_thickness) { return fail('zero_thickness', 't = 0: Wheeler conductor loss undefined (not zero)'); }
    if (!chk.t_over_h_min) { return fail('t_over_h_below_0.005', 't/h=' + g6(tn) + ' < ' + P.tn_min); }
    if (!chk.narrow_thin_excluded) { return fail('narrow_thin_region', 'W/h=' + g6(u) + ' < ' + P.narrow_u + ' and t/h=' + g6(tn) + ' < ' + P.narrow_tn); }
    if (nfIn) { return fail('non_finite_loss_inputs', 'skin depth / surface resistance not finite for this frequency and conductivity'); }
    if (nfDev) { return fail('non_finite_recession_deviation', 'finite-recession deviation not finite'); }
    if (!chk.t_ge_5delta) { return fail('t_below_5_skin_depths', 't/delta=' + g6(t / delta) + ' < ' + P.skin_factor); }
    if (!chk.finite_recession_le_1pct) { return fail('finite_recession_check_failed', '|R_fin/R_diff - 1| = ' + g6(Math.abs(dev)) + ' > ' + P.recession_limit); }
    out.ok = true; out.code = 'ok'; out.message = '';
    return out;
  }

  // ------------------------------------------------------------------ validation layer (msvalid.py)
  function checkInputs(o) {
    var spec = [['h', 'pos'], ['W', 'pos'], ['L', 'pos'], ['t', 'nonneg'], ['tand', 'nonneg'], ['rough', 'nonneg'], ['sigma', 'pos'], ['f', 'pos'],
                ['zref', 'pos'], ['ztarget', 'pos'], ['theta', 'pos'], ['er', 'er']];
    var iss = [], i, name, kind, v;
    for (i = 0; i < spec.length; i++) {
      name = spec[i][0]; kind = spec[i][1]; v = o[name];
      if (v === undefined || v === null) { continue; }
      if (!isNum(v)) { iss.push(issue('not_finite_number', name + ' must be a finite real number')); continue; }
      if (kind === 'pos' && !(v > 0)) { iss.push(issue('not_positive', name + ' must be > 0')); }
      if (kind === 'nonneg' && v < 0) { iss.push(issue('negative', name + ' must be >= 0')); }
      if (kind === 'er' && !(POLICY.er_min <= v && v <= POLICY.er_max)) { iss.push(issue('er_out_of_range', 'er must be in [' + POLICY.er_min + ', ' + POLICY.er_max + ']')); }
    }
    return iss;
  }
  function singleModeLimitsRaw(W, h, er) {
    var f_slab = C0 / (4.0 * h * Math.sqrt(er));
    var f_ho = C0 / (4.0 * h * Math.sqrt(er - 1.0));
    var f_tr = C0 / (2.0 * Math.sqrt(er) * (W + 0.4 * h));
    var f_kj_z = POLICY.hlam_max * C0 / h;
    var names = ['slab_mode(derated)', 'higher_order_mode', 'transverse_resonance', 'KJ_Z0_h_over_lambda0'];
    var vals = [f_slab * POLICY.slab_derate, f_ho, f_tr, f_kj_z], best = 0, i;
    for (i = 1; i < 4; i++) { if (vals[i] < vals[best]) { best = i; } }
    return { f_slab: f_slab, f_ho: f_ho, f_tr: f_tr, f_kj_z: f_kj_z, f_kj_e: 0.13 * C0 / h, f_limit: vals[best], limiting: names[best] };
  }
  function geometryIssues(W, h, t, er) {
    var iss = [], u = W / h, tn = t / h;
    if (!(le(POLICY.u_min, u) && le(u, POLICY.u_max))) { iss.push(issue('W_over_h_out_of_range', 'W/h=' + g6(u) + ' outside [' + POLICY.u_min + ', ' + POLICY.u_max + ']')); }
    if (!le(tn, POLICY.tn_max)) { iss.push(issue('t_over_h_too_large', 't/h=' + g6(tn) + ' > ' + POLICY.tn_max)); }
    if (t > 0 && !le(t / W, POLICY.tw_max)) { iss.push(issue('t_over_W_too_large', 't/W=' + g6(t / W) + ' > ' + POLICY.tw_max)); }
    return iss;
  }
  function modelPoint(W, h, t, er, f) {
    var u = W / h, tn = t / h, s = staticLine(u, er, tn), fn = f * h / 1e6;
    var ef = kjEr(u, fn, er, s.e), d = kjZl(u, fn, er, s.e, ef, s.z);
    if (!(isFinite(u) && isFinite(tn) && isFinite(fn) && isFinite(s.z) && isFinite(s.e) && isFinite(ef) && isFinite(d.base13) && isFinite(d.base14) && isFinite(d.ratio))) {
      return { err: issue('model_undefined', 'arithmetic failure: non-finite intermediate') };
    }
    if (!(d.base13 > 0 && d.base14 > 0 && d.ratio > 0)) { return { err: issue('model_undefined', 'non-positive KJ power base R13/R14') }; }
    if (!(isFinite(s.z) && s.z > 0 && isFinite(s.e) && s.e > 0 && isFinite(ef) && ef > 0 && isFinite(d.z) && d.z > 0)) {
      return { err: issue('non_finite_result', 'non-finite or non-positive Z0/eps_eff') };
    }
    return { mp: { u: u, tn: tn, fn: fn, z0s: s.z, es: s.e, ef: ef, zf: d.z } };
  }
  // lossless core = msvalid.analyze_point(..., loss_mode='ideal')
  function analyzeCore(W, h, t, er, f, tand, sigma, L) {
    var iss = checkInputs({ h: h, t: t, er: er, tand: tand, sigma: sigma, rough: 0.0, f: f, W: W, L: L });
    if (iss.length) { return res('invalid_input', iss); }
    var g = geometryIssues(W, h, t, er);
    if (g.length) { return res('outside_geometry_domain', g); }
    var lim = singleModeLimitsRaw(W, h, er);
    if (!le(f, lim.f_limit)) {
      return res('above_single_mode_limit', [issue('above_limit', 'f=' + g6(f) + ' Hz > ' + g6(lim.f_limit) + ' Hz (' + lim.limiting + ')')], { limits: lim });
    }
    var m = modelPoint(W, h, t, er, f);
    if (m.err) { return res('model_undefined', [m.err]); }
    var ef = m.mp.ef, zf = m.mp.zf, lam0 = C0 / f;
    var out = { Z0: zf, eeff: ef, Z0_static: m.mp.z0s, eeff_static: m.mp.es, lam_g: lam0 / Math.sqrt(ef),
                beta: 2 * Math.PI * f * Math.sqrt(ef) / C0, limits: lim };
    if (L !== undefined && L !== null) { out.theta_deg = degrees(out.beta * L); }
    return res(OK, [], out);
  }

  // ------------------------------------------------------------------ V2 analysis (mslib_v2.analyze_point_v2)
  function inputIssues(required, lossMode, checkMode) {
    var iss = [], i, name, val;
    for (i = 0; i < required.length; i++) {
      name = required[i][0]; val = required[i][1];
      if (val === undefined || val === null) { iss.push(issue('missing_input', name + ' is required')); }
      else if (!isNum(val)) { iss.push(issue('not_finite_number', name + ' must be a finite real number')); }
    }
    if (checkMode && !(typeof lossMode === 'string' && LOSS_MODES.indexOf(lossMode) >= 0)) {
      iss.push(issue('bad_loss_mode', "loss_mode must be exactly 'ideal' or 'low_loss' (got " + describe(lossMode) + ')'));
    }
    return iss;
  }
  // Phase 4.2.2 (F1 closure): the five known roughness aliases, identical to the student layer's list.  A key is "supplied" when it is an OWN key of the
  // input object, whatever its value (0, null, undefined, NaN, strings...): roughness is never silently dropped.  The general unknown-key policy of the
  // research API is unchanged.
  var ROUGHNESS_KEYS = ['rough', 'roughness', 'Ra', 'Rq', 'rms_roughness'];
  function roughnessIssue(inp) {
    if (inp !== null && typeof inp === 'object') {
      for (var i = 0; i < ROUGHNESS_KEYS.length; i++) {
        if (Object.prototype.hasOwnProperty.call(inp, ROUGHNESS_KEYS[i])) {
          return issue('roughness_not_supported', 'surface roughness is not modelled (smooth conductors only)');
        }
      }
    }
    return null;
  }
  function withDefault(v, d) { return v === undefined ? d : v; }
  // top-level contract of the line/sweep functions: roughness keys are rejected (never dropped) and freqs is either absent or a valid array
  function freqsIssues(fr, required) {
    var i;
    if (fr === undefined) { return required ? [issue('bad_freqs', 'freqs (array of frequencies in Hz) is required')] : []; }
    if (!Array.isArray(fr) || fr.length === 0) { return [issue('bad_freqs', 'freqs must be a non-empty array of finite frequencies in Hz (got ' + describe(fr) + ')')]; }
    if (fr.length > POLICY_V2.max_freqs) { return [issue('bad_freqs', 'freqs has more than ' + POLICY_V2.max_freqs + ' entries')]; }
    for (i = 0; i < fr.length; i++) {
      if (!(isNum(fr[i]) && fr[i] > 0)) { return [issue('bad_freqs', 'freqs[' + i + '] must be a finite number > 0 Hz (got ' + describe(fr[i]) + ')')]; }
    }
    return [];
  }
  function lineTopIssues(inp, freqsRequired, freqsChecked) {
    var iss = [], ri = roughnessIssue(inp);
    if (ri) { iss.push(ri); }
    iss = iss.concat(solverOptionIssues(inp));
    if (freqsChecked) { iss = iss.concat(freqsIssues(inp.freqs, freqsRequired)); }
    return iss;
  }

  function analyzeInner(inp) {
    if (inp === null || typeof inp !== 'object') { return res('invalid_input', [issue('missing_input', 'inputs object is required')]); }
    var W = inp.W, h = inp.h, t = inp.t, er = inp.er, f = inp.f;
    var tand = withDefault(inp.tand, 0.0), sigma = withDefault(inp.sigma, 5.8e7), mode = withDefault(inp.loss_mode, 'low_loss'), L = inp.L;
    var iss = inputIssues([['W', W], ['h', h], ['t', t], ['er', er], ['f', f], ['tand', tand], ['sigma', sigma]], mode, true);
    if (L !== undefined && L !== null && !isNum(L)) { iss.push(issue('not_finite_number', 'L must be a finite real number or None')); }
    var ri = roughnessIssue(inp); if (ri) { iss.push(ri); }
    if (mode === 'low_loss' && isNum(tand) && tand > POLICY_V2.tand_max) {
      iss.push(issue('tand_out_of_range', 'tand must be <= ' + POLICY_V2.tand_max + ' (low-loss dielectric formula domain)'));
    }
    if (iss.length) { return res('invalid_input', iss); }
    var core = analyzeCore(W, h, t, er, f, tand, sigma, L);
    if (core.status !== OK) { return core; }
    delete core.alpha_c; delete core.alpha_d; delete core.alpha; delete core.loss_status;
    if (mode === 'ideal') {
      core.loss_status = 'ideal_lossless'; core.loss_reason = 'ideal_lossless'; core.loss_message = ''; core.loss_checks = null; core.delta = null; core.Rs = null;
      core.t_over_delta = null; core.recession_deviation = null; core.alpha_c = 0.0; core.alpha_d = 0.0; core.alpha = 0.0;
      return core;
    }
    var cls = conductorLossStatus(W, h, t, f, sigma);
    core.delta = cls.delta; core.Rs = cls.Rs; core.t_over_delta = cls.t_over_delta; core.recession_deviation = cls.recession_deviation;
    core.loss_checks = JSON.parse(JSON.stringify(cls.checks)); core.loss_message = cls.message;
    if (!cls.ok) {
      core.loss_status = (cls.code === 'non_finite_loss_inputs' || cls.code === 'non_finite_recession_deviation') ? 'loss_non_finite' : 'conductor_loss_unavailable';
      core.loss_reason = cls.code; core.alpha_c = null; core.alpha_d = null; core.alpha = null;
      return core;
    }
    var u = W / h, tn = t / h;
    var ac = _internal.alphaCWheeler(u, tn, core.Z0_static, h, cls.Rs);
    var lam0 = C0 / f, es = core.eeff;
    var ad = Math.PI * er / (er - 1.0) * (es - 1.0) / Math.sqrt(es) * tand / lam0;       // Steer 4.3.1 with KJ effective permittivity at f
    if (!(isFinite(ac) && isFinite(ad) && ac >= 0.0 && ad >= 0.0)) {
      core.loss_status = 'loss_non_finite'; core.loss_reason = 'non_finite_or_negative'; core.alpha_c = null; core.alpha_d = null; core.alpha = null;
      return core;
    }
    core.loss_status = OK; core.loss_reason = 'ok'; core.alpha_c = ac; core.alpha_d = ad; core.alpha = ac + ad;
    return core;
  }
  // every supported result is scanned: an ok result never carries NaN/Infinity in any calculated quantity or metadata
  function nonFiniteResult() { return res('non_finite_result', [issue('non_finite_quantity', 'a calculated quantity is not finite for these inputs (overflow/underflow); no results are reported')]); }
  var analyzePointV2 = guard(function (inp) {
    var r = analyzeInner(inp);
    if (r.status === OK) { return allFinite(r) ? r : nonFiniteResult(); }
    return nullifyNonFinite(r);
  });

  // ------------------------------------------------------------------ network (mslib.s_params exponential form; mslib_v2.network_checked)
  function sParams(gl, z0, zref) {
    var g = (z0 - zref) / (z0 + zref), x = cexpNeg(gl);
    var x2 = cmul(x, x), gx2 = cmul(cmul({ re: g * g, im: 0.0 }, x), x);
    var den = { re: 1.0 - gx2.re, im: 0.0 - gx2.im };
    var one_m_x2 = { re: 1.0 - x2.re, im: 0.0 - x2.im };
    var s11 = cdiv(cmul({ re: g, im: 0.0 }, one_m_x2), den);
    var s21 = cdiv(cmul({ re: 1.0 - g * g, im: 0.0 }, x), den);
    return [s11, s21];
  }
  var networkChecked = guard(function (z0, gammaL, zref) {
    var iss = [];
    if (zref === undefined || zref === null || !isNum(zref) || !(zref > 0)) { iss.push(issue('bad_port_impedance', 'zref must be a finite real number > 0')); }
    if (z0 === undefined || z0 === null || !isNum(z0) || !(z0 > 0)) { iss.push(issue('bad_line_impedance', 'Z0 must be a finite real number > 0 (real-impedance model)')); }
    var g = null;
    if (isNum(gammaL)) { g = { re: gammaL, im: 0.0 }; }
    else if (gammaL && typeof gammaL === 'object' && typeof gammaL.re === 'number' && typeof gammaL.im === 'number') { g = gammaL; }
    if (g === null || !isFiniteC(g)) { iss.push(issue('bad_propagation_constant', 'gamma*L must be a finite number')); }
    else if (g.re < 0) { iss.push(issue('bad_propagation_constant', 'alpha*L must be >= 0 (passive line)')); }
    if (iss.length) { return { status: 'invalid_input', issues: iss, S11: null, S21: null }; }
    var s = sParams(g, z0, zref);
    if (!isFiniteC(s[0]) || !isFiniteC(s[1])) { return { status: 'non_finite_result', issues: [issue('non_finite_S', 'S-parameters not finite')], S11: null, S21: null }; }
    return { status: OK, issues: [], S11: s[0], S21: s[1] };
  });

  // ------------------------------------------------------------------ sweep (fixed geometry) (mslib_v2.sweep_v2)
  function linspace(a, b, n) {          // numpy.linspace semantics: start + i*step, last point forced to stop
    var out = new Array(n), step = (b - a) / (n - 1), i;
    for (i = 0; i < n; i++) { out[i] = i * step + a; }
    if (n > 1) { out[n - 1] = b; }
    return out;
  }
  function pointWithNetwork(inp, f, Lnum, zref) {
    var r = analyzePointV2({ W: inp.W, h: inp.h, t: inp.t, er: inp.er, f: f, tand: inp.tand, sigma: inp.sigma, loss_mode: inp.loss_mode, L: Lnum });
    if (r.status === OK) {
      var bad = [];
      if (!(isNum(inp.L) && inp.L > 0)) { bad.push(issue('bad_length', 'L must be a finite real number > 0')); }
      if (!(isNum(zref) && zref > 0)) { bad.push(issue('bad_port_impedance', 'zref must be a finite real number > 0')); }
      if (bad.length) { r = res('invalid_input', bad); }
      else {
        var n1 = networkChecked(r.Z0, { re: 0.0, im: r.beta * inp.L }, zref);
        r.S_lossless = (n1.status === OK) ? [n1.S11, n1.S21] : null;
        r.network_status = n1.status;
        if (r.loss_status === OK || r.loss_status === 'ideal_lossless') {
          var n2 = networkChecked(r.Z0, { re: r.alpha * inp.L, im: r.beta * inp.L }, zref);
          r.S_loss = (n2.status === OK) ? [n2.S11, n2.S21] : null;
        } else { r.S_loss = null; }
      }
    }
    if (r.status === OK && !allFinite(r)) { r = nonFiniteResult(); }
    r.f = f;
    return r;
  }
  var sweepV2 = guard(function (inp) {
    if (inp === null || typeof inp !== 'object') { return res('invalid_input', [issue('missing_input', 'inputs object with a freqs array is required')]); }
    var top = lineTopIssues(inp, true, true);
    if (top.length) { return res('invalid_input', top); }
    var zref = withDefault(inp.zref, 50.0), Lnum = isNum(inp.L) ? inp.L : undefined, pts = [], i;
    for (i = 0; i < inp.freqs.length; i++) { pts.push(pointWithNetwork(inp, inp.freqs[i], Lnum, zref)); }
    return pts;
  });
  // public array-returning function must also never throw; sweepV2 returns an error object only for malformed top-level input

  // ------------------------------------------------------------------ Brent root finder (port of scipy.optimize.brentq C core)
  function brentq(fn, xa, xb, xtol, rtol, maxiter) {
    var xpre = xa, xcur = xb, xblk = 0.0, fpre, fcur, fblk = 0.0, spre = 0.0, scur = 0.0, sbis, delta, stry, dpre, dblk, i, iters = 0, funcalls = 2;
    fpre = fn(xpre); fcur = fn(xcur);
    if (fpre === 0) { return { x: xpre, iterations: 0, funcalls: funcalls, converged: true }; }
    if (fcur === 0) { return { x: xcur, iterations: 0, funcalls: funcalls, converged: true }; }
    if ((fpre < 0) === (fcur < 0)) { return { x: NaN, iterations: 0, funcalls: funcalls, converged: false, error: 'sign' }; }
    for (i = 0; i < maxiter; i++) {
      iters++;
      if (fpre !== 0 && fcur !== 0 && ((fpre < 0) !== (fcur < 0))) { xblk = xpre; fblk = fpre; spre = scur = xcur - xpre; }
      if (Math.abs(fblk) < Math.abs(fcur)) {
        xpre = xcur; xcur = xblk; xblk = xpre;
        fpre = fcur; fcur = fblk; fblk = fpre;
      }
      delta = (xtol + rtol * Math.abs(xcur)) / 2;
      sbis = (xblk - xcur) / 2;
      if (fcur === 0 || Math.abs(sbis) < delta) { return { x: xcur, iterations: iters, funcalls: funcalls, converged: true }; }
      if (Math.abs(spre) > delta && Math.abs(fcur) < Math.abs(fpre)) {
        if (xpre === xblk) { stry = -fcur * (xcur - xpre) / (fcur - fpre); }
        else {
          dpre = (fpre - fcur) / (xpre - xcur); dblk = (fblk - fcur) / (xblk - xcur);
          stry = -fcur * (fblk * dblk - fpre * dpre) / (dblk * dpre * (fblk - fpre));
        }
        if (2 * Math.abs(stry) < Math.min(Math.abs(spre), 3 * Math.abs(sbis) - delta)) { spre = scur; scur = stry; }
        else { spre = sbis; scur = sbis; }
      } else { spre = sbis; scur = sbis; }
      xpre = xcur; fpre = fcur;
      if (Math.abs(scur) > delta) { xcur += scur; } else { xcur += (sbis > 0 ? delta : -delta); }
      fcur = fn(xcur); funcalls++;
    }
    return { x: xcur, iterations: iters, funcalls: funcalls, converged: false, error: 'iteration_limit' };
  }

  // ------------------------------------------------------------------ inverse design (msvalid.design_width + mslib_v2.design_width wrapper)
  function designDomain(h, t, er, f) {
    var u_lo = Math.max(POLICY.u_min, Math.pow(POLICY.tw_max, -1) * t / h);
    var w_tr = C0 / (2.0 * Math.sqrt(er) * f) - 0.4 * h;
    var u_hi = Math.min(POLICY.u_max, w_tr / h);
    return { lo_bound: u_lo > POLICY.u_min ? 'thickness_t_over_W' : 'model_min_W_over_h', hi_bound: u_hi < POLICY.u_max ? 'transverse_resonance' : 'model_max_W_over_h', u_lo: u_lo, u_hi: u_hi };
  }
  var TOL_RES = 1e-9, MAX_ITER = 100;      // approved production solver configuration (not caller-configurable)
  function NonFinite(u) { this.u = u; }
  function designCore(h, t, er, f, zt, theta, tolRes, maxIter, zHook) {
    var iss = checkInputs({ h: h, t: t, er: er, f: f, ztarget: zt, theta: theta });
    if (iss.length) { return res('invalid_input', iss); }
    if (!le(t / h, POLICY.tn_max)) { return res('outside_geometry_domain', [issue('t_over_h_too_large', 't/h=' + g6(t / h) + ' > ' + POLICY.tn_max)]); }
    var lim0 = singleModeLimitsRaw(1.0, h, er);
    var f_wi = Math.min(lim0.f_slab * POLICY.slab_derate, lim0.f_ho, lim0.f_kj_z);
    if (!le(f, f_wi)) { return res('above_single_mode_limit', [issue('design_frequency_above_W_independent_limit', 'f=' + g6(f) + ' > ' + g6(f_wi) + ' Hz')], { limits: lim0 }); }
    var dom = designDomain(h, t, er, f), u_lo = dom.u_lo, u_hi = dom.u_hi;
    if (!(u_hi >= u_lo)) { return res('empty_search_domain', [issue('domain_empty', 'constraints leave no admissible width')], { domain: dom }); }
    function zfun(u) {
      var z;
      if (zHook) { z = zHook(u); }
      else { var m = modelPoint(u * h, h, t, er, f); z = m.err ? null : m.mp.zf; }
      if (z === null || z === undefined || !isFinite(z)) { throw new NonFinite(u); }
      return z;
    }
    var z_lo, z_hi;
    try { z_lo = zfun(u_lo); z_hi = zfun(u_hi); }
    catch (e) { if (e instanceof NonFinite) { return res('model_undefined', [issue('model_undefined_at_domain_end', 'u=' + g6(e.u))], { domain: dom }); } throw e; }
    var rng = { z_at_u_lo: z_lo, z_at_u_hi: z_hi }, u, it;
    if (Math.abs(z_lo - zt) <= tolRes) { u = u_lo; it = 0; }
    else if (Math.abs(z_hi - zt) <= tolRes) { u = u_hi; it = 0; }
    else if ((z_lo - zt) * (z_hi - zt) > 0) {
      return res('no_solution_in_domain', [issue('target_outside_achievable_range', 'achievable [' + g6(Math.min(z_lo, z_hi)) + ', ' + g6(Math.max(z_lo, z_hi)) + '] ohm')],
        { domain: dom, z_at_u_lo: z_lo, z_at_u_hi: z_hi });
    } else {
      var b;
      try { b = brentq(function (x) { return zfun(x) - zt; }, u_lo, u_hi, 1e-14, 1e-15, maxIter); }
      catch (e2) { if (e2 instanceof NonFinite) { return res('model_undefined', [issue('non_finite_intermediate', 'u=' + g6(e2.u))], { domain: dom }); } throw e2; }
      if (!b.converged) { return res('iteration_limit', [issue('max_iter_reached', 'max_iter=' + maxIter)], { domain: dom, z_at_u_lo: z_lo, z_at_u_hi: z_hi }); }
      u = b.x; it = b.iterations;
    }
    var resid = zfun(u) - zt;
    if (Math.abs(resid) > tolRes) { return res('residual_too_large', [issue('residual', g6(resid) + ' ohm')], { domain: dom, u: u, z_at_u_lo: z_lo, z_at_u_hi: z_hi }); }
    var W = u * h;
    var chk = analyzeCore(W, h, t, er, f, 0.0, 5.8e7, undefined);
    if (chk.status !== OK) { return res('post_check_failed', chk.issues, { domain: dom, u: u }); }
    var L = theta / 360.0 * chk.lam_g;
    return res(OK, [], { u: u, W: W, L: L, iterations: it, residual: resid, Z0: chk.Z0, eeff: chk.eeff, lam_g: chk.lam_g, domain: dom, z_at_u_lo: z_lo, z_at_u_hi: z_hi });
  }
  var designWidth = guard(function (inp) {
    if (inp === null || typeof inp !== 'object') { return res('invalid_input', [issue('missing_input', 'inputs object is required')]); }
    var h = inp.h, t = inp.t, er = inp.er, f = inp.f, zt = inp.z_target, theta = withDefault(inp.theta, 90.0);
    var iss = inputIssues([['h', h], ['t', t], ['er', er], ['f', f], ['z_target', zt], ['theta', theta]], null, false);
    var ri = roughnessIssue(inp); if (ri) { iss.push(ri); }
    iss = iss.concat(solverOptionIssues(inp));
    if (iss.length) { return res('invalid_input', iss); }
    var d = designCore(h, t, er, f, zt, theta, TOL_RES, MAX_ITER, undefined);
    if (d.status === 'above_single_mode_limit' && d.limits) {
      var lim = d.limits, wi = { 'slab_mode(derated)': lim.f_slab * POLICY.slab_derate, 'higher_order_mode': lim.f_ho, 'KJ_Z0_h_over_lambda0': lim.f_kj_z };
      var names = ['slab_mode(derated)', 'higher_order_mode', 'KJ_Z0_h_over_lambda0'], nm = names[0], i;
      for (i = 1; i < 3; i++) { if (wi[names[i]] < wi[nm]) { nm = names[i]; } }
      d.limits = { scope: 'W-independent limits only (the W-dependent transverse-resonance limit bounds the search interval and was not evaluated)',
                   f_slab: lim.f_slab, f_slab_derated: wi['slab_mode(derated)'], f_ho: lim.f_ho, f_kj_z: lim.f_kj_z, f_limit_W_independent: wi[nm], limiting: nm, f_design: f };
    }
    if (d.status === OK && !(isNum(d.L) && d.L > 0 && isNum(d.W) && d.W > 0)) {
      return res('non_positive_length', [issue('synthesised_length_not_positive', 'L or W is not finite and > 0')], { domain: nullifyNonFinite(d.domain) });
    }
    if (d.status === OK) { return allFinite(d) ? d : nonFiniteResult(); }
    return nullifyNonFinite(d);
  });

  // ------------------------------------------------------------------ equivalent circuit (single-frequency low-loss convention, unchanged)
  function rlgcEquivalent(r) {
    var iss = [], nul = { L: null, C: null, R: null, G: null };
    if (r === null || typeof r !== 'object' || Array.isArray(r)) { return res('invalid_input', [issue('missing_input', 'an analysis result object is required')], nul); }
    if (!(isNum(r.Z0) && r.Z0 > 0)) { iss.push(issue('bad_line_impedance', 'Z0 must be a finite number > 0')); }
    if (!(isNum(r.eeff) && r.eeff > 0)) { iss.push(issue('bad_eeff', 'eeff must be a finite number > 0')); }
    var cNull = (r.alpha_c === null || r.alpha_c === undefined), dNull = (r.alpha_d === null || r.alpha_d === undefined);
    var lossy = !cNull && !dNull;
    if (cNull !== dNull) { iss.push(issue('inconsistent_attenuation', 'alpha_c and alpha_d must be either both available (finite numbers >= 0) or both unavailable (null)')); }
    else if (lossy) {
      if (!(isNum(r.alpha_c) && r.alpha_c >= 0)) { iss.push(issue('bad_alpha', 'alpha_c must be a finite number >= 0')); }
      if (!(isNum(r.alpha_d) && r.alpha_d >= 0)) { iss.push(issue('bad_alpha', 'alpha_d must be a finite number >= 0')); }
      if (!(isNum(r.Z0_static) && r.Z0_static > 0)) { iss.push(issue('bad_line_impedance', 'Z0_static must be a finite number > 0 when attenuation is available')); }
    }
    if (iss.length) { return res('invalid_input', iss, nul); }
    var z0 = r.Z0, ee = r.eeff;
    var out = { L: z0 * Math.sqrt(ee) / C0, C: Math.sqrt(ee) / (C0 * z0), R: null, G: null };
    if (lossy) {
      out.R = 2.0 * r.alpha_c * z0;
      out.G = 2.0 * r.alpha_d / z0;
      out.R_wheeler_static = 2.0 * r.alpha_c * r.Z0_static;
    }
    if (!allFinite(out)) { return res('non_finite_result', [issue('non_finite_quantity', 'equivalent-circuit element overflow')], nul); }
    return res(OK, [], out);
  }

  // ------------------------------------------------------------------ derived quantities and high-level functions
  function derived(r, L, zref) {
    // r: validated analysis result at one frequency; adds vp, propagation phase delay, dB values.  No new physics: vp = c/sqrt(eeff), tau = beta L / omega.
    var o = {};
    o.vp = C0 / Math.sqrt(r.eeff);
    if (isNum(L)) { o.tau = L * Math.sqrt(r.eeff) / C0; }
    if (r.alpha_c !== null && r.alpha_c !== undefined) {
      o.alpha_c_dB_m = r.alpha_c * NP_TO_DB; o.alpha_d_dB_m = r.alpha_d * NP_TO_DB; o.alpha_dB_m = r.alpha * NP_TO_DB;
      if (isNum(L)) { o.line_loss_dB = r.alpha * NP_TO_DB * L; }
    }
    return o;
  }
  function sSummary(S) {
    if (!S) { return null; }
    return { S11: S[0], S21: S[1], S11_mag: cabs(S[0]), S21_mag: cabs(S[1]), S11_dB: dB(S[0]), S21_dB: dB(S[1]), S11_phase_deg: phaseDeg(S[0]), S21_phase_deg: phaseDeg(S[1]) };
  }
  // Exact operating-frequency evaluation of a physical line, independent of any sweep grid.
  var evaluateAtFrequency = guard(function (inp) {
    if (inp === null || typeof inp !== 'object') { return res('invalid_input', [issue('missing_input', 'inputs object is required')]); }
    var top = lineTopIssues(inp, false, false);
    if (top.length) { return res('invalid_input', top); }
    var zref = withDefault(inp.zref, 50.0);
    var p = pointWithNetwork(inp, inp.f, isNum(inp.L) ? inp.L : undefined, zref);
    if (p.status !== OK) { return p; }
    p.derived = derived(p, inp.L, zref);
    p.S_lossless_summary = sSummary(p.S_lossless);
    p.S_loss_summary = sSummary(p.S_loss);
    p.rlgc = rlgcEquivalent(p);
    if (!allFinite(p)) { return nonFiniteResult(); }
    return p;
  });
  // Design mode: W for the specified dispersed Z0 at f0, L for the requested electrical length at the same f0, then exact f0 evaluation
  // and (optionally) a fixed-geometry sweep.  The physical geometry is frozen for the sweep.
  var designLine = guard(function (inp) {
    if (inp === null || typeof inp !== 'object') { return res('invalid_input', [issue('missing_input', 'inputs object is required')]); }
    var top = lineTopIssues(inp, false, true);
    if (top.length) { return res('invalid_input', top); }
    var d = designWidth({ h: inp.h, t: inp.t, er: inp.er, f: inp.f0, z_target: inp.z_target, theta: inp.theta });
    if (d.status !== OK) { return res(d.status, d.issues, { stage: 'design', design: d }); }
    return completeLine('design', d.W, d.L, inp, d);
  });
  var analyzeLine = guard(function (inp) {
    if (inp === null || typeof inp !== 'object') { return res('invalid_input', [issue('missing_input', 'inputs object is required')]); }
    var top = lineTopIssues(inp, false, true);
    if (top.length) { return res('invalid_input', top); }
    return completeLine('analysis', inp.W, inp.L, inp, null);
  });
  function completeLine(mode, W, L, inp, design) {
    var base = { W: W, h: inp.h, t: inp.t, er: inp.er, tand: inp.tand, sigma: inp.sigma, loss_mode: inp.loss_mode, L: L, zref: inp.zref };
    var at = evaluateAtFrequency(Object.assign({}, base, { f: inp.f0 }));
    if (at.status !== OK) { return res(at.status, at.issues, { stage: 'evaluation_at_f0', mode: mode, at_f0: at, design: design }); }
    var out = res(OK, [], { mode: mode, geometry: { W: W, L: L, h: inp.h, t: inp.t, er: inp.er }, design: design, at_f0: at });
    if (inp.freqs !== undefined) {          // already validated by lineTopIssues: a present freqs is always a valid array
      out.sweep = sweepV2(Object.assign({}, base, { freqs: inp.freqs }));
    }
    return out;
  }
  // validated public wrappers for the two remaining analytic helpers
  var singleModeLimits = function (W, h, er) {
    var iss = [];
    if (!(isNum(W) && W > 0)) { iss.push(issue('not_positive', 'W must be a finite number > 0')); }
    if (!(isNum(h) && h > 0)) { iss.push(issue('not_positive', 'h must be a finite number > 0')); }
    if (!(isNum(er) && POLICY.er_min <= er && er <= POLICY.er_max)) { iss.push(issue('er_out_of_range', 'er must be a finite number in [' + POLICY.er_min + ', ' + POLICY.er_max + ']')); }
    if (iss.length) { return res('invalid_input', iss); }
    var lim = singleModeLimitsRaw(W, h, er);
    if (!allFinite(lim)) { return nonFiniteResult(); }
    return Object.assign({ status: OK, issues: [] }, lim);
  };
  var conductorLossStatusPublic = function (W, h, t, f, sigma) {
    var iss = [], nm = ['W', 'h', 'f', 'sigma'], v = [W, h, f, sigma], i;
    for (i = 0; i < 4; i++) { if (!(isNum(v[i]) && v[i] > 0)) { iss.push(issue('not_positive', nm[i] + ' must be a finite number > 0')); } }
    if (!(isNum(t) && t >= 0)) { iss.push(issue('negative', 't must be a finite number >= 0')); }
    var SCOPE = 'L1-L5 conductor-loss checks plus the general geometry domain only (W/h, t/h, t/W). ok:true does NOT establish overall model validity: single-mode / frequency limits (need er) and the rest of the validation contract are enforced by analyzePoint / evaluateAtFrequency.';
    if (iss.length) { return { status: 'invalid_input', issues: iss, ok: false, code: 'invalid_input', message: 'invalid input', checks: null, delta: null, Rs: null, t_over_delta: null, recession_deviation: null, geometry_domain_ok: null, scope: SCOPE }; }
    var gi = geometryIssues(W, h, t, 0);
    if (gi.length) { return { status: 'outside_geometry_domain', issues: gi, ok: false, code: 'outside_geometry_domain', message: gi[0].message, checks: null, delta: null, Rs: null, t_over_delta: null, recession_deviation: null, geometry_domain_ok: false, scope: SCOPE }; }
    var r = conductorLossStatus(W, h, t, f, sigma);
    r.status = 'ok'; r.issues = []; r.geometry_domain_ok = true; r.scope = SCOPE;
    return nullifyNonFinite(r);
  };
  function unwrapDegrees(arr) {          // numpy.unwrap on degrees (period 360), for presentation of phase curves
    var out = arr.slice(), i, d, adj = 0.0;
    for (i = 1; i < arr.length; i++) {
      d = arr[i] - arr[i - 1];
      if (d > 180.0) { adj -= 360.0 * Math.ceil((d - 180.0) / 360.0); } else if (d < -180.0) { adj += 360.0 * Math.ceil((-d - 180.0) / 360.0); }
      out[i] = arr[i] + adj;
    }
    return out;
  }

  return {
    VERSION: VERSION, SPEC: SPEC,
    constants: { C0: C0, MU0: MU0, EPS0: EPS0, ZF0: ZF0, NP_TO_DB: NP_TO_DB },
    policy: { POLICY: POLICY, POLICY_V2: POLICY_V2, LOSS_MODES: LOSS_MODES, LOSS_KEYS: LOSS_KEYS },
    // public API
    analyzePoint: analyzePointV2,
    designWidth: designWidth,
    sweep: sweepV2,
    networkChecked: networkChecked,
    rlgcEquivalent: rlgcEquivalent,
    conductorLossStatus: conductorLossStatusPublic,
    evaluateAtFrequency: evaluateAtFrequency,
    designLine: designLine,
    analyzeLine: analyzeLine,
    singleModeLimits: singleModeLimits,
    publicApi: ['analyzePoint', 'designWidth', 'sweep', 'networkChecked', 'rlgcEquivalent', 'conductorLossStatus', 'evaluateAtFrequency', 'designLine', 'analyzeLine', 'singleModeLimits'],
    // UNCHECKED mathematical helpers: pure functions with preconditions (finite, in-domain, correctly typed arguments).  They are NOT exception-safe
    // and perform no validation; use only on values already validated by a public entry point.
    unchecked: {
      _contract: 'preconditions only; may throw or return NaN/Infinity for malformed arguments',
      linspace: linspace, unwrapDegrees: unwrapDegrees, dB: dB, phaseDeg: phaseDeg, cabs: cabs,
      tline: { sParams: sParams, staticLine: staticLine, hjZ1: hjZ1, hjEr: hjEr, hjDw: hjDw, kjEr: kjEr, kjZl: kjZl, skin: skin, brentq: brentq }
    },
    // verification access (not part of the student-facing contract)
    _internal: Object.assign(_internal, {
      counters: _counters, clearCache: function () { _geo.clear(); },
      designCoreWithHook: designCore, singleModeLimitsRaw: singleModeLimitsRaw, conductorLossStatusRaw: conductorLossStatus, allFinite: allFinite,
      geometryFactor: geometryFactor, dZdsAD: dZdsAD, zAirSeries: zAirSeries, recessionDeviationJet: recessionDeviationJet,
      zAirFloat: function (u, tn) { return zAir(u, tn, FloatA); }, checkInputs: checkInputs, modelPoint: modelPoint, designDomain: designDomain,
      geometryIssues: geometryIssues, designCore: designCore
    })
  };
}));
