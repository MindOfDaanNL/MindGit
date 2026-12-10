'use strict';

function regenerateSession(req) {
  return new Promise((resolve, reject) => {
    if (!req.session || typeof req.session.regenerate !== 'function') {
      return reject(new Error('Sessie kan niet worden vernieuwd.'));
    }
    req.session.regenerate((err) => (err ? reject(err) : resolve()));
  });
}

module.exports = { regenerateSession };
