import assert from 'node:assert/strict';
import { test } from 'node:test';
import { markUnsure, recordFromFlower, recordFromMeasurement, recordFromMixed, recordFromOnlineReply, recordToText } from '../public/js/record.js';

const measurement = (level, metrics) => ({
  level, score: 50, metrics: { darkness: 50, plants: 10, paleness: 0, cracking: 0, ...metrics }
});

test('each level gets its exact verdict', () => {
  assert.equal(recordFromMeasurement(measurement('healthy')).verdict, 'Soil is healthy');
  assert.equal(recordFromMeasurement(measurement('verge')).verdict, 'Soil is on the verge of degrading');
  assert.equal(recordFromMeasurement(measurement('degraded')).verdict, 'Soil is degraded');
});

test('measurements become readable fields', () => {
  const dark = recordFromMeasurement(measurement('healthy', { darkness: 90, plants: 12 }));
  assert.equal(dark.colour, 'DARK');
  assert.equal(dark.plantCover, '12%');
  assert.equal(dark.surface, 'INTACT');
  assert.equal(recordFromMeasurement(measurement('verge', { darkness: 40 })).colour, 'MID BROWN');
  assert.equal(recordFromMeasurement(measurement('degraded', { darkness: 5 })).colour, 'PALE');
  assert.equal(recordFromMeasurement(measurement('degraded', { cracking: 80 })).surface, 'CRACKED');
  assert.equal(recordFromMeasurement(measurement('degraded', { paleness: 80 })).surface, 'WASHED OUT');
});

test('the on-phone description says it is an estimate', () => {
  assert.match(recordFromMeasurement(measurement('healthy')).description, /not a lab test/);
});

const reply = {
  level: 'verge', colour: 'mid brown', plant_cover: 'sparse', surface: 'some crust',
  description: 'Mixed signs.', recommendation: 'Add compost.'
};

test('a valid online reply uses the exact verdict wording', () => {
  const record = recordFromOnlineReply(reply);
  assert.equal(record.verdict, 'Soil is on the verge of degrading');
  assert.equal(record.colour, 'MID BROWN');
  assert.equal(record.plantCover, 'SPARSE');
});

test('a malformed online reply is refused', () => {
  assert.equal(recordFromOnlineReply(null), null);
  assert.equal(recordFromOnlineReply({ ...reply, level: 'great' }), null);
  assert.equal(recordFromOnlineReply({ ...reply, level: 'constructor' }), null);
  assert.equal(recordFromOnlineReply({ ...reply, colour: 7 }), null);
  assert.equal(recordFromOnlineReply({ ...reply, description: '  ' }), null);
});

test('history text starts with the verdict', () => {
  const text = recordToText(recordFromOnlineReply(reply));
  assert.equal(text.split('\n')[0], 'Soil is on the verge of degrading');
  assert.match(text, /Add compost/);
});

test('flower results use their own wording and record labels', () => {
  const fresh = recordFromFlower({ condition: 'healthy', confidence: 0.81 });
  assert.equal(fresh.verdict, 'Flower is healthy');
  assert.equal(fresh.level, 'healthy');
  assert.equal(fresh.surface, '81%');
  assert.equal(fresh.labels.heading, 'FLOWER RECORD');
  const hurt = recordFromFlower({ condition: 'damaged', confidence: 0.7 });
  assert.equal(hurt.verdict, 'Flower is damaged');
  assert.equal(hurt.level, 'degraded');
});

test('the online AI can report flowers too', () => {
  assert.equal(recordFromOnlineReply({ ...reply, level: 'flower_damaged' }).verdict, 'Flower is damaged');
  assert.equal(recordFromOnlineReply({ ...reply, level: 'flower_healthy' }).verdict, 'Flower is healthy');
});

test('a mixed record reports both verdicts and takes the worse level', () => {
  const flower = recordFromFlower({ condition: 'healthy', confidence: 0.6 });
  const soil = recordFromMeasurement(measurement('degraded', { darkness: 5, cracking: 80 }));
  const mixed = recordFromMixed(flower, soil);
  assert.equal(mixed.verdict, 'Flower is healthy. Soil is degraded.');
  assert.equal(mixed.level, 'degraded');
  assert.equal(mixed.surface, 'CRACKED');
  assert.match(mixed.description, /FLOWER:[\s\S]*SOIL:/);
  assert.match(mixed.recommendation, /FLOWER:[\s\S]*SOIL:/);
});

test('soil records mention when readings lowered the score', () => {
  const soil = recordFromMeasurement({ ...measurement('verge'), readingPenalty: 12 });
  assert.match(soil.description, /lowered the score by 12 points/);
});

test('unsure records keep the exact verdict but say they are a best guess', () => {
  const record = markUnsure(recordFromFlower({ condition: 'healthy', confidence: 0.6 }), 0.42);
  assert.equal(record.verdict, 'Flower is healthy');
  assert.equal(record.labels.status, 'FLOWER STATUS (UNSURE)');
  assert.match(record.description, /only 42% sure/);
});
