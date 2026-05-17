const router = require('express').Router();
const { v4: uuidv4 } = require('uuid');
const auth = require('../middleware/auth');
const db = require('../db');

router.get('/', auth, (req, res) => {
  const now = Date.now();
  const rows = db.prepare(`
    SELECT
      s.id, s.text, s.emoji, s.created_at, s.expires_at,
      u.id AS user_id, u.username, u.display_name, u.avatar_color, u.avatar_url,
      CASE WHEN sv.viewer_id IS NOT NULL THEN 1 ELSE 0 END AS seen
    FROM statuses s
    JOIN users u ON u.id = s.user_id
    LEFT JOIN status_views sv ON sv.status_id = s.id AND sv.viewer_id = ?
    WHERE s.expires_at > ?
      AND s.user_id NOT IN (SELECT blocked_id FROM blocks WHERE blocker_id = ?)
      AND s.user_id NOT IN (SELECT blocker_id FROM blocks WHERE blocked_id = ?)
    ORDER BY s.created_at DESC
    LIMIT 80
  `).all(req.userId, now, req.userId, req.userId);
  res.json(rows);
});

router.post('/', auth, (req, res) => {
  const text = String(req.body.text || '').trim().slice(0, 100);
  const emoji = String(req.body.emoji || '').trim().slice(0, 8);
  if (!text && !emoji) return res.status(400).json({ error: 'Durum boş olamaz' });
  const now = Date.now();
  const id = uuidv4();
  db.prepare('UPDATE users SET status_text = ?, status_emoji = ?, status_at = ? WHERE id = ?')
    .run(text, emoji, now, req.userId);
  db.prepare('INSERT INTO statuses (id, user_id, text, emoji, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(id, req.userId, text, emoji, now, now + 24 * 60 * 60 * 1000);
  res.json({ ok: true, id });
});

router.post('/:statusId/view', auth, (req, res) => {
  const status = db.prepare('SELECT id, user_id FROM statuses WHERE id = ?').get(req.params.statusId);
  if (!status) return res.status(404).json({ error: 'Durum bulunamadı' });
  if (status.user_id !== req.userId) {
    db.prepare('INSERT OR IGNORE INTO status_views (status_id, viewer_id, viewed_at) VALUES (?, ?, ?)')
      .run(req.params.statusId, req.userId, Date.now());
  }
  res.json({ ok: true });
});

router.get('/:statusId/views', auth, (req, res) => {
  const status = db.prepare('SELECT id, user_id FROM statuses WHERE id = ?').get(req.params.statusId);
  if (!status) return res.status(404).json({ error: 'Durum bulunamadı' });
  if (status.user_id !== req.userId) return res.status(403).json({ error: 'Sadece kendi durum görüntüleyenlerini görebilirsin' });
  const viewers = db.prepare(`
    SELECT u.id, u.username, u.display_name, u.avatar_color, u.avatar_url, sv.viewed_at
    FROM status_views sv JOIN users u ON u.id = sv.viewer_id
    WHERE sv.status_id = ?
    ORDER BY sv.viewed_at DESC
  `).all(req.params.statusId);
  res.json(viewers);
});

module.exports = router;
