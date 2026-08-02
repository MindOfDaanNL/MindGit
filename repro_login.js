const pool = require('./db');
const cookieSignature = require('cookie-signature');
const secret = process.env.SESSION_SECRET;
const sid = crypto_random();
function crypto_random(){return Array.from(crypto.getRandomValues(new Uint8Array(32))).map(b=>b.toString(16).padStart(2,'0')).join('');}
const sess = {
  cookie: { maxAge: null, expires: new Date(Date.now()+3600*1000).toISOString(), secure: false, httpOnly: true, path: '/', sameSite: 'lax' },
  user: { id: 1, username: 'Daan', language: 'nl' }
};
(async () => {
  const pool = require('./db');
  await pool.query('REPLACE INTO mindgit_sessions (session_id, expires, data) VALUES (?, ?, ?)', [sid, Date.now()+3600*1000, JSON.stringify(sess)]);
  const signed = 's:' + cookieSignature.sign(sid, secret);
  console.log(signed);
  if (pool.end) pool.end();
  process.exit(0);
})();
