(() => {
'use strict';
const BACKEND = 'https://noble-ai-13ol.onrender.com';
const $ = id => document.getElementById(id);
const MODELS = {go: {name: 'Noble Go'}, runs: {name: 'Noble Runs'}, lightning: {name: 'Noble 5.5 Lightning'}};
const K = {chats: 'noble.chats.v1', set: 'noble.settings.v1', pro: 'noble.pro.v1', act: 'noble.active.v1', model: 'noble.model.v1', mem: 'noble.memory.v1'};
const load = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v ?? d; } catch { return d; } };
const store = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { toast('Storage is full or blocked — changes may not persist.'); return false; } };
const safe = fn => { try { fn(); } catch (e) { console.error(e); } };

/* ---------- state (sanitised on load) ---------- */
const cleanChats = raw => (Array.isArray(raw) ? raw : []).filter(c => c && typeof c.id === 'string' && Array.isArray(c.messages)).map(c => ({
  id: c.id, title: String(c.title || 'New chat').slice(0, 60), created: +c.created || Date.now(),
  messages: c.messages.filter(m => m && typeof m.content === 'string' && (m.role === 'user' || m.role === 'assistant')).map(m => ({
    role: m.role, content: m.content, time: +m.time || Date.now(), model: MODELS[m.model] ? m.model : undefined,
    files: Array.isArray(m.files) ? m.files.filter(f => f && typeof f.name === 'string').map(f => ({name: f.name, size: +f.size || 0})) : []}))}));
let chats = cleanChats(load(K.chats, []));
const defaults = {theme: 'dark', accent: '#8b5cf6', name: 'Guest', user: 'noble', avatar: '', pers: 'balanced', enter: true, speak: false, rate: 1, voice: '', memory: true, xmas: true};
let settings = Object.assign({}, defaults, load(K.set, {}));
if (!/^#[\da-f]{6}$/i.test(settings.accent)) settings.accent = defaults.accent;
if (settings.theme !== 'light') settings.theme = 'dark';
if (typeof settings.lite !== 'boolean') settings.lite = matchMedia('(max-width:820px)').matches || (navigator.hardwareConcurrency || 8) <= 4 || (navigator.deviceMemory || 8) <= 4;
let proConfirmed = load(K.pro, false) === true;
const rawMem = load(K.mem, []);
let memories = (Array.isArray(rawMem) ? rawMem : []).filter(m => m && typeof m.text === 'string' && typeof m.id === 'string').slice(0, 50);
let activeId = load(K.act, null);
let model = MODELS[load(K.model, 'go')] ? load(K.model, 'go') : 'go';
let attachments = [], busy = false, showAll = false, recog = null, ampStop = null, overlayOpen = false, freshTime = 0, accRgb = '139,92,246';
let reqCtl = null, userStopped = false, speaking = false;

const uid = () => 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const active = () => chats.find(c => c.id === activeId);
const byId = id => chats.find(c => c.id === id);
const saveChats = () => { store(K.chats, chats); store(K.act, activeId); };
function toast(t) { const el = $('toast'); if (!el) return; el.textContent = t; el.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove('show'), 3200); }
const esc = s => String(s).replace(/[&<>"']/g, m => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[m]));
const fmtSize = b => b < 1024 ? b + ' B' : b < 1048576 ? (b / 1024).toFixed(1) + ' KB' : (b / 1048576).toFixed(1) + ' MB';
const fmtTime = t => new Date(t).toLocaleTimeString([], {hour: '2-digit', minute: '2-digit'});
const hexRgb = h => { const m = /^#?([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(h); return m ? [1, 2, 3].map(i => parseInt(m[i], 16)).join(',') : '139,92,246'; };

/* ---------- markdown + highlight ---------- */
function highlight(code) {
  const KW = /\b(function|const|let|var|return|if|else|for|while|class|import|from|export|def|print|async|await|new|try|catch|public|private|static|void|int|true|false|null|None)\b/g;
  return esc(code).replace(/(\/\/.*|#.*)$/gm, '<span class="c">$1</span>')
    .replace(/(&quot;.*?&quot;|&#39;.*?&#39;)/g, '<span class="s">$1</span>')
    .replace(/\b(\d+)\b/g, '<span class="n">$1</span>').replace(KW, '<span class="k">$1</span>');
}
function md(text) {
  const blocks = [];
  let t = text.replace(/```(\w*)\n?([\s\S]*?)```/g, (_, l, c) => { blocks.push(`<pre><code>${highlight(c.replace(/\n$/, ''))}</code></pre>`); return `\u0000${blocks.length - 1}\u0000`; });
  t = esc(t).replace(/`([^`\n]+)`/g, '<code>$1</code>').replace(/\*\*([^*\n]+)\*\*/g, '<b>$1</b>')
    .replace(/(^|\s)\*([^*\n]+)\*/g, '$1<i>$2</i>').replace(/^#{1,3} (.+)$/gm, '<b>$1</b>')
    .replace(/^[-*] (.+)$/gm, '• $1').replace(/\n/g, '<br>');
  return t.replace(/\u0000(\d+)\u0000/g, (_, i) => blocks[+i]);
}

/* ---------- memory ---------- */
const saveMem = () => store(K.mem, memories);
function renderMem() {
  $('memList').innerHTML = memories.length
    ? memories.map(m => `<div class="chip">${esc(m.text)}<button data-act="mem-del" data-id="${esc(m.id)}" aria-label="Delete">✕</button></div>`).join('')
    : '<small class="empty">Nothing remembered yet.</small>';
}
function addMem(text) {
  text = String(text).trim().slice(0, 200); if (!text) return false;
  if (memories.length >= 50) { toast('Memory is full (50). Delete something first.'); return false; }
  memories.push({id: uid(), text, time: Date.now()}); saveMem(); renderMem(); return true;
}
  /* ---------- modals / dialog / dropdowns ---------- */
let dlgResolve = null;
function openModal(id) { closeSidebar(); closeDDs(); const m = $(id); m.classList.add('open'); m.setAttribute('aria-hidden', 'false'); }
function closeModal(id) { const m = $(id); m.classList.remove('open'); m.setAttribute('aria-hidden', 'true'); if (id === 'dlg') endDlg(null); }
function endDlg(v) { if (!dlgResolve) return; const r = dlgResolve; dlgResolve = null; closeModal('dlg'); r(v); }
function ask({title, text = '', input = null, ok = 'OK', danger = false}) {
  if (dlgResolve) endDlg(null);
  return new Promise(res => {
    dlgResolve = res; $('dlgTitle').textContent = title; $('dlgText').textContent = text;
    const i = $('dlgInput'); i.hidden = input === null; i.value = input ?? '';
    $('dlgOk').textContent = ok; $('dlgOk').classList.toggle('danger', danger);
    openModal('dlg'); if (input !== null) setTimeout(() => { i.focus(); i.select(); }, 280);
  });
}
const closeDDs = () => document.querySelectorAll('.dd.open').forEach(d => d.classList.remove('open'));
function toggleDD(id) { const d = $(id), was = d.classList.contains('open'); closeDDs(); d.classList.toggle('open', !was); }

/* ---------- sidebar ---------- */
const isMobile = () => matchMedia('(max-width:820px)').matches;
function setSidebar(open) {
  if (isMobile()) { $('sidebar').classList.toggle('open', open); $('backdrop').classList.toggle('show', open); }
  else $('app').classList.toggle('collapsed', !open);
}
const sidebarOpen = () => isMobile() ? $('sidebar').classList.contains('open') : !$('app').classList.contains('collapsed');
const closeSidebar = () => { if (isMobile()) setSidebar(false); };

/* ---------- settings ---------- */
function applySettings() {
  const root = document.documentElement;
  accRgb = hexRgb(settings.accent);
  root.dataset.theme = settings.theme; root.style.setProperty('--accent', settings.accent); root.style.setProperty('--acc-rgb', accRgb);
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', settings.theme === 'light' ? '#f2f3fb' : '#060a18');
  $('profName').textContent = settings.name || 'Guest'; $('profUser').textContent = '@' + (settings.user || 'noble');
  $('avatarImg').src = settings.avatar || 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="38" height="38"><rect width="38" height="38" fill="${settings.accent}"/><text x="19" y="26" font-size="20" text-anchor="middle" fill="#fff" font-family="sans-serif">${esc((settings.name || 'G')[0].toUpperCase())}</text></svg>`);
  $('setAccent').value = settings.accent; $('setName').value = settings.name; $('setUser').value = settings.user;
  $('setPers').value = settings.pers; $('setEnter').checked = !!settings.enter; $('setAutoSpeak').checked = !!settings.speak; $('setRate').value = settings.rate;
  $('setMemory').checked = !!settings.memory;
  document.documentElement.classList.toggle('lite', !!settings.lite); if ($('setLite')) $('setLite').checked = !!settings.lite;
  document.body.classList.toggle('xmas', !!settings.xmas); if ($('setXmas')) $('setXmas').checked = !!settings.xmas;
  document.querySelectorAll('[data-act=theme]').forEach(b => b.classList.toggle('on', b.dataset.v === settings.theme));
  document.querySelectorAll('[data-act=accent]').forEach(b => b.classList.toggle('on', b.dataset.color === settings.accent));
}
const saveSettings = () => { store(K.set, settings); applySettings(); };
function fillVoices() {
  const sel = $('setVoice');
  if (!('speechSynthesis' in window)) { sel.innerHTML = '<option value="">Not supported</option>'; return; }
  sel.innerHTML = '<option value="">Auto</option>' + speechSynthesis.getVoices().map(v => `<option value="${esc(v.name)}">${esc(v.name)} (${esc(v.lang)})</option>`).join('');
  sel.value = settings.voice;
}

/* ---------- model ---------- */
function syncModel(anim) {
  const n = $('modelName'); n.textContent = MODELS[model].name; $('modelDD').dataset.model = model;
  document.querySelectorAll('[data-act=model-pick]').forEach(b => b.setAttribute('aria-selected', String(b.dataset.model === model)));
  if (anim) { n.classList.remove('swap'); void n.offsetWidth; n.classList.add('swap'); }
}
function pickModel(k) { if (!MODELS[k]) return; model = k; store(K.model, k); syncModel(true); closeDDs(); toast(`Switched to ${MODELS[k].name}`); }

/* ---------- chats ---------- */
function swapIn() { const s = $('scroll'); s.classList.remove('swapin'); void s.offsetWidth; s.classList.add('swapin'); }
function newChat() {
  const cur = active(); closeSidebar();
  if (cur && !cur.messages.length) return;
  const c = {id: uid(), title: 'New chat', created: Date.now(), messages: []};
  chats.unshift(c); activeId = c.id; saveChats(); attachments = []; renderAttach(); renderAll(); swapIn();
}
async function renameChat(c) { const t = await ask({title: 'Rename chat', input: c.title, ok: 'Save'}); if (t && t.trim()) { c.title = t.trim().slice(0, 60); saveChats(); renderList(); } }
async function deleteChat(c) {
  if (!await ask({title: 'Delete chat?', text: `"${c.title}" will be removed permanently.`, ok: 'Delete', danger: true})) return;
  chats = chats.filter(x => x.id !== c.id); if (activeId === c.id) activeId = chats[0]?.id || null;
  saveChats(); renderAll(); swapIn();
}
function renderList() {
  const q = $('search').value.trim().toLowerCase();
  const list = chats.filter(c => !q || c.title.toLowerCase().includes(q) || c.messages.some(m => m.content.toLowerCase().includes(q)));
  const shown = showAll || q ? list : list.slice(0, 6);
  $('chatList').innerHTML = shown.length ? shown.map(c => `<div class="chat-item${c.id === activeId ? ' active' : ''}" data-act="open-chat" data-id="${esc(c.id)}" role="button" tabindex="0"><span>${esc(c.title)}</span><button class="mini" data-act="rename-chat" data-id="${esc(c.id)}" aria-label="Rename"><svg class="ic"><use href="#i-edit"/></svg></button><button class="mini" data-act="delete-chat" data-id="${esc(c.id)}" aria-label="Delete"><svg class="ic"><use href="#i-trash"/></svg></button></div>`).join('') : `<small class="empty">${q ? 'No matches.' : 'No chats yet.'}</small>`;
  const more = $('moreChats'); more.hidden = !!q || list.length <= 6; more.textContent = showAll ? 'Fewer chats' : `More chats (${list.length - 6})`;
}
const mdCache = new WeakMap();
const mdc = m => { let h = mdCache.get(m); if (h === undefined) { h = md(m.content); mdCache.set(m, h); } return h; };
function msgEl(m, i, last) {
  const d = document.createElement('div'); d.className = 'msg ' + (m.role === 'user' ? 'user' : 'ai') + (m.time === freshTime ? ' pop' : '');
  const files = (m.files || []).map(f => `<span class="chip">${esc(f.name)} · ${fmtSize(f.size)}</span>`).join('');
  const who = m.role === 'user' ? 'You' : (MODELS[m.model]?.name || 'Noble AI');
  d.innerHTML = `<div class="bubble">${m.role === 'user' ? esc(m.content).replace(/\n/g, '<br>') : mdc(m)}${files ? '<div>' + files + '</div>' : ''}</div>
    <div class="meta"><span>${esc(who)} · ${fmtTime(m.time)}</span>${m.role === 'assistant' ? `<button data-act="copy" data-i="${i}">Copy</button><button data-act="speak" data-i="${i}">Speak</button>${last ? '<button data-act="regen">Regenerate</button>' : ''}` : ''}</div>`;
  return d;
}
const scrollDown = () => requestAnimationFrame(() => { $('scroll').scrollTop = $('scroll').scrollHeight; });
function renderMessages() {
  const c = active(), box = $('messages');
  $('hero').classList.toggle('hide', !!(c && c.messages.length));
  const frag = document.createDocumentFragment();
  if (c) {
    const start = Math.max(0, c.messages.length - 60);
    if (start) { const n = document.createElement('small'); n.className = 'empty'; n.textContent = 'Earlier messages are hidden to keep things fast.'; frag.appendChild(n); }
    for (let i = start; i < c.messages.length; i++) frag.appendChild(msgEl(c.messages[i], i, i === c.messages.length - 1));
  }
  box.innerHTML = ''; box.appendChild(frag);
  scrollDown();
}
const renderAll = () => { renderList(); renderMessages(); };
function typing(on) {
  $('typing')?.remove(); if (!on) return;
  const d = document.createElement('div'); d.id = 'typing'; d.className = 'msg ai pop';
  d.innerHTML = '<div class="bubble dots"><span></span><span></span><span></span></div>';
  $('messages').appendChild(d); scrollDown();
}
async function copyText(t) {
  try { await navigator.clipboard.writeText(t); toast('Copied'); }
  catch { const a = document.createElement('textarea'); a.value = t; a.style.cssText = 'position:fixed;opacity:0'; document.body.appendChild(a); a.select(); let ok = false; try { ok = document.execCommand('copy'); } catch {} a.remove(); toast(ok ? 'Copied' : 'Copy blocked by this browser.'); }
}
  /* ---------- attachments ---------- */
const OK_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf', 'text/plain'];
const EXT = {jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', pdf: 'application/pdf', txt: 'text/plain'};
function addFiles(fl) {
  [...fl].forEach(f0 => {
    const type = f0.type || EXT[(f0.name.split('.').pop() || '').toLowerCase()] || '';
    if (!OK_TYPES.includes(type)) return toast(`${f0.name}: unsupported type.`);
    if (f0.size > 5 * 1024 * 1024) return toast(`${f0.name}: over 5 MB.`);
    if (attachments.length >= 4) return toast('Max 4 attachments.');
    const f = f0.type ? f0 : new File([f0], f0.name, {type});
    if (type.startsWith('image/')) { f._url = URL.createObjectURL(f); if (model !== 'go') toast(MODELS[model].name + ' is text-only — switch to Noble Go for images.'); }
    if (type === 'application/pdf') toast('PDFs are attached but cannot be analysed yet.');
    attachments.push(f);
  });
  renderAttach();
}
function renderAttach() {
  $('attachBar').innerHTML = attachments.map((f, i) => `<span class="chip">${f._url ? `<img src="${f._url}" alt="">` : ''}${esc(f.name)} · ${fmtSize(f.size)}<button data-act="remove-att" data-i="${i}" aria-label="Remove">✕</button></span>`).join('');
  syncCtl();
}

/* ---------- face + API ---------- */
let faceT;
function setFace(s, ms) { clearTimeout(faceT); $('face').dataset.state = s; $('ovFace').dataset.state = s; if (ms) faceT = setTimeout(() => setFace('idle'), ms); }
async function callApi(c, files) {
  const fd = new FormData();
  fd.append('messages', JSON.stringify(c.messages.slice(-12).map(m => ({role: m.role, content: m.content}))));
  fd.append('model', model); fd.append('personality', settings.pers);
  if (settings.memory && memories.length) fd.append('memory', JSON.stringify(memories.map(m => m.text)));
  files.forEach(f => fd.append('files', f, f.name));
  const ctl = new AbortController(), to = setTimeout(() => ctl.abort(), 90000);
  reqCtl = ctl;
  try {
    const r = await fetch(BACKEND + '/chat', {method: 'POST', body: fd, signal: ctl.signal});
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || `Server error (${r.status})`);
    return j;
  } catch (e) {
    throw new Error(e.name === 'AbortError' ? (userStopped ? 'Stopped.' : 'Request timed out. The server may be waking up — try again.') : /fetch|network/i.test(e.message) ? 'Cannot reach the server. Check your connection.' : e.message);
  } finally { clearTimeout(to); reqCtl = null; }
}
async function send(text, files = attachments.slice()) {
  text = (text ?? '').trim();
  if (busy || (!text && !files.length)) return;
  const rm = /^(?:please\s+)?remember(?:\s+that)?\s+(.+)/i.exec(text);
  if (rm && settings.memory && addMem(rm[1])) toast('Saved to memory');
  if (!active()) newChat();
  const c = active();
  const m = {role: 'user', content: text || '(attachment)', time: Date.now(), files: files.map(f => ({name: f.name, size: f.size}))};
  freshTime = m.time; c.messages.push(m);
  if (c.title === 'New chat') c.title = (text || files[0].name).slice(0, 40);
  attachments = []; renderAttach(); $('input').value = ''; autosize();
  saveChats(); renderAll(); await getReply(c, files); files.forEach(f => f._url && URL.revokeObjectURL(f._url));
}
async function getReply(c, files) {
  const wake = setTimeout(() => { if (busy) toast('Server is waking up… the first reply can take 30–60 seconds.'); }, 8000);
  const used = model; busy = true; userStopped = false; $('loadbar').classList.add('on'); setFace('thinking'); typing(true); syncCtl();
  $('ovStatus').textContent = 'Thinking…';
  try {
    const j = await callApi(c, files);
    const m = {role: 'assistant', content: j.reply, time: Date.now(), model: used};
    freshTime = m.time; c.messages.push(m);
    if (j.notes?.length) toast(j.notes.join(' '));
    saveChats(); typing(false); renderAll();
    if (settings.speak || overlayOpen) speak(j.reply); else setFace('happy', 1600);
  } catch (e) {
    const stopped = e.message === 'Stopped.';
    typing(false); setFace('idle'); toast(stopped ? 'Stopped' : e.message);
    $('ovStatus').textContent = stopped ? 'Stopped. Tap Talk to continue.' : e.message;
    const m = {role: 'assistant', content: stopped ? '⏹ Stopped.\n\nHit **Regenerate** to try again.' : '⚠️ ' + e.message + '\n\nHit **Regenerate** to retry.', time: Date.now(), model: used};
    freshTime = m.time; c.messages.push(m); saveChats(); renderAll();
  } finally { clearTimeout(wake); busy = false; $('loadbar').classList.remove('on'); syncCtl(); }
}
async function regenerate() {
  const c = active(); if (!c || busy) return;
  while (c.messages.length && c.messages[c.messages.length - 1].role === 'assistant') c.messages.pop();
  if (!c.messages.length) return;
  saveChats(); renderAll(); await getReply(c, []);
}
  /* ---------- voice ---------- */
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
function speak(text) {
  if (!('speechSynthesis' in window)) { setFace('idle'); return toast('Text-to-speech is not supported here.'); }
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text.replace(/```[\s\S]*?```/g, ' code block ').replace(/[*#`_>]/g, ''));
  u.rate = settings.rate; const v = speechSynthesis.getVoices().find(v => v.name === settings.voice); if (v) u.voice = v;
  u.onstart = () => { speaking = true; setFace('speaking'); $('ovStatus').textContent = 'Speaking…'; syncCtl(); syncVoiceUI(); };
  u.onend = u.onerror = () => { speaking = false; setFace('idle'); $('ovStatus').textContent = 'Tap Talk and speak.'; syncCtl(); syncVoiceUI(); };
  speechSynthesis.speak(u);
}
function stopSpeak() { if ('speechSynthesis' in window) speechSynthesis.cancel(); speaking = false; setFace(busy ? 'thinking' : 'idle'); syncCtl(); syncVoiceUI(); }
function listen(toOverlay) {
  if (!SR) return toast('Speech recognition is not supported in this browser. Try Chrome, Edge or Safari.');
  if (recog) { recog.stop(); return; }
  const r = recog = new SR(); r.lang = navigator.language || 'en-US'; r.interimResults = true;
  r.onstart = () => { setFace('listening'); $('ovStatus').textContent = 'Listening…'; $('micBtn').classList.add('rec'); syncVoiceUI(); };
  r.onresult = e => {
    const t = [...e.results].map(x => x[0].transcript).join('');
    if (toOverlay) $('ovStatus').textContent = t; else { $('input').value = t; autosize(); }
    if (toOverlay && e.results[e.results.length - 1].isFinal) { recog = null; syncVoiceUI(); send(t); }
  };
  r.onerror = e => toast(e.error === 'not-allowed' || e.error === 'service-not-allowed' ? 'Microphone permission denied. Allow it in your browser settings.' : 'Voice error: ' + e.error);
  r.onend = () => { recog = null; $('micBtn').classList.remove('rec'); if (!busy && !speaking) setFace('idle'); syncVoiceUI(); };
  try { r.start(); } catch { recog = null; toast('Could not start the microphone.'); }
  syncVoiceUI();
}
async function startAmp() {
  const bars = $('bars'); bars.innerHTML = '<i></i>'.repeat(24);
  if (!proConfirmed) { $('proTag').textContent = 'Noble AI+ demo · confirm it in Plans to preview amplitude'; return; }
  $('proTag').textContent = 'Noble AI+ demo · live mic amplitude';
  if (!navigator.mediaDevices?.getUserMedia) return toast('Mic access is unavailable for amplitude.');
  try {
    const s = await navigator.mediaDevices.getUserMedia({audio: true});
    if (!overlayOpen) { s.getTracks().forEach(t => t.stop()); return; }
    const ctx = new (window.AudioContext || window.webkitAudioContext)(), an = ctx.createAnalyser(); an.fftSize = 64;
    ctx.createMediaStreamSource(s).connect(an);
    const data = new Uint8Array(an.frequencyBinCount); let raf;
    const tick = () => { an.getByteFrequencyData(data); let sum = 0;
      [...bars.children].forEach((b, i) => { sum += data[i] || 0; b.style.height = 6 + (data[i] || 0) / 255 * 54 + 'px'; });
      $('ovFace').style.setProperty('--amp', Math.min(1.5, sum / bars.children.length / 255 * 2).toFixed(2)); raf = requestAnimationFrame(tick); };
    tick();
    ampStop = () => { cancelAnimationFrame(raf); s.getTracks().forEach(t => t.stop()); ctx.close(); $('ovFace').style.setProperty('--amp', 0); ampStop = null; };
  } catch { toast('Microphone permission denied — amplitude unavailable.'); }
}
function openOverlay(auto = false) {
  closeSidebar(); closeDDs(); overlayOpen = true; const o = $('voiceOverlay'); o.classList.add('open'); o.setAttribute('aria-hidden', 'false'); startAmp(); syncVoiceUI();
  if (auto && SR) setTimeout(() => { if (overlayOpen && !recog && !busy && !speaking) listen(true); }, 450);
}
function closeOverlay() { overlayOpen = false; const o = $('voiceOverlay'); o.classList.remove('open'); o.setAttribute('aria-hidden', 'true'); recog?.stop(); stopSpeak(); ampStop?.(); }

/* ---------- unified send / voice control ---------- */
const CTL = {send: ['Send', '#i-send'], voice: ['Voice chat', '#i-wave'], stop: ['Stop generating', '#i-stop'], 'stop-speak': ['Stop speaking', '#i-stop']};
function ctlState() {
  if (busy) return 'stop';
  if (speaking) return 'stop-speak';
  return ($('input').value.trim() || attachments.length) ? 'send' : 'voice';
}
function syncCtl() {
  const b = $('sendBtn'); if (!b) return;
  const s = ctlState(); if (b.dataset.mode === s) return;
  b.dataset.mode = s; b.setAttribute('aria-label', CTL[s][0]); b.title = CTL[s][0];
  b.querySelector('use').setAttribute('href', CTL[s][1]);
  b.classList.remove('flip'); void b.offsetWidth; b.classList.add('flip');
}
function syncVoiceUI() {
  const l = $('talkLbl'); if (l) l.textContent = recog ? 'Stop listening' : 'Talk';
  const s = $('stopSpeakBtn'); if (s) s.disabled = !speaking;
}
function stopGen() { if (!busy) return; userStopped = true; if (reqCtl) reqCtl.abort(); toast('Stopping…'); }
function primary() {
  const s = ctlState();
  if (s === 'stop') return stopGen();
  if (s === 'stop-speak') return stopSpeak();
  if (s === 'send') return send($('input').value);
  openOverlay(true);
}

/* ---------- misc ---------- */
function autosize() { const t = $('input'); t.style.height = 'auto'; t.style.height = Math.min(t.scrollHeight, 140) + 'px'; syncCtl(); }
function syncPro() { const b = $('confirmPro'); b.disabled = proConfirmed; b.textContent = proConfirmed ? 'Confirmed' : 'Confirm AI+ Demo'; $('proState').textContent = proConfirmed ? 'AI+ demo confirmed. This is not a paid subscription.' : 'Demo not confirmed.'; }
function showPlan(p) {
  document.querySelectorAll('.plan-tab').forEach(b => b.classList.toggle('on', b.dataset.plan === p));
  document.querySelectorAll('.plan-panel').forEach(d => { d.hidden = d.dataset.plan !== p; });
}
function exportChat() {
  const c = active(); if (!c) return toast('No chat open.');
  const blob = new Blob([c.messages.map(m => `[${fmtTime(m.time)}] ${m.role === 'user' ? 'You' : (MODELS[m.model]?.name || 'Noble AI')}: ${m.content}`).join('\n\n')], {type: 'text/plain'});
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = (c.title.replace(/\W+/g, '_') || 'chat') + '.txt'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
function particles() {
  const c = $('fx'), ctx = c.getContext && c.getContext('2d');
  if (!ctx || matchMedia('(prefers-reduced-motion:reduce)').matches) return;
  const N = (navigator.hardwareConcurrency || 4) <= 4 ? 12 : 24; let w = 0, h = 0, last = 0, raf = 0, ps = [];
  const size = () => { w = c.width = innerWidth; h = c.height = innerHeight; };
  size(); for (let i = 0; i < N; i++) ps.push({x: Math.random() * w, y: Math.random() * h, vx: (Math.random() - .5) * .25, vy: -.1 - Math.random() * .25, r: 1 + Math.random() * 2});
  const tick = t => {
    raf = requestAnimationFrame(tick); if (settings.lite || t - last < 33) return; last = t;
    ctx.clearRect(0, 0, w, h); ctx.fillStyle = `rgba(${accRgb},${settings.theme === 'light' ? .25 : .45})`;
    ps.forEach(p => { p.x += p.vx; p.y += p.vy; if (p.y < -4) { p.y = h + 4; p.x = Math.random() * w; } if (p.x < -4) p.x = w + 4; if (p.x > w + 4) p.x = -4; ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 6.283); ctx.fill(); });
  };
  raf = requestAnimationFrame(tick);
  document.addEventListener('visibilitychange', () => { cancelAnimationFrame(raf); if (!document.hidden) raf = requestAnimationFrame(tick); });
  let rt; addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(size, 200); });
}

/* ---------- christmas ---------- */
function xmasText() {
  const n = new Date(), y = n.getFullYear();
  const d = Math.round((new Date(y, 11, 25) - new Date(y, n.getMonth(), n.getDate())) / 864e5);
  return d > 1 ? `${d} days to Christmas` : d === 1 ? 'Christmas is tomorrow' : d === 0 ? 'Merry Christmas!' : 'Happy holidays';
}
function buildXmas() {
  const n = (navigator.hardwareConcurrency || 4) <= 4 ? 12 : 20;
  const snow = document.createElement('div'); snow.id = 'snow'; snow.setAttribute('aria-hidden', 'true');
  for (let i = 0; i < n; i++) {
    const f = document.createElement('i'), s = 4 + Math.random() * 6;
    f.style.cssText = `left:${(Math.random() * 100).toFixed(1)}%;width:${s.toFixed(1)}px;height:${s.toFixed(1)}px;opacity:${(0.5 + Math.random() * 0.5).toFixed(2)};animation-duration:${(9 + Math.random() * 9).toFixed(1)}s;animation-delay:-${(Math.random() * 15).toFixed(1)}s;--dx:${Math.round(Math.random() * 80 - 40)}px`;
    snow.appendChild(f);
  }
  const lights = document.createElement('div'); lights.id = 'lights'; lights.setAttribute('aria-hidden', 'true');
  for (let i = 0; i < 16; i++) lights.appendChild(document.createElement('i'));
  document.body.append(snow, lights);
  const g = document.createElement('div'); g.className = 'xmas-greet'; g.textContent = '🎄 ' + xmasText() + ' 🎅';
  const h1 = $('hero').querySelector('h1'); if (h1) h1.before(g);
  document.querySelectorAll('.face').forEach(f => { const h = document.createElement('span'); h.className = 'hat'; h.innerHTML = '<i></i>'; f.appendChild(h); });
}
  /* ---------- ONE delegated click handler: every button goes through here ---------- */
const actions = {
  'toggle-sidebar': () => setSidebar(!sidebarOpen()),
  'close-sidebar': () => setSidebar(false),
  'new-chat': newChat,
  'more-chats': () => { showAll = !showAll; renderList(); },
  'open-chat': el => { activeId = el.dataset.id; saveChats(); renderAll(); swapIn(); closeSidebar(); },
  'rename-chat': el => { const c = byId(el.dataset.id); if (c) return renameChat(c); },
  'delete-chat': el => { const c = byId(el.dataset.id); if (c) return deleteChat(c); },
  'open-modal': el => openModal(el.dataset.modal),
  'close-modal': el => closeModal(el.dataset.modal),
  'modal-bg': (el, e) => { if (e.target === el) closeModal(el.id); },
  'dlg-ok': () => endDlg($('dlgInput').hidden ? true : $('dlgInput').value),
  'dlg-cancel': () => endDlg(null),
  'model-toggle': () => toggleDD('modelDD'),
  'model-pick': el => pickModel(el.dataset.model),
  'more-toggle': () => toggleDD('moreDD'),
  'menu-rename': () => { closeDDs(); const c = active(); return c ? renameChat(c) : toast('No chat open.'); },
  'menu-export': () => { closeDDs(); exportChat(); },
  'menu-delete': () => { closeDDs(); const c = active(); return c ? deleteChat(c) : toast('No chat open.'); },
  'prompt': el => { $('input').value = el.dataset.prompt; $('input').focus(); autosize(); },
  'attach-file': () => $('fileInput').click(),
  'attach-img': () => $('imgInput').click(),
  'remove-att': el => { const f = attachments[+el.dataset.i]; if (f?._url) URL.revokeObjectURL(f._url); attachments.splice(+el.dataset.i, 1); renderAttach(); },
  'primary': primary,
  'mic': () => listen(false),
  'voice-open': () => openOverlay(false),
  'voice-start': () => openOverlay(true),
  'voice-close': closeOverlay,
  'voice-talk': () => listen(true),
  'voice-stop': stopSpeak,
  'copy': el => copyText(active()?.messages[+el.dataset.i]?.content || ''),
  'speak': el => speak(active()?.messages[+el.dataset.i]?.content || ''),
  'regen': regenerate,
  'theme': el => { settings.theme = el.dataset.v === 'light' ? 'light' : 'dark'; saveSettings(); },
  'accent': el => { settings.accent = el.dataset.color; saveSettings(); },
  'confirm-pro': () => { proConfirmed = true; store(K.pro, true); syncPro(); toast('Noble AI+ demo confirmed. No payment was taken.'); },
  'plan-pick': el => showPlan(el.dataset.plan),
  'clear-all': async () => { if (await ask({title: 'Delete ALL chats?', text: 'This cannot be undone.', ok: 'Delete all', danger: true})) { chats = []; activeId = null; saveChats(); renderAll(); toast('All chats cleared.'); } },
  'mem-add': () => { const i = $('memInput'); if (addMem(i.value)) { i.value = ''; toast('Saved to memory'); } },
  'mem-del': el => { memories = memories.filter(m => m.id !== el.dataset.id); saveMem(); renderMem(); },
  'mem-clear': async () => { if (await ask({title: 'Clear memory?', text: 'Noble will forget everything you saved.', ok: 'Clear', danger: true})) { memories = []; saveMem(); renderMem(); toast('Memory cleared.'); } }
};
document.addEventListener('click', e => {
  if (!e.target.closest('.dd')) closeDDs();
  const el = e.target.closest('[data-act]'); if (!el || el.disabled) return;
  const fn = actions[el.dataset.act]; if (!fn) return;
  try { const r = fn(el, e); if (r && r.catch) r.catch(err => { console.error(err); toast('Something went wrong.'); }); }
  catch (err) { console.error(err); toast('Something went wrong.'); }
});
document.addEventListener('input', e => {
  const t = e.target;
  if (t.id === 'input') autosize();
  else if (t.id === 'search') { clearTimeout(window._st); window._st = setTimeout(renderList, 150); }
  else if (t.id === 'setAccent') { settings.accent = t.value; saveSettings(); }
  else if (t.id === 'setName') { settings.name = t.value.trim(); saveSettings(); }
  else if (t.id === 'setUser') { settings.user = t.value.trim().replace(/\W/g, ''); saveSettings(); }
  else if (t.id === 'setRate') { settings.rate = +t.value; saveSettings(); }
});
document.addEventListener('change', e => {
  const t = e.target;
  if (t.id === 'setPers') { settings.pers = t.value; saveSettings(); }
  else if (t.id === 'setEnter') { settings.enter = t.checked; saveSettings(); }
  else if (t.id === 'setAutoSpeak') { settings.speak = t.checked; saveSettings(); }
  else if (t.id === 'setMemory') { settings.memory = t.checked; saveSettings(); }
  else if (t.id === 'setXmas') { settings.xmas = t.checked; saveSettings(); }
  else if (t.id === 'setLite') { settings.lite = t.checked; saveSettings(); }
  else if (t.id === 'setVoice') { settings.voice = t.value; saveSettings(); }
  else if (t.id === 'fileInput' || t.id === 'imgInput') { addFiles(t.files); t.value = ''; }
  else if (t.id === 'setAvatar') {
    const f = t.files[0]; if (!f) return;
    if (!f.type.startsWith('image/') || f.size > 400000) return toast('Pick an image under 400 KB.');
    const r = new FileReader(); r.onload = () => { settings.avatar = r.result; saveSettings(); }; r.readAsDataURL(f);
  }
});
document.addEventListener('keydown', e => {
  if (e.target.id === 'memInput' && e.key === 'Enter') { e.preventDefault(); actions['mem-add'](); return; }
  if (e.target.id === 'input' && e.key === 'Enter' && !e.shiftKey && settings.enter && !e.isComposing) { e.preventDefault(); send($('input').value); return; }
  if (e.target.id === 'dlgInput' && e.key === 'Enter') { e.preventDefault(); endDlg($('dlgInput').value); return; }
  if (e.key === 'Enter' && e.target.dataset?.act === 'open-chat') { e.preventDefault(); e.target.click(); return; }
  if (e.key === 'Escape') {
    if ($('dlg').classList.contains('open')) return endDlg(null);
    const open = document.querySelector('.modal.open'); if (open) return closeModal(open.id);
    if (overlayOpen) return closeOverlay();
    closeDDs(); closeSidebar();
  }
});
let wasMobile = isMobile();
addEventListener('resize', () => { const m = isMobile(); if (m === wasMobile) return; wasMobile = m; $('sidebar').classList.remove('open'); $('backdrop').classList.remove('show'); $('app').classList.remove('collapsed'); });
addEventListener('error', () => toast('Unexpected error — reload if something looks stuck.'));
addEventListener('unhandledrejection', () => toast('Something went wrong.'));

function init() {
  safe(() => { if (!byId(activeId)) activeId = chats[0]?.id || null; });
  safe(applySettings); safe(syncModel); safe(syncPro); safe(fillVoices); safe(renderMem);
  safe(() => showPlan('plus'));
  safe(() => { if ('speechSynthesis' in window) speechSynthesis.onvoiceschanged = fillVoices; });
  safe(renderAll); safe(particles); safe(buildXmas); safe(syncCtl); safe(syncVoiceUI);
  safe(() => { const ping = () => { if (!document.hidden) fetch(BACKEND + '/health', {cache: 'no-store'}).catch(() => {}); }; ping(); setInterval(ping, 240000); });
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
