'use strict';

const path = require('path');
const fs = require('fs');

// Resolve een pad EN volg symlinks (fs.realpathSync) indien het bestaat.
// Bestaande paden met een symlink worden zo naar hun echte locatie getransformeer,
// zodat een symlink binnen BROWSE_ROOTS niet kan ontsnappen uit de whitelist.
function safeResolve(p) {
  return resolveExistingAncestors(path.resolve(p), new Set());
}

function resolveExistingAncestors(candidate, seen) {
  const resolved = path.resolve(candidate);
  if (seen.has(resolved)) throw new Error('Symlink-cyclus in pad.');
  seen.add(resolved);

  try {
    return fs.realpathSync(resolved);
  } catch (err) {
    if (!['ENOENT', 'ENOTDIR'].includes(err.code)) throw err;

    const parent = path.dirname(resolved);
    if (parent === resolved) return resolved;

    const parentResolved = resolveExistingAncestors(parent, seen);
    try {
      const stat = fs.lstatSync(resolved);
      if (stat.isSymbolicLink()) {
        const linkTarget = fs.readlinkSync(resolved);
        return resolveExistingAncestors(path.resolve(parent, linkTarget), seen);
      }
    } catch (statError) {
      if (!['ENOENT', 'ENOTDIR'].includes(statError.code)) throw statError;
    }

    return path.join(parentResolved, path.basename(resolved));
  }
}

const BROWSE_ROOTS = (process.env.BROWSE_ROOTS || process.cwd())
  .split(',')
  .map((s) => safeResolve(s.trim()))
  .filter(Boolean);

function isWithinRoots(target, roots) {
  const resolved = safeResolve(target);
  return roots.some((root) => {
    if (resolved === root) return true;
    if (root === '/') return true;
    return resolved.startsWith(path.join(root, path.sep)) || resolved === root;
  });
}

module.exports = { BROWSE_ROOTS, isWithinRoots, safeResolve };
