const router = require('express').Router();
const { v4: uuidv4 } = require('uuid');
const auth = require('../middleware/auth');
const db = require('../db');

function requireAdmin(req, res, next) {
  const user = db.prepare('SELECT id, role FROM users WHERE id = ?').get(req.userId);
  if (!user || user.role !== 'admin') return res.status(403).json({ error: 'Admin yetkisi gerekli' });
  next();
}

router.use(auth, requireAdmin);

router.get('/dashboard', (req, res) => {
  const stats = {
    users: db.prepare('SELECT COUNT(*) AS c FROM users').get().c,
    chats: db.prepare('SELECT COUNT(*) AS c FROM chats').get().c,
    messages: db.prepare('SELECT COUNT(*) AS c FROM messages WHERE is_deleted = 0').get().c,
    statuses: db.prepare('SELECT COUNT(*) AS c FROM statuses WHERE expires_at > ?').get(Date.now()).c,
    online: db.prepare('SELECT COUNT(*) AS c FROM users WHERE is_online = 1').get().c,
  };
  const users = db.prepare(`
    SELECT id, username, display_name, avatar_color, avatar_url, role, is_online, last_seen, created_at
    FROM users
    ORDER BY created_at DESC
    LIMIT 200
  `).all();
  const announcement = db.prepare("SELECT id, name, last_message, last_message_at FROM chats WHERE type = 'announcement' AND name = 'JARVIS'").get();
  res.json({ stats, users, announcement });
});

router.post('/announcement', (req, res) => {
  const text = String(req.body.text || '').trim();
  if (!text) return res.status(400).json({ error: 'Duyuru metni boş olamaz' });

  const channel = db.prepare("SELECT id FROM chats WHERE type = 'announcement' AND name = 'JARVIS'").get();
  if (!channel) return res.status(404).json({ error: 'JARVIS kanalı bulunamadı' });

  const now = Date.now();
  const users = db.prepare('SELECT id, role FROM users').all();
  const insertMember = db.prepare(`
    INSERT OR IGNORE INTO chat_members (chat_id, user_id, role, joined_at)
    VALUES (?, ?, ?, ?)
  `);
  users.forEach(user => insertMember.run(channel.id, user.id, user.role === 'admin' ? 'admin' : 'member', now));

  const id = uuidv4();
  db.prepare(`
    INSERT INTO messages (id, chat_id, sender_id, text, created_at)
    VALUES (?, ?, ?, ?, ?)
  `).run(id, channel.id, req.userId, text, now);
  db.prepare('UPDATE chats SET last_message = ?, last_message_at = ? WHERE id = ?').run(text, now, channel.id);
  const sender = db.prepare('SELECT id, username, display_name, avatar_color, avatar_url, role FROM users WHERE id = ?').get(req.userId);
  const io = req.app.get('io');
  if (io) {
    io.to(`chat:${channel.id}`).emit('message:new', {
      id,
      chatId: channel.id,
      text,
      sender,
      createdAt: now,
    });
    io.to(`chat:${channel.id}`).emit('chat:update', { chatId: channel.id, lastMessage: text, lastMessageAt: now });
  }
  res.json({ ok: true, chatId: channel.id, messageId: id });
});

router.post('/users/:userId/role', (req, res) => {
  const role = req.body.role === 'admin' ? 'admin' : 'user';
  db.prepare('UPDATE users SET role = ? WHERE id = ?').run(role, req.params.userId);
  const channel = db.prepare("SELECT id FROM chats WHERE type = 'announcement' AND name = 'JARVIS'").get();
  if (channel) {
    db.prepare('UPDATE chat_members SET role = ? WHERE chat_id = ? AND user_id = ?')
      .run(role === 'admin' ? 'admin' : 'member', channel.id, req.params.userId);
  }
  res.json({ ok: true });
});

module.exports = router;
