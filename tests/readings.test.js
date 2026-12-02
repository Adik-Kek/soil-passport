import assert from 'node:assert/strict';
import { test } from 'node:test';
import { levelForScore } from '../public/js/analysis.js';
import { addReadings, applyReadingsToSoil, judgeReadings, LIMITS, parseReading } from '../public/js/readings.js';

test('reads typed numbers, including a comma as the decimal point', () => {
  assert.equal(parseReading('18', LIMITS.temperature), 18);
  assert.equal(parseReading(' 21,46 ', LIMITS.temperature), 21.5);
  assert.equal(parseReading('-4', LIMITS.temperature), -4);
  assert.equal(parseReading('35', LIMITS.moisture), 35);
});

test('empty, invalid or impossible readings count as not measured', () => {
  for (const text of ['', '   ', 'abc', '12abc', null, undefined]) {
    assert.equal(parseReading(text, LIMITS.moisture), null);
  }
  assert.equal(parseReading('101', LIMITS.moisture), null);
  assert.equal(parseReading('-1', LIMITS.moisture), null);
  assert.equal(parseReading('90', LIMITS.temperature), null);
});

const record = { verdict: 'Soil is healthy', description: 'Looks good.', level: 'healthy' };

test('readings are added to the record with what they suggest', () => {
  const result = addReadings(record, { temperature: 18, moisture: 32 });
  assert.equal(result.temperature, '18°C');
  assert.equal(result.moisture, '32%');
  assert.match(result.description, /18°C is a good range for growth/);
  assert.match(result.description, /32% is a good moisture level/);
  assert.equal(result.verdict, 'Soil is healthy');
});

test('band edges', () => {
  const note = (reading) => addReadings(record, reading).description;
  assert.match(note({ temperature: 4.9, moisture: null }), /too cold/);
  assert.match(note({ temperature: 30, moisture: null }), /warm/);
  assert.match(note({ temperature: 35, moisture: null }), /stress roots/);
  assert.match(note({ temperature: null, moisture: 9 }), /very dry/);
  assert.match(note({ temperature: null, moisture: 60 }), /waterlogged/);
});

test('without readings the record is unchanged apart from "not measured"', () => {
  const result = addReadings(record, { temperature: null, moisture: null });
  assert.equal(result.description, 'Looks good.');
  assert.equal(result.temperature, 'NOT MEASURED');
  assert.equal(result.moisture, 'NOT MEASURED');
});

test('good readings leave the soil score alone', () => {
  const result = applyReadingsToSoil({ ok: true, score: 70, level: 'healthy' }, { temperature: 18, moisture: 30 }, levelForScore);
  assert.equal(result.score, 70);
  assert.equal(result.level, 'healthy');
  assert.equal(result.readingPenalty, 0);
});

test('poor readings lower the soil score and can change the verdict', () => {
  const result = applyReadingsToSoil({ ok: true, score: 70, level: 'healthy' }, { temperature: 2, moisture: 5 }, levelForScore);
  assert.equal(result.readingPenalty, 25);
  assert.equal(result.score, 45);
  assert.equal(result.level, 'verge');
});

test('the score never goes below zero', () => {
  const result = applyReadingsToSoil({ ok: true, score: 10, level: 'degraded' }, { temperature: 40, moisture: 80 }, levelForScore);
  assert.equal(result.score, 0);
});

test('no readings means no penalty and no notes', () => {
  assert.deepEqual(judgeReadings({ temperature: null, moisture: null }), { notes: [], penalty: 0 });
});
