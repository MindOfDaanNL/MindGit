'use strict';

require('dotenv').config();

const express = require('express');
const pool = require('../../db');
const {
  git,
  getContributors,
  getRepoSize,
  getCommitDates,
} = require('../../lib/git');
const {
  getUserGitHub,
  listAccountsMeta,
  getRepoToken,
} = require('../../lib/settings');
const { apiRequest } = require('../../lib/github-api');
const {
  isRepoLocal,
} = require('../../lib/node-repo');

const router = express.Router();

// --- Pull Requests ---------------------------------------------------------

const PR_CACHE_TTL = 5 * 60 * 1000; // 5 minuten cache
const prCache = new Map();
function setCachedApiRequest(key, data) {
  prCache.set(key, { data, time: Date.now() });
}

router.get('/prs', async (req, res) => {
  try {
    const repos = await pool.query('SELECT * FROM repos WHERE user_id = ? ORDER BY group_name, name', [req.session.user.id]);
    if (repos.length === 0) {
      return res.render('prs', { pullRequests: [], repos: [], error: null });
    }

    const allPRs = [];
    for (const repo of repos) {
      if (!repo.remote) continue;
      const cacheKey = `prs_${repo.id}`;
      let cacheHit = false;

      // Check cache
      try {
        const cached = prCache.get(cacheKey);
        if (cached && Date.now() - cached.time < PR_CACHE_TTL) {
          for (const pr of cached.data) {
            allPRs.push({
              repoId: repo.id,
              repoName: repo.name,
              repoRemote: repo.remote,
              number: pr.number,
              title: pr.title,
              body: pr.body || '',
              state: pr.state,
              author: pr.user ? pr.user.login : 'unknown',
              headBranch: pr.head ? pr.head.ref : '',
              baseBranch: pr.base ? pr.base.ref : '',
              htmlUrl: pr.html_url || '',
              createdAt: pr.created_at,
              labels: (pr.labels || []).map((l) => l.name),
              mergeable: pr.mergeable,
              draft: pr.draft || false,
            });
          }
          cacheHit = true;
        }
      } catch (cacheErr) {
        // Cache error, continue without cache
      }

      // These PRs are already in the cache; skip the API call for this repo.
      if (cacheHit) continue;

      const { token } = await getRepoToken(pool, repo);
      if (!token) continue;

      try {
        const prs = await apiRequest('GET', `/repos/${repo.remote}/pulls?state=open&per_page=10`, token);
        const repoPRs = [];
        for (const pr of prs) {
          allPRs.push({
            repoId: repo.id,
            repoName: repo.name,
            repoRemote: repo.remote,
            number: pr.number,
            title: pr.title,
            body: pr.body || '',
            state: pr.state,
            author: pr.user ? pr.user.login : 'unknown',
            headBranch: pr.head ? pr.head.ref : '',
            baseBranch: pr.base ? pr.base.ref : '',
            htmlUrl: pr.html_url || '',
            createdAt: pr.created_at,
            labels: (pr.labels || []).map((l) => l.name),
            mergeable: pr.mergeable,
            draft: pr.draft || false,
          });
          repoPRs.push(pr);
        }
        setCachedApiRequest(cacheKey, repoPRs);
      } catch (apiErr) {
        // repo overslaan als API call faalt
      }
    }

    allPRs.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    res.render('prs', { pullRequests: allPRs, repos, error: null });
  } catch (err) {
    console.error('PRs error:', err);
    res.render('prs', { pullRequests: [], repos: [], error: 'Kon pull requests niet ophalen.' });
  }
});

router.post('/prs/:repoId/merge/:number', async (req, res) => {
  try {
    const [repo] = await pool.query('SELECT * FROM repos WHERE id = ? AND user_id = ?', [req.params.repoId, req.session.user.id]);
    if (!repo || !repo.remote) return res.status(404).json({ error: 'Repo niet gevonden' });

    const { token } = await getRepoToken(pool, repo);
    if (!token) return res.status(400).json({ error: 'Geen token beschikbaar' });

    const result = await apiRequest('PUT', `/repos/${repo.remote}/pulls/${req.params.number}/merge`, token, {});
    res.json({ ok: true, message: result.message, sha: result.sha });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Merge mislukt' });
  }
});

// --- Activity / Timeline ---------------------------------------------------

router.get('/activity', async (req, res) => {
  try {
    const repos = await pool.query('SELECT * FROM repos WHERE user_id = ? ORDER BY group_name, name', [req.session.user.id]);
    const activities = [];
    const { token: globalToken } = await getUserGitHub(pool, req.session.user.id);

    for (const repo of repos) {
      if (!repo.path) continue;

      const logOutput = git('log --oneline --format="%H|%an|%ae|%aI|%s" -30', repo.path);
      if (logOutput) {
        logOutput.split('\n').filter(Boolean).forEach((line) => {
          const parts = line.split('|');
          if (parts.length >= 5) {
            activities.push({
              repoId: repo.id,
              repoName: repo.name,
              type: 'commit',
              hash: parts[0].substring(0, 7),
              author: parts[1],
              email: parts[2],
              date: parts[3],
              message: parts[4],
              detail: '',
            });
          }
        });
      }

      const logs = await pool.query(
        'SELECT action, message, created_at FROM sync_logs WHERE repo_id = ? ORDER BY created_at DESC LIMIT 20',
        [repo.id]
      );
      for (const log of logs) {
        activities.push({
          repoId: repo.id,
          repoName: repo.name,
          type: log.action === 'push' ? 'push' : log.action === 'pull' ? 'pull' : log.action === 'commit' ? 'commit' : 'sync',
          hash: '',
          author: '',
          email: '',
          date: log.created_at,
          message: log.message || '',
          detail: log.action,
        });
      }
    }

    activities.sort((a, b) => new Date(b.date) - new Date(a.date));
    const limited = activities.slice(0, 100);

    res.render('activity', { activities: limited, repos });
  } catch (err) {
    console.error('Activity error:', err);
    res.render('activity', { activities: [], repos: [] });
  }
});

// --- Statistieken ----------------------------------------------------------

router.get('/stats', async (req, res) => {
  try {
    const repos = await pool.query('SELECT * FROM repos WHERE user_id = ? ORDER BY group_name, name', [req.session.user.id]);
    const accounts = await listAccountsMeta(pool, req.session.user.id);

    const commitData = [];
    const repoCommitCounts = [];

    for (const repo of repos) {
      if (!repo.path) continue;
      const logOutput = git('log --oneline --format="%H|%an|%ae|%aI|%s" -1000', repo.path);
      let count = 0;
      if (logOutput) {
        const lines = logOutput.split('\n').filter(Boolean);
        count = lines.length;
        for (const line of lines) {
          const parts = line.split('|');
          if (parts.length >= 5) {
            commitData.push({
              repoName: repo.name,
              author: parts[1],
              email: parts[2],
              date: parts[3],
              message: parts[4],
            });
          }
        }
      }
      repoCommitCounts.push({ name: repo.name, count });
    }

    const syncCounts = {};
    for (const repo of repos) {
      const [row] = await pool.query('SELECT COUNT(*) AS c FROM sync_logs WHERE repo_id = ?', [repo.id]);
      syncCounts[repo.name] = row ? Number(row.c) : 0;
    }

    const weeks = {};
    for (const c of commitData) {
      const d = new Date(c.date);
      const weekStart = new Date(d);
      weekStart.setDate(d.getDate() - d.getDay());
      const key = weekStart.toISOString().substring(0, 10);
      if (!weeks[key]) weeks[key] = 0;
      weeks[key]++;
    }
    const weekLabels = Object.keys(weeks).sort().slice(-12);
    const weekValues = weekLabels.map((w) => weeks[w] || 0);

    const accountCommits = {};
    for (const c of commitData) {
      const email = c.email || 'unknown';
      if (!accountCommits[email]) accountCommits[email] = 0;
      accountCommits[email]++;
    }
    const accountLabels = Object.keys(accountCommits);
    const accountValues = accountLabels.map((a) => accountCommits[a]);

    // Contributors, repo-grootte en commit-heatmap (laatste 12 maanden).
    const contributorMap = new Map();
    const repoStats = [];
    const heatmap = {};
    const heatmapStart = new Date();
    heatmapStart.setUTCHours(0, 0, 0, 0);
    heatmapStart.setUTCDate(heatmapStart.getUTCDate() - 364);
    const startKey = heatmapStart.toISOString().slice(0, 10);

    for (const repo of repos) {
      if (!repo.path || !isRepoLocal(repo)) continue;
      const [size, contributions, dates] = await Promise.all([
        getRepoSize(repo.path),
        getContributors(repo.path, 10),
        getCommitDates(repo.path, 2000),
      ]);
      repoStats.push({ name: repo.name, size, favorite: !!repo.favorite });
      for (const c of contributions) {
        const key = c.email || c.name;
        const existing = contributorMap.get(key) || { name: c.name, email: c.email, commits: 0 };
        existing.commits += c.commits;
        contributorMap.set(key, existing);
      }
      for (const iso of dates) {
        const key = String(iso).slice(0, 10);
        if (key >= startKey) heatmap[key] = (heatmap[key] || 0) + 1;
      }
    }

    const topContributors = Array.from(contributorMap.values())
      .sort((a, b) => b.commits - a.commits)
      .slice(0, 10);
    repoStats.sort((a, b) => b.size - a.size);
    const heatmapEndKey = new Date().toISOString().slice(0, 10);

    repoCommitCounts.sort((a, b) => b.count - a.count);
    const mostActiveRepo = repoCommitCounts.length > 0 ? repoCommitCounts[0].name : '-';

    const totalCommits = commitData.length;
    const totalSyncs = Object.values(syncCounts).reduce((a, b) => a + b, 0);

    const jsSafeJson = (value) => JSON.stringify(value).replace(/</g, '\\u003c');

    res.render('stats', {
      repos,
      accounts,
      weekLabels: jsSafeJson(weekLabels),
      weekValues: jsSafeJson(weekValues),
      accountLabels: jsSafeJson(accountLabels),
      accountValues: jsSafeJson(accountValues),
      repoLabels: jsSafeJson(repoCommitCounts.map((r) => r.name)),
      repoValues: jsSafeJson(repoCommitCounts.map((r) => r.count)),
      accountLabelCount: accountLabels.length,
      totalCommits,
      totalSyncs,
      mostActiveRepo,
      topContributors,
      repoStats,
      heatmap,
      heatmapStart: startKey,
      heatmapEnd: heatmapEndKey,
    });
  } catch (err) {
    console.error('Stats error:', err);
    res.render('stats', {
      repos: [], accounts: [],
      weekLabels: '[]', weekValues: '[]',
      accountLabels: '[]', accountValues: '[]',
      repoLabels: '[]', repoValues: '[]',
      totalCommits: 0, totalSyncs: 0, mostActiveRepo: '-',
      topContributors: [], repoStats: [], heatmap: {},
      heatmapStart: new Date().toISOString().slice(0, 10),
      heatmapEnd: new Date().toISOString().slice(0, 10),
    });
  }
});

module.exports = router;
