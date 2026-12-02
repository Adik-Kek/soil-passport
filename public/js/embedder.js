import { embedImage, toEmbedder } from './embedding.js';

const LIBRARY_URL = '../vendor/tf.fesm.min.js';
const MODEL_URL = new URL('../model/model.json', import.meta.url).href;

let loading = null;

/** Loaded once and kept. */
function loadEmbedder() {
  loading ??= (async () => {
    const tf = await import(LIBRARY_URL);
    await tf.setBackend('webgl').catch(() => tf.setBackend('cpu'));
    await tf.ready();
    // tf.io.http is explicit because the iOS app's page address is not http(s).
    const network = await tf.loadLayersModel(tf.io.http(MODEL_URL));
    return { tf, embedder: toEmbedder(tf, network) };
  })().catch((error) => {
    loading = null; // allows another try on the next analysis
    throw error;
  });
  return loading;
}

/**
 * Loads the model in the background and runs it once on a blank image, so the
 * first real scan doesn't wait. A failure is ignored: the first scan retries it.
 */
export async function warmUp() {
  try {
    const size = 8;
    await embedPhoto({ data: new Uint8ClampedArray(size * size * 4), width: size, height: size });
  } catch {
    // Nothing to do yet.
  }
}

export async function embedPhoto(pixels) {
  const { tf, embedder } = await loadEmbedder();
  return embedImage(tf, embedder, pixels);
}
