'use strict';

const os = require('os');
const { execFile } = require('child_process');
const { promisify } = require('util');
const execFileAsync = promisify(execFile);

async function executeRegisterProject(payload) {
  const { repoName, repoPath, category, targetUser } = payload;
  if (!repoName || !repoPath || !targetUser) return { success: false, error: 'Projectnaam, pad en systeemgebruiker zijn verplicht.' };
  const identity = os.userInfo();
  if (identity.username !== targetUser) {
    return { success: false, error: `Agent moet als systeemgebruiker ${targetUser} draaien; controleer de serviceconfiguratie.` };
  }
  try {
    const { stdout } = await execFileAsync(process.env.PROJECTEN_CLI_PATH || 'projecten', [
      'register', '--name', repoName, '--path', repoPath, '--category', category || '',
    ], { timeout: 15000, maxBuffer: 64 * 1024, windowsHide: true, env: { ...process.env, HOME: identity.homedir } });
    const result = JSON.parse(stdout);
    if (!['added', 'already_registered'].includes(result.status)) throw new Error('Onbekend resultaat van Projecten CLI.');
    return { success: true, registration: result.status };
  } catch (error) {
    if (error.code === 'ENOENT') return { success: false, error: 'Projecten CLI niet gevonden; controleer PROJECTEN_CLI_PATH.' };
    let message = String(error.stderr || error.message).trim();
    try { message = JSON.parse(message).error || message; } catch { /* Niet-JSON fouten blijven leesbaar. */ }
    return { success: false, error: String(message).slice(0, 500) };
  }
}

module.exports = { executeRegisterProject };
