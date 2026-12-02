/**
 * Shared by train-model.mjs: reads the labelled photos and fits the model.
 * Uses macOS's built-in `sips` to decode photos, so it needs no extra packages.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';

const ANALYSIS_EDGE = 320;

export const CLASSES = ['soil', 'flower-healthy', 'flower-damaged', 'other'];

/** Which folder holds which class. Soil condition is judged separately, by the soil rules. */
export const FOLDERS = {
  'soil-healthy': 'soil',
  'soil-degraded': 'soil',
  'flower-healthy': 'flower-healthy',
  'flower-damaged': 'flower-damaged',
  other: 'other'
};

function parseBmp(buffer) {
  const offset = buffer.readUInt32LE(10);
  const width = buffer.readInt32LE(18);
  const rawHeight = buffer.readInt32LE(22);
  const bits = buffer.readUInt16LE(28);
  if (bits !== 24 && bits !== 32) throw new Error(`unsupported ${bits}-bit BMP`);
  const height = Math.abs(rawHeight);
  const bytes = bits / 8;
  const stride = Math.ceil((width * bytes) / 4) * 4;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    const row = offset + stride * (rawHeight > 0 ? height - 1 - y : y);
    for (let x = 0; x < width; x++) {
      const from = row + x * bytes;
      const to = (y * width + x) * 4;
      data[to] = buffer[from + 2];
      data[to + 1] = buffer[from + 1];
      data[to + 2] = buffer[from];
      data[to + 3] = 255;
    }
  }
  return { data, width, height };
}

/** Decodes one photo file to RGBA pixels, at the size the app analyses. */
export function decodePhoto(path) {
  const temp = mkdtempSync(join(tmpdir(), 'soil-passport-'));
  try {
    const output = join(temp, 'photo.bmp');
    execFileSync('sips', ['-s', 'format', 'bmp', '-Z', String(ANALYSIS_EDGE), path, '--out', output], { stdio: 'ignore' });
    return parseBmp(readFileSync(output));
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

/** Decodes every photo in tests/photos, one at a time. */
export function loadPhotos(photoDir) {
  const temp = mkdtempSync(join(tmpdir(), 'soil-passport-'));
  const photos = [];
  try {
    for (const [folder, label] of Object.entries(FOLDERS)) {
      const dir = join(photoDir, folder);
      if (!existsSync(dir)) continue;
      for (const name of readdirSync(dir).filter((file) => /\.(jpe?g|png|heic)$/i.test(file)).sort()) {
        const output = join(temp, `${basename(name)}.bmp`);
        try {
          execFileSync('sips', ['-s', 'format', 'bmp', '-Z', String(ANALYSIS_EDGE), join(dir, name), '--out', output], { stdio: 'ignore' });
          photos.push({ file: `${folder}/${name}`, folder, label, image: parseBmp(readFileSync(output)) });
        } catch (error) {
          console.warn(`skipped ${folder}/${name}: ${error.message}`);
        }
      }
    }
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
  return photos;
}

export function ensureDir(path) {
  mkdirSync(path, { recursive: true });
}

/** Softmax regression. Rare classes count for more, so a small class isn't ignored. */
export function fitModel(samples, { iterations = 400, rate = 0.1, l2 = 1 } = {}) {
  const size = samples[0].features.length;
  const mean = new Array(size).fill(0);
  const std = new Array(size).fill(0);
  for (const { features } of samples) features.forEach((value, i) => { mean[i] += value / samples.length; });
  for (const { features } of samples) features.forEach((value, i) => { std[i] += (value - mean[i]) ** 2 / samples.length; });
  for (let i = 0; i < size; i++) std[i] = Math.sqrt(std[i]) || 1;

  const inputs = samples.map(({ features }) => Array.from(features, (value, i) => (value - mean[i]) / std[i]));
  const targets = samples.map(({ label }) => CLASSES.indexOf(label));
  const counts = CLASSES.map((_, c) => targets.filter((t) => t === c).length);
  const classWeight = counts.map((n) => samples.length / (CLASSES.length * Math.max(1, n)));
  const weights = CLASSES.map(() => new Array(size).fill(0));
  const bias = new Array(CLASSES.length).fill(0);

  for (let step = 0; step < iterations; step++) {
    const gradW = CLASSES.map(() => new Array(size).fill(0));
    const gradB = new Array(CLASSES.length).fill(0);
    inputs.forEach((x, n) => {
      const scores = weights.map((w, c) => bias[c] + w.reduce((sum, value, i) => sum + value * x[i], 0));
      const top = Math.max(...scores);
      const exp = scores.map((score) => Math.exp(score - top));
      const total = exp.reduce((a, b) => a + b, 0);
      exp.forEach((value, c) => {
        const error = (value / total - (c === targets[n] ? 1 : 0)) * classWeight[targets[n]];
        gradB[c] += error;
        for (let i = 0; i < size; i++) gradW[c][i] += error * x[i];
      });
    });
    for (let c = 0; c < CLASSES.length; c++) {
      bias[c] -= (rate * gradB[c]) / samples.length;
      for (let i = 0; i < size; i++) {
        weights[c][i] -= rate * (gradW[c][i] / samples.length + l2 * weights[c][i]);
      }
    }
  }
  const round = (value) => Number(value.toFixed(5));
  return {
    classes: CLASSES,
    mean: mean.map(round),
    std: std.map(round),
    bias: bias.map(round),
    weights: weights.map((row) => row.map(round))
  };
}

/** Splits into folds with the same mix of classes, the same way every run. */
export function makeFolds(samples, foldCount) {
  let state = 12345;
  const random = () => (state = (state * 16807) % 2147483647) / 2147483647;
  const folds = Array.from({ length: foldCount }, () => []);
  for (const label of CLASSES) {
    const group = samples.filter((sample) => sample.label === label);
    for (let i = group.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [group[i], group[j]] = [group[j], group[i]];
    }
    group.forEach((sample, i) => folds[i % foldCount].push(sample));
  }
  return folds;
}
