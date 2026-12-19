/* build.js -- reproducible self-contained build of index.html.
 *   node ui/build.js            -> ../index.html  (+ ui/build_manifest.json)
 * Order: engine, validation module (byte-identical copies from ui/vendor), presentation.js, app.js.  No network, no external resources, no timestamps. */
'use strict';
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const D = __dirname, R = (...p) => fs.readFileSync(path.join(D, ...p), 'utf8');
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const parts = { engine: R('vendor', 'microstripline_engine.js'), validation: R('vendor', 'microstripline_validation.js'), presentation: R('src', 'presentation.js'), geometry: R('src', 'geometry.js'), efield: R('src', 'efield.js'), hfield: R('src', 'hfield.js'), app: R('src', 'app.js') };
for (const k in parts) { if (/<\/script/i.test(parts[k])) { throw new Error(k + ' contains </script'); } }
const html = R('src', 'head.html') + R('src', 'body.html') + '<script id="mod-engine">\n' + parts.engine + '\n</script>\n<script id="mod-validation">\n' + parts.validation + '\n</script>\n<script id="mod-presentation">\n' + parts.presentation + '\n</script>\n<script id="mod-geometry">\n' + parts.geometry + '\n</script>\n<script id="mod-efield">\n' + parts.efield + '\n</script>\n<script id="mod-hfield">\n' + parts.hfield + '\n</script>\n<script id="mod-app">\n' + parts.app + '\n</script>\n</body></html>\n';
const out = path.join(D, '..', 'index.html');
fs.writeFileSync(out, html);
const man = { output: 'index.html', output_sha256: sha(html), bytes: Buffer.byteLength(html), inlined_sha256: { engine: sha(parts.engine), validation: sha(parts.validation), presentation: sha(parts.presentation), geometry: sha(parts.geometry), efield: sha(parts.efield), hfield: sha(parts.hfield), app: sha(parts.app) },
  sources_sha256: { 'head.html': sha(R('src', 'head.html')), 'body.html': sha(R('src', 'body.html')) } };
fs.writeFileSync(path.join(D, 'build_manifest.json'), JSON.stringify(man, null, 1));
console.log(JSON.stringify(man, null, 1));
