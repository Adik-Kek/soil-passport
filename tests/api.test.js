import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { assessSoilPhoto, createHandler, NoUsableReply } from '../api/analyze-online.js';

const REPLY = {
  level: 'healthy', colour: 'dark', plant_cover: 'some', surface: 'crumbly',
  description: 'Looks good.', recommendation: 'Keep it covered.'
};

function fakeClient(message) {
  const calls = [];
  return {
    calls,
    beta: { messages: { create: async (params) => { calls.push(params); return message; } } }
  };
}

const okMessage = (text = JSON.stringify(REPLY)) => ({
  stop_reason: 'end_turn',
  content: [{ type: 'text', text }]
});

function fakeResponse() {
  return {
    statusCode: null,
    body: null,
    headers: {},
    setHeader(key, value) { this.headers[key] = value; },
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; }
  };
}

async function call(handler, req) {
  const res = fakeResponse();
  await handler(req, res);
  return res;
}

const savedKey = process.env.ANTHROPIC_API_KEY;
beforeEach(() => { process.env.ANTHROPIC_API_KEY = 'test-key'; });
afterEach(() => {
  if (savedKey === undefined) delete process.env.ANTHROPIC_API_KEY;
  else process.env.ANTHROPIC_API_KEY = savedKey;
});

test('sends the photo with the expected request shape', async () => {
  const client = fakeClient(okMessage());
  assert.deepEqual(await assessSoilPhoto(client, 'QUJD'), REPLY);
  const [params] = client.calls;
  assert.equal(params.model, 'claude-opus-5-5');
  assert.equal(params.fallbacks, 'default');
  assert.equal(params.messages[0].content[0].source.data, 'QUJD');
  assert.equal(params.output_config.format.type, 'json_schema');
  assert.ok(params.output_config.format.schema.properties.level.enum.includes('flower_damaged'));
});

test('a refusal or broken reply is reported, not passed on', async () => {
  await assert.rejects(assessSoilPhoto(fakeClient({ stop_reason: 'refusal', content: [] }), 'QUJD'), NoUsableReply);
  await assert.rejects(assessSoilPhoto(fakeClient(okMessage('not json')), 'QUJD'), NoUsableReply);
  await assert.rejects(assessSoilPhoto(fakeClient({ stop_reason: 'end_turn', content: [] }), 'QUJD'), NoUsableReply);
});

test('handler returns the assessment', async () => {
  const res = await call(createHandler(() => fakeClient(okMessage())), { method: 'POST', body: { image_data: 'QUJD' } });
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body, REPLY);
});

test('handler refuses bad requests before spending anything', async () => {
  const neverCalled = () => { throw new Error('client should not be created'); };
  const handler = createHandler(neverCalled);
  assert.equal((await call(handler, { method: 'GET' })).statusCode, 405);
  assert.equal((await call(handler, { method: 'POST', body: {} })).statusCode, 400);
  assert.equal((await call(handler, { method: 'POST', body: { image_data: '<script>' } })).statusCode, 400);
  const tooLarge = 'A'.repeat(4 * 1024 * 1024 + 1);
  assert.equal((await call(handler, { method: 'POST', body: { image_data: tooLarge } })).statusCode, 413);
});

test('with no API key the handler says so, and the phone takes over', async () => {
  delete process.env.ANTHROPIC_API_KEY;
  const res = await call(createHandler(() => fakeClient(okMessage())), { method: 'POST', body: { image_data: 'QUJD' } });
  assert.equal(res.statusCode, 503);
});

test('upstream failures do not leak details', async () => {
  const failing = { beta: { messages: { create: async () => { throw new Error('secret detail'); } } } };
  const res = await call(createHandler(() => failing), { method: 'POST', body: { image_data: 'QUJD' } });
  assert.equal(res.statusCode, 502);
  assert.doesNotMatch(JSON.stringify(res.body), /secret/);
});

test('measured readings are passed to the AI', async () => {
  const client = fakeClient(okMessage());
  await assessSoilPhoto(client, 'QUJD', { temperature: 12, moisture: 8 });
  const prompt = client.calls[0].messages[0].content[1].text;
  assert.match(prompt, /soil temperature 12°C and soil moisture 8%/);
});

test('invalid readings are not passed to the AI', async () => {
  const client = fakeClient(okMessage());
  await assessSoilPhoto(client, 'QUJD', { temperature: 'hot', moisture: 500 });
  assert.match(client.calls[0].messages[0].content[1].text, /No temperature or moisture was measured/);
});
