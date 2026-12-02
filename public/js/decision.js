/**
 * Turns the photo model's probabilities into what the app should report.
 * Pure, so it is easy to test.
 *
 * - Both soil and a flower clearly present: report both ("mixed").
 * - Otherwise report the strongest of soil, flower or other.
 * - Under the confidence limit, still give the best guess, marked unsure,
 *   except when the best guess is "other": then ask for a better photo.
 */

/** Each of soil and flower must reach this for a photo to count as showing both. */
export const MIXED_MIN_SHARE = 0.25;

export function decideSubject(probabilities, minConfidence) {
  const soil = probabilities.soil ?? 0;
  const healthy = probabilities['flower-healthy'] ?? 0;
  const damaged = probabilities['flower-damaged'] ?? 0;
  const flower = healthy + damaged;
  const other = probabilities.other ?? 0;
  const flowerCondition = healthy >= damaged ? 'healthy' : 'damaged';
  // How sure the model is about the flower's condition, once it is a flower.
  const conditionConfidence = flower > 0 ? Math.max(healthy, damaged) / flower : 0;

  if (soil >= MIXED_MIN_SHARE && flower >= MIXED_MIN_SHARE) {
    const confidence = soil + flower;
    return { kind: 'mixed', flowerCondition, conditionConfidence, confidence, unsure: confidence < minConfidence };
  }

  const groups = [['soil', soil], ['flower', flower], ['other', other]];
  const [kind, confidence] = groups.reduce((best, group) => (group[1] > best[1] ? group : best));
  const unsure = confidence < minConfidence;
  if (kind === 'flower') return { kind, flowerCondition, conditionConfidence, confidence, unsure };
  return { kind, confidence, unsure };
}
