'use strict';
// 5.4.3: text in a state colour on the small card keeps >= 4.5:1 on the plain and
// on the tinted card, in Home Assistant's default light and dark theme.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');

const source = readFileSync(resolve(__dirname, '..', 'custom_components/ha_sentence_manager/www/ha-sentence-manager.js'), 'utf8');
const rgb = hex => [1, 3, 5].map(at => parseInt(hex.slice(at, at + 2), 16) / 255);
const mix = (a, b, share) => a.map((value, index) => value * share + b[index] * (1 - share));
const luminance = color => color.map(v => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4).reduce((sum, v, index) => sum + v * [0.2126, 0.7152, 0.0722][index], 0);
const contrast = (a, b) => { const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };
const share = pattern => { const match = source.match(pattern); return match ? (match[1] === undefined ? 1 : Number(match[1]) / 100) : null; };

const TINT = Number(source.match(/const STATE_TINT = (\d+);/)[1]) / 100;
const PART = share(/\.sm-part\[data-kind=error\]\{color:(?:color-mix\(in srgb,var\(--error-color[^)]*\) (\d+)%|var\(--error-color)/);
const SHORT = share(/\.sm-v-short\{[^}]*?;color:(?:color-mix\(in srgb,var\(--hat-l-state\) (\d+)%|var\(--hat-l-state)/);
const THEMES = { light: { card: '#ffffff', text: '#141414' }, dark: { card: '#1c1c1c', text: '#e1e1e1' } };
const STATES = { error: ['#db4437', TINT], warn: ['#ffa600', TINT], ok: ['#43a047', 0] };

for (const [theme, { card, text }] of Object.entries(THEMES)) {
  test(`validation error text on the red card, ${theme}`, () => {
    const ratio = contrast(mix(rgb(STATES.error[0]), rgb(text), PART), mix(rgb(STATES.error[0]), rgb(card), TINT));
    assert.ok(ratio >= 4.5, `${ratio.toFixed(2)}:1`);
  });
  for (const [state, [color, tint]] of Object.entries(STATES)) test(`narrow number in the ${state} colour, ${theme}`, () => {
    const ratio = contrast(mix(rgb(color), rgb(text), SHORT), mix(rgb(color), rgb(card), tint));
    assert.ok(ratio >= 4.5, `${ratio.toFixed(2)}:1`);
  });
}
