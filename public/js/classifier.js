import { MODEL } from './model-weights.js';

/**
 * The last step of the photo model: scores a photo's 512 MobileNet numbers.
 * What is in this photo: soil, a healthy flower, a damaged flower, or something else.
 */
export function predict(features, model = MODEL) {
  const inputs = Array.from(features, (value, i) => (value - model.mean[i]) / model.std[i]);
  const scores = model.weights.map((row, c) =>
    model.bias[c] + row.reduce((sum, weight, i) => sum + weight * inputs[i], 0));
  const top = Math.max(...scores);
  const exp = scores.map((score) => Math.exp(score - top));
  const total = exp.reduce((a, b) => a + b, 0);
  const probabilities = Object.fromEntries(model.classes.map((name, c) => [name, exp[c] / total]));
  const best = scores.indexOf(top);
  return { label: model.classes[best], confidence: exp[best] / total, probabilities };
}
