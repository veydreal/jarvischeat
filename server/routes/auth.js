const router = require('express').Router();
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { v4: uuidv4 } = require('uuid');
const db = require('../db');

const JWT_SECRET = process.env.JWT_SECRET || 'sohbet_secret_2024';
const COLORS = ['#1DB954','#e67e22','#9b59b6','#2980b9','#e74c3c','#16a085','#d35400','#e91e63','#00897b','#f57c00'];

// Kayıt
router.post('/register', async (req, res) => {
  const { username, displayName, password } = req.body;
  if (!username || !displayName || !password)
    return res.status(400).json({ error: 'Tüm alanları doldurun' });
  if (username.length < 3)
    return res.status(400).json({ error: 'Kullanıcı adı en az 3 karakter olmalı' });
  if (password.length < 6)
    return res.status(400).json({ error: 'Şifre en az 6 karakter olmalı' });

  const exists = db.prepare('SELECT id FROM users WHERE username = ?').get(username.toLowerCase());
  if (exists) return res.status(409).json({ error: 'Bu kullanıcı adı alınmış' });

  const hash = await bcrypt.hash(password, 10);
  const id = uuidv4();
  const color = COLORS[Math.floor(Math.random() * COLORS.length)];
  const now = Date.now();

  db.prepare(`
    INSERT INTO users (id, username, display_name, password_hash, avatar_color, created_at, last_seen)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(id, username.toLowerCase(), displayName, hash, color, now, now);

  const token = jwt.sign({ userId: id, username: username.toLowerCase() }, JWT_SECRET, { expiresIn: '30d' });
  res.json({ token, user: { id, username: username.toLowerCase(), displayName, avatarColor: color } });
});

// Giriş
router.post('/login', async (req, res) => {
  const { username, password } = req.body;
  if (!username || !password)
    return res.status(400).json({ error: 'Kullanıcı adı ve şifre gerekli' });

  const user = db.prepare('SELECT * FROM users WHERE username = ?').get(username.toLowerCase());
  if (!user) return res.status(401).json({ error: 'Kullanıcı bulunamadı' });

  const ok = await bcrypt.compare(password, user.password_hash);
  if (!ok) return res.status(401).json({ error: 'Şifre hatalı' });

  const token = jwt.sign({ userId: user.id, username: user.username }, JWT_SECRET, { expiresIn: '30d' });
  res.json({
    token,
    user: { id: user.id, username: user.username, displayName: user.display_name, avatarColor: user.avatar_color, bio: user.bio }
  });
});

// Mevcut kullanıcı bilgisi
router.get('/me', require('../middleware/auth'), (req, res) => {
  const user = db.prepare('SELECT id, username, display_name, avatar_color, bio, is_online, last_seen FROM users WHERE id = ?').get(req.userId);
  if (!user) return res.status(404).json({ error: 'Kullanıcı bulunamadı' });
  res.json(user);
});

// Kullanıcı arama
router.get('/search', require('../middleware/auth'), (req, res) => {
  const q = req.query.q?.toLowerCase() || '';
  if (q.length < 2) return res.json([]);
  const users = db.prepare(`
    SELECT id, username, display_name, avatar_color, is_online, last_seen
    FROM users WHERE (username LIKE ? OR display_name LIKE ?) AND id != ?
    LIMIT 20
  `).all(`%${q}%`, `%${q}%`, req.userId);
  res.json(users);
});

// Profil güncelle
router.put('/profile', require('../middleware/auth'), (req, res) => {
  const { displayName, bio } = req.body;
  db.prepare('UPDATE users SET display_name = ?, bio = ? WHERE id = ?').run(displayName, bio, req.userId);
  res.json({ ok: true });
});

module.exports = router;
