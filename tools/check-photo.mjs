#!/usr/bin/env node
/**
 * Shows what the app's photo model thinks of any photos on this computer.
 * Run: npm run check-photo -- path/to/photo.jpg [more photos...]
 */
import { MIN_CONFIDENCE } from '../public/js/config.js';
import { predict } from '../public/js/classifier.js';
import { decideSubject } from '../public/js/decision.js';
import { loadNodeEmbedder } from './node-embedder.mjs';
import { decodePhoto } from './photo-model.mjs';

const files = process.argv.slice(2);
if (files.length === 0) {
  console.error('Usage: npm run check-photo -- path/to/photo.jpg');
  process.exit(1);
}

const embed = await loadNodeEmbedder();
for (const file of files) {
  try {
    const { probabilities } = predict(embed(decodePhoto(file)));
    const decision = decideSubject(probabilities, MIN_CONFIDENCE);
    const odds = Object.entries(probabilities).map(([name, p]) => `${name} ${Math.round(p * 100)}%`).join(', ');
    console.log(`${file}\n  ${odds}\n  => ${JSON.stringify(decision)}`);
  } catch (error) {
    console.log(`${file}\n  could not be read: ${error.message}`);
  }
}
