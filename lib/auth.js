const crypto = require('crypto');

// Chiave unica per cucina e app; senza ADMIN_KEY è tutto chiuso
function requireKey(expected) {
  const wanted = Buffer.from(`Bearer ${expected}`);
  return (req, res, next) => {
    const given = Buffer.from(req.get('authorization') || '');
    if (expected && given.length === wanted.length && crypto.timingSafeEqual(given, wanted)) return next();
    res.status(401).json({ error: 'Chiave non valida' });
  };
}

module.exports = { requireKey };
