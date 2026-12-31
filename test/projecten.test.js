'use strict';

const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { processNodeRegistrations, scheduleNodeRegistration, supportsRegistration } = require('../lib/projecten-registration');
after(() => require('../db').end());

test('agent capabilities herkennen de Projecten CLI-integratie', () => {
  assert.equal(supportsRegistration('{"features":["projecten_registration"]}'), true);
  assert.equal(supportsRegistration('{invalid'), false);
  assert.equal(supportsRegistration({ features: [] }), false);
});

test('registratie wordt alleen ingepland als de node-integratie aan staat', async () => {
  const queries = [];
  const pool = { query: async (sql, args) => {
    queries.push({ sql, args });
    if (sql.startsWith('SELECT projecten_enabled')) return [{ projecten_enabled: 1 }];
    return { affectedRows: 1 };
  } };
  assert.equal(await scheduleNodeRegistration(pool, 2, 3, 42), true);
  assert.deepEqual(queries[1].args, [2, 3, 42]);
  assert.equal(await scheduleNodeRegistration({ query: async () => [{ projecten_enabled: 0 }] }, 2, 3), false);
});

test('node-registratie wacht op Git-taak en voert daarna alleen registratie uit', async () => {
  const item = { node_id: 1, repo_id: 2, depends_on_task_id: 3, dependency_status: 'running', node_status: 'online', projecten_enabled: 1, projecten_user: 'dev', capabilities: { features: ['projecten_registration'] }, name: 'Naam', path: '/repo', node_path: '/node/repo', group_name: 'Web' };
  const updates = [];
  const pool = { query: async (sql, args) => {
    if (sql.startsWith('SELECT pr.')) return [item];
    updates.push({ sql, args });
    return { affectedRows: 1 };
  } };
  let calls = 0;
  const dispatch = async (_id, type, payload) => {
    calls++;
    assert.equal(type, 'register_project');
    assert.deepEqual(payload, { repoId: 2, repoName: 'Naam', repoPath: '/node/repo', category: 'Web', targetUser: 'dev' });
    return { success: true };
  };
  const logs = [];
  await processNodeRegistrations(pool, { dispatch, log: async (...args) => logs.push(args) });
  assert.equal(calls, 0);
  item.dependency_status = 'done';
  await processNodeRegistrations(pool, { dispatch, log: async (...args) => logs.push(args) });
  assert.equal(calls, 1);
  assert.equal(updates.at(-1).args[0], 'success');
  assert.match(logs[0][2], /success/);
});

test('oude agents en mislukte Git-taken leveren aparte registratiefouten op', async () => {
  const item = { node_id: 1, repo_id: 2, depends_on_task_id: 3, dependency_status: 'failed', node_status: 'online', projecten_enabled: 1, projecten_user: 'dev', capabilities: { features: [] } };
  const updates = [];
  const pool = { query: async (sql, args) => {
    if (sql.startsWith('SELECT pr.')) return [item];
    updates.push(args);
    return { affectedRows: 1 };
  } };
  await processNodeRegistrations(pool, { dispatch: async () => assert.fail('mag niet dispatchen'), log: async () => {} });
  assert.equal(updates.at(-1)[0], 'failed');
  assert.match(updates.at(-1)[1], /Repositorytaak/);
  item.dependency_status = 'done';
  await processNodeRegistrations(pool, { dispatch: async () => assert.fail('mag niet dispatchen'), log: async () => {} });
  assert.match(updates.at(-1)[1], /ondersteunt/);
});
