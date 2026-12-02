import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decideSubject } from '../public/js/decision.js';

const odds = (soil, healthy, damaged, other) => ({ soil, 'flower-healthy': healthy, 'flower-damaged': damaged, other });

test('the daisy-in-cracked-soil photo counts as soil and a flower', () => {
  // The real numbers the model gave for the photo that used to fail.
  const decision = decideSubject(odds(0.26, 0.24, 0.20, 0.30), 0.5);
  assert.equal(decision.kind, 'mixed');
  assert.equal(decision.flowerCondition, 'healthy');
  assert.equal(decision.unsure, false);
});

test('a clear flower photo is a flower, judged by the stronger condition', () => {
  const decision = decideSubject(odds(0.05, 0.15, 0.75, 0.05), 0.5);
  assert.equal(decision.kind, 'flower');
  assert.equal(decision.flowerCondition, 'damaged');
  assert.ok(Math.abs(decision.conditionConfidence - 0.75 / 0.9) < 1e-9);
});

test('healthy and damaged flower odds add up, so a split flower photo is still a flower', () => {
  const decision = decideSubject(odds(0.1, 0.3, 0.3, 0.3), 0.5);
  assert.equal(decision.kind, 'flower');
  assert.equal(decision.unsure, false);
});

test('a clear soil photo is soil', () => {
  assert.equal(decideSubject(odds(0.8, 0.05, 0.05, 0.1), 0.5).kind, 'soil');
});

test('unsure soil is still answered, marked unsure', () => {
  const decision = decideSubject(odds(0.45, 0.1, 0.1, 0.35), 0.5);
  assert.equal(decision.kind, 'soil');
  assert.equal(decision.unsure, true);
});

test('something else stays rejected', () => {
  const sure = decideSubject(odds(0.1, 0.05, 0.05, 0.8), 0.5);
  assert.equal(sure.kind, 'other');
  assert.equal(sure.unsure, false);
  assert.equal(decideSubject(odds(0.2, 0.1, 0.1, 0.45), 0.5).unsure, true);
});
