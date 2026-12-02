import { analyzeSoil, levelForScore } from './analysis.js';
import { predict } from './classifier.js';
import { MIN_CONFIDENCE } from './config.js';
import { decideSubject } from './decision.js';
import { embedPhoto } from './embedder.js';
import { readPixels } from './photo.js';
import { applyReadingsToSoil } from './readings.js';
import { markUnsure, recordFromFlower, recordFromMeasurement, recordFromMixed, recordFromOnlineReply } from './record.js';
import { AI_MODES } from './store.js';

const ONLINE_ENDPOINT = '/api/analyze-online';
const ONLINE_TIMEOUT_MS = 45000;

/** The photo itself is the problem, so retrying with another engine would not help. */
export class PhotoRejected extends Error {}

/** Soil rules plus the measured readings. Returns null when the soil part can't be read. */
function soilRecord(pixels, readings) {
  const result = analyzeSoil(pixels);
  if (!result.ok) return { rejected: result.reason };
  return { record: recordFromMeasurement(applyReadingsToSoil(result, readings, levelForScore)) };
}

async function analyzeOnPhone(photoUrl, readings) {
  const pixels = await readPixels(photoUrl);
  const { probabilities } = predict(await embedPhoto(pixels));
  const decision = decideSubject(probabilities, MIN_CONFIDENCE);

  if (decision.kind === 'other') {
    throw new PhotoRejected(decision.unsure
      ? 'Not sure what this is. Take a closer, clearer photo of the soil or flower.'
      : 'This does not look like soil or a flower.');
  }

  const flower = () => recordFromFlower({ condition: decision.flowerCondition, confidence: decision.conditionConfidence });
  let record;
  if (decision.kind === 'flower') {
    record = flower();
  } else {
    const soil = soilRecord(pixels, readings);
    if (decision.kind === 'mixed') {
      // When the soil part can't be read (for example, the flower fills the frame), report the flower alone.
      record = soil.record ? recordFromMixed(flower(), soil.record) : flower();
    } else if (soil.record) {
      record = soil.record;
    } else {
      throw new PhotoRejected(soil.rejected);
    }
  }
  return decision.unsure ? markUnsure(record, decision.confidence) : record;
}

async function requestOnlineReply(photoUrl, readings, signal) {
  const request = new AbortController();
  const abort = () => request.abort();
  const timer = setTimeout(abort, ONLINE_TIMEOUT_MS);
  signal.addEventListener('abort', abort, { once: true });
  try {
    const response = await fetch(ONLINE_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ image_data: photoUrl.split(',')[1], ...readings }),
      signal: request.signal
    });
    if (!response.ok) throw new Error(`Server returned ${response.status}`);
    return await response.json();
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', abort);
  }
}

async function analyzeOnServer(photoUrl, readings, signal) {
  const reply = await requestOnlineReply(photoUrl, readings, signal);
  if (reply.level === 'other') {
    throw new PhotoRejected('This does not look like soil or a flower.');
  }
  const record = recordFromOnlineReply(reply);
  if (!record) throw new Error('Server sent an unexpected reply');
  return record;
}

/**
 * Runs the chosen mode. Online mode falls back to the phone whenever the server
 * cannot answer, so a scan always gets a result.
 * @returns {Promise<{record: object, engine: 'phone'|'online'}>}
 */
export async function analyzePhoto(photoUrl, { mode, readings, signal, onFallback }) {
  if (mode === AI_MODES.ONLINE) {
    try {
      return { record: await analyzeOnServer(photoUrl, readings, signal), engine: 'online' };
    } catch (error) {
      if (signal.aborted || error instanceof PhotoRejected) throw error;
      onFallback(error);
    }
  }
  const record = await analyzeOnPhone(photoUrl, readings);
  signal.throwIfAborted();
  return { record, engine: 'phone' };
}
