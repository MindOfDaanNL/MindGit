'use strict';

const os = require('os');
const { execFile } = require('child_process');
const { promisify } = require('util');
const execFileAsync = promisify(execFile);

// Windows-gebruikersnamen zijn case-insensitive ("Daan" === "daan"); op
// Windows vergelijken we daarom case-insensitief. Ook Microsoft-accounts
// kunnen een e-mail-gebaseerde lokale naam hebben — die tonen we expliciet
// in de foutmelding zodat de admin precies ziet wat de agent detecteert.
function sameUser(a, b) {
  if (!a || !b) return false;
  if (a === b) return true;
  return process.platform === 'win32' && a.toLowerCase() === b.toLowerCase();
}

async function executeRegisterProject(payload) {
  const { repoName, repoPath, category, targetUser } = payload;
  if (!repoName || !repoPath || !targetUser) return { success: false, error: 'Projectnaam, pad en systeemgebruiker zijn verplicht.' };
  const identity = os.userInfo();
  if (!sameUser(identity.username, targetUser)) {
    return {
      success: false,
      error: `Agent moet als systeemgebruiker "${targetUser}" draaien; gedetecteerd wordt "${identity.username}" (home: ${identity.homedir}). Pas de node-instelling "Systeemgebruiker" aan naar de gedetecteerde naam, of draai de agent als "${targetUser}".` ,
    };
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

module.exports = { executeRegisterProject, sameUser };
