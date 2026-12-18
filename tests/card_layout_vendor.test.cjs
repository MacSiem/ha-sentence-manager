'use strict';
// The shared card layout module is a byte copy of ha-tools-shared; the served
// card carries its factory between markers and records the source hash.
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { test } = require('node:test');

const root = path.resolve(__dirname, '..');
const entry = 'custom_components/ha_sentence_manager/www/ha-sentence-manager.js';
// d057bff plus the full name in the title of a cut-off button/tile name (Energy Optimizer 4.1.2 copy);
// goes to ha-tools-shared 1.0.4 at the next shared release, pinned here until then.
const PINNED = '45e4c96468c05c4225e7baae58ec27b3c5b5a34ce98ee563c569f4849acfed14';

test('the served card carries the exact shared card layout factory and its hash', () => {
  const layout = fs.readFileSync(path.join(root, 'shared', 'ha-tools-card-layout.js'));
  const sha = crypto.createHash('sha256').update(layout).digest('hex');
  assert.equal(sha, PINNED, 'shared copy is ha-tools-shared d057bff plus the name title');
  const canonical = layout.toString('utf8').split('// Node tests use the canonical factory;')[0].trimEnd();
  const source = fs.readFileSync(path.join(root, entry), 'utf8');
  const start = '// HA_CARD_LAYOUT_START\n', end = '\n// HA_CARD_LAYOUT_END';
  assert.equal(source.split(start).length, 2, 'one card layout marker');
  assert.equal(source.split(start)[1].split(end)[0], canonical, 'card layout must be the canonical factory');
  const recorded = source.match(/^\/\/ Provenance: ha-tools-shared shared\/ha-tools-card-layout\.js 1\.0\.3 SHA256 ([0-9a-f]{64})\n\/\/ HA_CARD_LAYOUT_START$/m);
  assert.ok(recorded, 'provenance line');
  assert.equal(recorded[1], sha, 'provenance hash');
  assert.equal(source.split('function createCardLayoutV1(').length - 1, 1, 'one factory');
});

test('the vendor check script confirms parity for every vendored module', () => {
  const out = execFileSync(process.execPath, [path.join(root, 'scripts', 'sync-export-vendors.cjs')], { encoding: 'utf8' });
  assert.match(out, /parity confirmed/);
});
