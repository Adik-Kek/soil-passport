import Anthropic from '@anthropic-ai/sdk';

const MODEL = 'claude-opus-5-5';
const MAX_IMAGE_BASE64_LENGTH = 4 * 1024 * 1024; // the phone sends about 300KB
const BASE64_PATTERN = /^[A-Za-z0-9+/]+={0,2}$/;

const SYSTEM_PROMPT = `You assess photographs of soil and flowers for a school soil-health project.
Judge only what the photo shows: colour, structure, cracking, crusting, erosion, plant cover, and the state of any petals.
Choose one level:
- healthy: dark or well-structured soil, little sign of damage
- verge: mixed signs, the soil is at risk of degrading
- degraded: pale, crusted, cracked, eroded or lifeless soil
- flower_healthy: the photo mainly shows a fresh, undamaged flower
- flower_damaged: the photo mainly shows a wilted, dried, browned, rotting or diseased flower
- other: the photo does not mainly show soil or a flower

A photo cannot replace a lab test, so write about what the photo suggests rather than stating certainties.
Keep colour, plant_cover and surface to a few words. Keep description and recommendation to two sentences each, in plain language a student can explain.`;

const REPLY_SCHEMA = {
  type: 'object',
  properties: {
    level: { type: 'string', enum: ['healthy', 'verge', 'degraded', 'flower_healthy', 'flower_damaged', 'other'] },
    colour: { type: 'string' },
    plant_cover: { type: 'string' },
    surface: { type: 'string' },
    description: { type: 'string' },
    recommendation: { type: 'string' }
  },
  required: ['level', 'colour', 'plant_cover', 'surface', 'description', 'recommendation'],
  additionalProperties: false
};

/** Thrown when Claude gives no usable answer, so the phone should take over. */
export class NoUsableReply extends Error {}

function describeReadings({ temperature, moisture } = {}) {
  const valid = (value, min, max) => typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;
  const parts = [];
  if (valid(temperature, -30, 70)) parts.push(`soil temperature ${temperature}°C`);
  if (valid(moisture, 0, 100)) parts.push(`soil moisture ${moisture}%`);
  return parts.length
    ? `Measured on site with instruments: ${parts.join(' and ')}. Take these into account for the soil level.`
    : 'No temperature or moisture was measured.';
}

export async function assessSoilPhoto(client, imageBase64, readings) {
  const message = await client.beta.messages.create({
    model: MODEL,
    max_tokens: 4000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    system: SYSTEM_PROMPT,
    output_config: {
      effort: 'low',
      format: { type: 'json_schema', schema: REPLY_SCHEMA }
    },
    messages: [{
      role: 'user',
      content: [
        { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: imageBase64 } },
        { type: 'text', text: `Assess this photo. ${describeReadings(readings)}` }
      ]
    }]
  });

  if (message.stop_reason !== 'end_turn') {
    throw new NoUsableReply(`Stopped early: ${message.stop_reason}`);
  }
  const textBlock = message.content.find((block) => block.type === 'text');
  if (!textBlock) throw new NoUsableReply('Reply had no text');
  try {
    return JSON.parse(textBlock.text);
  } catch {
    throw new NoUsableReply('Reply was not valid JSON');
  }
}

function statusForError(error) {
  if (error instanceof Anthropic.RateLimitError) return 429;
  if (error instanceof Anthropic.BadRequestError) return 400;
  return 502; // the phone falls back to its own analysis on any failure
}

export function createHandler(createClient) {
  return async function handler(req, res) {
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST');
      return res.status(405).json({ error: 'Use POST' });
    }
    const image = req.body?.image_data;
    if (typeof image !== 'string' || !BASE64_PATTERN.test(image)) {
      return res.status(400).json({ error: 'image_data must be a base64 JPEG' });
    }
    if (image.length > MAX_IMAGE_BASE64_LENGTH) {
      return res.status(413).json({ error: 'Image too large' });
    }
    if (!process.env.ANTHROPIC_API_KEY) {
      return res.status(503).json({ error: 'Online mode is not set up on this server' });
    }

    try {
      const readings = { temperature: req.body.temperature, moisture: req.body.moisture };
      return res.status(200).json(await assessSoilPhoto(createClient(), image, readings));
    } catch (error) {
      console.error('Online analysis failed:', error?.message);
      return res.status(statusForError(error)).json({ error: 'Online analysis failed' });
    }
  };
}

export default createHandler(() => new Anthropic({ timeout: 40000, maxRetries: 1 }));
