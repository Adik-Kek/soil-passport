/** Loads the app's MobileNet model in Node, for the training and checking tools. */
import { readFileSync } from 'node:fs';
import * as tf from '@tensorflow/tfjs';
import { embedImage, toEmbedder } from '../public/js/embedding.js';

export async function loadNodeEmbedder() {
  await tf.setBackend('cpu');
  const read = (name) => readFileSync(new URL(`../public/model/${name}`, import.meta.url));
  const { modelTopology, weightsManifest } = JSON.parse(read('model.json'));
  const bytes = read('weights.bin');
  const weightData = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  const network = await tf.loadLayersModel(tf.io.fromMemory({
    modelTopology,
    weightSpecs: weightsManifest[0].weights,
    weightData
  }));
  const embedder = toEmbedder(tf, network);
  return (image) => embedImage(tf, embedder, image);
}
