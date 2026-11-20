'use strict';

// Kopieert de gedeelde git-helpers naar de agent, zodat de agent als
// zelfstandig npm-pakket kan blijven werken zonder buiten zijn map te requiren.
// Bron blijft shared/git-common.js; de kopie is byte-identiek.

const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const source = path.join(root, 'shared', 'git-common.js');
const target = path.join(root, 'agent', 'src', 'git', 'common.js');

const contents = fs.readFileSync(source, 'utf8');
fs.mkdirSync(path.dirname(target), { recursive: true });

let current = null;
try {
  current = fs.readFileSync(target, 'utf8');
} catch {
  // Nog niet aanwezig; gewoon schrijven.
}

if (current === contents) {
  console.log('shared/git-common.js -> agent/src/git/common.js is al up-to-date');
} else {
  fs.writeFileSync(target, contents);
  console.log('shared/git-common.js -> agent/src/git/common.js bijgewerkt');
}
