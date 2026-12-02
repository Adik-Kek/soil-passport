import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AI_MODES, createStore, filterHistory, successRate } from '../public/js/store.js';

function memoryStorage(initial = null) {
  let value = initial;
  return { getItem: () => value, setItem: (_key, next) => { value = next; }, read: () => value };
}

const entry = (id, status = 'success', text = 'Soil is healthy') =>
  ({ id, status, text, takenAt: '2026-11-05T10:00:00.000Z', image: 'x' });

test('starts from defaults: offline mode with auto-save on', () => {
  const { state } = createStore(memoryStorage());
  assert.equal(state.aiMode, AI_MODES.OFFLINE);
  assert.equal(state.autoSave, true);
  assert.deepEqual(state.history, []);
});

test('survives a reload', () => {
  const storage = memoryStorage();
  const first = createStore(storage);
  first.state.aiMode = AI_MODES.ONLINE;
  first.addEntry(entry('a'));
  const second = createStore(storage);
  assert.equal(second.state.aiMode, AI_MODES.ONLINE);
  assert.equal(second.state.history[0].id, 'a');
});

test('lists newest first and keeps at most 50 records', () => {
  const store = createStore(memoryStorage());
  for (let i = 0; i < 60; i++) store.addEntry(entry(String(i)));
  assert.equal(store.state.history.length, 50);
  assert.equal(store.state.history[0].id, '59');
});

test('removes one record, or all of them', () => {
  const store = createStore(memoryStorage());
  store.addEntry(entry('a'));
  store.addEntry(entry('b'));
  store.removeEntry('a');
  assert.deepEqual(store.state.history.map((e) => e.id), ['b']);
  store.clearHistory();
  assert.deepEqual(store.state.history, []);
});

test('reset restores settings but keeps history and counts', () => {
  const store = createStore(memoryStorage());
  store.state.aiMode = AI_MODES.ONLINE;
  store.state.autoSave = false;
  store.state.scanCount = 3;
  store.addEntry(entry('a'));
  store.resetSettings();
  assert.equal(store.state.aiMode, AI_MODES.OFFLINE);
  assert.equal(store.state.autoSave, true);
  assert.equal(store.state.scanCount, 3);
  assert.equal(store.state.history.length, 1);
});

test('damaged saved data falls back to defaults', () => {
  assert.deepEqual(createStore(memoryStorage('{not json')).state.history, []);
  const odd = createStore(memoryStorage('{"history":"nope","aiMode":"magic","zoom":"big","scanCount":4}')).state;
  assert.deepEqual(odd.history, []);
  assert.equal(odd.aiMode, AI_MODES.OFFLINE);
  assert.equal(odd.zoom, 1);
  assert.equal(odd.scanCount, 4);
});

test('blocked storage never throws', () => {
  const blocked = {
    getItem() { throw new Error('blocked'); },
    setItem() { throw new Error('full'); }
  };
  const store = createStore(blocked);
  assert.doesNotThrow(() => store.addEntry(entry('a')));
});

test('full storage gives up the oldest records and keeps the newest', () => {
  const storage = memoryStorage();
  const limited = {
    getItem: storage.getItem,
    setItem(key, value) {
      if (value.length > 800) throw new Error('quota');
      storage.setItem(key, value);
    }
  };
  const store = createStore(limited);
  for (let i = 0; i < 20; i++) store.addEntry(entry(String(i)));
  assert.equal(store.state.history[0].id, '19');
  assert.ok(store.state.history.length < 20);
  assert.ok(storage.read().includes('"19"'));
});

test('history filter and search', () => {
  const history = [entry('a'), entry('b', 'error', 'ERROR: too dark'), entry('c', 'success', 'Soil is degraded')];
  const ids = (options) => filterHistory(history, options).map((e) => e.id);
  assert.deepEqual(ids({}), ['a', 'b', 'c']);
  assert.deepEqual(ids({ status: 'error' }), ['b']);
  assert.deepEqual(ids({ search: ' DEGRADED ' }), ['c']);
  assert.deepEqual(ids({ status: 'error', search: 'degraded' }), []);
  assert.deepEqual(ids({ search: '2026-11' }), ['a', 'b', 'c']);
});

test('success rate', () => {
  assert.equal(successRate({ analysisCount: 0, successCount: 0 }), '0%');
  assert.equal(successRate({ analysisCount: 3, successCount: 2 }), '67%');
});
