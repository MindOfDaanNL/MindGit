'use strict';

const https = require('https');
const http = require('http');
const { getGlobalSetting } = require('./settings');
const { listWebhooks, webhookMatchesEvent, webhookUrl } = require('./notification-webhooks');

// Eventmetadata: kleur + titel per eventtype (Discord-embeds).
const EVENT_META = {
  sync_success: { color: 0x00e676, title: 'Synchronisatie geslaagd', emoji: '\u2705' },
  sync_failed: { color: 0xff5252, title: 'Synchronisatie mislukt', emoji: '\u274c' },
  conflict: { color: 0xff9100, title: 'Merge-conflict', emoji: '\u26a0\ufe0f' },
  node_online: { color: 0x39d7ff, title: 'Node online', emoji: '\ud83d\udfe2' },
  node_offline: { color: 0x8b8ba7, title: 'Node offline', emoji: '\ud83d\udd34' },
  // Alleen voor de testknop in de UI; niet subtitleerbaar via webhooks.
  test: { color: 0x8b7cff, title: 'Testmelding', emoji: '\ud83e\uddea' },
};

function truncate(s, max) {
  return s.length > max ? s.slice(0, max - 1) + '\u2026' : s;
}

/** Bepaal het event: expliciete context.event wint, anders afleiden uit status. */
function resolveEvent(status, context) {
  if (context && context.event) return context.event;
  if (status === 'success') return 'sync_success';
  if (status === 'conflict') return 'conflict';
  return 'sync_failed';
}

/**
 * Bouw een rijke Discord-embed voor een event. Context-velden zijn optioneel;
 * alleen aanwezige velden komen als field in de embed.
 */
function buildDiscordEmbed(event, context) {
  const meta = EVENT_META[event] || { color: 0x8b7cff, title: String(event || 'gebeurtenis'), emoji: '' };
  const ctx = context || {};
  const fields = [];
  const push = (name, value) => {
    if (value === undefined || value === null || value === '') return;
    fields.push({ name, value: truncate(String(value), 1000), inline: true });
  };

  push('Repository', ctx.repoName);
  push('Remote', ctx.remote);
  push('Branch', ctx.branch);
  push('Node', ctx.node);
  if (ctx.changes !== undefined && ctx.changes !== null) {
    fields.push({ name: 'Wijzigingen', value: String(ctx.changes), inline: true });
  }
  if (ctx.durationMs) {
    fields.push({ name: 'Duur', value: (Number(ctx.durationMs) / 1000).toFixed(1) + 's', inline: true });
  }
  if (ctx.source) push('Bron', ctx.source === 'node' ? 'agent/node' : 'server');

  const embed = {
    title: (meta.emoji + ' MindGit: ' + meta.title).trim(),
    color: meta.color,
    fields,
    footer: { text: 'MindGit' },
    timestamp: new Date().toISOString(),
  };
  if (ctx.details) embed.description = truncate(String(ctx.details), 1800);
  if (ctx.error) {
    fields.push({ name: 'Fout', value: truncate(String(ctx.error), 1000), inline: false });
  }
  return { embeds: [embed] };
}

function sendWebhook(url, payload) {
  return new Promise((resolve) => {
    if (!url) return resolve(false);
    try {
      const parsed = new URL(url);
      const data = JSON.stringify(payload);
      const opts = {
        hostname: parsed.hostname,
        port: parsed.port || (parsed.protocol === 'https:' ? 443 : 80),
        path: parsed.pathname + parsed.search,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(data),
          'User-Agent': 'MindGit/1.3',
        },
      };
      const mod = parsed.protocol === 'https:' ? https : http;
      const req = mod.request(opts, (res) => {
        let body = '';
        res.on('data', (chunk) => (body += chunk));
        res.on('end', () => {
          if (res.statusCode >= 200 && res.statusCode < 300) {
            resolve(true);
          } else {
            console.warn(`[NOTIFY] Webhook failed: ${res.statusCode} ${res.statusMessage}`);
            resolve(false);
          }
        });
      });
      req.on('error', (err) => {
        console.warn(`[NOTIFY] Webhook error: ${err.message}`);
        resolve(false);
      });
      req.setTimeout(10000, () => {
        console.warn('[NOTIFY] Webhook timeout');
        req.destroy();
        resolve(false);
      });
      req.write(data);
      req.end();
    } catch (err) {
      console.warn(`[NOTIFY] Webhook catch: ${err.message}`);
      resolve(false);
    }
  });
}

/** Stuur het event naar één webhook-rij (versleutelde URL, eigen embed). */
async function deliverToWebhook(webhookRow, event, ctx, sendFn) {
  const send = sendFn || sendWebhook;
  const url = webhookUrl(webhookRow);
  if (!url) return false;
  return send(url, buildDiscordEmbed(event, ctx));
}

/**
 * Routeer een event naar alle actieve webhooks die ervoor geabonneerd zijn.
 * `sendFn` is injecteerbaar voor tests. Geeft { sent, targets } terug.
 */
async function sendToMatchingWebhooks(pool, event, ctx, sendFn) {
  const webhooks = await listWebhooks(pool, { activeOnly: true });
  const targets = webhooks.filter((w) => webhookMatchesEvent(w, event));
  const results = await Promise.allSettled(targets.map((w) => deliverToWebhook(w, event, ctx, sendFn)));
  return {
    sent: results.filter((r) => r.status === 'fulfilled' && r.value).length,
    targets: targets.length,
  };
}

/** Node-statusmelding (online/offline) zonder repository-context. */
async function sendNodeStatusNotification(pool, event, nodeName) {
  try {
    await sendToMatchingWebhooks(pool, event, {
      node: nodeName,
      details: `Node "${nodeName}" is ${event === 'node_online' ? 'online gekomen' : 'offline gegaan'}.`,
    });
  } catch {
    // notificaties mogen nooit crashen
  }
}

/**
 * Verzend een notificatie. Backward-compatible signatuur; optionele 6e `context`
 * geeft het event en rich fields (remote, branch, node, error, durationMs, ...).
 */
async function sendNotification(pool, repoName, status, details, userId, context) {
  const event = resolveEvent(status, context);
  const ctx = Object.assign({}, context || {}, {
    repoName: (context && context.repoName) || repoName,
    details: details || (context && context.details) || '',
  });

  try {
    // Multi-webhook routing; zolang er geen webhooks geconfigureerd zijn valt
    // de legacy NOTIFY_DISCORD_URL-setting terug (installs vóór de migratie).
    const webhooks = await listWebhooks(pool, { activeOnly: true });
    if (webhooks.length > 0) {
      await sendToMatchingWebhooks(pool, event, ctx);
    } else {
      const discordUrl = await getGlobalSetting(pool, 'NOTIFY_DISCORD_URL');
      if (discordUrl) await sendWebhook(discordUrl, buildDiscordEmbed(event, ctx));
    }
  } catch {
    // Discord mag niet crashen
  }

  if (userId) {
    try {
      const { sendPushToUser } = require('./push');
      const failed = !String(event).endsWith('success');
      await sendPushToUser(pool, userId, {
        title: failed ? `MindGit: ${EVENT_META[event] ? EVENT_META[event].title : 'melding'}` : `MindGit: ${repoName}`,
        body: `${repoName} — ${details || ctx.details || status}`,
        status,
        repoName,
        url: '/repos',
        tag: `mindgit-${repoName}`,
      });
    } catch {
      // web push mag niet crashen
    }
  }
}

module.exports = {
  sendNotification,
  sendNodeStatusNotification,
  sendToMatchingWebhooks,
  deliverToWebhook,
  buildDiscordEmbed,
  resolveEvent,
  sendWebhook,
  EVENT_META,
};
