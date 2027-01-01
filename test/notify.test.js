'use strict';

// Tests voor de multi-webhook notificatie-laag (lib/notify.js + lib/notification-webhooks.js).

const { test } = require('node:test');
const assert = require('node:assert/strict');

process.env.NODE_ENV = 'test';
process.env.TOKEN_ENCRYPTION_KEY = process.env.TOKEN_ENCRYPTION_KEY || '0123456789abcdef0123456789abcdef';

const { encrypt } = require('../lib/crypto');
const {
  parseEvents,
  webhookMatchesEvent,
  isValidEventKey,
  EVENTS,
} = require('../lib/notification-webhooks');
const {
  buildDiscordEmbed,
  resolveEvent,
  sendToMatchingWebhooks,
} = require('../lib/notify');

// --- parseEvents / matching ------------------------------------------------

test('parseEvents: JSON-string, array en rommel', () => {
  assert.deepEqual(parseEvents('["sync_failed","conflict"]'), ['sync_failed', 'conflict']);
  assert.deepEqual(parseEvents(['sync_failed']), ['sync_failed']);
  assert.deepEqual(parseEvents('geen-json'), []);
  assert.deepEqual(parseEvents(null), []);
  assert.deepEqual(parseEvents({ foo: 1 }), []);
});

test('webhookMatchesEvent: exact, wildcard en geen-match', () => {
  assert.equal(webhookMatchesEvent({ events: ['sync_failed'] }, 'sync_failed'), true);
  assert.equal(webhookMatchesEvent({ events: ['sync_failed'] }, 'sync_success'), false);
  assert.equal(webhookMatchesEvent({ events: ['*'] }, 'iets-nieuws'), true);
  assert.equal(webhookMatchesEvent({ events: '["conflict"]' }, 'conflict'), true);
  assert.equal(webhookMatchesEvent({ events: [] }, 'conflict'), false);
});

test('isValidEventKey dekt alle EVENTS + wildcard', () => {
  for (const ev of EVENTS) assert.equal(isValidEventKey(ev.key), true);
  assert.equal(isValidEventKey('*'), true);
  assert.equal(isValidEventKey('onbekend'), false);
});

// --- resolveEvent -------------------------------------------------------------

test('resolveEvent: expliciet event wint, anders afleiden uit status', () => {
  assert.equal(resolveEvent('failed', { event: 'conflict' }), 'conflict');
  assert.equal(resolveEvent('success'), 'sync_success');
  assert.equal(resolveEvent('conflict'), 'conflict');
  assert.equal(resolveEvent('no-remote'), 'sync_failed');
  assert.equal(resolveEvent(undefined), 'sync_failed');
});

// --- buildDiscordEmbed ----------------------------------------------------------

test('buildDiscordEmbed: rich fields + truncatie', () => {
  const payload = buildDiscordEmbed('sync_failed', {
    repoName: 'mijn-repo',
    remote: 'owner/repo',
    branch: 'main',
    node: 'dev-pc',
    changes: 3,
    durationMs: 12345,
    error: 'x'.repeat(1500),
    details: 'Sync mislukt: pull-failed',
  });
  const embed = payload.embeds[0];
  assert.equal(embed.color, 0xff5252);
  const fieldNames = embed.fields.map((f) => f.name);
  for (const expected of ['Repository', 'Remote', 'Branch', 'Node', 'Wijzigingen', 'Duur', 'Fout']) {
    assert.ok(fieldNames.includes(expected), `veld ${expected} ontbreekt`);
  }
  const fout = embed.fields.find((f) => f.name === 'Fout');
  assert.ok(fout.value.length <= 1000, 'Fout-veld niet getrunct');
  assert.ok(embed.description.includes('pull-failed'));
  assert.ok(embed.timestamp);
});

test('buildDiscordEmbed: onbekend event krijgt neutrale metadata', () => {
  const payload = buildDiscordEmbed('iets_onbekend', { repoName: 'r' });
  assert.equal(payload.embeds[0].color, 0x8b7cff);
});

// --- sendToMatchingWebhooks (routing met injecteerbare sender) -------------------

function mockPool(rows) {
  return { query: async () => rows };
}

test('sendToMatchingWebhooks: alleen geabonneerde webhooks ontvangen het event', async () => {
  const rows = [
    { id: 1, label: 'A', url_encrypted: encrypt('https://example.com/a'), events: ['sync_failed'], active: 1 },
    { id: 2, label: 'B', url_encrypted: encrypt('https://example.com/b'), events: ['*'], active: 1 },
    { id: 3, label: 'C', url_encrypted: encrypt('https://example.com/c'), events: ['node_offline'], active: 1 },
  ];
  const calls = [];
  const sender = async (url, payload) => { calls.push({ url, payload }); return true; };

  const failed = await sendToMatchingWebhooks(mockPool(rows), 'sync_failed', { repoName: 'r' }, sender);
  assert.equal(failed.targets, 2);
  assert.equal(failed.sent, 2);
  assert.deepEqual(calls.map((c) => c.url).sort(), ['https://example.com/a', 'https://example.com/b']);

  calls.length = 0;
  const success = await sendToMatchingWebhooks(mockPool(rows), 'sync_success', { repoName: 'r' }, sender);
  assert.equal(success.targets, 1); // alleen de wildcard
  assert.equal(success.sent, 1);
  assert.equal(calls[0].url, 'https://example.com/b');
});

test('sendToMatchingWebhooks: één foutige webhook blokkeert de ander niet', async () => {
  const rows = [
    { id: 1, label: 'A', url_encrypted: encrypt('https://example.com/a'), events: ['*'], active: 1 },
    { id: 2, label: 'B', url_encrypted: encrypt('https://example.com/b'), events: ['*'], active: 1 },
  ];
  const sender = async (url) => {
    if (url.includes('/a')) throw new Error('netwerkfout');
    return true;
  };
  const result = await sendToMatchingWebhooks(mockPool(rows), 'conflict', {}, sender);
  assert.equal(result.targets, 2);
  assert.equal(result.sent, 1); // A gooie een error, B lukte
});

test('notification-webhooks: add/update/delete lezen het mariadb OkPacket correct uit', async () => {
  // Regressie: mariadb geeft bij DML een OkPacket-object (geen array) met
  // BigInt-velden; eerdere destructuring (`const [res] = ...`) gooide een
  // TypeError nadat de query al was uitgevoerd.
  const { addWebhook, updateWebhook, deleteWebhook } = require('../lib/notification-webhooks');
  const okPacketPool = { query: async () => ({ affectedRows: 2n, insertId: 7n, warningStatus: 2 }) };
  assert.equal(await addWebhook(okPacketPool, { label: 'x', url: 'https://example.com/hook', events: ['*'] }), 7);
  assert.equal(await updateWebhook(okPacketPool, 1, { label: 'y' }), 2);
  assert.equal(await deleteWebhook(okPacketPool, 1), 2);
});

test('sendToMatchingWebhooks: onleesbare URL wordt overgeslagen', async () => {
  const rows = [
    { id: 1, label: 'A', url_encrypted: 'geen-geldige-encryptie', events: ['*'], active: 1 },
  ];
  const sender = async () => true;
  const result = await sendToMatchingWebhooks(mockPool(rows), 'conflict', {}, sender);
  assert.equal(result.targets, 1);
  assert.equal(result.sent, 0);
});
