'use strict';

// Beheer van webhook-notificaties (Discord e.d.): meerdere webhooks, elk met
// eigen event-subscriptie. URL's worden versleuteld opgeslagen (lib/crypto),
// net als GitHub-tokens.

const { encrypt, decrypt } = require('./crypto');

// Beschikbare event-types (UI + validatie).
const EVENTS = [
  { key: 'sync_success', label: 'Synchronisatie geslaagd' },
  { key: 'sync_failed', label: 'Synchronisatie mislukt' },
  { key: 'conflict', label: 'Merge-conflict' },
  { key: 'node_online', label: 'Node online' },
  { key: 'node_offline', label: 'Node offline' },
];

const WILDCARD = '*';

/** De events-kolom kan als JSON-string of al geparsed array binnenkomen. */
function parseEvents(value) {
  let events = value;
  if (typeof events === 'string') {
    try { events = JSON.parse(events); } catch { events = []; }
  }
  if (!Array.isArray(events)) return [];
  return events.filter((e) => typeof e === 'string' && e.trim());
}

/** Slots een webhook op voor een event? ('*' = alle events.) */
function webhookMatchesEvent(webhook, event) {
  const events = parseEvents(webhook.events);
  return events.includes(WILDCARD) || events.includes(event);
}

function isValidEventKey(key) {
  return key === WILDCARD || EVENTS.some((e) => e.key === key);
}

async function listWebhooks(pool, opts = {}) {
  const rows = await pool.query(
    'SELECT id, label, url_encrypted, events, active, created_at FROM notification_webhooks' +
    (opts.activeOnly ? ' WHERE active = 1' : '') +
    ' ORDER BY id ASC'
  );
  return (rows || []).map((r) => ({ ...r, events: parseEvents(r.events) }));
}

async function getWebhook(pool, id) {
  const rows = await pool.query('SELECT id, label, url_encrypted, events, active FROM notification_webhooks WHERE id = ?', [id]);
  const row = rows && rows.length ? rows[0] : null;
  return row ? { ...row, events: parseEvents(row.events) } : null;
}

async function addWebhook(pool, { label, url, events, active = true }) {
  // mariadb geeft bij DML een OkPacket-object terug (geen array); insertId
  // is een BigInt en wordt hier naar Number genormaliseerd.
  const res = await pool.query(
    'INSERT INTO notification_webhooks (label, url_encrypted, events, active) VALUES (?, ?, ?, ?)',
    [label, encrypt(url), JSON.stringify(events || []), active ? 1 : 0]
  );
  return res && res.insertId != null ? Number(res.insertId) : null;
}

async function updateWebhook(pool, id, { label, url, events, active }) {
  const fields = [];
  const values = [];
  if (label !== undefined) { fields.push('label = ?'); values.push(label); }
  if (url !== undefined && url !== '') { fields.push('url_encrypted = ?'); values.push(encrypt(url)); }
  if (events !== undefined) { fields.push('events = ?'); values.push(JSON.stringify(events)); }
  if (active !== undefined) { fields.push('active = ?'); values.push(active ? 1 : 0); }
  if (fields.length === 0) return 0;
  values.push(id);
  const res = await pool.query(
    `UPDATE notification_webhooks SET ${fields.join(', ')} WHERE id = ?`, values
  );
  return Number((res && res.affectedRows) || 0);
}

async function deleteWebhook(pool, id) {
  const res = await pool.query('DELETE FROM notification_webhooks WHERE id = ?', [id]);
  return Number((res && res.affectedRows) || 0);
}

/**
 * Ontsleutel de URL van een webhook-rij ('' bij fouten of een URL die niet
 * http(s) is — decrypt geeft legacy-plaintext door, dus ook rommel wordt
 * zo tegengehouden).
 */
function webhookUrl(row) {
  if (!row || !row.url_encrypted) return '';
  try {
    const url = decrypt(row.url_encrypted);
    return typeof url === 'string' && /^https?:\/\//i.test(url) ? url : '';
  } catch {
    return '';
  }
}

module.exports = {
  EVENTS,
  WILDCARD,
  parseEvents,
  webhookMatchesEvent,
  isValidEventKey,
  listWebhooks,
  getWebhook,
  addWebhook,
  updateWebhook,
  deleteWebhook,
  webhookUrl,
};
