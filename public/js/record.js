import { VERDICTS } from './analysis.js';

const RECOMMENDATIONS = Object.freeze({
  healthy: 'Keep the ground covered with plants or mulch, avoid overworking it, and scan again next season to track it.',
  verge: 'Add compost or mulch, keep plants growing on bare patches, and reduce trampling. Scan again in a few weeks.',
  degraded: 'Stop further disturbance, add organic matter, and replant ground cover. Have a soil lab test confirm the condition.'
});

export const FLOWER_VERDICTS = Object.freeze({
  healthy: 'Flower is healthy',
  damaged: 'Flower is damaged'
});

const FLOWER_RECOMMENDATIONS = Object.freeze({
  healthy: 'Keep watering and feeding as usual, and scan again if the petals start to change.',
  damaged: 'Remove the damaged parts, check the plant for pests, disease and water stress, and scan new growth to compare.'
});

const SOIL_LABELS = Object.freeze({ heading: 'SOIL RECORD', status: 'SOIL STATUS', facts: ['COLOUR', 'PLANT COVER', 'SURFACE'] });
const FLOWER_LABELS = Object.freeze({ heading: 'FLOWER RECORD', status: 'FLOWER STATUS', facts: ['COLOUR', 'PLANT COVER', 'SURFACE'] });

const PHOTO_ESTIMATE_NOTE = 'Estimate from photo colour and texture, not a lab test.';

const ONLINE_LEVELS = Object.freeze({
  healthy: { level: 'healthy', labels: SOIL_LABELS, verdict: VERDICTS.healthy },
  verge: { level: 'verge', labels: SOIL_LABELS, verdict: VERDICTS.verge },
  degraded: { level: 'degraded', labels: SOIL_LABELS, verdict: VERDICTS.degraded },
  flower_healthy: { level: 'healthy', labels: FLOWER_LABELS, verdict: FLOWER_VERDICTS.healthy },
  flower_damaged: { level: 'degraded', labels: FLOWER_LABELS, verdict: FLOWER_VERDICTS.damaged }
});

function describeColour(darkness) {
  if (darkness >= 66) return { label: 'DARK', meaning: 'suggests plenty of organic matter' };
  if (darkness >= 33) return { label: 'MID BROWN', meaning: 'suggests a moderate amount of organic matter' };
  return { label: 'PALE', meaning: 'suggests little organic matter' };
}

function describeSurface({ cracking, paleness }) {
  if (cracking >= 50) return 'CRACKED';
  if (paleness >= 50) return 'WASHED OUT';
  return 'INTACT';
}

/** Turns the on-phone measurements into the fields of the soil record. */
export function recordFromMeasurement({ level, score, metrics, readingPenalty = 0 }) {
  const colour = describeColour(metrics.darkness);
  const surface = describeSurface(metrics);
  return {
    level,
    labels: SOIL_LABELS,
    verdict: VERDICTS[level],
    colour: colour.label,
    plantCover: `${metrics.plants}%`,
    surface,
    description: `Score ${score}/100. The soil colour reads ${colour.label.toLowerCase()}, which ${colour.meaning}. `
      + `Plants cover ${metrics.plants}% of the frame and the surface looks ${surface.toLowerCase()}. ${PHOTO_ESTIMATE_NOTE}`
      + (readingPenalty ? ` The measured temperature and moisture lowered the score by ${readingPenalty} points.` : ''),
    recommendation: RECOMMENDATIONS[level]
  };
}

/** Turns the trained model's flower result into the fields of the record. */
export function recordFromFlower({ condition, confidence }) {
  const sure = Math.round(confidence * 100);
  return {
    level: condition === 'healthy' ? 'healthy' : 'degraded',
    labels: { ...FLOWER_LABELS, facts: ['TYPE', 'CONDITION', 'MODEL IS SURE'] },
    verdict: FLOWER_VERDICTS[condition],
    colour: 'FLOWER',
    plantCover: condition.toUpperCase(),
    surface: `${sure}%`,
    description: `The photo model is ${sure}% sure this is a ${condition} flower, from its colour and texture. This is an estimate from one photo and can be wrong.`,
    recommendation: FLOWER_RECOMMENDATIONS[condition]
  };
}

const SEVERITY = { healthy: 0, verge: 1, degraded: 2 };

/** One record for a photo showing both a flower and soil. */
export function recordFromMixed(flower, soil) {
  return {
    level: SEVERITY[flower.level] >= SEVERITY[soil.level] ? flower.level : soil.level,
    labels: { heading: 'SOIL + FLOWER RECORD', status: 'STATUS', facts: ['SOIL COLOUR', 'FLOWER', 'SOIL SURFACE'] },
    verdict: `${flower.verdict}. ${soil.verdict}.`,
    colour: soil.colour,
    plantCover: flower.plantCover,
    surface: soil.surface,
    description: `This photo shows a flower and soil, so both were checked.\n\nFLOWER: ${flower.description}\n\nSOIL: ${soil.description}`,
    recommendation: `FLOWER: ${flower.recommendation}\nSOIL: ${soil.recommendation}`
  };
}

/** Marks a best guess the model was not sure about. */
export function markUnsure(record, confidence) {
  return {
    ...record,
    labels: { ...record.labels, status: `${record.labels.status} (UNSURE)` },
    description: `BEST GUESS: the model is only ${Math.round(confidence * 100)}% sure. A closer, clearer photo will give a more reliable answer.\n\n${record.description}`
  };
}

/**
 * Turns the online AI's reply into the same fields, or returns null when the
 * reply does not have the expected shape.
 */
export function recordFromOnlineReply(reply) {
  const text = (value) => (typeof value === 'string' && value.trim() ? value.trim() : null);
  const online = ONLINE_LEVELS[reply?.level];
  if (!online || !Object.hasOwn(ONLINE_LEVELS, reply.level)) return null;

  const fields = {
    colour: text(reply.colour),
    plantCover: text(reply.plant_cover),
    surface: text(reply.surface),
    description: text(reply.description),
    recommendation: text(reply.recommendation)
  };
  if (Object.values(fields).includes(null)) return null;

  return {
    ...fields,
    ...online,
    colour: fields.colour.toUpperCase(),
    plantCover: fields.plantCover.toUpperCase(),
    surface: fields.surface.toUpperCase()
  };
}

/** Plain text used by the terminal, the history summary and history search. */
export function recordToText(record) {
  const measured = record.temperature ? `\nTEMPERATURE: ${record.temperature}, MOISTURE: ${record.moisture}` : '';
  return `${record.verdict}\n${record.description}${measured}\nRECOMMENDATION: ${record.recommendation}`;
}
