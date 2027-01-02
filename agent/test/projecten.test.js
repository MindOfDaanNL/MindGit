'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { executeRegisterProject, sameUser } = require('../src/tasks/projecten');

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
