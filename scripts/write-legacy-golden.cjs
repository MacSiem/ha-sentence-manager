'use strict';
// Writes tests/fixtures/sm-5.3.1-full.json, the golden render of the 5.3.1
// card (bffa895) used by tests/card-layout-variants.test.cjs:
//   git show bffa895:custom_components/ha_sentence_manager/www/ha-sentence-manager.js > old.js
//   node scripts/write-legacy-golden.cjs old.js
const { readFileSync, writeFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { renderAll, toGolden } = require('../tests/helpers/legacy-render.cjs');

const input = process.argv[2];
if (!input) {
  console.error('usage: node scripts/write-legacy-golden.cjs <5.3.1 card file>');
  process.exit(2);
}
renderAll(readFileSync(input, 'utf8')).then(renders => {
  writeFileSync(resolve(__dirname, '../tests/fixtures/sm-5.3.1-full.json'), JSON.stringify(toGolden(renders), null, 1) + '\n');
});
