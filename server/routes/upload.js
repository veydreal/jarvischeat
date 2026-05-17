const router = require('express').Router();
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const { v4: uuidv4 } = require('uuid');
const auth = require('../middleware/auth');

const uploadDir = process.env.UPLOAD_DIR || path.join(__dirname, '../../uploads');
if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir, { recursive: true });

const storage = multer.diskStorage({
  destination: uploadDir,
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname);
    cb(null, uuidv4() + ext);
  }
});

const upload = multer({
  storage,
  limits: { fileSize: 16 * 1024 * 1024 }, // 16MB
  fileFilter: (req, file, cb) => {
    const allowed = /jpeg|jpg|png|gif|webp|mp4|mp3|ogg|webm|pdf|doc|docx|txt/;
    const ext = path.extname(file.originalname).toLowerCase().slice(1);
    cb(null, allowed.test(ext));
  }
});

router.post('/', auth, upload.single('file'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Dosya yüklenemedi' });
  const url = `/uploads/${req.file.filename}`;
  const type = req.file.mimetype.startsWith('image') ? 'image'
    : req.file.mimetype.startsWith('video') ? 'video'
    : req.file.mimetype.startsWith('audio') ? 'audio' : 'file';
  res.json({ url, type, name: req.file.originalname, size: req.file.size });
});

router.post('/avatar', auth, upload.single('file'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Profil resmi yüklenemedi' });
  if (!req.file.mimetype.startsWith('image')) {
    try { fs.unlinkSync(req.file.path); } catch {}
    return res.status(400).json({ error: 'Profil resmi için görsel dosya gerekli' });
  }
  res.json({ url: `/uploads/${req.file.filename}` });
});

module.exports = router;
