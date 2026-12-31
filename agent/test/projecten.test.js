'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const { executeRegisterProject } = require('../src/tasks/projecten');

test('agent weigert registratie voor een andere systeemgebruiker', async () => {
  const result = await executeRegisterProject({ repoName: 'test', repoPath: '/tmp/test', targetUser: os.userInfo().username + '-other' });
  assert.equal(result.success, false);
  assert.match(result.error, /systeemgebruiker/);
});
