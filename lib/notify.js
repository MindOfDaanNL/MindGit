'use strict';

const https = require('https');
const http = require('http');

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
        res.on('end', () => resolve(res.statusCode >= 200 && res.statusCode < 300));
      });
      req.on('error', () => resolve(false));
      req.setTimeout(10000, () => { req.destroy(); resolve(false); });
      req.write(data);
      req.end();
    } catch {
      resolve(false);
    }
  });
}

async function sendDiscord(webhookUrl, repoName, status, details) {
  if (!webhookUrl) return;
  const color = status === 'success' ? 0x00e676 : status === 'conflict' ? 0xff9100 : 0xff5252;
  await sendWebhook(webhookUrl, {
    embeds: [{
      title: `MindGit: ${repoName}`,
      description: details,
      color,
      fields: [
        { name: 'Status', value: status, inline: true },
        { name: 'Repository', value: repoName, inline: true },
      ],
      timestamp: new Date().toISOString(),
    }],
  });
}

async function sendNotification(pool, repoName, status, details) {
  try {
    const { getGlobalSetting } = require('./settings');
    const discordUrl = await getGlobalSetting(pool, 'NOTIFY_DISCORD_URL');
    if (discordUrl) {
      await sendDiscord(discordUrl, repoName, status, details);
    }
  } catch {
    // notificaties mogen niet crashen
  }
}

module.exports = { sendNotification };
