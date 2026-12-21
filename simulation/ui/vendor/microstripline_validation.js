/*
 * microstripline_validation.js -- Phase 4.2 student-facing validation layer (A19, A4, A17-A24)
 * Microwave Virtual Lab, Virtual Labs, Ministry of Education, Government of India.
 *
 * Separate from the reusable mathematical core (microstripline_engine.js).  This module
 *   1. validates ONLY the active, mode-specific student inputs against the approved ranges (inclusive),
 *   2. never substitutes defaults for missing/null active inputs (preset values are the UI's job),
 *   3. never clamps: an out-of-range value is rejected with a structured, field-specific issue,
 *   4. rejects unknown keys and roughness keys (surface roughness is not modelled),
 *   5. ignores inactive inputs (ideal-lossless: tand, sigma; design mode: W_mm, L_mm; analysis mode: z_target, theta_deg) and NEVER forwards them,
 *   6. converts student units (mm, um, GHz) to SI by exact decimal-string scaling, then calls the validated public entry points of the engine,
 *   7. passes engine statuses through unchanged and adds a student-readable message.
 *
 * Student-unit field names: mode ('design'|'analysis'), loss_mode ('ideal'|'low_loss'), er, h_mm, t_um, tand, sigma (S/m), f0_GHz,
 * z_target (ohm), theta_deg, zref (ohm), W_mm, L_mm, sweep_start_GHz, sweep_stop_GHz, sweep_points.
 * Numbers must be JS numbers (the UI parses its text fields); strings are rejected, not coerced.
 * No DOM, no timers, no randomness.  UMD: CommonJS or browser global `MicrostripValidation` (the engine must be loaded first).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) { module.exports = factory(require('./microstripline_engine.js')); }
  else { root.MicrostripValidation = factory(root.MicrostripEngine); }
}(typeof self !== 'undefined' ? self : this, function (E) {
  'use strict';

  var RANGES = {                                   // approved Phase 3 / A19 inclusive ranges
    er:              { min: 2,    max: 18,   unit: '' },
    h_mm:            { min: 0.1,  max: 3.2,  unit: 'mm' },
    t_um:            { min: 0,    max: 105,  unit: 'um' },
    tand:            { min: 0,    max: 0.05, unit: '' },
    sigma:           { min: 1e7,  max: 6.3e7, unit: 'S/m' },
    f0_GHz:          { min: 0.1,  max: 10,   unit: 'GHz' },
    z_target:        { min: 20,   max: 120,  unit: 'ohm' },
    theta_deg:       { min: 1,    max: 360,  unit: 'deg' },
    zref:            { min: 10,   max: 200,  unit: 'ohm' },
    L_mm:            { min: 0.01, max: 3000, unit: 'mm' },
    sweep_start_GHz: { min: 0.1,  max: 10,   unit: 'GHz' },
    sweep_stop_GHz:  { min: 0.1,  max: 10,   unit: 'GHz' }
  };
  var W_OVER_H = { min: 0.1, max: 10, rel_tol: 1e-12 };      // analysis strip width 0.1h..10h (inclusive, 1e-12 relative for the ratio)
  var SWEEP_POINTS = 201;
  var KNOWN = ['mode', 'loss_mode', 'er', 'h_mm', 't_um', 'tand', 'sigma', 'f0_GHz', 'z_target', 'theta_deg', 'zref', 'W_mm', 'L_mm',
               'sweep_start_GHz', 'sweep_stop_GHz', 'sweep_points'];
  var ROUGH = ['rough', 'roughness', 'Ra', 'Rq', 'rms_roughness'];

  function issue(code, field, message, extra) {
    var o = { code: code, field: field, message: message }, k;
    if (extra) { for (k in extra) { if (Object.prototype.hasOwnProperty.call(extra, k)) { o[k] = extra[k]; } } }
    return o;
  }
  function describe(v) {
    if (typeof v === 'string') { return JSON.stringify(v.length > 30 ? v.slice(0, 30) + '...' : v); }
    if (v === null) { return 'null'; }
    if (v === undefined) { return 'undefined'; }
    if (Array.isArray(v)) { return 'array'; }
    if (typeof v === 'number') { return String(v); }
    return typeof v;
  }
  function isNum(x) { return typeof x === 'number' && isFinite(x); }
  // exact decimal scaling: Number('<shortest repr>e<exp>') equals the correctly rounded literal (v * 1e-3 is not always equal to the literal)
  function scale(v, exp) {
    var s = String(v), m = s.split('e'), e0 = m.length > 1 ? parseInt(m[1], 10) : 0;
    return Number(m[0] + 'e' + (e0 + exp));
  }

  function activeFields(mode, lossMode) {
    var a = ['mode', 'loss_mode', 'er', 'h_mm', 't_um', 'f0_GHz', 'zref', 'sweep_start_GHz', 'sweep_stop_GHz', 'sweep_points'];
    if (mode === 'design') { a.push('z_target', 'theta_deg'); }
    if (mode === 'analysis') { a.push('W_mm', 'L_mm'); }
    if (lossMode === 'low_loss') { a.push('tand', 'sigma'); }
    return a;
  }

  // validateStudentInputs(raw) -> { status:'ok'|'invalid_input', issues:[{code,field,message}], active:[...], ignored_inactive:[...], engine: {SI inputs} | null }
  function validateStudentInputs(raw) {
    var iss = [], ignored = [], k, i;
    if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
      return { status: 'invalid_input', issues: [issue('missing_input', null, 'An inputs object is required.')], active: [], ignored_inactive: [], engine: null };
    }
    var keys = Object.keys(raw);
    for (i = 0; i < keys.length; i++) {
      k = keys[i];
      if (ROUGH.indexOf(k) >= 0) { iss.push(issue('roughness_not_supported', k, 'Surface roughness is not modelled in this experiment (smooth conductors only).')); }
      else if (KNOWN.indexOf(k) < 0) { iss.push(issue('unknown_input', k, 'Unknown input "' + k.slice(0, 40) + '"; it was not used.')); }
    }
    var mode = raw.mode, lossMode = raw.loss_mode;
    if (mode === undefined || mode === null) { iss.push(issue('missing_input', 'mode', 'Select Design or Analysis mode.')); }
    else if (mode !== 'design' && mode !== 'analysis') { iss.push(issue('bad_mode', 'mode', "mode must be exactly 'design' or 'analysis' (got " + describe(mode) + ').')); }
    if (lossMode === undefined || lossMode === null) { iss.push(issue('missing_input', 'loss_mode', 'Select ideal-lossless or low-loss mode.')); }
    else if (lossMode !== 'ideal' && lossMode !== 'low_loss') { iss.push(issue('bad_loss_mode', 'loss_mode', "loss_mode must be exactly 'ideal' or 'low_loss' (got " + describe(lossMode) + ').')); }
    var modeOk = (mode === 'design' || mode === 'analysis'), lmOk = (lossMode === 'ideal' || lossMode === 'low_loss');
    var active = activeFields(modeOk ? mode : null, lmOk ? lossMode : null);
    if (!modeOk) { active = active.concat(['z_target', 'theta_deg', 'W_mm', 'L_mm']); }       // unknown mode: check everything so no input goes unvalidated
    if (!lmOk) { active = active.concat(['tand', 'sigma']); }
    for (i = 0; i < KNOWN.length; i++) { if (active.indexOf(KNOWN[i]) < 0 && raw[KNOWN[i]] !== undefined) { ignored.push(KNOWN[i]); } }
    var v = {};
    for (i = 0; i < active.length; i++) {
      k = active[i];
      if (k === 'mode' || k === 'loss_mode') { continue; }
      var x = raw[k];
      if (x === undefined || x === null) { iss.push(issue('missing_input', k, 'Enter a value for ' + k + '.')); continue; }
      if (typeof x !== 'number') { iss.push(issue('not_a_number', k, k + ' must be a number (got ' + describe(x) + ').')); continue; }
      if (!isFinite(x)) { iss.push(issue('not_finite', k, k + ' must be a finite number (got ' + describe(x) + ').')); continue; }
      if (k === 'sweep_points') {
        if (x !== SWEEP_POINTS) { iss.push(issue('sweep_points_not_201', k, 'The sweep uses exactly ' + SWEEP_POINTS + ' points (got ' + x + ').', { required: SWEEP_POINTS })); continue; }
      } else if (k === 'W_mm') {
        if (!(x > 0)) { iss.push(issue('out_of_range', k, 'Strip width must be > 0 mm.')); continue; }
      } else if (RANGES[k]) {
        if (x < RANGES[k].min || x > RANGES[k].max) {
          iss.push(issue('out_of_range', k, k + ' must be between ' + RANGES[k].min + ' and ' + RANGES[k].max + (RANGES[k].unit ? ' ' + RANGES[k].unit : '') + ' (got ' + x + ').', { min: RANGES[k].min, max: RANGES[k].max, value: x }));
          continue;
        }
      }
      v[k] = x;
    }
    if (active.indexOf('W_mm') >= 0 && v.W_mm !== undefined && v.h_mm !== undefined) {
      var u = v.W_mm / v.h_mm;
      if (u < W_OVER_H.min * (1 - W_OVER_H.rel_tol) || u > W_OVER_H.max * (1 + W_OVER_H.rel_tol)) {
        var uOk = isFinite(u);    // diagnostic metadata is finite or explicitly null (a ratio that overflows is reported as null)
        iss.push(issue('out_of_range', 'W_mm', 'Strip width must be between 0.1h and 10h, i.e. W/h between ' + W_OVER_H.min + ' and ' + W_OVER_H.max + (uOk ? ' (got ' + Number(u.toPrecision(6)) + ').' : ' (the entered width is far too large: W/h is not representable).'), { min_W_over_h: W_OVER_H.min, max_W_over_h: W_OVER_H.max, W_over_h: uOk ? u : null }));
        delete v.W_mm;
      }
    }
    if (v.sweep_start_GHz !== undefined && v.sweep_stop_GHz !== undefined && !(v.sweep_start_GHz < v.sweep_stop_GHz)) {
      iss.push(issue('sweep_start_not_below_stop', 'sweep_start_GHz', 'The sweep start frequency must be strictly below the stop frequency.'));
    }
    if (iss.length) { return { status: 'invalid_input', issues: iss, active: active, ignored_inactive: ignored, engine: null }; }
    // all active inputs are valid -> SI engine inputs (inactive inputs are never forwarded)
    var grid = E.unchecked.linspace(scale(v.sweep_start_GHz, 9), scale(v.sweep_stop_GHz, 9), SWEEP_POINTS), gi, gbad = null;
    for (gi = 0; gi < grid.length; gi++) { if (!isFinite(grid[gi]) || (gi > 0 && !(grid[gi] > grid[gi - 1]))) { gbad = gi; break; } }
    if (gbad === null && !(grid[0] === scale(v.sweep_start_GHz, 9) && grid[SWEEP_POINTS - 1] === scale(v.sweep_stop_GHz, 9))) { gbad = 0; }
    if (gbad !== null) {
      return { status: 'invalid_input', issues: [issue('sweep_grid_not_resolvable', 'sweep_stop_GHz', 'The sweep span is too small for ' + SWEEP_POINTS + ' distinct frequencies in double precision; choose a wider span (the point count and the interval are never changed automatically).', { points: SWEEP_POINTS })], active: active, ignored_inactive: ignored, engine: null };
    }
    var eng = { loss_mode: lossMode, h: scale(v.h_mm, -3), t: scale(v.t_um, -6), er: v.er, f0: scale(v.f0_GHz, 9), zref: v.zref,
                freqs: grid };
    if (mode === 'design') { eng.z_target = v.z_target; eng.theta = v.theta_deg; }
    else { eng.W = scale(v.W_mm, -3); eng.L = scale(v.L_mm, -3); }
    if (lossMode === 'low_loss') { eng.tand = v.tand; eng.sigma = v.sigma; }
    return { status: 'ok', issues: [], active: active, ignored_inactive: ignored, engine: eng };
  }

  var STATUS_TEXT = {
    outside_geometry_domain: 'This geometry is outside the validated model range (check W/h, t/h and t/W).',
    above_single_mode_limit: 'The frequency is above the single-mode / model validity limit for this geometry. Results are not shown.',
    no_solution_in_domain: 'The target impedance cannot be reached inside the valid width range for these inputs.',
    empty_search_domain: 'No admissible strip width exists for these inputs.',
    iteration_limit: 'The width search did not converge.',
    residual_too_large: 'The width search did not reach the required impedance accuracy.',
    post_check_failed: 'The synthesised line failed the final consistency check.',
    non_positive_length: 'The synthesised line length is not a valid positive number.',
    model_undefined: 'The model is undefined for these inputs.',
    non_finite_result: 'A calculated quantity is not finite for these inputs; no results are shown.',
    invalid_input: 'One or more inputs are invalid.'
  };
  function annotate(r) {
    if (r && typeof r === 'object' && !Array.isArray(r) && r.status !== 'ok' && STATUS_TEXT[r.status]) { r.student_message = STATUS_TEXT[r.status]; }
    return r;
  }

  // run(raw): validate, then call the engine's validated entry point.  Returns { status, validation, result }.
  function run(raw) {
    var val = validateStudentInputs(raw);
    if (val.status !== 'ok') { return { status: 'invalid_input', stage: 'input_validation', validation: val, result: null }; }
    var r = (raw.mode === 'design') ? E.designLine(val.engine) : E.analyzeLine(val.engine);
    annotate(r);
    var out = { status: r.status, stage: r.status === 'ok' ? 'complete' : 'engine', validation: val, result: r };
    if (r && r.student_message) { out.student_message = r.student_message; }
    if (r.status === 'ok' && raw.mode === 'design') {
      var Lmm = scale_to_mm(r.geometry.L);
      if (!(isNum(Lmm) && Lmm >= RANGES.L_mm.min && Lmm <= RANGES.L_mm.max)) {
        out.status = 'synthesized_length_out_of_range'; out.stage = 'post_check';
        out.student_message = 'The synthesised physical length (' + Lmm + ' mm) is outside the supported range 0.01-3000 mm; no results are shown.';
        out.result = null;
        out.synthesized_length_mm = Lmm;
      }
    }
    return out;
  }
  function scale_to_mm(Lm) { return Lm * 1e3; }
  function sweepGrid(startGHz, stopGHz, n) {      // validated frequency-grid builder (A19 sweep contract)
    var val = validateStudentInputs({ mode: 'analysis', loss_mode: 'ideal', er: 4.4, h_mm: 1.6, t_um: 35, f0_GHz: 3, zref: 50, W_mm: 3, L_mm: 10,
                                       sweep_start_GHz: startGHz, sweep_stop_GHz: stopGHz, sweep_points: n });
    if (val.status !== 'ok') { return { status: 'invalid_input', issues: val.issues.filter(function (x) { return /^sweep_/.test(x.field || ''); }), freqs: null }; }
    return { status: 'ok', issues: [], freqs: val.engine.freqs };
  }

  return {
    VERSION: '4.2.1', RANGES: RANGES, W_OVER_H: W_OVER_H, SWEEP_POINTS: SWEEP_POINTS, KNOWN_FIELDS: KNOWN,
    validateStudentInputs: validateStudentInputs, run: run, sweepGrid: sweepGrid, activeFields: activeFields
  };
}));
