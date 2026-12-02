import assert from 'node:assert/strict';
import { test } from 'node:test';
import { predict } from '../public/js/classifier.js';
import { MODEL } from '../public/js/model-weights.js';
import { CLASSES, fitModel, makeFolds } from '../tools/photo-model.mjs';

test('the saved model takes 512 MobileNet numbers', () => {
  assert.equal(MODEL.mean.length, 512);
  assert.equal(MODEL.std.length, 512);
  for (const row of MODEL.weights) assert.equal(row.length, 512);
  assert.deepEqual(MODEL.classes, CLASSES);
});

test('predicting gives one label and probabilities that add up to 1', () => {
  const { label, confidence, probabilities } = predict(new Array(512).fill(0.5));
  assert.ok(CLASSES.includes(label));
  assert.ok(confidence > 0 && confidence <= 1);
  const total = Object.values(probabilities).reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(total - 1) < 1e-9);
});

test('the trainer learns an easy pattern', () => {
  const samples = CLASSES.flatMap((label, c) =>
    Array.from({ length: 12 }, (_, n) => ({
      label,
      features: CLASSES.map((_, i) => (i === c ? 1 : 0) + ((n % 3) - 1) * 0.05)
    })));
  const model = fitModel(samples, { iterations: 300, rate: 0.3, l2: 0.02 });
  for (const sample of samples) assert.equal(predict(sample.features, model).label, sample.label);
});

test('folds use every sample once and keep each class spread out', () => {
  const samples = CLASSES.flatMap((label) =>
    Array.from({ length: 10 }, (_, n) => ({ label, id: `${label}${n}` })));
  const folds = makeFolds(samples, 5);
  assert.equal(new Set(folds.flat().map((s) => s.id)).size, samples.length);
  for (const fold of folds) {
    for (const label of CLASSES) assert.equal(fold.filter((s) => s.label === label).length, 2);
  }
});
