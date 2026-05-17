const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const cookieParser = require('cookie-parser');
const cors = require('cors');
const path = require('path');
const jwt = require('jsonwebtoken');

const db = require('./db');
const authRoutes = require('./routes/auth');
const chatRoutes = require('./routes/chats');
const messageRoutes = require('./routes/messages');
const uploadRoutes = require('./routes/upload');
const statusRoutes = require('./routes/statuses');
const adminRoutes = require('./routes/admin');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: '*', methods: ['GET', 'POST'] }
});
app.set('io', io);

const JWT_SECRET = process.env.JWT_SECRET || 'sohbet_secret_2024';
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());
app.use(cookieParser());
app.use(express.static(path.join(__dirname, '../public')));
const uploadDir = process.env.UPLOAD_DIR || path.join(__dirname, '../uploads');
app.use('/uploads', express.static(uploadDir));

// Routes
app.use('/api/auth', authRoutes);
app.use('/api/chats', chatRoutes);
app.use('/api/messages', messageRoutes);
app.use('/api/upload', uploadRoutes);
app.use('/api/statuses', statusRoutes);
app.use('/api/admin', adminRoutes);

// Tüm diğer route'lar için index.html
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, '../public/index.html'));
});

// Online kullanıcılar haritası: userId -> socketId[]
const onlineUsers = new Map();

// Socket.io middleware: JWT doğrulama
io.use((socket, next) => {
  const token = socket.handshake.auth.token;
  if (!token) return next(new Error('Kimlik doğrulama gerekli'));
  try {
    const payload = jwt.verify(token, JWT_SECRET);
    socket.userId = payload.userId;
    socket.username = payload.username;
    next();
  } catch {
    next(new Error('Geçersiz token'));
  }
});

io.on('connection', (socket) => {
  const userId = socket.userId;

  // Online durumunu güncelle
  if (!onlineUsers.has(userId)) onlineUsers.set(userId, new Set());
  onlineUsers.get(userId).add(socket.id);

  // Kullanıcıyı kendi odalarına (konuşmalar) ekle
  const userChats = db.prepare(`
    SELECT chat_id FROM chat_members WHERE user_id = ?
  `).all(userId);
  userChats.forEach(({ chat_id }) => socket.join(`chat:${chat_id}`));

  // Herkese bu kullanıcının online olduğunu bildir
  db.prepare('UPDATE users SET last_seen = ?, is_online = 1 WHERE id = ?').run(Date.now(), userId);
  socket.broadcast.emit('user:online', { userId });

  // Mesaj gönder
  socket.on('message:send', (data, callback) => {
    try {
      const { chatId, text, mediaUrl, mediaType, replyToId, tempId } = data;

      // Kullanıcı bu sohbetin üyesi mi?
      const member = db.prepare('SELECT 1 FROM chat_members WHERE chat_id = ? AND user_id = ?').get(chatId, userId);
      if (!member) return callback?.({ error: 'Yetkisiz' });
      const chat = db.prepare('SELECT id, type FROM chats WHERE id = ?').get(chatId);
      const user = db.prepare('SELECT id, role FROM users WHERE id = ?').get(userId);
      if (chat?.type === 'announcement' && user?.role !== 'admin') {
        return callback?.({ error: 'Bu kanala sadece admin yazabilir' });
      }
      if (chat?.type !== 'announcement') {
        const blocked = db.prepare(`
          SELECT 1 FROM chat_members cm
          JOIN blocks b ON (
            (b.blocker_id = ? AND b.blocked_id = cm.user_id) OR
            (b.blocker_id = cm.user_id AND b.blocked_id = ?)
          )
          WHERE cm.chat_id = ? AND cm.user_id != ?
          LIMIT 1
        `).get(userId, userId, chatId, userId);
        if (blocked) return callback?.({ error: 'Bu sohbet engelleme nedeniyle kapalı' });
      }

      const id = require('uuid').v4();
      const now = Date.now();
      const cleanText = String(text || '').trim();
      if (!cleanText && !mediaUrl) return callback?.({ error: 'Boş mesaj gönderilemez' });

      db.prepare(`
        INSERT INTO messages (id, chat_id, sender_id, text, media_url, media_type, reply_to_id, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `).run(id, chatId, userId, cleanText, mediaUrl || null, mediaType || null, replyToId || null, now);

      // Sohbetin son mesajını güncelle
      const preview = cleanText || (mediaType === 'image' ? 'Resim' : 'Dosya');
      db.prepare('UPDATE chats SET last_message = ?, last_message_at = ? WHERE id = ?').run(preview, now, chatId);

      const sender = db.prepare('SELECT id, username, display_name, avatar_color, avatar_url, role FROM users WHERE id = ?').get(userId);
      let replyTo = null;
      if (replyToId) {
        const rm = db.prepare('SELECT id, text, sender_id FROM messages WHERE id = ?').get(replyToId);
        if (rm) {
          const rs = db.prepare('SELECT username FROM users WHERE id = ?').get(rm.sender_id);
          replyTo = { id: rm.id, text: rm.text, senderName: rs?.username };
        }
      }

      const msgObj = { id, chatId, text: cleanText, mediaUrl, mediaType, sender, replyTo, createdAt: now, editedAt: 0, reactions: [], tempId };

      // Sohbetteki herkese gönder
      io.to(`chat:${chatId}`).emit('message:new', msgObj);

      // Okunmamış sayaçları güncelle (gönderen hariç)
      const members = db.prepare('SELECT user_id FROM chat_members WHERE chat_id = ? AND user_id != ?').all(chatId, userId);
      members.forEach(({ user_id }) => {
        db.prepare('UPDATE chat_members SET unread_count = unread_count + 1 WHERE chat_id = ? AND user_id = ?').run(chatId, user_id);
        // Online ise bildirim gönder
        if (onlineUsers.has(user_id)) {
          onlineUsers.get(user_id).forEach(sid => {
            io.to(sid).emit('chat:update', { chatId, lastMessage: preview, lastMessageAt: now });
          });
        }
      });

      callback?.({ ok: true, id });
    } catch (err) {
      console.error(err);
      callback?.({ error: 'Mesaj gönderilemedi' });
    }
  });

  // Yazıyor...
  socket.on('typing:start', ({ chatId }) => {
    socket.to(`chat:${chatId}`).emit('typing:start', { chatId, userId, username: socket.username });
  });
  socket.on('typing:stop', ({ chatId }) => {
    socket.to(`chat:${chatId}`).emit('typing:stop', { chatId, userId });
  });

  // Mesajları oku (okundu işareti)
  socket.on('messages:read', ({ chatId }) => {
    db.prepare('UPDATE chat_members SET unread_count = 0 WHERE chat_id = ? AND user_id = ?').run(chatId, userId);
    // Göndericiye okundu bilgisi
    socket.to(`chat:${chatId}`).emit('messages:read', { chatId, readBy: userId });
  });

  // Yeni sohbet oluştur
  socket.on('chat:create', ({ targetUserId }, callback) => {
    try {
      const blocked = db.prepare(`
        SELECT 1 FROM blocks
        WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?)
      `).get(userId, targetUserId, targetUserId, userId);
      if (blocked) return callback?.({ error: 'Bu kullanıcıyla sohbet başlatılamaz' });
      // Zaten mevcut mu?
      const existing = db.prepare(`
        SELECT c.id FROM chats c
        JOIN chat_members cm1 ON cm1.chat_id = c.id AND cm1.user_id = ?
        JOIN chat_members cm2 ON cm2.chat_id = c.id AND cm2.user_id = ?
        WHERE c.is_group = 0
      `).get(userId, targetUserId);

      if (existing) return callback?.({ chatId: existing.id });

      const chatId = require('uuid').v4();
      const now = Date.now();
      db.prepare('INSERT INTO chats (id, is_group, created_at, last_message_at) VALUES (?, 0, ?, ?)').run(chatId, now, now);
      db.prepare('INSERT INTO chat_members (chat_id, user_id) VALUES (?, ?)').run(chatId, userId);
      db.prepare('INSERT INTO chat_members (chat_id, user_id) VALUES (?, ?)').run(chatId, targetUserId);

      socket.join(`chat:${chatId}`);
      // Hedef kullanıcı online ise ona da oda ekle
      if (onlineUsers.has(targetUserId)) {
        onlineUsers.get(targetUserId).forEach(sid => {
          io.sockets.sockets.get(sid)?.join(`chat:${chatId}`);
        });
        io.to(`chat:${chatId}`).emit('chat:new', { chatId });
      }
      callback?.({ chatId });
    } catch (err) {
      callback?.({ error: err.message });
    }
  });

  // Grup oluştur
  socket.on('group:create', ({ name, memberIds }, callback) => {
    try {
      const chatId = require('uuid').v4();
      const now = Date.now();
      db.prepare('INSERT INTO chats (id, name, is_group, created_at, last_message_at) VALUES (?, ?, 1, ?, ?)').run(chatId, name, now, now);
      const allMembers = [...new Set([userId, ...memberIds])];
      allMembers.forEach(uid => {
        db.prepare('INSERT INTO chat_members (chat_id, user_id) VALUES (?, ?)').run(chatId, uid);
        if (onlineUsers.has(uid)) {
          onlineUsers.get(uid).forEach(sid => io.sockets.sockets.get(sid)?.join(`chat:${chatId}`));
        }
      });
      io.to(`chat:${chatId}`).emit('chat:new', { chatId });
      callback?.({ chatId });
    } catch (err) {
      callback?.({ error: err.message });
    }
  });

  // Durum yayınla
  socket.on('status:update', ({ text, emoji }) => {
    const now = Date.now();
    const cleanText = String(text || '').trim().slice(0, 100);
    const cleanEmoji = String(emoji || '').trim().slice(0, 8);
    db.prepare('UPDATE users SET status_text = ?, status_emoji = ?, status_at = ? WHERE id = ?')
      .run(cleanText, cleanEmoji, now, userId);
    db.prepare(`
      INSERT INTO statuses (id, user_id, text, emoji, created_at, expires_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(require('uuid').v4(), userId, cleanText, cleanEmoji, now, now + 24 * 60 * 60 * 1000);
    socket.broadcast.emit('status:new', { userId, text: cleanText, emoji: cleanEmoji, username: socket.username });
  });

  // Bağlantı kesildi
  socket.on('disconnect', () => {
    const sockets = onlineUsers.get(userId);
    sockets?.delete(socket.id);
    if (!sockets?.size) {
      onlineUsers.delete(userId);
      const lastSeen = Date.now();
      db.prepare('UPDATE users SET last_seen = ?, is_online = 0 WHERE id = ?').run(lastSeen, userId);
      socket.broadcast.emit('user:offline', { userId, lastSeen });
    }
  });
});

server.listen(PORT, () => {
  console.log(`\n✅ JARVIS sunucusu çalışıyor: http://localhost:${PORT}\n`);
});
