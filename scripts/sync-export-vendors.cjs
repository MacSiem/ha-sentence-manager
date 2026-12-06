'use strict';
// Check reviewed source/runtime parity; --write explicitly propagates vendors.
// This script does not run the product, install dependencies or change versions.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const root = path.resolve(__dirname, '..');
const entrypoint = 'custom_components/ha_sentence_manager/www/ha-sentence-manager.js';
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
const provenance = JSON.parse(fs.readFileSync(path.join(root, 'shared/diagnostic-export-provenance.json'), 'utf8'));
const units = [
  ['HA TOOLS UI V3', 'shared/ha-tools-ui.js', source => source.split('// Node tests use the canonical factory;')[0].trimEnd()],
  ['HA TOOLS EXPORT V3', 'shared/ha-tools-export.js', source => source.replace('export function createExportDialog', 'function createExportDialog').trimEnd()],
];
let card = fs.readFileSync(path.join(root, entrypoint), 'utf8');
for (const [name, file, transform] of units) {
  const source = fs.readFileSync(path.join(root, file), 'utf8'), digest = hash(source), runtime = transform(source);
  if (digest !== provenance.files[file].sourceSha256 || hash(runtime) !== provenance.files[file].runtimeSha256) throw new Error('Reviewed source/provenance drift: ' + file);
  const start = '// BEGIN ' + name, end = '// END ' + name;
  const first = card.indexOf(start), last = card.indexOf(end, first);
  if (first < 0 || last < 0 || card.indexOf(start, first + 1) >= 0) throw new Error('Missing or competing vendor: ' + name);
  const expected = start + ' source-sha256=' + digest + '\n' + runtime + '\n' + end;
  if (process.argv.includes('--write')) card = card.slice(0, first) + expected + card.slice(last + end.length);
  else if (card.slice(first, last + end.length) !== expected) throw new Error('Runtime/source drift: ' + name);
}
// The DB1 card layout module keeps the ha-tools-shared marker format.
{
  const file = 'shared/ha-tools-card-layout.js', source = fs.readFileSync(path.join(root, file), 'utf8');
  const record = provenance.files[file], digest = hash(source);
  if (!record || digest !== record.sourceSha256) throw new Error('Reviewed source/provenance drift: ' + file);
  const runtime = source.split('// Node tests use the canonical factory;')[0].trimEnd();
  const head = '// Provenance: ha-tools-shared ' + file + ' ' + record.version + ' SHA256 ';
  const start = '// HA_CARD_LAYOUT_START\n', end = '\n// HA_CARD_LAYOUT_END';
  const first = card.indexOf(head), last = card.indexOf(end, first);
  if (first < 0 || last < 0 || card.indexOf(head, first + 1) >= 0 || card.split(start).length !== 2) throw new Error('Missing or competing vendor: HA_CARD_LAYOUT');
  const expected = head + digest + '\n' + start + runtime + end;
  if (process.argv.includes('--write')) card = card.slice(0, first) + expected + card.slice(last + end.length);
  else if (card.slice(first, last + end.length) !== expected) throw new Error('Runtime/source drift: HA_CARD_LAYOUT');
}
if ((card.match(/function createUiV3\(/g) || []).length !== 1 || (card.match(/function createExportDialog\(/g) || []).length !== 1 || (card.match(/function createCardLayoutV1\(/g) || []).length !== 1) throw new Error('Competing factories');
if (process.argv.includes('--write')) fs.writeFileSync(path.join(root, entrypoint), card);
process.stdout.write(process.argv.includes('--write') ? 'Reviewed vendors propagated to the served entrypoint.\n' : 'Reviewed source/vendor/runtime parity confirmed.\n');
