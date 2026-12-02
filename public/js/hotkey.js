/**
 * Which admin-combo key an event is, or null.
 * Uses the physical key position (event.code), so O + P works whatever the
 * keyboard language: on a Russian layout the same keys type "щ" and "з".
 */
const BY_CODE = { KeyO: 'o', KeyP: 'p' };
const BY_CHARACTER = { o: 'o', p: 'p', 'щ': 'o', 'з': 'p' };

export function comboKey(event) {
  return BY_CODE[event.code] ?? BY_CHARACTER[String(event.key ?? '').toLowerCase()] ?? null;
}
