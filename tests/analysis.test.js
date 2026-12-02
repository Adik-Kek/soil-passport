import assert from 'node:assert/strict';
import { test } from 'node:test';
import { analyzeSoil, VERDICTS } from '../public/js/analysis.js';

const WIDTH = 320;
const HEIGHT = 240;

function seededRandom(seed = 7) {
  let state = seed;
  return () => (state = (state * 16807) % 2147483647) / 2147483647;
}

/** Builds an RGBA image from a colour function, with grain unless noise is 0. */
function paint(colourAt, noise = 22) {
  const random = seededRandom();
  const data = new Uint8ClampedArray(WIDTH * HEIGHT * 4);
  for (let y = 0; y < HEIGHT; y++) {
    for (let x = 0; x < WIDTH; x++) {
      const [r, g, b] = colourAt(x, y);
      const grain = (random() - 0.5) * noise;
      data.set([r + grain, g + grain, b + grain, 255], (y * WIDTH + x) * 4);
    }
  }
  return { data, width: WIDTH, height: HEIGHT };
}

const isCrack = (x, y) =>
  (x + Math.round(Math.sin(y / 9) * 6)) % 28 < 3 || (y + Math.round(Math.sin(x / 11) * 6)) % 28 < 3;

const GRADED = [
  ['dark rich loam', () => [62, 44, 30], 'healthy'],
  ['dark soil with seedlings', (x, y) => (x % 40 < 7 && y % 40 < 7 ? [70, 140, 50] : [70, 50, 34]), 'healthy'],
  ['mid-brown soil', () => [150, 118, 86], 'verge'],
  ['pale cracked ground', (x, y) => (isCrack(x, y) ? [90, 76, 60] : [214, 192, 160]), 'degraded'],
  ['pale dusty ground', () => [205, 182, 150], 'degraded']
];

for (const [name, colourAt, level] of GRADED) {
  test(`${name} is graded ${level}`, () => {
    const result = analyzeSoil(paint(colourAt));
    assert.equal(result.ok, true);
    assert.equal(result.level, level);
    assert.equal(result.verdict, VERDICTS[level]);
  });
}

const REJECTED = [
  ['a lawn with no soil', paint(() => [60, 150, 50]), /bare soil/],
  ['blue sky', paint(() => [110, 170, 235]), /bare soil/],
  ['a black frame', paint(() => [3, 3, 3], 0), /too dark/],
  ['a blown-out frame', paint(() => [255, 255, 255], 0), /too bright/],
  ['a blank flat wall', paint(() => [140, 120, 100], 0), /surface detail/],
  ['white paper', paint(() => [225, 225, 225]), /white or grey/]
];

for (const [name, image, reason] of REJECTED) {
  test(`${name} asks for a retake`, () => {
    const result = analyzeSoil(image);
    assert.equal(result.ok, false);
    assert.match(result.reason, reason);
  });
}

test('the verdicts use the exact wording the team asked for', () => {
  assert.deepEqual(Object.values(VERDICTS), [
    'Soil is healthy',
    'Soil is on the verge of degrading',
    'Soil is degraded'
  ]);
});

test('cracks lower the score of otherwise identical ground', () => {
  const ground = [170, 140, 105];
  const smooth = analyzeSoil(paint(() => ground));
  const cracked = analyzeSoil(paint((x, y) => (isCrack(x, y) ? [70, 58, 45] : ground)));
  assert.ok(cracked.metrics.cracking > smooth.metrics.cracking);
  assert.ok(cracked.score < smooth.score);
});

test('plants raise the score of otherwise identical soil', () => {
  const soil = [150, 118, 86];
  const bare = analyzeSoil(paint(() => soil));
  const planted = analyzeSoil(paint((x, y) => (x % 20 < 6 && y % 20 < 6 ? [70, 140, 50] : soil)));
  assert.ok(planted.score > bare.score);
});

test('scores and metrics stay within 0 to 100', () => {
  for (const [, colourAt] of GRADED) {
    const { score, metrics } = analyzeSoil(paint(colourAt));
    for (const value of [score, ...Object.values(metrics)]) {
      assert.ok(value >= 0 && value <= 100, `${value} out of range`);
    }
  }
});

test('the same photo always gets the same result', () => {
  const image = paint(() => [150, 118, 86]);
  assert.deepEqual(analyzeSoil(image), analyzeSoil(image));
});
