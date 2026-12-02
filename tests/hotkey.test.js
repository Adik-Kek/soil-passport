import assert from 'node:assert/strict';
import { test } from 'node:test';
import { comboKey } from '../public/js/hotkey.js';

test('O and P are recognised on an English layout, any case', () => {
  assert.equal(comboKey({ code: 'KeyO', key: 'o' }), 'o');
  assert.equal(comboKey({ code: 'KeyP', key: 'P' }), 'p');
});

test('the same keys work on a Russian layout', () => {
  assert.equal(comboKey({ code: 'KeyO', key: 'щ' }), 'o');
  assert.equal(comboKey({ code: 'KeyP', key: 'з' }), 'p');
  assert.equal(comboKey({ key: 'Щ' }), 'o');
});

test('other keys are ignored', () => {
  assert.equal(comboKey({ code: 'KeyA', key: 'a' }), null);
  assert.equal(comboKey({ code: 'Escape', key: 'Escape' }), null);
  assert.equal(comboKey({}), null);
});
