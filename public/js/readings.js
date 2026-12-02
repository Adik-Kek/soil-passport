/**
 * Soil temperature and moisture, measured with a soil thermometer and moisture
 * meter and entered in the admin menu. A photo cannot measure either.
 *
 * They count in the analysis: readings outside a good range lower the soil
 * score (which can change the soil verdict), and every record explains them.
 * The ranges and penalties are general guidance for most garden plants,
 * not exact rules, and are easy to change below.
 */

export const LIMITS = Object.freeze({
  temperature: { min: -30, max: 70 },
  moisture: { min: 0, max: 100 }
});

const TEMPERATURE_BANDS = [
  { below: 5, note: 'too cold for most roots to grow', penalty: 10 },
  { below: 10, note: 'cool, so growth is slow', penalty: 4 },
  { below: 30, note: 'a good range for growth', penalty: 0 },
  { below: 35, note: 'warm, so watch for drying out', penalty: 4 },
  { below: Infinity, note: 'hot enough to stress roots', penalty: 10 }
];

const MOISTURE_BANDS = [
  { below: 10, note: 'very dry', penalty: 15 },
  { below: 20, note: 'dry, so it may need water', penalty: 6 },
  { below: 40, note: 'a good moisture level', penalty: 0 },
  { below: 60, note: 'wet', penalty: 6 },
  { below: Infinity, note: 'waterlogged, so roots may lack air', penalty: 15 }
];

/** Returns a number within the limits, or null when the box is empty or invalid. */
export function parseReading(text, { min, max }) {
  const cleaned = String(text ?? '').trim().replace(',', '.');
  if (cleaned === '') return null;
  const value = Number(cleaned);
  if (!Number.isFinite(value) || value < min || value > max) return null;
  return Math.round(value * 10) / 10;
}

const bandFor = (bands, value) => bands.find((band) => value < band.below);

/** What each reading means, and how many points it takes off the soil score. */
export function judgeReadings({ temperature, moisture }) {
  const notes = [];
  let penalty = 0;
  if (temperature !== null) {
    const band = bandFor(TEMPERATURE_BANDS, temperature);
    notes.push(`Soil temperature ${temperature}°C is ${band.note}.`);
    penalty += band.penalty;
  }
  if (moisture !== null) {
    const band = bandFor(MOISTURE_BANDS, moisture);
    notes.push(`Moisture ${moisture}% is ${band.note}.`);
    penalty += band.penalty;
  }
  return { notes, penalty };
}

/** Lowers a soil result's score for poor readings and re-grades it. */
export function applyReadingsToSoil(result, readings, levelForScore) {
  const { penalty } = judgeReadings(readings);
  if (!penalty) return { ...result, readingPenalty: 0 };
  const score = Math.max(0, result.score - penalty);
  return { ...result, score, level: levelForScore(score), readingPenalty: penalty };
}

/** Adds the readings to a finished record: two facts, plus what they mean. */
export function addReadings(record, readings) {
  const { notes } = judgeReadings(readings);
  const { temperature, moisture } = readings;
  return {
    ...record,
    temperature: temperature === null ? 'NOT MEASURED' : `${temperature}°C`,
    moisture: moisture === null ? 'NOT MEASURED' : `${moisture}%`,
    description: notes.length ? `${record.description}\n\nMEASURED: ${notes.join(' ')}` : record.description
  };
}
