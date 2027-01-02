'use strict';

const os = require('os');
const path = require('path');
const fs = require('fs');
const { execFile } = require('child_process');
const { promisify } = require('util');
const execFileAsync = promisify(execFile);

// Windows-gebruikersnamen zijn case-insensitive ("Daan" === "daan"); op
// Windows vergelijken we daarom case-insensitief. Ook Microsoft-accounts
// kunnen een e-mailgebaseerde lokale naam hebben — die tonen we expliciet
// in de foutmelding zodat de admin precies ziet wat de agent detecteert.
function sameUser(a, b) {
  if (!a || !b) return false;
  if (a === b) return true;
  return process.platform === 'win32' && a.toLowerCase() === b.toLowerCase();
}

/**
 * Bepaal hoe de Projecten CLI gestart moet worden: { cmd, args }.
 *
 * Op Windows maakt npm een .cmd/.ps1-shim. Die kan Node NIET zomaar met
 * execFile starten (de security-fix gooit er EINVAL op, tenzij shell:true —
 * en dat is onveilig met een door de gebruiker gekozen repo-naam). We starten
 * daarom op Windows het Node-script van de CLI rechtstreeks via de huidige
 * node-binary: shell-vrij (injectie-veilig) en werkt op elke Node-versie.
 *
 * `fileExists` en `execPath` zijn injecteerbaar voor tests.
 */
function resolveCliInvocation(cliPath, platform, fileExists, execPath) {
  execPath = execPath || process.execPath;
  fileExists = fileExists || fs.existsSync;
  if (platform !== 'win32') return { cmd: cliPath, args: [] };
  // Al een .js-bestand: draai het met de node-binary.
  if (/\.js$/i.test(cliPath)) return { cmd: execPath, args: [cliPath] };
  // npm-shim (.cmd/.ps1/.bat/zonder extensie): het package-js ligt voorspelbaar
  // op <shim-map>\node_modules\<naam>\bin\<naam>.js. We gebruiken path.win32
  // zodat dit ook correct werkt/testbaar is terwijl de agent op een ander
  // besturingssysteem draait.
  const wp = path.win32;
  const dir = wp.dirname(cliPath);
  const base = wp.basename(cliPath).replace(/\.(cmd|ps1|bat)$/i, '');
  const candidate = wp.join(dir, 'node_modules', base, 'bin', base + '.js');
  if (fileExists(candidate)) return { cmd: execPath, args: [candidate] };
  // Niet oplosbaar: direct starten (geldt een duidelijke fout downstream).
  return { cmd: cliPath, args: [] };
}

async function executeRegisterProject(payload) {
  const { repoName, repoPath, category, targetUser } = payload;
  if (!repoName || !repoPath || !targetUser) return { success: false, error: 'Projectnaam, pad en systeemgebruiker zijn verplicht.' };
  const identity = os.userInfo();
  if (!sameUser(identity.username, targetUser)) {
    return {
      success: false,
      error: `Agent moet als systeemgebruiker "${targetUser}" draaien; gedetecteerd wordt "${identity.username}" (home: ${identity.homedir}). Pas de node-instelling "Systeemgebruiker" aan naar de gedetecteerde naam, of draai de agent als "${targetUser}".`,
    };
  }
  const cliPath = process.env.PROJECTEN_CLI_PATH || 'projecten';
  const invocation = resolveCliInvocation(cliPath, process.platform);
  try {
    const { stdout } = await execFileAsync(invocation.cmd, [
      ...invocation.args,
      'register', '--name', repoName, '--path', repoPath, '--category', category || '',
    ], { timeout: 15000, maxBuffer: 64 * 1024, windowsHide: true, env: { ...process.env, HOME: identity.homedir } });
    const result = JSON.parse(stdout);
    if (!['added', 'already_registered'].includes(result.status)) throw new Error('Onbekend resultaat van Projecten CLI.');
    return { success: true, registration: result.status };
  } catch (error) {
    if (error.code === 'ENOENT') return { success: false, error: 'Projecten CLI niet gevonden; controleer PROJECTEN_CLI_PATH.' };
    if (error.code === 'EINVAL' && process.platform === 'win32') {
      return {
        success: false,
        error: 'Kan de Projecten CLI op Windows niet uitvoeren (spawn EINVAL). Stel PROJECTEN_CLI_PATH in op het .js-bestand van de CLI, bijv. C:\\Users\\<naam>\\AppData\\Roaming\\npm\\node_modules\\projecten\\bin\\projecten.js',
      };
    }
    let message = String(error.stderr || error.message).trim();
    try { message = JSON.parse(message).error || message; } catch { /* Niet-JSON fouten blijven leesbaar. */ }
    return { success: false, error: String(message).slice(0, 500) };
  }
}

module.exports = { executeRegisterProject, sameUser, resolveCliInvocation };
