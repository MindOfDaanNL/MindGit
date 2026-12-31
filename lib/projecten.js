'use strict';

const os = require('os');
const { execFile } = require('child_process');
const { promisify } = require('util');

const execFileAsync = promisify(execFile);

async function registerProject({ name, path, category, user = 'root' }) {
  if (!name || !path || !user) throw new Error('Projectnaam, pad en systeemgebruiker zijn verplicht.');
  const identity = os.userInfo();
  if (identity.username !== user) {
    throw new Error(`Projecten CLI moet als systeemgebruiker ${user} draaien; controleer de serviceconfiguratie.`);
  }
  const command = process.env.PROJECTEN_CLI_PATH || 'projecten';
  try {
    const { stdout } = await execFileAsync(command, ['register', '--name', name, '--path', path, '--category', category || ''], {
      timeout: 15000, maxBuffer: 64 * 1024, windowsHide: true,
      env: { ...process.env, HOME: identity.homedir },
    });
    const result = JSON.parse(stdout);
    if (!['added', 'already_registered'].includes(result.status)) throw new Error('Onbekend resultaat van Projecten CLI.');
    return result;
  } catch (error) {
    if (error.code === 'ENOENT') throw new Error('Projecten CLI niet gevonden; controleer PROJECTEN_CLI_PATH en de installatie.');
    let message = String(error.stderr || error.message || 'Registratie mislukt.').trim();
    try { message = JSON.parse(message).error || message; } catch { /* Niet-JSON fouten blijven leesbaar. */ }
    throw new Error(String(message).slice(0, 500));
  }
}

module.exports = { registerProject };
