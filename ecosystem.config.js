'use strict';

module.exports = {
  apps: [{
    name: 'MindGit',
    script: 'server.js',
    cwd: __dirname,
    instances: 1,
    exec_mode: 'fork',
    env: {
      NODE_ENV: 'development',
    },
    env_production: {
      NODE_ENV: 'production',
    },
    max_memory_restart: '512M',
    kill_timeout: 15000,
    listen_timeout: 15000,
    restart_delay: 3000,
    exp_backoff_restart_delay: 100,
  }],
};
