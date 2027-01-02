'use strict';

// Tests voor de rate-limit-bewaking (lib/github-api.js): secondary-detectie,
// caching en de state-afleiding. Geen netwerk nodig.

const { test } = require('node:test');
const assert = require('node:assert/strict');

const {
  isSecondaryRateLimit,
  noteSecondaryBlock,
  getSecondaryBlock,
  deriveRateState,
  __resetRateCaches,
} = require('../lib/github-api');

test('isSecondaryRateLimit: herkent 403 rate-limit-meldingen', () => {
  assert.equal(isSecondaryRateLimit(403, 'You have exceeded a secondary rate limit and have been temporarily blocked from content creation.'), true);
  assert.equal(isSecondaryRateLimit(403, 'You have exceeded a secondary rate limit. Please wait a few minutes.'), true);
  assert.equal(isSecondaryRateLimit(403, 'abuse detection mechanism triggered'), true);
  // Geen false positives:
  assert.equal(isSecondaryRateLimit(403, 'Resource not accessible by personal access token'), false);
  assert.equal(isSecondaryRateLimit(422, 'Validation Failed'), false);
  assert.equal(isSecondaryRateLimit(200, 'rate limit'), false);
  assert.equal(isSecondaryRateLimit(401, 'Bad credentials'), false);
});

test('noteSecondaryBlock + getSecondaryBlock: cacht tot retry-after verstrijkt', () => {
  __resetRateCaches();
  const tok = 'test-token-rl-' + Date.now();
  assert.equal(getSecondaryBlock(tok), null);
  noteSecondaryBlock(tok, { 'retry-after': '120' }, 'blocked from content creation');
  const block = getSecondaryBlock(tok);
  assert.ok(block, 'block verwacht');
  assert.ok(block.retryAfterSeconds > 115 && block.retryAfterSeconds <= 120, `retryAfterSeconds=${block.retryAfterSeconds}`);
  assert.match(block.message, /blocked from content creation/);
  __resetRateCaches();
});

test('getSecondaryBlock: zonder retry-after valt terug op 60s', () => {
  __resetRateCaches();
  const tok = 'test-token-no-ra-' + Date.now();
  noteSecondaryBlock(tok, {}, 'secondary rate limit');
  const block = getSecondaryBlock(tok);
  assert.ok(block);
  assert.ok(block.retryAfterSeconds > 55 && block.retryAfterSeconds <= 60);
  __resetRateCaches();
});

test('deriveRateState: juiste state per combinatie', () => {
  assert.equal(deriveRateState(null, null), 'unknown');
  assert.equal(deriveRateState({ limit: 5000, remaining: 4987 }, null), 'ok');
  assert.equal(deriveRateState({ limit: 5000, remaining: 0 }, null), 'primary-exhausted');
  assert.equal(deriveRateState({ limit: 5000, remaining: 400 }, null), 'primary-low'); // 8% < 10%
  assert.equal(deriveRateState({ limit: 5000, remaining: 4987 }, { retryAfterSeconds: 30 }), 'secondary-blocked');
  // secondary wint altijd van primary:
  assert.equal(deriveRateState({ limit: 5000, remaining: 0 }, { retryAfterSeconds: 30 }), 'secondary-blocked');
});
