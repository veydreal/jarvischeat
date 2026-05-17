const router = require('express').Router();
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { v4: uuidv4 } = require('uuid');
const db = require('../db');

const JWT_SECRET = process.env.JWT_SECRET || 'sohbet_secret_2024';
const COLORS = ['#6D5DF6','#FF6B6B','#1B9AAA','#F7B801','#A855F7','#0EA5E9','#F97316','#EC4899','#14B8A6','#334155'];

function publicUser(user) {
  return {
    id: user.id,
    username: user.username,
    displayName: user.display_name,
    avatarColor: user.avatar_color,
    avatarUrl: user.avatar_url || '',
    bio: user.bio || '',
    role: user.role || 'user'
  };
}

function joinAnnouncementChannels(userId) {
  const now = Date.now();
  const channels = db.prepare("SELECT id FROM chats WHERE type = 'announcement'").all();
  const insert = db.prepare(`
    INSERT OR IGNORE INTO chat_members (chat_id, user_id, role, joined_at)
    VALUES (?, ?, 'member', ?)
  `);
  channels.forEach(ch => insert.run(ch.id, userId, now));
}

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
  joinAnnouncementChannels(id);

  const token = jwt.sign({ userId: id, username: username.toLowerCase() }, JWT_SECRET, { expiresIn: '30d' });
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  res.json({ token, user: publicUser(user) });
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
  joinAnnouncementChannels(user.id);

  const token = jwt.sign({ userId: user.id, username: user.username }, JWT_SECRET, { expiresIn: '30d' });
  res.json({ token, user: publicUser(user) });
});

// Mevcut kullanıcı bilgisi
router.get('/me', require('../middleware/auth'), (req, res) => {
  const user = db.prepare('SELECT id, username, display_name, avatar_color, avatar_url, bio, role, is_online, last_seen FROM users WHERE id = ?').get(req.userId);
  if (!user) return res.status(404).json({ error: 'Kullanıcı bulunamadı' });
  res.json(user);
});

// Kullanıcı arama
router.get('/search', require('../middleware/auth'), (req, res) => {
  const q = req.query.q?.toLowerCase() || '';
  if (q.length < 2) return res.json([]);
  const users = db.prepare(`
    SELECT id, username, display_name, avatar_color, avatar_url, is_online, last_seen
    FROM users
    WHERE (username LIKE ? OR display_name LIKE ?)
      AND id != ?
      AND id NOT IN (SELECT blocked_id FROM blocks WHERE blocker_id = ?)
      AND id NOT IN (SELECT blocker_id FROM blocks WHERE blocked_id = ?)
    LIMIT 20
  `).all(`%${q}%`, `%${q}%`, req.userId, req.userId, req.userId);
  res.json(users);
});

// Profil güncelle
router.put('/profile', require('../middleware/auth'), (req, res) => {
  const { displayName, bio, avatarUrl, avatarColor } = req.body;
  const cleanName = String(displayName || '').trim();
  if (!cleanName) return res.status(400).json({ error: 'Görünen ad boş olamaz' });
  db.prepare(`
    UPDATE users SET display_name = ?, bio = ?, avatar_url = ?, avatar_color = ?
    WHERE id = ?
  `).run(
    cleanName,
    String(bio || '').trim().slice(0, 220),
    String(avatarUrl || '').trim(),
    String(avatarColor || '#6D5DF6').trim(),
    req.userId
  );
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.userId);
  res.json({ ok: true, user: publicUser(user) });
});

router.post('/block/:userId', require('../middleware/auth'), (req, res) => {
  if (req.params.userId === req.userId) return res.status(400).json({ error: 'Kendini engelleyemezsin' });
  const target = db.prepare('SELECT id FROM users WHERE id = ?').get(req.params.userId);
  if (!target) return res.status(404).json({ error: 'Kullanıcı bulunamadı' });
  db.prepare('INSERT OR IGNORE INTO blocks (blocker_id, blocked_id, created_at) VALUES (?, ?, ?)')
    .run(req.userId, req.params.userId, Date.now());
  res.json({ ok: true });
});

router.delete('/block/:userId', require('../middleware/auth'), (req, res) => {
  db.prepare('DELETE FROM blocks WHERE blocker_id = ? AND blocked_id = ?').run(req.userId, req.params.userId);
  res.json({ ok: true });
});

router.get('/blocked', require('../middleware/auth'), (req, res) => {
  const users = db.prepare(`
    SELECT u.id, u.username, u.display_name, u.avatar_color, u.avatar_url
    FROM blocks b JOIN users u ON u.id = b.blocked_id
    WHERE b.blocker_id = ?
    ORDER BY b.created_at DESC
  `).all(req.userId);
  res.json(users);
});

module.exports = router;
