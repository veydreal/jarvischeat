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
      m.id, m.chat_id, m.text, m.media_url, m.media_type, m.reply_to_id, m.is_deleted, m.edited_at, m.created_at,
      u.id AS sender_id, u.username AS sender_username, u.display_name AS sender_name, u.avatar_color AS sender_color,
      rm.text AS reply_text, ru.display_name AS reply_sender_name,
      COALESCE((
        SELECT json_group_array(json_object('emoji', emoji, 'count', count, 'mine', mine))
        FROM (
          SELECT mr.emoji, COUNT(*) AS count,
            MAX(CASE WHEN mr.user_id = ? THEN 1 ELSE 0 END) AS mine
          FROM message_reactions mr
          WHERE mr.message_id = m.id
          GROUP BY mr.emoji
          ORDER BY MIN(mr.created_at)
        )
      ), '[]') AS reactions
    FROM messages m
    JOIN users u ON u.id = m.sender_id
    LEFT JOIN messages rm ON rm.id = m.reply_to_id
    LEFT JOIN users ru ON ru.id = rm.sender_id
    WHERE m.chat_id = ? AND m.created_at < ?
    ORDER BY m.created_at DESC
    LIMIT ?
  `).all(req.userId, req.params.chatId, before, limit);

  res.json(messages.reverse().map(msg => ({ ...msg, reactions: JSON.parse(msg.reactions || '[]') })));
});

// Sohbetteki medya galerisi
router.get('/:chatId/media', auth, (req, res) => {
  const member = db.prepare('SELECT 1 FROM chat_members WHERE chat_id = ? AND user_id = ?').get(req.params.chatId, req.userId);
  if (!member) return res.status(403).json({ error: 'Erişim yok' });

  const media = db.prepare(`
    SELECT m.id, m.text, m.media_url, m.media_type, m.created_at,
           u.display_name AS sender_name
    FROM messages m
    JOIN users u ON u.id = m.sender_id
    WHERE m.chat_id = ? AND m.media_url IS NOT NULL AND m.is_deleted = 0
    ORDER BY m.created_at DESC
    LIMIT 80
  `).all(req.params.chatId);
  res.json(media);
});

// Mesajı düzenle
router.put('/:messageId', auth, (req, res) => {
  const msg = db.prepare('SELECT * FROM messages WHERE id = ?').get(req.params.messageId);
  if (!msg) return res.status(404).json({ error: 'Mesaj bulunamadı' });
  if (msg.sender_id !== req.userId) return res.status(403).json({ error: 'Sadece kendi mesajını düzenleyebilirsin' });
  if (msg.is_deleted) return res.status(400).json({ error: 'Silinen mesaj düzenlenemez' });
  if (msg.media_url && !msg.text) return res.status(400).json({ error: 'Bu mesaj düzenlenemez' });

  const text = String(req.body.text || '').trim().slice(0, 4000);
  if (!text) return res.status(400).json({ error: 'Mesaj boş olamaz' });
  const editedAt = Date.now();
  db.prepare('UPDATE messages SET text = ?, edited_at = ? WHERE id = ?').run(text, editedAt, req.params.messageId);

  const io = req.app.get('io');
  io?.to(`chat:${msg.chat_id}`).emit('message:edited', { messageId: msg.id, chatId: msg.chat_id, text, editedAt });
  res.json({ ok: true, text, editedAt });
});

// Reaksiyon ekle/kaldır
router.post('/:messageId/reactions', auth, (req, res) => {
  const allowed = new Set(['❤️','😂','👍','🔥','👏','😮','😢']);
  const emoji = String(req.body.emoji || '').trim();
  if (!allowed.has(emoji)) return res.status(400).json({ error: 'Geçersiz reaksiyon' });

  const msg = db.prepare(`
    SELECT m.* FROM messages m
    JOIN chat_members cm ON cm.chat_id = m.chat_id AND cm.user_id = ?
    WHERE m.id = ?
  `).get(req.userId, req.params.messageId);
  if (!msg) return res.status(404).json({ error: 'Mesaj bulunamadı' });
  if (msg.is_deleted) return res.status(400).json({ error: 'Silinen mesaja tepki verilemez' });

  const existing = db.prepare('SELECT 1 FROM message_reactions WHERE message_id = ? AND user_id = ? AND emoji = ?')
    .get(req.params.messageId, req.userId, emoji);
  if (existing) {
    db.prepare('DELETE FROM message_reactions WHERE message_id = ? AND user_id = ? AND emoji = ?')
      .run(req.params.messageId, req.userId, emoji);
  } else {
    db.prepare('INSERT INTO message_reactions (message_id, user_id, emoji, created_at) VALUES (?, ?, ?, ?)')
      .run(req.params.messageId, req.userId, emoji, Date.now());
  }

  const reactions = db.prepare(`
    SELECT emoji, COUNT(*) AS count,
      MAX(CASE WHEN user_id = ? THEN 1 ELSE 0 END) AS mine
    FROM message_reactions
    WHERE message_id = ?
    GROUP BY emoji
    ORDER BY MIN(created_at)
  `).all(req.userId, req.params.messageId);

  const io = req.app.get('io');
  io?.to(`chat:${msg.chat_id}`).emit('message:reaction', { messageId: msg.id, chatId: msg.chat_id, reactions });
  res.json({ ok: true, reactions });
});

// Mesajı sil
router.delete('/:messageId', auth, (req, res) => {
  const msg = db.prepare('SELECT * FROM messages WHERE id = ?').get(req.params.messageId);
  if (!msg) return res.status(404).json({ error: 'Mesaj bulunamadı' });
  if (msg.sender_id !== req.userId) return res.status(403).json({ error: 'Sadece kendi mesajını silebilirsin' });

  db.prepare('UPDATE messages SET is_deleted = 1, text = NULL WHERE id = ?').run(req.params.messageId);
  const io = req.app.get('io');
  io?.to(`chat:${msg.chat_id}`).emit('message:deleted', { messageId: msg.id, chatId: msg.chat_id });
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
