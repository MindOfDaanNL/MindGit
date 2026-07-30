'use strict';

const path = require('path');

const BROWSE_ROOTS = (process.env.BROWSE_ROOTS || process.cwd())
  .split(',')
  .map((s) => path.resolve(s.trim()))
  .filter(Boolean);

function isWithinRoots(target, roots) {
  const resolved = path.resolve(target);
  if (resolved === '/') return true;
  return roots.some((root) => {
    if (resolved === root) return true;
    if (root === '/') return true;
    return resolved.startsWith(path.join(root, path.sep)) || resolved === root;
  });
}

module.exports = { BROWSE_ROOTS, isWithinRoots };
