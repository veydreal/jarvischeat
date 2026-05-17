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

const EMOJIS = ['😀','😂','😍','🥰','😎','🤔','😅','😭','🤣','😊',
  '👍','👋','🙏','❤️','🔥','✨','🎉','👏','💪','🤝',
  '😆','🥳','💯','🫶','😄','😉','🤩','🥺','😤','😴',
  '🌟','🎵','🍕','☕','🌈','🐶','🐱','🦋','⚡','🎮'];

const STATUS_EMOJIS = ['😊','💼','🎵','📚','🏃','🌙','✈️','🏠','❤️','😴','🎉','🍽️'];

/* ── UTILS ── */
function colorFor(s) {
  const colors = ['#1DB954','#e67e22','#9b59b6','#2980b9','#e74c3c','#16a085','#d35400','#e91e63','#00897b','#f57c00'];
  let h = 0; for (const c of s) h = (c.charCodeAt(0) + h * 37) & 0x7fffffff;
  return colors[h % colors.length];
}
function initials(n) { return n.split(' ').map(w => w[0]).join('').toUpperCase().slice(0, 2); }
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
function showToast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg; t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2800);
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
  document.getElementById('authScreen').style.display = 'none';
  document.getElementById('app').style.display = 'flex';
  const av = document.getElementById('myAvatarBtn');
  av.textContent = initials(user.displayName || user.username);
  av.style.background = user.avatarColor || colorFor(user.username);
  initSocket();
  loadChats();
  loadStatuses();
  buildEmojiPicker();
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
    updateChatInList(msg.chatId, msg.text, msg.createdAt, msg.sender?.id !== currentUser.id);
  });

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
  const active = c.id === currentChatId ? ' active' : '';
  const onlineDot = (!c.is_group && c.is_online) ? '<span class="online-dot"></span>' : '';
  const groupBadge = c.is_group ? `<span class="group-badge"><svg viewBox="0 0 24 24"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg></span>` : '';
  const unread = c.unread_count > 0 ? `<span class="unread-badge">${c.unread_count}</span>` : '';
  const preview = c.last_message ? (c.last_message.length > 36 ? c.last_message.slice(0, 36) + '…' : c.last_message) : '';
  return `<div class="chat-item${active}" onclick="openChat('${c.id}')" data-chat-id="${c.id}">
    <div class="av" style="background:${color}">${initials(name)}${onlineDot}${groupBadge}</div>
    <div class="ci">
      <div class="ci-top">
        <div class="ci-name">${escHtml(name)}</div>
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
  } else {
    const other = chat.members?.find(m => m.id !== currentUser.id);
    name = other?.display_name || other?.username || 'Kullanıcı';
    color = other?.avatar_color || colorFor(name);
    status = other?.is_online ? 'Çevrimiçi' : other?.last_seen ? 'Son görülme: ' + timeStr(other.last_seen) : '';
  }
  const av = document.getElementById('chatAv');
  av.textContent = initials(name); av.style.background = color;
  document.getElementById('chatName').textContent = name;
  const statusEl = document.getElementById('chatStatus');
  statusEl.textContent = status;
  statusEl.className = 'chat-header-status' + (status === 'Çevrimiçi' ? '' : ' offline');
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
  let receipt = '';
  if (isMe) {
    receipt = `<span class="read-receipt delivered"><svg viewBox="0 0 24 24"><polyline points="20 6 9 17 4 12"/></svg></span>`;
  }
  inner += `<div class="bubble-meta"><span class="bubble-time">${t}</span>${receipt}</div>`;

  wrap.innerHTML = inner;
  return wrap;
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
    created_at: msg.createdAt, is_deleted: 0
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

function scrollToMsg(msgId) {
  const el = document.querySelector(`[data-msg-id="${msgId}"]`);
  if (el) { el.scrollIntoView({ behavior: 'smooth', block: 'center' }); el.style.background = 'rgba(29,185,84,.12)'; setTimeout(() => el.style.background = '', 1500); }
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
  if (!text || !currentChatId) return;
  const tempId = 'tmp_' + Date.now();
  socket.emit('message:send', { chatId: currentChatId, text, replyToId: replyTarget?.id || null, tempId });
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
  menu.style.left = Math.min(e.clientX, window.innerWidth - 170) + 'px';
  menu.style.top = Math.min(e.clientY, window.innerHeight - 180) + 'px';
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
      const b = wrap.querySelector('.bubble');
      if (b) { b.className = 'bubble deleted'; b.textContent = 'Bu mesaj silindi'; }
      showToast('Mesaj silindi');
    }).catch(err => showToast(err.message));
  } else if (action === 'forward') {
    showToast('İletme özelliği yakında!');
  }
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
      socket.emit('message:send', { chatId: currentChatId, text: data.name, mediaUrl: data.url, mediaType: data.type });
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
          <div class="av-sm" style="background:${u.avatar_color || colorFor(u.username)}">${initials(u.display_name)}</div>
          <div><div style="font-size:14px;font-weight:600">${escHtml(u.display_name)}</div><div style="font-size:12px;color:var(--text2)">@${u.username}</div></div>
          ${u.is_online ? '<span style="margin-left:auto;width:8px;height:8px;background:#4CAF50;border-radius:50%;display:block;"></span>' : ''}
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
            <div class="av-sm" style="background:${u.avatar_color || colorFor(u.username)}">${initials(u.display_name)}</div>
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
          <div class="av-sm" style="background:${u.avatar_color || colorFor(u.username)}">${initials(u.display_name)}</div>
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
  // Gerçek arkadaş listesinden durum verisi
  try {
    const users = chats.filter(c => !c.is_group && c.other_user_id).slice(0, 10).map(c => ({
      id: c.other_user_id, name: c.display_name, color: c.display_color, is_online: c.is_online
    }));
    const el = document.getElementById('statusList');
    if (!users.length) { el.innerHTML = '<p style="color:var(--text2);font-size:13px;">Henüz kontakt yok</p>'; return; }
    el.innerHTML = users.map(u => `
      <div class="status-item" onclick="showToast('${escAttr(u.name)} durumu görüntülendi')">
        <div class="status-ring-wrap ${u.is_online ? 'unseen' : 'seen'}">
          <div class="status-ring-av" style="background:${u.color || colorFor(u.name)}">${initials(u.name)}</div>
        </div>
        <div class="status-sname">${escHtml(u.name.split(' ')[0])}</div>
        <div class="status-stime">${u.is_online ? 'Çevrimiçi' : 'Bugün'}</div>
      </div>`).join('');
  } catch {}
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
  showToast('Durum güncellendi!');
}

/* ══════════════════════════════════
   PROFİL
══════════════════════════════════ */
function openProfile() {
  document.getElementById('profileDisplayName').value = currentUser.displayName || '';
  document.getElementById('profileBio').value = currentUser.bio || '';
  const av = document.getElementById('profileAvatarLarge');
  av.textContent = initials(currentUser.displayName || currentUser.username);
  av.style.background = currentUser.avatarColor || colorFor(currentUser.username);
  showModal('profileModal');
}

async function saveProfile() {
  const displayName = document.getElementById('profileDisplayName').value.trim();
  const bio = document.getElementById('profileBio').value.trim();
  try {
    await apiFetch('/api/auth/profile', { method: 'PUT', body: JSON.stringify({ displayName, bio }) });
    currentUser.displayName = displayName; currentUser.bio = bio;
    localStorage.setItem('user', JSON.stringify(currentUser));
    document.getElementById('myAvatarBtn').textContent = initials(displayName || currentUser.username);
    closeModal(); showToast('Profil güncellendi');
  } catch (err) { showToast(err.message); }
}

/* ══════════════════════════════════
   SOHBET MENÜSÜ
══════════════════════════════════ */
function openChatMenu(e) {
  const menu = document.getElementById('chatCtxMenu');
  menu.style.right = '14px'; menu.style.top = '56px'; menu.style.left = 'auto';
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
  showToast('Sohbet içi arama yakında!');
}

function openChatInfo() {
  if (!currentChatData) return;
  if (currentChatData.is_group) {
    const names = currentChatData.members?.map(m => m.display_name).join(', ');
    showToast('Üyeler: ' + names);
  } else {
    const other = currentChatData.members?.find(m => m.id !== currentUser.id);
    showToast(other?.display_name + ' | @' + other?.username);
  }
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
  ['newChatModal','createGroupModal','statusModal','profileModal'].forEach(id => {
    document.getElementById(id).style.display = 'none';
  });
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
