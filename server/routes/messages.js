const router = require('express').Router();
const auth = require('../middleware/auth');
const db = require('../db');

// Sohbetin mesajları (sayfalı)
router.get('/:chatId', auth, (req, res) => {
  const member = db.prepare('SELECT 1 FROM chat_members WHERE chat_id = ? AND user_id = ?').get(req.params.chatId, req.userId);
  if (!member) return res.status(403).json({ error: 'Erişim yok' });

  const before = req.query.before ? parseInt(req.query.before) : Date.now() + 1;
  const limit = Math.min(parseInt(req.query.limit) || 50, 100);

  const messages = db.prepare(`
    SELECT
      m.id, m.chat_id, m.text, m.media_url, m.media_type, m.reply_to_id, m.is_deleted, m.created_at,
      u.id AS sender_id, u.username AS sender_username, u.display_name AS sender_name, u.avatar_color AS sender_color,
      rm.text AS reply_text, ru.display_name AS reply_sender_name
    FROM messages m
    JOIN users u ON u.id = m.sender_id
    LEFT JOIN messages rm ON rm.id = m.reply_to_id
    LEFT JOIN users ru ON ru.id = rm.sender_id
    WHERE m.chat_id = ? AND m.created_at < ?
    ORDER BY m.created_at DESC
    LIMIT ?
  `).all(req.params.chatId, before, limit);

  res.json(messages.reverse());
});

// Mesajı sil
router.delete('/:messageId', auth, (req, res) => {
  const msg = db.prepare('SELECT * FROM messages WHERE id = ?').get(req.params.messageId);
  if (!msg) return res.status(404).json({ error: 'Mesaj bulunamadı' });
  if (msg.sender_id !== req.userId) return res.status(403).json({ error: 'Sadece kendi mesajını silebilirsin' });

  db.prepare('UPDATE messages SET is_deleted = 1, text = NULL WHERE id = ?').run(req.params.messageId);
  res.json({ ok: true });
});

// Mesaj ara
router.get('/:chatId/search', auth, (req, res) => {
  const q = req.query.q || '';
  if (!q) return res.json([]);
  const member = db.prepare('SELECT 1 FROM chat_members WHERE chat_id = ? AND user_id = ?').get(req.params.chatId, req.userId);
  if (!member) return res.status(403).json({ error: 'Erişim yok' });

  const results = db.prepare(`
    SELECT m.id, m.text, m.created_at, u.display_name AS sender_name
    FROM messages m JOIN users u ON u.id = m.sender_id
    WHERE m.chat_id = ? AND m.text LIKE ? AND m.is_deleted = 0
    ORDER BY m.created_at DESC LIMIT 30
  `).all(req.params.chatId, `%${q}%`);

  res.json(results);
});

module.exports = router;
