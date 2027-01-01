'use strict';

const js = require('@eslint/js');

module.exports = [
  {
    ignores: ['backups/**', 'public/vendor/**'],
  },
  js.configs.recommended,
  {
    files: ['**/*.js'],
    languageOptions: {
      ecmaVersion: 2021,
      sourceType: 'commonjs',
      globals: {
        I18N: 'readonly', io: 'readonly', window: 'readonly', document: 'readonly',
        navigator: 'readonly', Headers: 'readonly', caches: 'readonly', self: 'readonly',
        process: 'readonly', Buffer: 'readonly', __dirname: 'readonly', __filename: 'readonly',
        module: 'readonly', require: 'readonly', exports: 'writable', console: 'readonly',
        setInterval: 'readonly', clearInterval: 'readonly', setTimeout: 'readonly', clearTimeout: 'readonly',
        setImmediate: 'readonly', clearImmediate: 'readonly', queueMicrotask: 'readonly',
        URL: 'readonly', fetch: 'readonly', AbortController: 'readonly',
      },
    },
    rules: {
      'no-console': 'warn',
      'no-unused-vars': ['warn', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      'no-constant-condition': ['error', { checkLoops: false }],
      'require-atomic-updates': 'off',
    },
  },
];
