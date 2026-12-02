#!/usr/bin/env node
/**
 * Trains the photo model from tests/photos and reports honest accuracy.
 * Run: npm run train
 *
 * To teach it more, add photos to the folders in tests/photos and run this again.
 * Accuracy comes from 5-fold cross-validation: each photo is judged by a model
 * trained without it, so the score reflects photos the model has never seen.
 */
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { analyzeSoil } from '../public/js/analysis.js';
import { MIN_CONFIDENCE } from '../public/js/config.js';
import { predict } from '../public/js/classifier.js';
import { loadNodeEmbedder } from './node-embedder.mjs';
import { CLASSES, fitModel, loadPhotos, makeFolds } from './photo-model.mjs';

const PHOTO_DIR = fileURLToPath(new URL('../tests/photos/', import.meta.url));
const MODEL_FILE = fileURLToPath(new URL('../public/js/model-weights.js', import.meta.url));
const RESULTS_FILE = fileURLToPath(new URL('../tests/photos/RESULTS.txt', import.meta.url));
const FOLD_COUNT = 5;

const lines = [];
const say = (text = '') => { lines.push(text); console.log(text); };
const percent = (part, whole) => (whole ? `${Math.round((part / whole) * 100)}%` : 'n/a');
const pad = (value, width) => String(value).padEnd(width);

const embed = await loadNodeEmbedder();
const samples = loadPhotos(PHOTO_DIR).map((photo) => ({ ...photo, features: embed(photo.image) }));
say(`Photos: ${samples.length}, analysed one at a time`);
for (const c of CLASSES) say(`  ${pad(c, 16)}${samples.filter((s) => s.label === c).length}`);

say('\nOLD APP (soil rules only)');
const oldOutcomes = {};
for (const { folder, image } of samples) {
  const result = analyzeSoil(image);
  const outcome = result.ok ? result.level : 'rejected';
  oldOutcomes[folder] ??= { healthy: 0, verge: 0, degraded: 0, rejected: 0 };
  oldOutcomes[folder][outcome]++;
}
say(`  ${pad('photo type', 18)}healthy  verge  degraded  rejected`);
for (const [folder, o] of Object.entries(oldOutcomes)) {
  say(`  ${pad(folder, 18)}${pad(o.healthy, 9)}${pad(o.verge, 7)}${pad(o.degraded, 10)}${o.rejected}`);
}

say('\nNEW MODEL (cross-validated: every photo judged by a model that never saw it)');
const confusion = CLASSES.map(() => CLASSES.map(() => 0));
const wrong = [];
for (const [index, fold] of makeFolds(samples, FOLD_COUNT).entries()) {
  const training = makeFolds(samples, FOLD_COUNT).filter((_, i) => i !== index).flat();
  const model = fitModel(training);
  for (const sample of fold) {
    sample.prediction = predict(sample.features, model);
    confusion[CLASSES.indexOf(sample.label)][CLASSES.indexOf(sample.prediction.label)]++;
    if (sample.prediction.label !== sample.label) wrong.push(sample);
  }
}
say(`  ${pad('actual \\ guessed', 18)}${CLASSES.map((c) => pad(c, 16)).join('')}right`);
confusion.forEach((row, r) => {
  const total = row.reduce((a, b) => a + b, 0);
  say(`  ${pad(CLASSES[r], 18)}${row.map((n) => pad(n, 16)).join('')}${percent(row[r], total)}`);
});
const correct = confusion.reduce((sum, row, r) => sum + row[r], 0);
say(`  Overall: ${correct}/${samples.length} = ${percent(correct, samples.length)}`);

const isFlower = (label) => label.startsWith('flower');
const flowers = samples.filter((s) => isFlower(s.label));
const foundFlowers = flowers.filter((s) => isFlower(s.prediction.label));
const conditionRight = foundFlowers.filter((s) => s.prediction.label === s.label);
say(`  Recognised as a flower: ${foundFlowers.length}/${flowers.length} = ${percent(foundFlowers.length, flowers.length)}`);
say(`  Damage correct, once recognised: ${conditionRight.length}/${foundFlowers.length} = ${percent(conditionRight.length, foundFlowers.length)}`);

const confident = samples.filter((s) => s.prediction.confidence >= MIN_CONFIDENCE);
const confidentRight = confident.filter((s) => s.prediction.label === s.label);
say(`\nWITH THE APP'S "ASK FOR A BETTER PHOTO" RULE (needs ${percent(MIN_CONFIDENCE, 1)} sure)`);
say(`  Answers given: ${confident.length}/${samples.length} = ${percent(confident.length, samples.length)} (the rest ask for a better photo)`);
say(`  Answers that were right: ${confidentRight.length}/${confident.length} = ${percent(confidentRight.length, confident.length)}`);
for (const c of CLASSES) {
  const group = confident.filter((s) => s.label === c);
  say(`  ${pad(c, 16)}${group.filter((s) => s.prediction.label === c).length}/${group.length} right, ${samples.filter((s) => s.label === c).length - group.length} asked to retake`);
}

say('\nHOW SURE IT MUST BE BEFORE ANSWERING');
for (const level of [0.35, 0.4, 0.45, 0.5, 0.55, 0.6]) {
  const answered = samples.filter((s) => s.prediction.confidence >= level);
  const right = answered.filter((s) => s.prediction.label === s.label);
  say(`  ${percent(level, 1)} sure: answers ${percent(answered.length, samples.length)} of photos, right on ${percent(right.length, answered.length)}`);
}

say('\nSOIL CONDITION (soil photos the model recognised, judged by the soil rules)');
for (const folder of ['soil-healthy', 'soil-degraded']) {
  const tally = { healthy: 0, verge: 0, degraded: 0, rejected: 0, 'not seen as soil': 0 };
  for (const s of samples.filter((sample) => sample.folder === folder)) {
    if (s.prediction.label !== 'soil') { tally['not seen as soil']++; continue; }
    const result = analyzeSoil(s.image);
    tally[result.ok ? result.level : 'rejected']++;
  }
  say(`  ${pad(folder, 16)}${JSON.stringify(tally)}`);
}

say('\nWRONG GUESSES');
for (const s of wrong) {
  say(`  ${pad(s.file.slice(0, 58), 60)}guessed ${s.prediction.label} (${percent(s.prediction.confidence, 1)} sure)`);
}

const finalModel = fitModel(samples);
writeFileSync(MODEL_FILE, `// Generated by tools/train-model.mjs. Do not edit by hand.\nexport const MODEL = ${JSON.stringify(finalModel)};\n`);
writeFileSync(RESULTS_FILE, `${lines.join('\n')}\n`);
console.log(`\nSaved the model trained on all ${samples.length} photos, and these results to tests/photos/RESULTS.txt`);
