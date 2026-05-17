const jwt = require('jsonwebtoken');
const JWT_SECRET = process.env.JWT_SECRET || 'sohbet_secret_2024';

module.exports = (req, res, next) => {
  const auth = req.headers.authorization;
  if (!auth?.startsWith('Bearer ')) return res.status(401).json({ error: 'Token gerekli' });
  try {
    const payload = jwt.verify(auth.slice(7), JWT_SECRET);
    req.userId = payload.userId;
    req.username = payload.username;
    next();
  } catch {
    res.status(401).json({ error: 'Geçersiz token' });
  }
};
