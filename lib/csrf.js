'use strict';

const csrf = require('csrf');
const tokens = new csrf();

/**
 * Middleware: maak een CSRF-token aan in de sessie en exponseer het via res.locals.
 * Moet NA express-session worden gemonteerd.
 */
function csrfMiddleware() {
  return (req, res, next) => {
    if (!req.session) return next();

    if (!req.session.csrfSecret) {
      req.session.csrfSecret = tokens.secretSync();
    }
    res.locals.csrfToken = tokens.create(req.session.csrfSecret);
    res.locals.csrfInput = `<input type="hidden" name="_csrf" value="${res.locals.csrfToken}">`;
    next();
  };
}

/**
 * Verify een CSRF-token voor POST/PUT/DELETE requests.
 */
function verifyCsrf(req) {
  if (!req.session || !req.session.csrfSecret) return false;
  const token = (req.body && req.body._csrf)
    || (req.headers && (req.headers['x-csrf-token'] || req.headers['x-xsrf-token']));
  if (!token) return false;
  try {
    return tokens.verify(req.session.csrfSecret, token);
  } catch {
    return false;
  }
}

/**
 * Express middleware die CSRF afdwingt voor alle niet-GET requests
 * (behalve de door `skipPaths` genoemde uitzonderingen).
 */
function enforceCsrf(skipPaths) {
  const skip = new Set((skipPaths || []).map((p) => p.toLowerCase()));
  return (req, res, next) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
    if (skip.has(req.path.toLowerCase())) return next();
    if (!verifyCsrf(req)) {
      req.flash && req.flash('error', 'CSRF-token ongeldig of verlopen. Probeer opnieuw.');
      return res.status(403).redirect('back');
    }
    next();
  };
}

module.exports = { csrfMiddleware, verifyCsrf, enforceCsrf };