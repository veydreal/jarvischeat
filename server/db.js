const Database = require('better-sqlite3');
const path = require('path');
const fs = require('fs');
const bcrypt = require('bcryptjs');
const { v4: uuidv4 } = require('uuid');

const dbDir = process.env.DATA_DIR || path.join(__dirname, '../../data');
if (!fs.existsSync(dbDir)) fs.mkdirSync(dbDir, { recursive: true });

const db = new Database(path.join(dbDir, 'sohbet.db'));

// WAL modu (performans)
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

// Tablolar
db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    username TEXT UNIQUE NOT NULL,
    display_name TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    avatar_color TEXT DEFAULT '#6D5DF6',
    avatar_url TEXT DEFAULT '',
    bio TEXT DEFAULT '',
    profile_status TEXT DEFAULT '',
    profile_theme TEXT DEFAULT 'light',
    profile_wallpaper TEXT DEFAULT 'dots',
    profile_bubble_style TEXT DEFAULT 'soft',
    profile_font_scale TEXT DEFAULT 'normal',
    profile_accent TEXT DEFAULT '#6D5DF6',
    role TEXT DEFAULT 'user',
    status_text TEXT DEFAULT '',
    status_emoji TEXT DEFAULT '',
    status_at INTEGER DEFAULT 0,
    is_online INTEGER DEFAULT 0,
    last_seen INTEGER DEFAULT 0,
    created_at INTEGER DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS chats (
    id TEXT PRIMARY KEY,
    name TEXT,
    description TEXT DEFAULT '',
    is_group INTEGER DEFAULT 0,
    type TEXT DEFAULT 'chat',
    avatar_color TEXT DEFAULT '#6D5DF6',
    created_by TEXT,
    last_message TEXT DEFAULT '',
    last_message_at INTEGER DEFAULT 0,
    created_at INTEGER DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS chat_members (
    chat_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    role TEXT DEFAULT 'member',
    unread_count INTEGER DEFAULT 0,
    is_muted INTEGER DEFAULT 0,
    joined_at INTEGER DEFAULT 0,
    PRIMARY KEY (chat_id, user_id),
    FOREIGN KEY (chat_id) REFERENCES chats(id) ON DELETE CASCADE,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS messages (
    id TEXT PRIMARY KEY,
    chat_id TEXT NOT NULL,
    sender_id TEXT NOT NULL,
    text TEXT,
    media_url TEXT,
    media_type TEXT,
    reply_to_id TEXT,
    is_deleted INTEGER DEFAULT 0,
    edited_at INTEGER DEFAULT 0,
    created_at INTEGER DEFAULT 0,
    FOREIGN KEY (chat_id) REFERENCES chats(id) ON DELETE CASCADE,
    FOREIGN KEY (sender_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS statuses (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    text TEXT,
    emoji TEXT,
    created_at INTEGER DEFAULT 0,
    expires_at INTEGER DEFAULT 0,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS status_views (
    status_id TEXT NOT NULL,
    viewer_id TEXT NOT NULL,
    viewed_at INTEGER DEFAULT 0,
    PRIMARY KEY (status_id, viewer_id)
  );

  CREATE TABLE IF NOT EXISTS blocks (
    blocker_id TEXT NOT NULL,
    blocked_id TEXT NOT NULL,
    created_at INTEGER DEFAULT 0,
    PRIMARY KEY (blocker_id, blocked_id),
    FOREIGN KEY (blocker_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (blocked_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS message_reactions (
    message_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    emoji TEXT NOT NULL,
    created_at INTEGER DEFAULT 0,
    PRIMARY KEY (message_id, user_id, emoji),
    FOREIGN KEY (message_id) REFERENCES messages(id) ON DELETE CASCADE,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_messages_chat ON messages(chat_id, created_at);
  CREATE INDEX IF NOT EXISTS idx_chat_members_user ON chat_members(user_id);
  CREATE INDEX IF NOT EXISTS idx_statuses_user ON statuses(user_id, expires_at);
  CREATE INDEX IF NOT EXISTS idx_blocks_blocker ON blocks(blocker_id);
  CREATE INDEX IF NOT EXISTS idx_reactions_message ON message_reactions(message_id);
`);

function ensureColumn(table, column, definition) {
  const exists = db.prepare(`PRAGMA table_info(${table})`).all().some(col => col.name === column);
  if (!exists) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
}

ensureColumn('users', 'avatar_url', "TEXT DEFAULT ''");
ensureColumn('users', 'role', "TEXT DEFAULT 'user'");
ensureColumn('users', 'profile_status', "TEXT DEFAULT ''");
ensureColumn('users', 'profile_theme', "TEXT DEFAULT 'light'");
ensureColumn('users', 'profile_wallpaper', "TEXT DEFAULT 'dots'");
ensureColumn('users', 'profile_bubble_style', "TEXT DEFAULT 'soft'");
ensureColumn('users', 'profile_font_scale', "TEXT DEFAULT 'normal'");
ensureColumn('users', 'profile_accent', "TEXT DEFAULT '#6D5DF6'");
ensureColumn('chats', 'type', "TEXT DEFAULT 'chat'");
ensureColumn('messages', 'edited_at', "INTEGER DEFAULT 0");

function ensureAdminAndSystemChannel() {
  const now = Date.now();
  const adminUsername = (process.env.ADMIN_USERNAME || 'admin').toLowerCase();
  const adminPassword = process.env.ADMIN_PASSWORD || 'admin123';

  let admin = db.prepare('SELECT * FROM users WHERE username = ?').get(adminUsername);
  if (!admin) {
    const id = uuidv4();
    const hash = bcrypt.hashSync(adminPassword, 10);
    db.prepare(`
      INSERT INTO users (id, username, display_name, password_hash, avatar_color, role, bio, created_at, last_seen)
      VALUES (?, ?, ?, ?, ?, 'admin', ?, ?, ?)
    `).run(id, adminUsername, 'Admin', hash, '#6D5DF6', 'JARVIS yönetici hesabı', now, now);
    admin = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  } else if (admin.role !== 'admin') {
    db.prepare("UPDATE users SET role = 'admin' WHERE id = ?").run(admin.id);
    admin.role = 'admin';
  }
  if (admin.username === adminUsername && !process.env.ADMIN_KEEP_EXISTING_PASSWORD) {
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?')
      .run(bcrypt.hashSync(adminPassword, 10), admin.id);
  }

  let channel = db.prepare("SELECT * FROM chats WHERE type = 'announcement' AND name = 'JARVIS'").get();
  if (!channel) {
    const id = uuidv4();
    db.prepare(`
      INSERT INTO chats (id, name, description, is_group, type, avatar_color, created_by, last_message, last_message_at, created_at)
      VALUES (?, 'JARVIS', 'Sadece admin duyurulari', 1, 'announcement', '#6D5DF6', ?, 'JARVIS duyuru kanali hazir.', ?, ?)
    `).run(id, admin.id, now, now);
    channel = db.prepare('SELECT * FROM chats WHERE id = ?').get(id);
  }

  const users = db.prepare('SELECT id, role FROM users').all();
  const insertMember = db.prepare(`
    INSERT OR IGNORE INTO chat_members (chat_id, user_id, role, joined_at)
    VALUES (?, ?, ?, ?)
  `);
  users.forEach(user => {
    insertMember.run(channel.id, user.id, user.role === 'admin' ? 'admin' : 'member', now);
  });
}

ensureAdminAndSystemChannel();

module.exports = db;
