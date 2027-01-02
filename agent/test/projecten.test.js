'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { executeRegisterProject, sameUser, resolveCliInvocation } = require('../src/tasks/projecten');

test('agent registreert zonder shell en weigert een andere systeemgebruiker', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mindgit-projecten-agent-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const cli = path.join(dir, 'projecten');
  fs.writeFileSync(cli, '#!/usr/bin/env node\nconsole.log(JSON.stringify({status:"added"}));\n', { mode: 0o755 });
  const previous = process.env.PROJECTEN_CLI_PATH;
  t.after(() => { if (previous === undefined) delete process.env.PROJECTEN_CLI_PATH; else process.env.PROJECTEN_CLI_PATH = previous; });
  process.env.PROJECTEN_CLI_PATH = cli;
  const payload = { repoName: 'Naam met spaties', repoPath: '/tmp/map met spaties', category: 'Web', targetUser: os.userInfo().username };
  assert.deepEqual(await executeRegisterProject(payload), { success: true, registration: 'added' });
  const denied = await executeRegisterProject({ ...payload, targetUser: 'andere-gebruiker' });
  assert.equal(denied.success, false);
  assert.match(denied.error, /systeemgebruiker/);
  // De foutmelding toont de gedetecteerde gebruiker, zodat de admin ziet
  // wat de agent werkelijk detecteert (belangrijk op Windows/Microsoft-accounts).
  assert.match(denied.error, /gedetecteerd wordt/);
  assert.ok(denied.error.includes(os.userInfo().username));
});

test('sameUser: exact op Linux, case-insensitief op Windows', () => {
  assert.equal(sameUser('Daan', 'Daan'), true);
  assert.equal(sameUser('Daan', 'daan'), process.platform === 'win32');
  assert.equal(sameUser('', 'daan'), false);
  assert.equal(sameUser('daan', ''), false);
  assert.equal(sameUser('gebruiker@outlook.com', 'gebruiker@outlook.com'), true);
});

// --- Windows CLI-resolutie (voorkomt spawn EINVAL op .cmd-shims) -------------

test('resolveCliInvocation: Linux/macOS start de CLI direct', () => {
  assert.deepEqual(
    resolveCliInvocation('/usr/local/bin/projecten', 'linux', () => true, '/usr/bin/node'),
    { cmd: '/usr/local/bin/projecten', args: [] }
  );
});

test('resolveCliInvocation: Windows .js-bestand draait via de node-binary', () => {
  const js = 'C:\\npm\\node_modules\\projecten\\bin\\projecten.js';
  assert.deepEqual(
    resolveCliInvocation(js, 'win32', () => true, 'C:\\node\\node.exe'),
    { cmd: 'C:\\node\\node.exe', args: [js] }
  );
});

test('resolveCliInvocation: Windows .cmd-shim wordt opgelost naar het package-js', () => {
  const shim = 'C:\\npm\\projecten.cmd';
  const expectedJs = 'C:\\npm\\node_modules\\projecten\\bin\\projecten.js';
  const r = resolveCliInvocation(shim, 'win32', (p) => p === expectedJs, 'C:\\node\\node.exe');
  assert.equal(r.cmd, 'C:\\node\\node.exe');
  assert.equal(r.args[0], expectedJs);
});

test('resolveCliInvocation: .ps1-shim wordt ook opgelost', () => {
  const shim = 'C:\\npm\\projecten.ps1';
  const expectedJs = 'C:\\npm\\node_modules\\projecten\\bin\\projecten.js';
  const r = resolveCliInvocation(shim, 'win32', (p) => p === expectedJs, 'C:\\node\\node.exe');
  assert.equal(r.args[0], expectedJs);
});

test('resolveCliInvocation: onoplosbare Windows-shim valt terug op direct (duidelijke fout later)', () => {
  const shim = 'C:\\npm\\projecten.cmd';
  assert.deepEqual(
    resolveCliInvocation(shim, 'win32', () => false, 'C:\\node\\node.exe'),
    { cmd: shim, args: [] }
  );
});
