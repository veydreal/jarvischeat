/* ═══════════════════════════════════════════════
   SOHBET — Frontend Ana Uygulama
═══════════════════════════════════════════════ */

const API = '';
let socket = null;
let currentUser = null;
let currentChatId = null;
let currentChatData = null;
let chats = [];
let replyTarget = null;
let ctxTargetMsgId = null;
let typingTimeout = null;
let typingUsers = {};
let oldestMsgTime = null;
let isLoadingMore = false;
let groupMemberIds = new Set();
let selectedStatusEmoji = '';
let pendingAvatarUrl = '';
let editTargetMsgId = null;
let chatSearchTimer = null;
let notifyAudio = null;

const EMOJIS = ['😀','😂','😍','🥰','😎','🤔','😅','😭','🤣','😊',
  '👍','👋','🙏','❤️','🔥','✨','🎉','👏','💪','🤝',
  '😆','🥳','💯','🫶','😄','😉','🤩','🥺','😤','😴',
  '🌟','🎵','🍕','☕','🌈','🐶','🐱','🦋','⚡','🎮'];

const STATUS_EMOJIS = ['😊','💼','🎵','📚','🏃','🌙','✈️','🏠','❤️','😴','🎉','🍽️'];
const REACTION_EMOJIS = ['❤️','😂','👍','🔥','👏','😮','😢'];

/* ── UTILS ── */
function colorFor(s) {
  const colors = ['#6D5DF6','#FF6B6B','#1B9AAA','#F7B801','#A855F7','#0EA5E9','#F97316','#EC4899','#14B8A6','#334155'];
  let h = 0; for (const c of s) h = (c.charCodeAt(0) + h * 37) & 0x7fffffff;
  return colors[h % colors.length];
}
function initials(n) { return n.split(' ').map(w => w[0]).join('').toUpperCase().slice(0, 2); }
function avatarInner(name, url) {
  return url ? `<img src="${escAttr(url)}" alt="">` : initials(name || '?');
}
function setAvatar(el, name, color, url) {
  el.innerHTML = avatarInner(name, url);
  el.style.background = url ? '#111827' : (color || colorFor(name || '?'));
}
function timeStr(ts) {
  const d = new Date(ts), now = new Date();
  const diff = now - d;
  if (diff < 86400000 && d.getDate() === now.getDate())
    return d.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
  if (diff < 172800000) return 'Dün';
  return d.toLocaleDateString('tr-TR', { day: '2-digit', month: '2-digit' });
}
function dateLabel(ts) {
  const d = new Date(ts), now = new Date();
  const diff = now - d;
  if (diff < 86400000 && d.getDate() === now.getDate()) return 'Bugün';
  if (diff < 172800000) return 'Dün';
  return d.toLocaleDateString('tr-TR', { weekday: 'long', day: 'numeric', month: 'long' });
}
function fullTime(ts) { return new Date(ts).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' }); }

let toastTimer;
let voiceRecognition = null;
let voiceListening = false;
let voicePermissionAsked = false;
function showToast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg; t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2800);
}

function hasSpeechRecognition() {
  return !!(window.SpeechRecognition || window.webkitSpeechRecognition);
}

async function ensureAudioPermission() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    throw new Error('Mikrofon izni tarayıcı tarafından desteklenmiyor.');
  }
  if (voicePermissionAsked) return;
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    stream.getTracks().forEach(track => track.stop());
    voicePermissionAsked = true;
  } catch (err) {
    throw new Error('Mikrofon izni verilmedi. Tarayıcı ayarlarından mikrofon erişimine izin verin.');
  }
}

function updateVoiceButtonState(listening) {
  const wrapper = document.querySelector('.search-wrap');
  const btn = document.getElementById('voiceSearchBtn');
  if (!btn || !wrapper) return;
  btn.classList.toggle('listening', listening);
  wrapper.classList.toggle('listening', listening);
  btn.title = listening ? 'Dinleniyor...' : 'Sesli arama';
}

function createVoiceRecognition() {
  if (voiceRecognition) return;
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRecognition) return;
  voiceRecognition = new SpeechRecognition();
  voiceRecognition.lang = 'tr-TR';
  voiceRecognition.interimResults = false;
  voiceRecognition.maxAlternatives = 1;
  voiceRecognition.onstart = () => {
    voiceListening = true;
    updateVoiceButtonState(true);
    showToast('Ses kaydı başlatıldı. Konuşun...');
  };
  voiceRecognition.onresult = (event) => {
    const transcript = String(event.results[0][0].transcript || '').trim();
    if (transcript) {
      document.getElementById('searchInput').value = transcript;
      searchUsers(transcript);
      showToast('Arama kutusuna dönüştürüldü.');
    } else {
      showToast('Ses algılanamadı, lütfen tekrar deneyin.');
    }
  };
  voiceRecognition.onerror = (event) => {
    const err = event.error || 'bilinmeyen';
    if (err === 'not-allowed' || err === 'permission-denied') {
      showToast('Mikrofon izni engellendi. Ayarlardan izin verin.');
    } else if (err === 'no-speech') {
      showToast('Konuşma algılanmadı. Lütfen daha net konuşun.');
    } else {
      showToast('Sesli aramada hata: ' + err);
    }
    stopVoiceSearch();
  };
  voiceRecognition.onend = () => {
    if (voiceListening) stopVoiceSearch();
  };
}

function startVoiceSearch() {
  if (!hasSpeechRecognition()) {
    showToast('Tarayıcınız sesli aramayı desteklemiyor.');
    return;
  }
  createVoiceRecognition();
  try {
    voiceRecognition.start();
  } catch (err) {
    showToast('Sesli arama başlatılamadı.');
    stopVoiceSearch();
  }
}

function stopVoiceSearch() {
  voiceListening = false;
  updateVoiceButtonState(false);
  if (voiceRecognition && voiceRecognition.stop) {
    voiceRecognition.stop();
  }
}

async function toggleVoiceSearch() {
  if (voiceListening) {
    stopVoiceSearch();
    return;
  }
  try {
    await ensureAudioPermission();
    startVoiceSearch();
  } catch (err) {
    showToast(err.message);
  }
}

function applyProfilePrefs(user = currentUser) {
  if (!user) return;
  const root = document.documentElement;
  const theme = user.profileTheme || 'light';
  const resolvedTheme = theme === 'auto'
    ? (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
    : theme;
  root.dataset.theme = resolvedTheme;
  root.dataset.wallpaper = user.profileWallpaper || 'dots';
  root.dataset.bubbles = user.profileBubbleStyle || 'soft';
  root.dataset.fontScale = user.profileFontScale || 'normal';
  root.style.setProperty('--green', user.profileAccent || '#6D5DF6');
  root.style.setProperty('--green-dark', shadeColor(user.profileAccent || '#6D5DF6', -16));
  root.style.setProperty('--green-light', hexToRgba(user.profileAccent || '#6D5DF6', 0.12));
  root.style.setProperty('--green-mid', hexToRgba(user.profileAccent || '#6D5DF6', 0.24));
}

function shadeColor(hex, percent) {
  const n = parseInt(String(hex).replace('#', ''), 16);
  const amt = Math.round(2.55 * percent);
  const r = Math.max(0, Math.min(255, (n >> 16) + amt));
  const g = Math.max(0, Math.min(255, ((n >> 8) & 255) + amt));
  const b = Math.max(0, Math.min(255, (n & 255) + amt));
  return '#' + ((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1);
}

function hexToRgba(hex, alpha) {
  const n = parseInt(String(hex).replace('#', ''), 16);
  return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${alpha})`;
}

function playMessageNotice() {
  try {
    if (!notifyAudio) {
      notifyAudio = new Audio('data:audio/wav;base64,UklGRmQAAABXQVZFZm10IBAAAAABAAEAESsAACJWAAACABAAZGF0YUAAAACAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICA');
      notifyAudio.volume = 0.28;
    }
    notifyAudio.currentTime = 0;
    notifyAudio.play().catch(() => {});
  } catch {}
}

function notifyNewMessage(msg) {
  if (document.hasFocus() && msg.chatId === currentChatId) return;
  playMessageNotice();
  if ('Notification' in window && Notification.permission === 'granted') {
    const title = msg.sender?.display_name || msg.sender?.username || 'Yeni mesaj';
    new Notification(title, { body: msg.text || (msg.mediaType === 'image' ? 'Resim gönderdi' : 'Dosya gönderdi') });
  }
}

function token() { return localStorage.getItem('token'); }
async function apiFetch(path, opts = {}) {
  const res = await fetch(API + path, {
    ...opts,
    headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token(), ...(opts.headers || {}) }
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Hata');
  return data;
}

/* ══════════════════════════════════
   AUTH
══════════════════════════════════ */
function showTab(tab) {
  document.querySelectorAll('.auth-tab').forEach((t, i) => t.classList.toggle('active', (i === 0) === (tab === 'login')));
  document.getElementById('loginForm').style.display = tab === 'login' ? 'flex' : 'none';
  document.getElementById('registerForm').style.display = tab === 'register' ? 'flex' : 'none';
}

async function login(e) {
  e.preventDefault();
  const btn = document.getElementById('loginBtn');
  btn.disabled = true; btn.textContent = 'Giriş yapılıyor...';
  document.getElementById('loginError').textContent = '';
  try {
    const data = await apiFetch('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username: document.getElementById('loginUsername').value, password: document.getElementById('loginPassword').value })
    });
    localStorage.setItem('token', data.token);
    localStorage.setItem('user', JSON.stringify(data.user));
    startApp(data.user);
  } catch (err) {
    document.getElementById('loginError').textContent = err.message;
  } finally { btn.disabled = false; btn.textContent = 'Giriş Yap'; }
}

async function register(e) {
  e.preventDefault();
  const btn = document.getElementById('registerBtn');
  btn.disabled = true; btn.textContent = 'Kayıt olunuyor...';
  document.getElementById('registerError').textContent = '';
  try {
    const data = await apiFetch('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ username: document.getElementById('regUsername').value, displayName: document.getElementById('regName').value, password: document.getElementById('regPassword').value })
    });
    localStorage.setItem('token', data.token);
    localStorage.setItem('user', JSON.stringify(data.user));
    startApp(data.user);
  } catch (err) {
    document.getElementById('registerError').textContent = err.message;
  } finally { btn.disabled = false; btn.textContent = 'Kayıt Ol'; }
}

function logout() {
  if (socket) socket.disconnect();
  localStorage.removeItem('token'); localStorage.removeItem('user');
  location.reload();
}

/* ══════════════════════════════════
   APP BAŞLATMA
══════════════════════════════════ */
function startApp(user) {
  currentUser = user;
  applyProfilePrefs(user);
  document.getElementById('authScreen').style.display = 'none';
  document.getElementById('app').style.display = 'flex';
  const av = document.getElementById('myAvatarBtn');
  setAvatar(av, user.displayName || user.username, user.avatarColor, user.avatarUrl);
  document.getElementById('adminTabButton').style.display = user.role === 'admin' ? 'flex' : 'none';
  initSocket();
  loadChats();
  loadStatuses();
  if (user.role === 'admin') loadAdminDashboard();
  buildEmojiPicker();
  if ('Notification' in window && Notification.permission === 'default') {
    Notification.requestPermission().catch(() => {});
  }
  if (hasSpeechRecognition()) {
    createVoiceRecognition();
  }
}

function initSocket() {
  socket = io({ auth: { token: token() } });

  socket.on('connect', () => console.log('Socket bağlandı'));
  socket.on('connect_error', err => console.error('Socket hatası:', err.message));

  socket.on('message:new', (msg) => {
    if (msg.chatId === currentChatId) {
      appendMessage(msg);
      scrollToBottom();
      socket.emit('messages:read', { chatId: currentChatId });
    }
    if (msg.sender?.id !== currentUser.id) notifyNewMessage(msg);
    updateChatInList(msg.chatId, msg.text, msg.createdAt, msg.sender?.id !== currentUser.id);
  });

  socket.on('message:edited', ({ messageId, text, editedAt }) => updateMessageText(messageId, text, editedAt));
  socket.on('message:deleted', ({ messageId }) => markMessageDeleted(messageId));
  socket.on('message:reaction', ({ messageId, reactions }) => updateMessageReactions(messageId, reactions));

  socket.on('chat:update', ({ chatId, lastMessage, lastMessageAt }) => {
    updateChatInList(chatId, lastMessage, lastMessageAt, false);
  });

  socket.on('chat:new', () => loadChats());

  socket.on('typing:start', ({ chatId, userId, username }) => {
    if (chatId !== currentChatId || userId === currentUser.id) return;
    typingUsers[userId] = username;
    showTyping();
  });

  socket.on('typing:stop', ({ chatId, userId }) => {
    if (chatId !== currentChatId) return;
    delete typingUsers[userId];
    showTyping();
  });

  socket.on('user:online', ({ userId }) => updateUserOnline(userId, true));
  socket.on('user:offline', ({ userId, lastSeen }) => updateUserOnline(userId, false, lastSeen));

  socket.on('messages:read', ({ chatId }) => {
    if (chatId === currentChatId) markMessagesRead();
  });

  socket.on('status:new', ({ userId, text, emoji, username }) => {
    showToast(`${username}: ${emoji} ${text}`);
    loadStatuses();
  });
}

/* ══════════════════════════════════
   SOHBET LİSTESİ
══════════════════════════════════ */
async function loadChats() {
  try {
    chats = await apiFetch('/api/chats');
    renderChatList(chats);
    renderGroupList(chats.filter(c => c.is_group));
  } catch (err) { console.error(err); }
}

function renderChatList(list) {
  const el = document.getElementById('chatList');
  if (!list.length) {
    el.innerHTML = `<div class="list-placeholder"><div class="lp-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg></div><p>Henüz sohbet yok</p><span>Kullanıcı ara veya yeni sohbet başlat</span></div>`;
    return;
  }
  el.innerHTML = list.map(c => chatItemHTML(c)).join('');
}

function chatItemHTML(c) {
  const color = c.display_color || colorFor(c.display_name || c.name || '?');
  const name = c.display_name || c.name || 'Bilinmiyor';
  const avatarUrl = c.display_avatar_url || '';
  const active = c.id === currentChatId ? ' active' : '';
  const onlineDot = (!c.is_group && c.is_online) ? '<span class="online-dot"></span>' : '';
  const groupBadge = c.is_group ? `<span class="group-badge"><svg viewBox="0 0 24 24"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg></span>` : '';
  const announceBadge = c.type === 'announcement' ? `<span class="announce-badge">JARVIS</span>` : '';
  const blockBadge = c.blocked_by_me || c.has_blocked_me ? `<span class="block-mini">Engelli</span>` : '';
  const unread = c.unread_count > 0 ? `<span class="unread-badge">${c.unread_count}</span>` : '';
  const preview = c.last_message ? (c.last_message.length > 36 ? c.last_message.slice(0, 36) + '…' : c.last_message) : '';
  return `<div class="chat-item${active}" onclick="openChat('${c.id}')" data-chat-id="${c.id}">
    <div class="av" style="background:${avatarUrl ? '#111827' : color}">${avatarInner(name, avatarUrl)}${onlineDot}${groupBadge}</div>
    <div class="ci">
      <div class="ci-top">
        <div class="ci-name">${escHtml(name)} ${announceBadge} ${blockBadge}</div>
        <div class="ci-time${c.unread_count ? ' has-unread' : ''}">${c.last_message_at ? timeStr(c.last_message_at) : ''}</div>
      </div>
      <div class="ci-bottom">
        <div class="ci-preview">${escHtml(preview)}</div>
        ${unread}
      </div>
    </div>
  </div>`;
}

function renderGroupList(groups) {
  const el = document.getElementById('groupList');
  if (!groups.length) { el.innerHTML = '<p style="color:var(--text2);font-size:13px;padding:8px 2px;">Henüz grup yok</p>'; return; }
  el.innerHTML = groups.map(c => {
    const color = c.display_color || colorFor(c.name || '?');
    return `<div class="group-card" onclick="openChat('${c.id}')">
      <div class="av-sm" style="background:${color}">${initials(c.name || '?')}</div>
      <div class="ci"><div class="ci-name">${escHtml(c.name)}</div><div class="ci-preview">${escHtml(c.last_message || '')}</div></div>
    </div>`;
  }).join('');
}

function updateChatInList(chatId, lastMsg, ts, addUnread) {
  const idx = chats.findIndex(c => c.id === chatId);
  if (idx === -1) { loadChats(); return; }
  chats[idx].last_message = lastMsg;
  chats[idx].last_message_at = ts;
  if (addUnread && chatId !== currentChatId) chats[idx].unread_count = (chats[idx].unread_count || 0) + 1;
  // Sohbeti listeye taşı
  const item = chats.splice(idx, 1)[0];
  chats.unshift(item);
  renderChatList(chats);
}

/* ══════════════════════════════════
   SOHBET AÇ
══════════════════════════════════ */
async function openChat(chatId) {
  currentChatId = chatId;
  replyTarget = null;
  typingUsers = {};
  oldestMsgTime = null;
  document.getElementById('replyBar').style.display = 'none';
  document.getElementById('chatPlaceholder').style.display = 'none';
  document.getElementById('activeChat').style.display = 'flex';
  if (window.matchMedia('(max-width:680px)').matches) {
    document.getElementById('sidebar').classList.add('hidden');
  }
  document.getElementById('messagesList').innerHTML = '';
  document.getElementById('typingIndicator').style.display = 'none';
  document.getElementById('loadMoreBtn').style.display = 'none';
  renderChatList(chats);

  try {
    currentChatData = await apiFetch(`/api/chats/${chatId}`);
    renderChatHeader(currentChatData);
    await loadMessages(chatId);
    socket.emit('messages:read', { chatId });
    apiFetch(`/api/chats/${chatId}/read`, { method: 'POST' }).catch(() => {});
  } catch (err) { showToast('Sohbet açılamadı'); }
}

function renderChatHeader(chat) {
  const isGroup = !!chat.is_group;
  let name, color, status;
  if (isGroup) {
    name = chat.name;
    color = chat.avatar_color || colorFor(name);
    status = `${chat.members?.length || 0} üye`;
    if (chat.type === 'announcement') status = currentUser.role === 'admin' ? 'JARVIS duyuru kanalı · admin yazabilir' : 'JARVIS duyuru kanalı · sadece admin yazabilir';
  } else {
    const other = chat.members?.find(m => m.id !== currentUser.id);
    name = other?.display_name || other?.username || 'Kullanıcı';
    color = other?.avatar_color || colorFor(name);
    status = other?.blocked_by_me ? 'Engelledin' : other?.has_blocked_me ? 'Bu kişi seni engelledi' : other?.is_online ? 'Çevrimiçi' : (other?.profile_status || (other?.last_seen ? 'Son görülme: ' + timeStr(other.last_seen) : ''));
  }
  const av = document.getElementById('chatAv');
  const other = chat.members?.find(m => m.id !== currentUser.id);
  setAvatar(av, name, color, isGroup ? '' : other?.avatar_url);
  document.getElementById('chatName').textContent = name;
  const statusEl = document.getElementById('chatStatus');
  statusEl.textContent = status;
  statusEl.className = 'chat-header-status' + (status === 'Çevrimiçi' ? '' : ' offline');
  const blocked = !isGroup && (other?.blocked_by_me || other?.has_blocked_me);
  const inputArea = document.querySelector('.input-area');
  const msgInput = document.getElementById('msgInput');
  const blockBtn = document.getElementById('blockBtn');
  const announcementLocked = chat.type === 'announcement' && currentUser.role !== 'admin';
  inputArea.classList.toggle('locked', !!blocked || announcementLocked);
  msgInput.disabled = !!blocked || announcementLocked;
  msgInput.placeholder = blocked ? 'Bu sohbet engelleme nedeniyle kapalı' : announcementLocked ? 'Bu JARVIS kanalına sadece admin yazabilir' : 'Mesaj yaz...';
  blockBtn.style.display = isGroup ? 'none' : 'flex';
}

/* ══════════════════════════════════
   MESAJLAR
══════════════════════════════════ */
async function loadMessages(chatId, before = null) {
  const url = `/api/messages/${chatId}` + (before ? `?before=${before}` : '');
  const msgs = await apiFetch(url);
  if (!msgs.length) return;
  oldestMsgTime = msgs[0].created_at;
  const list = document.getElementById('messagesList');
  const prevH = list.scrollHeight;
  renderMessages(msgs, before ? 'prepend' : 'append');
  if (before) {
    const area = document.getElementById('messagesArea');
    area.scrollTop += list.scrollHeight - prevH;
  } else scrollToBottom(true);
  document.getElementById('loadMoreBtn').style.display = msgs.length >= 50 ? 'block' : 'none';
}

async function loadMoreMessages() {
  if (isLoadingMore || !oldestMsgTime) return;
  isLoadingMore = true;
  await loadMessages(currentChatId, oldestMsgTime);
  isLoadingMore = false;
}

function renderMessages(msgs, mode = 'append') {
  const list = document.getElementById('messagesList');
  let lastDate = '';
  const frag = document.createDocumentFragment();
  msgs.forEach(msg => {
    const dl = dateLabel(msg.created_at);
    if (dl !== lastDate) {
      lastDate = dl;
      const sep = document.createElement('div');
      sep.className = 'date-separator';
      sep.innerHTML = `<span>${dl}</span>`;
      frag.appendChild(sep);
    }
    frag.appendChild(buildMessageEl(msg));
  });
  if (mode === 'prepend') list.insertBefore(frag, list.firstChild);
  else list.appendChild(frag);
}

function buildMessageEl(msg) {
  const isMe = msg.sender_id === currentUser.id;
  const wrap = document.createElement('div');
  wrap.className = 'msg-wrap ' + (isMe ? 'me' : 'other');
  wrap.dataset.msgId = msg.id;
  wrap.dataset.msgText = msg.text || '';
  wrap.dataset.senderName = msg.sender_name || '';
  wrap.dataset.senderId = msg.sender_id || '';
  wrap.addEventListener('contextmenu', handleCtxMenu);

  let inner = '';

  // Grup sohbetinde gönderen adı
  if (!isMe && currentChatData?.is_group && msg.sender_name) {
    const col = colorFor(msg.sender_name);
    inner += `<div class="sender-tag" style="color:${col}">${escHtml(msg.sender_name)}</div>`;
  }

  // Yanıt alıntısı
  if (msg.reply_to_id && msg.reply_text) {
    inner += `<div class="bubble-reply" onclick="scrollToMsg('${msg.reply_to_id}')">
      <div class="br-name">${escHtml(msg.reply_sender_name || '?')}</div>
      <div class="br-text">${escHtml(msg.reply_text)}</div>
    </div>`;
  }

  // Medya
  if (msg.media_url && msg.media_type === 'image') {
    inner += `<div class="bubble-media"><img src="${msg.media_url}" alt="Resim" loading="lazy" onclick="openImage('${msg.media_url}')"></div>`;
  }

  // Bubble
  if (msg.is_deleted) {
    inner += `<div class="bubble deleted">Bu mesaj silindi</div>`;
  } else {
    inner += `<div class="bubble">${msg.text ? escHtml(msg.text).replace(/\n/g, '<br>') : ''}</div>`;
  }

  // Meta (saat + okundu)
  const t = fullTime(msg.created_at);
  const edited = msg.edited_at ? '<span class="edited-mark">düzenlendi</span>' : '';
  let receipt = '';
  if (isMe) {
    receipt = `<span class="read-receipt delivered"><svg viewBox="0 0 24 24"><polyline points="20 6 9 17 4 12"/></svg></span>`;
  }
  inner += `<div class="bubble-meta">${edited}<span class="bubble-time">${t}</span>${receipt}</div>`;
  inner += reactionHTML(msg.reactions || []);

  wrap.innerHTML = inner;
  return wrap;
}

function reactionHTML(reactions) {
  if (typeof reactions === 'string') {
    try { reactions = JSON.parse(reactions); } catch { reactions = []; }
  }
  if (!Array.isArray(reactions) || !reactions.length) return '<div class="reaction-row"></div>';
  return `<div class="reaction-row">${reactions.map(r =>
    `<button class="reaction-pill${r.mine ? ' mine' : ''}" onclick="reactToMsg('${escAttr(r.emoji)}','${escAttr(String(r.message_id || ''))}', event)">${escHtml(r.emoji)} <span>${r.count}</span></button>`
  ).join('')}</div>`;
}

function appendMessage(msg) {
  const list = document.getElementById('messagesList');
  // Tarih ayracı gerekiyor mu?
  const lastSep = list.querySelectorAll('.date-separator');
  const dl = dateLabel(msg.createdAt || msg.created_at);
  const lastDl = lastSep.length ? lastSep[lastSep.length - 1].textContent.trim() : '';
  if (dl !== lastDl) {
    const sep = document.createElement('div');
    sep.className = 'date-separator';
    sep.innerHTML = `<span>${dl}</span>`;
    list.appendChild(sep);
  }
  // API formatını normalize et
  const normalized = {
    id: msg.id, chat_id: msg.chatId, sender_id: msg.sender?.id,
    sender_name: msg.sender?.display_name || msg.sender?.username,
    text: msg.text, media_url: msg.mediaUrl, media_type: msg.mediaType,
    reply_to_id: msg.replyTo?.id, reply_text: msg.replyTo?.text,
    reply_sender_name: msg.replyTo?.senderName,
    created_at: msg.createdAt, edited_at: msg.editedAt || 0, is_deleted: 0,
    reactions: msg.reactions || []
  };
  list.appendChild(buildMessageEl(normalized));
}

function scrollToBottom(instant = false) {
  const area = document.getElementById('messagesArea');
  area.scrollTo({ top: area.scrollHeight, behavior: instant ? 'auto' : 'smooth' });
}

function handleMsgScroll() {
  const area = document.getElementById('messagesArea');
  if (area.scrollTop < 80 && !isLoadingMore) loadMoreMessages();
}

function markMessagesRead() {
  document.querySelectorAll('.msg-wrap.me .read-receipt').forEach(el => {
    el.className = 'read-receipt read';
  });
}

function updateMessageText(messageId, text, editedAt) {
  const wrap = document.querySelector(`[data-msg-id="${messageId}"]`);
  if (!wrap) return;
  wrap.dataset.msgText = text;
  const bubble = wrap.querySelector('.bubble:not(.deleted)');
  if (bubble) bubble.innerHTML = escHtml(text).replace(/\n/g, '<br>');
  const meta = wrap.querySelector('.bubble-meta');
  if (meta && !meta.querySelector('.edited-mark')) {
    meta.insertAdjacentHTML('afterbegin', '<span class="edited-mark">düzenlendi</span>');
  }
}

function markMessageDeleted(messageId) {
  const wrap = document.querySelector(`[data-msg-id="${messageId}"]`);
  if (!wrap) return;
  wrap.dataset.msgText = '';
  const b = wrap.querySelector('.bubble');
  if (b) { b.className = 'bubble deleted'; b.textContent = 'Bu mesaj silindi'; }
  const reactions = wrap.querySelector('.reaction-row');
  if (reactions) reactions.innerHTML = '';
}

function updateMessageReactions(messageId, reactions) {
  const wrap = document.querySelector(`[data-msg-id="${messageId}"]`);
  if (!wrap) return;
  const row = wrap.querySelector('.reaction-row');
  if (row) row.outerHTML = reactionHTML(reactions);
}

function scrollToMsg(msgId) {
  const el = document.querySelector(`[data-msg-id="${msgId}"]`);
  if (el) { el.scrollIntoView({ behavior: 'smooth', block: 'center' }); el.style.background = 'rgba(109,93,246,.14)'; setTimeout(() => el.style.background = '', 1500); }
}

function updateUserOnline(userId, online, lastSeen) {
  if (!currentChatData || currentChatData.is_group) return;
  const other = currentChatData.members?.find(m => m.id !== currentUser.id);
  if (other?.id !== userId) return;
  const statusEl = document.getElementById('chatStatus');
  if (online) { statusEl.textContent = 'Çevrimiçi'; statusEl.className = 'chat-header-status'; }
  else { statusEl.textContent = lastSeen ? 'Son görülme: ' + timeStr(lastSeen) : 'Çevrimdışı'; statusEl.className = 'chat-header-status offline'; }
}

/* ══════════════════════════════════
   MESAJ GÖNDER
══════════════════════════════════ */
function sendMessage() {
  const inp = document.getElementById('msgInput');
  const text = inp.value.trim();
  if (inp.disabled) return;
  if (!text || !currentChatId) return;
  const tempId = 'tmp_' + Date.now();
  socket.emit('message:send', { chatId: currentChatId, text, replyToId: replyTarget?.id || null, tempId }, (ack) => {
    if (ack?.error) showToast(ack.error);
  });
  inp.value = ''; inp.style.height = '';
  cancelReply();
  socket.emit('typing:stop', { chatId: currentChatId });
}

function handleMsgKey(e) {
  if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendMessage(); }
}

function handleMsgInput(el) {
  el.style.height = '';
  el.style.height = Math.min(el.scrollHeight, 120) + 'px';
  if (!currentChatId) return;
  socket.emit('typing:start', { chatId: currentChatId });
  clearTimeout(typingTimeout);
  typingTimeout = setTimeout(() => socket.emit('typing:stop', { chatId: currentChatId }), 2000);
}

function showTyping() {
  const el = document.getElementById('typingIndicator');
  const names = Object.values(typingUsers);
  if (!names.length) { el.style.display = 'none'; return; }
  el.style.display = 'flex';
  scrollToBottom();
}

/* ══════════════════════════════════
   CONTEXT MENU / YANIT / SİL
══════════════════════════════════ */
function handleCtxMenu(e) {
  e.preventDefault();
  const wrap = e.target.closest('.msg-wrap');
  if (!wrap) return;
  ctxTargetMsgId = wrap.dataset.msgId;
  const menu = document.getElementById('ctxMenu');
  const canEdit = wrap.classList.contains('me') && wrap.dataset.msgText;
  const editItem = menu.querySelector('[onclick="ctxAction(\'edit\')"]');
  if (editItem) editItem.style.display = canEdit ? 'flex' : 'none';
  menu.style.left = Math.min(e.clientX, window.innerWidth - 170) + 'px';
  menu.style.top = Math.min(e.clientY, window.innerHeight - 240) + 'px';
  menu.style.display = 'block';
}

function ctxAction(action) {
  document.getElementById('ctxMenu').style.display = 'none';
  if (!ctxTargetMsgId) return;
  const wrap = document.querySelector(`[data-msg-id="${ctxTargetMsgId}"]`);
  if (!wrap) return;
  if (action === 'reply') {
    replyTarget = { id: ctxTargetMsgId, text: wrap.dataset.msgText, senderName: wrap.dataset.senderName };
    document.getElementById('replyBarName').textContent = wrap.dataset.senderName || 'Sen';
    document.getElementById('replyBarText').textContent = wrap.dataset.msgText;
    document.getElementById('replyBar').style.display = 'flex';
    document.getElementById('msgInput').focus();
  } else if (action === 'copy') {
    navigator.clipboard?.writeText(wrap.dataset.msgText).then(() => showToast('Kopyalandı'));
  } else if (action === 'delete') {
    apiFetch(`/api/messages/${ctxTargetMsgId}`, { method: 'DELETE' }).then(() => {
      showToast('Mesaj silindi');
    }).catch(err => showToast(err.message));
  } else if (action === 'edit') {
    editTargetMsgId = ctxTargetMsgId;
    document.getElementById('editMessageText').value = wrap.dataset.msgText || '';
    showModal('editMessageModal');
    setTimeout(() => document.getElementById('editMessageText').focus(), 50);
  } else if (action === 'forward') {
    showToast('İletme özelliği yakında!');
  }
}

async function reactToMsg(emoji, messageId = '', event = null) {
  event?.stopPropagation();
  const targetId = messageId || event?.target?.closest('.msg-wrap')?.dataset.msgId || ctxTargetMsgId;
  if (!targetId || !REACTION_EMOJIS.includes(emoji)) return;
  document.getElementById('ctxMenu').style.display = 'none';
  try {
    const res = await apiFetch(`/api/messages/${targetId}/reactions`, {
      method: 'POST',
      body: JSON.stringify({ emoji })
    });
    updateMessageReactions(targetId, res.reactions);
  } catch (err) { showToast(err.message); }
}

async function submitEditMessage() {
  const text = document.getElementById('editMessageText').value.trim();
  if (!editTargetMsgId || !text) return showToast('Mesaj boş olamaz');
  try {
    const res = await apiFetch(`/api/messages/${editTargetMsgId}`, {
      method: 'PUT',
      body: JSON.stringify({ text })
    });
    updateMessageText(editTargetMsgId, res.text, res.editedAt);
    closeModal();
    showToast('Mesaj güncellendi');
  } catch (err) { showToast(err.message); }
}

function cancelReply() {
  replyTarget = null;
  document.getElementById('replyBar').style.display = 'none';
}

/* ══════════════════════════════════
   EMOJİ PİCKER
══════════════════════════════════ */
function buildEmojiPicker() {
  const el = document.getElementById('emojiPicker');
  el.innerHTML = '<div class="emoji-grid">' + EMOJIS.map(e =>
    `<button class="emoji-btn" onclick="insertEmoji('${e}')">${e}</button>`).join('') + '</div>';
}

function toggleEmojiPicker() {
  const p = document.getElementById('emojiPicker');
  p.style.display = p.style.display === 'none' ? 'block' : 'none';
}

function insertEmoji(e) {
  const inp = document.getElementById('msgInput');
  inp.value += e; inp.focus();
  handleMsgInput(inp);
}

/* ══════════════════════════════════
   DOSYA YÜKLEME
══════════════════════════════════ */
function triggerFileUpload() { document.getElementById('fileInput').click(); }

async function uploadFile(input) {
  const file = input.files[0]; if (!file) return;
  const fd = new FormData(); fd.append('file', file);
  showToast('Dosya yükleniyor...');
  try {
    const res = await fetch('/api/upload', { method: 'POST', headers: { 'Authorization': 'Bearer ' + token() }, body: fd });
    const data = await res.json();
    if (data.url) {
      socket.emit('message:send', { chatId: currentChatId, text: data.name, mediaUrl: data.url, mediaType: data.type }, (ack) => {
        if (ack?.error) showToast(ack.error);
      });
      showToast('Dosya gönderildi');
    }
  } catch { showToast('Yükleme başarısız'); }
  input.value = '';
}

function openImage(url) {
  const ov = document.createElement('div');
  ov.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.9);display:flex;align-items:center;justify-content:center;z-index:9999;cursor:zoom-out;';
  ov.innerHTML = `<img src="${url}" style="max-width:90vw;max-height:90vh;border-radius:8px;">`;
  ov.onclick = () => document.body.removeChild(ov);
  document.body.appendChild(ov);
}

/* ══════════════════════════════════
   KULLANICI ARAMA (sidebar)
══════════════════════════════════ */
let searchTimer;
function searchUsers(q) {
  clearTimeout(searchTimer);
  const clearBtn = document.getElementById('searchClearBtn');
  clearBtn.style.display = q ? 'block' : 'none';
  if (!q) { document.getElementById('searchResults').style.display = 'none'; return; }
  searchTimer = setTimeout(async () => {
    try {
      const users = await apiFetch(`/api/auth/search?q=${encodeURIComponent(q)}`);
      const el = document.getElementById('searchResults');
      if (!users.length) { el.innerHTML = '<div style="padding:12px 14px;font-size:13px;color:var(--text2);">Kullanıcı bulunamadı</div>'; el.style.display = 'block'; return; }
      el.innerHTML = users.map(u => `
        <div class="search-result-item" onclick="startChatWith('${u.id}')">
          <div class="av-sm" style="background:${u.avatar_url ? '#111827' : (u.avatar_color || colorFor(u.username))}">${avatarInner(u.display_name, u.avatar_url)}</div>
          <div><div style="font-size:14px;font-weight:600">${escHtml(u.display_name)}</div><div style="font-size:12px;color:var(--text2)">@${u.username}</div></div>
          ${u.is_online ? '<span style="margin-left:auto;width:8px;height:8px;background:var(--accent);border-radius:50%;display:block;"></span>' : ''}
        </div>`).join('');
      el.style.display = 'block';
    } catch {}
  }, 300);
}

function clearSearch() {
  document.getElementById('searchInput').value = '';
  document.getElementById('searchResults').style.display = 'none';
  document.getElementById('searchClearBtn').style.display = 'none';
}

function startChatWith(userId) {
  clearSearch();
  socket.emit('chat:create', { targetUserId: userId }, async ({ chatId, error }) => {
    if (error) { showToast(error); return; }
    await loadChats();
    openChat(chatId);
  });
}

/* ══════════════════════════════════
   YENİ SOHBET MODAL
══════════════════════════════════ */
function openNewChat() {
  document.getElementById('newChatSearch').value = '';
  document.getElementById('newChatResults').innerHTML = '';
  showModal('newChatModal');
}

let newChatTimer;
function searchForNewChat(q) {
  clearTimeout(newChatTimer);
  if (!q) { document.getElementById('newChatResults').innerHTML = ''; return; }
  newChatTimer = setTimeout(async () => {
    try {
      const users = await apiFetch(`/api/auth/search?q=${encodeURIComponent(q)}`);
      document.getElementById('newChatResults').innerHTML = users.length
        ? users.map(u => `<div class="result-item" onclick="startChatFromModal('${u.id}')">
            <div class="av-sm" style="background:${u.avatar_url ? '#111827' : (u.avatar_color || colorFor(u.username))}">${avatarInner(u.display_name, u.avatar_url)}</div>
            <div class="result-info"><div class="ri-name">${escHtml(u.display_name)}</div><div class="ri-user">@${u.username}</div></div>
          </div>`).join('')
        : '<div style="padding:12px;color:var(--text2);font-size:13px;">Kullanıcı bulunamadı</div>';
    } catch {}
  }, 300);
}

function startChatFromModal(userId) {
  closeModal();
  socket.emit('chat:create', { targetUserId: userId }, async ({ chatId, error }) => {
    if (error) { showToast(error); return; }
    await loadChats();
    openChat(chatId);
  });
}

/* ══════════════════════════════════
   GRUP OLUŞTUR
══════════════════════════════════ */
function openCreateGroup() {
  groupMemberIds = new Set();
  document.getElementById('groupNameInput').value = '';
  document.getElementById('groupMemberSearch').value = '';
  document.getElementById('groupMemberResults').innerHTML = '';
  document.getElementById('selectedMembers').innerHTML = '';
  showModal('createGroupModal');
}

let groupSearchTimer;
function searchGroupMembers(q) {
  clearTimeout(groupSearchTimer);
  if (!q) { document.getElementById('groupMemberResults').innerHTML = ''; return; }
  groupSearchTimer = setTimeout(async () => {
    try {
      const users = await apiFetch(`/api/auth/search?q=${encodeURIComponent(q)}`);
      document.getElementById('groupMemberResults').innerHTML = users.map(u => `
        <div class="result-item" onclick="addGroupMember('${u.id}','${escAttr(u.display_name)}')">
          <div class="av-sm" style="background:${u.avatar_url ? '#111827' : (u.avatar_color || colorFor(u.username))}">${avatarInner(u.display_name, u.avatar_url)}</div>
          <div class="result-info"><div class="ri-name">${escHtml(u.display_name)}</div><div class="ri-user">@${u.username}</div></div>
        </div>`).join('');
    } catch {}
  }, 300);
}

function addGroupMember(id, name) {
  if (groupMemberIds.has(id)) return;
  groupMemberIds.add(id);
  const chip = document.createElement('div');
  chip.className = 'selected-chip'; chip.dataset.uid = id;
  chip.innerHTML = `${escHtml(name)} <button onclick="removeGroupMember('${id}',this.parentElement)">×</button>`;
  document.getElementById('selectedMembers').appendChild(chip);
}

function removeGroupMember(id, el) { groupMemberIds.delete(id); el.remove(); }

function createGroup() {
  const name = document.getElementById('groupNameInput').value.trim();
  if (!name) { showToast('Grup adı gir'); return; }
  if (!groupMemberIds.size) { showToast('En az 1 üye ekle'); return; }
  socket.emit('group:create', { name, memberIds: [...groupMemberIds] }, async ({ chatId, error }) => {
    if (error) { showToast(error); return; }
    closeModal();
    await loadChats();
    openChat(chatId);
    showToast('Grup oluşturuldu!');
  });
}

/* ══════════════════════════════════
   DURUM
══════════════════════════════════ */
async function loadStatuses() {
  try {
    const statuses = await apiFetch('/api/statuses');
    const el = document.getElementById('statusList');
    if (!statuses.length) { el.innerHTML = '<p style="color:var(--text2);font-size:13px;">Henüz durum yok</p>'; return; }
    el.innerHTML = statuses.map(s => {
      const name = s.display_name || s.username;
      const isMine = s.user_id === currentUser.id;
      return `
      <div class="status-item" onclick="openStatusViewer('${s.id}')">
        <div class="status-ring-wrap ${s.seen || isMine ? 'seen' : 'unseen'}">
          <div class="status-ring-av" style="background:${s.avatar_url ? '#111827' : (s.avatar_color || colorFor(name))}">${avatarInner(name, s.avatar_url)}</div>
        </div>
        <div class="status-sname">${escHtml(isMine ? 'Sen' : name.split(' ')[0])}</div>
        <div class="status-stime">${timeStr(s.created_at)}</div>
      </div>`; }).join('');
  } catch {}
}

async function openStatusViewer(statusId) {
  try {
    const statuses = await apiFetch('/api/statuses');
    const status = statuses.find(s => s.id === statusId);
    if (!status) return;
    await apiFetch(`/api/statuses/${statusId}/view`, { method: 'POST' }).catch(() => {});
    let views = [];
    if (status.user_id === currentUser.id) {
      views = await apiFetch(`/api/statuses/${statusId}/views`).catch(() => []);
    }
    const name = status.user_id === currentUser.id ? 'Sen' : status.display_name;
    document.getElementById('statusViewerBody').innerHTML = `
      <div class="status-big">${status.emoji || '•'}</div>
      <h2>${escHtml(name)}</h2>
      <p>${escHtml(status.text || '')}</p>
      <span>${new Date(status.created_at).toLocaleString('tr-TR')}</span>
      ${status.user_id === currentUser.id ? `<div class="status-views"><strong>Görüntüleyenler (${views.length})</strong>${views.map(v => `<div>${escHtml(v.display_name)} · ${timeStr(v.viewed_at)}</div>`).join('') || '<div>Henüz görüntüleyen yok</div>'}</div>` : ''}
    `;
    showModal('statusViewerModal');
    loadStatuses();
  } catch (err) { showToast(err.message); }
}

function updateStatus() {
  selectedStatusEmoji = '';
  document.getElementById('statusTextInput').value = '';
  const opts = document.getElementById('statusEmojiOptions');
  opts.innerHTML = STATUS_EMOJIS.map(e => `<button class="emoji-opt" onclick="selectStatusEmoji('${e}',this)">${e}</button>`).join('');
  showModal('statusModal');
}

function selectStatusEmoji(e, btn) {
  selectedStatusEmoji = e;
  document.querySelectorAll('.emoji-opt').forEach(b => b.classList.remove('selected'));
  btn.classList.add('selected');
}

function submitStatus() {
  const text = document.getElementById('statusTextInput').value.trim();
  if (!text && !selectedStatusEmoji) { showToast('Bir şeyler yaz ya da emoji seç'); return; }
  socket.emit('status:update', { text, emoji: selectedStatusEmoji });
  document.getElementById('myStatusText').textContent = (selectedStatusEmoji ? selectedStatusEmoji + ' ' : '') + (text || '');
  closeModal();
  setTimeout(loadStatuses, 300);
  showToast('Durum güncellendi!');
}

/* ══════════════════════════════════
   PROFİL
══════════════════════════════════ */
function openProfile() {
  pendingAvatarUrl = currentUser.avatarUrl || '';
  document.getElementById('profileDisplayName').value = currentUser.displayName || '';
  document.getElementById('profileBio').value = currentUser.bio || '';
  document.getElementById('profileStatus').value = currentUser.profileStatus || '';
  document.getElementById('profileAvatarColor').value = currentUser.avatarColor || '#6D5DF6';
  document.getElementById('profileTheme').value = currentUser.profileTheme || 'light';
  document.getElementById('profileWallpaper').value = currentUser.profileWallpaper || 'dots';
  document.getElementById('profileBubbleStyle').value = currentUser.profileBubbleStyle || 'soft';
  document.getElementById('profileFontScale').value = currentUser.profileFontScale || 'normal';
  document.getElementById('profileAccent').value = currentUser.profileAccent || '#6D5DF6';
  const av = document.getElementById('profileAvatarLarge');
  setAvatar(av, currentUser.displayName || currentUser.username, currentUser.avatarColor, pendingAvatarUrl);
  showModal('profileModal');
}

async function uploadAvatar(input) {
  const file = input.files[0]; if (!file) return;
  const fd = new FormData(); fd.append('file', file);
  showToast('Profil resmi yükleniyor...');
  try {
    const res = await fetch('/api/upload/avatar', { method: 'POST', headers: { 'Authorization': 'Bearer ' + token() }, body: fd });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Yükleme başarısız');
    pendingAvatarUrl = data.url;
    setAvatar(document.getElementById('profileAvatarLarge'), document.getElementById('profileDisplayName').value || currentUser.username, document.getElementById('profileAvatarColor').value, pendingAvatarUrl);
    showToast('Profil resmi hazır');
  } catch (err) { showToast(err.message); }
  input.value = '';
}

async function saveProfile() {
  const displayName = document.getElementById('profileDisplayName').value.trim();
  const bio = document.getElementById('profileBio').value.trim();
  const avatarColor = document.getElementById('profileAvatarColor').value;
  const profileStatus = document.getElementById('profileStatus').value.trim();
  const profileTheme = document.getElementById('profileTheme').value;
  const profileWallpaper = document.getElementById('profileWallpaper').value;
  const profileBubbleStyle = document.getElementById('profileBubbleStyle').value;
  const profileFontScale = document.getElementById('profileFontScale').value;
  const profileAccent = document.getElementById('profileAccent').value;
  try {
    const res = await apiFetch('/api/auth/profile', {
      method: 'PUT',
      body: JSON.stringify({ displayName, bio, avatarUrl: pendingAvatarUrl, avatarColor, profileStatus, profileTheme, profileWallpaper, profileBubbleStyle, profileFontScale, profileAccent })
    });
    currentUser = res.user;
    localStorage.setItem('user', JSON.stringify(currentUser));
    applyProfilePrefs(currentUser);
    setAvatar(document.getElementById('myAvatarBtn'), currentUser.displayName || currentUser.username, currentUser.avatarColor, currentUser.avatarUrl);
    closeModal(); showToast('Profil güncellendi');
  } catch (err) { showToast(err.message); }
}

/* ══════════════════════════════════
   SOHBET MENÜSÜ
══════════════════════════════════ */
function openChatMenu(e) {
  e?.stopPropagation();
  const menu = document.getElementById('chatCtxMenu');
  const rect = e?.currentTarget?.getBoundingClientRect();
  const width = 190;
  const left = rect ? Math.min(rect.right - width, window.innerWidth - width - 8) : window.innerWidth - width - 14;
  const top = rect ? Math.min(rect.bottom + 8, window.innerHeight - 230) : 56;
  menu.style.left = Math.max(8, left) + 'px';
  menu.style.top = Math.max(8, top) + 'px';
  menu.style.right = 'auto';
  menu.style.display = 'block';
}

async function muteChat() {
  document.getElementById('chatCtxMenu').style.display = 'none';
  if (!currentChatId) return;
  const res = await apiFetch(`/api/chats/${currentChatId}/mute`, { method: 'POST' });
  showToast(res.muted ? 'Sohbet susturuldu' : 'Sohbet açıldı');
}

async function deleteChat() {
  document.getElementById('chatCtxMenu').style.display = 'none';
  if (!confirm('Sohbetten çıkmak istediğine emin misin?')) return;
  await apiFetch(`/api/chats/${currentChatId}`, { method: 'DELETE' });
  currentChatId = null; currentChatData = null;
  document.getElementById('activeChat').style.display = 'none';
  document.getElementById('chatPlaceholder').style.display = 'flex';
  await loadChats();
  showToast('Sohbetten çıkıldı');
}

function searchInChat() {
  document.getElementById('chatCtxMenu').style.display = 'none';
  if (!currentChatId) return showToast('Önce bir sohbet seç');
  document.getElementById('chatSearchInput').value = '';
  document.getElementById('chatSearchResults').innerHTML = '<div class="empty-panel">Aramak istediğin kelimeyi yaz</div>';
  showModal('chatSearchModal');
  setTimeout(() => document.getElementById('chatSearchInput').focus(), 50);
}

function openChatInfo() {
  if (!currentChatData) return;
  document.getElementById('chatCtxMenu').style.display = 'none';
  const body = document.getElementById('chatInfoBody');
  if (currentChatData.is_group) {
    body.innerHTML = `
      <div class="info-hero">
        <div class="profile-avatar" style="background:${currentChatData.avatar_color || colorFor(currentChatData.name)}">${initials(currentChatData.name || '?')}</div>
        <h2>${escHtml(currentChatData.name || 'Grup')}</h2>
        <p>${currentChatData.type === 'announcement' ? 'JARVIS duyuru kanalı' : `${currentChatData.members?.length || 0} üye`}</p>
      </div>
      <div class="section-label">Üyeler</div>
      <div class="panel-list">${(currentChatData.members || []).map(memberRowHTML).join('')}</div>
    `;
  } else {
    const other = currentChatData.members?.find(m => m.id !== currentUser.id);
    const status = other?.is_online ? 'Çevrimiçi' : other?.last_seen ? 'Son görülme: ' + timeStr(other.last_seen) : 'Çevrimdışı';
    body.innerHTML = `
      <div class="info-hero">
        <div class="profile-avatar" style="background:${other?.avatar_url ? '#111827' : (other?.avatar_color || colorFor(other?.display_name || '?'))}">${avatarInner(other?.display_name, other?.avatar_url)}</div>
        <h2>${escHtml(other?.display_name || 'Kullanıcı')}</h2>
        <p>@${escHtml(other?.username || '')} · ${status}</p>
      </div>
      ${other?.bio ? `<div class="info-card"><strong>Biyografi</strong><span>${escHtml(other.bio)}</span></div>` : ''}
      <button class="btn-secondary" onclick="openMediaGallery()">Medya Galerisi</button>
      <button class="btn-danger" onclick="toggleBlockCurrentChat()" style="margin-top:0">${other?.blocked_by_me ? 'Engeli Kaldır' : 'Kullanıcıyı Engelle'}</button>
    `;
  }
  showModal('chatInfoModal');
}

function memberRowHTML(m) {
  return `<div class="member-row">
    <div class="av-sm" style="background:${m.avatar_url ? '#111827' : (m.avatar_color || colorFor(m.display_name || m.username))}">${avatarInner(m.display_name, m.avatar_url)}</div>
    <div><strong>${escHtml(m.display_name)}</strong><span>@${escHtml(m.username)} ${m.is_online ? '· çevrimiçi' : ''}</span></div>
    ${m.user_role === 'admin' ? '<em>Admin</em>' : ''}
  </div>`;
}

function runChatSearch(q) {
  clearTimeout(chatSearchTimer);
  const el = document.getElementById('chatSearchResults');
  if (!q.trim()) { el.innerHTML = '<div class="empty-panel">Aramak istediğin kelimeyi yaz</div>'; return; }
  chatSearchTimer = setTimeout(async () => {
    try {
      const results = await apiFetch(`/api/messages/${currentChatId}/search?q=${encodeURIComponent(q.trim())}`);
      el.innerHTML = results.length ? results.map(r => `
        <div class="search-hit" onclick="jumpToSearchResult('${r.id}')">
          <strong>${escHtml(r.sender_name)}</strong>
          <p>${escHtml(r.text)}</p>
          <span>${dateLabel(r.created_at)} · ${fullTime(r.created_at)}</span>
        </div>`).join('') : '<div class="empty-panel">Sonuç bulunamadı</div>';
    } catch (err) { el.innerHTML = `<div class="empty-panel">${escHtml(err.message)}</div>`; }
  }, 220);
}

async function jumpToSearchResult(messageId) {
  closeModal();
  let el = document.querySelector(`[data-msg-id="${messageId}"]`);
  if (!el) {
    showToast('Mesaj eski kayıtlarda, yukarıdan eski mesajları yükleyebilirsin');
    return;
  }
  scrollToMsg(messageId);
}

async function openMediaGallery() {
  if (!currentChatId) return showToast('Önce bir sohbet seç');
  document.getElementById('chatCtxMenu').style.display = 'none';
  const grid = document.getElementById('mediaGalleryGrid');
  grid.innerHTML = '<div class="empty-panel">Medya yükleniyor...</div>';
  showModal('mediaGalleryModal');
  try {
    const media = await apiFetch(`/api/messages/${currentChatId}/media`);
    grid.innerHTML = media.length ? media.map(item => {
      const isImage = item.media_type === 'image';
      return `<button class="media-card" onclick="${isImage ? `openImage('${escAttr(item.media_url)}')` : `window.open('${escAttr(item.media_url)}','_blank')`}">
        ${isImage ? `<img src="${escAttr(item.media_url)}" alt="">` : '<div class="file-tile">Dosya</div>'}
        <span>${escHtml(item.sender_name)} · ${timeStr(item.created_at)}</span>
      </button>`;
    }).join('') : '<div class="empty-panel">Bu sohbette henüz medya yok</div>';
  } catch (err) { grid.innerHTML = `<div class="empty-panel">${escHtml(err.message)}</div>`; }
}

async function toggleBlockCurrentChat() {
  document.getElementById('chatCtxMenu').style.display = 'none';
  if (!currentChatData || currentChatData.is_group) return;
  const other = currentChatData.members?.find(m => m.id !== currentUser.id);
  if (!other) return;
  try {
    if (other.blocked_by_me) {
      await apiFetch(`/api/auth/block/${other.id}`, { method: 'DELETE' });
      showToast('Engel kaldırıldı');
    } else {
      await apiFetch(`/api/auth/block/${other.id}`, { method: 'POST' });
      showToast('Kullanıcı engellendi');
    }
    currentChatData = await apiFetch(`/api/chats/${currentChatId}`);
    renderChatHeader(currentChatData);
    loadChats();
  } catch (err) { showToast(err.message); }
}

async function loadAdminDashboard() {
  if (currentUser?.role !== 'admin') return;
  try {
    const data = await apiFetch('/api/admin/dashboard');
    document.getElementById('adminStats').innerHTML = `
      <div><strong>${data.stats.users}</strong><span>Kullanıcı</span></div>
      <div><strong>${data.stats.online}</strong><span>Online</span></div>
      <div><strong>${data.stats.chats}</strong><span>Sohbet</span></div>
      <div><strong>${data.stats.messages}</strong><span>Mesaj</span></div>
    `;
    document.getElementById('adminUsers').innerHTML = data.users.map(u => `
      <div class="admin-user">
        <div class="av-sm" style="background:${u.avatar_url ? '#111827' : (u.avatar_color || colorFor(u.username))}">${avatarInner(u.display_name, u.avatar_url)}</div>
        <div><strong>${escHtml(u.display_name)}</strong><span>@${u.username} · ${u.role}</span></div>
        <button class="mini-btn" onclick="setUserRole('${u.id}','${u.role === 'admin' ? 'user' : 'admin'}')">${u.role === 'admin' ? 'User yap' : 'Admin yap'}</button>
      </div>`).join('');
  } catch (err) { showToast(err.message); }
}

async function sendAnnouncement() {
  const input = document.getElementById('announcementInput');
  const text = input.value.trim();
  if (!text) return showToast('Duyuru metni yaz');
  try {
    const res = await apiFetch('/api/admin/announcement', { method: 'POST', body: JSON.stringify({ text }) });
    input.value = '';
    await loadChats();
    openChat(res.chatId);
    showToast('JARVIS duyurusu yayınlandı');
  } catch (err) { showToast(err.message); }
}

async function setUserRole(userId, role) {
  await apiFetch(`/api/admin/users/${userId}/role`, { method: 'POST', body: JSON.stringify({ role }) });
  loadAdminDashboard();
}

/* ══════════════════════════════════
   MODAL SİSTEMİ
══════════════════════════════════ */
function showModal(id) {
  document.getElementById('modalOverlay').style.display = 'block';
  document.getElementById(id).style.display = 'block';
}

function closeModal() {
  document.getElementById('modalOverlay').style.display = 'none';
  ['newChatModal','createGroupModal','statusModal','profileModal','statusViewerModal','chatSearchModal','chatInfoModal','mediaGalleryModal','editMessageModal'].forEach(id => {
    document.getElementById(id).style.display = 'none';
  });
  editTargetMsgId = null;
}

/* ══════════════════════════════════
   SEKME GEÇİŞ
══════════════════════════════════ */
function switchTab(tab, btn) {
  document.querySelectorAll('.stab').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
  document.querySelectorAll('.tab-content').forEach(el => el.classList.remove('active'));
  const content = document.getElementById('tab-' + tab);
  if (content) content.classList.add('active');
  if (tab === 'status') loadStatuses();
  if (tab === 'admin') loadAdminDashboard();
}

/* ══════════════════════════════════
   MOBİL
══════════════════════════════════ */
function mobileBack() {
  document.getElementById('activeChat').style.display = 'none';
  document.getElementById('chatPlaceholder').style.display = 'flex';
  document.getElementById('sidebar').classList.remove('hidden');
  currentChatId = null;
}

/* ══════════════════════════════════
   HTML ESCAPE
══════════════════════════════════ */
function escHtml(s) {
  return String(s || '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}
function escAttr(s) {
  return String(s || '').replace(/'/g,"\\'");
}

/* ══════════════════════════════════
   GLOBAL EVENT LİSTENERS
══════════════════════════════════ */
document.addEventListener('click', e => {
  if (!e.target.closest('#ctxMenu')) document.getElementById('ctxMenu').style.display = 'none';
  if (!e.target.closest('#chatCtxMenu')) document.getElementById('chatCtxMenu').style.display = 'none';
  if (!e.target.closest('.emoji-picker') && !e.target.closest('.icon-btn')) document.getElementById('emojiPicker').style.display = 'none';
});

/* ══════════════════════════════════
   BAŞLAT
══════════════════════════════════ */
const savedUser = localStorage.getItem('user');
const savedToken = localStorage.getItem('token');
if (savedUser && savedToken) {
  startApp(JSON.parse(savedUser));
}
