const router = require('express').Router();
const auth = require('../middleware/auth');
const db = require('../db');

// Kullanıcının tüm sohbetleri
router.get('/', auth, (req, res) => {
  const chats = db.prepare(`
    SELECT
      c.id, c.name, c.is_group, c.avatar_color, c.last_message, c.last_message_at,
      cm.unread_count, cm.is_muted,
      CASE WHEN c.is_group = 0 THEN other.display_name ELSE c.name END AS display_name,
      CASE WHEN c.is_group = 0 THEN other.avatar_color ELSE c.avatar_color END AS display_color,
      CASE WHEN c.is_group = 0 THEN other.is_online ELSE 0 END AS is_online,
      CASE WHEN c.is_group = 0 THEN other.last_seen ELSE 0 END AS last_seen,
      CASE WHEN c.is_group = 0 THEN other.id ELSE NULL END AS other_user_id,
      CASE WHEN c.is_group = 0 THEN other.username ELSE NULL END AS other_username
    FROM chats c
    JOIN chat_members cm ON cm.chat_id = c.id AND cm.user_id = ?
    LEFT JOIN chat_members cm2 ON cm2.chat_id = c.id AND cm2.user_id != ? AND c.is_group = 0
    LEFT JOIN users other ON other.id = cm2.user_id
    ORDER BY c.last_message_at DESC
  `).all(req.userId, req.userId);

  res.json(chats);
});

// Sohbet detayı (üyeler dahil)
router.get('/:chatId', auth, (req, res) => {
  const member = db.prepare('SELECT 1 FROM chat_members WHERE chat_id = ? AND user_id = ?').get(req.params.chatId, req.userId);
  if (!member) return res.status(403).json({ error: 'Erişim yok' });

  const chat = db.prepare('SELECT * FROM chats WHERE id = ?').get(req.params.chatId);
  const members = db.prepare(`
    SELECT u.id, u.username, u.display_name, u.avatar_color, u.is_online, u.last_seen, cm.role
    FROM users u JOIN chat_members cm ON cm.user_id = u.id
    WHERE cm.chat_id = ?
  `).all(req.params.chatId);

  res.json({ ...chat, members });
});

// Okunmamış sayacı sıfırla
router.post('/:chatId/read', auth, (req, res) => {
  db.prepare('UPDATE chat_members SET unread_count = 0 WHERE chat_id = ? AND user_id = ?').run(req.params.chatId, req.userId);
  res.json({ ok: true });
});

// Sohbeti sustur/aç
router.post('/:chatId/mute', auth, (req, res) => {
  const cm = db.prepare('SELECT is_muted FROM chat_members WHERE chat_id = ? AND user_id = ?').get(req.params.chatId, req.userId);
  if (!cm) return res.status(403).json({ error: 'Erişim yok' });
  const newMuted = cm.is_muted ? 0 : 1;
  db.prepare('UPDATE chat_members SET is_muted = ? WHERE chat_id = ? AND user_id = ?').run(newMuted, req.params.chatId, req.userId);
  res.json({ muted: !!newMuted });
});

// Sohbeti sil (üyelikten çık)
router.delete('/:chatId', auth, (req, res) => {
  db.prepare('DELETE FROM chat_members WHERE chat_id = ? AND user_id = ?').run(req.params.chatId, req.userId);
  res.json({ ok: true });
});

module.exports = router;
