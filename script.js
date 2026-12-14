(() => {
'use strict';
const BACKEND = 'https://noble-ai-13ol.onrender.com';
const $ = id => document.getElementById(id);
const K = {chats:'noble.chats.v1', set:'noble.settings.v1', pro:'noble.pro.v1', act:'noble.active.v1'};
const load = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v ?? d; } catch { return d; } };
const store = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { toast('Storage full or blocked — changes may not persist.'); return false; } };

let chats = load(K.chats, []);
if (!Array.isArray(chats)) chats = [];
chats = chats.filter(c => c && typeof c.id === 'string' && Array.isArray(c.messages));
const defaults = {theme:'dark', accent:'#8b5cf6', name:'Guest', user:'noble', avatar:'', pers:'balanced', enter:true, speak:false, rate:1, voice:''};
let settings = Object.assign({}, defaults, load(K.set, {}));
let proConfirmed = load(K.pro, false) === true;
let activeId = load(K.act, null);
let attachments = [], busy = false, showAll = false, recog = null, ampStop = null, overlayOpen = false;

const uid = () => 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const active = () => chats.find(c => c.id === activeId);
const saveChats = () => { store(K.chats, chats); store(K.act, activeId); };
function toast(t) { const el = $('toast'); el.textContent = t; el.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove('show'), 3200); }
const esc = s => s.replace(/[&<>"']/g, m => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));
const fmtSize = b => b < 1024 ? b + ' B' : b < 1048576 ? (b / 1024).toFixed(1) + ' KB' : (b / 1048576).toFixed(1) + ' MB';
const fmtTime = t => new Date(t).toLocaleTimeString([], {hour:'2-digit', minute:'2-digit'});

/* ---------- markdown + highlight ---------- */
function highlight(code) {
  const KW = /\b(function|const|let|var|return|if|else|for|while|class|import|from|export|def|print|async|await|new|try|catch|public|private|static|void|int|true|false|null|None)\b/g;
  return esc(code)
    .replace(/(\/\/.*|#.*)$/gm, '<span class="c">$1</span>')
    .replace(/(&quot;.*?&quot;|&#39;.*?&#39;|`[^`]*`)/g, '<span class="s">$1</span>')
    .replace(/\b(\d+)\b/g, '<span class="n">$1</span>')
    .replace(KW, '<span class="k">$1</span>');
}
function md(text) {
  const blocks = [];
  let t = text.replace(/```(\w*)\n?([\s\S]*?)```/g, (_, l, c) => { blocks.push(`<pre><code>${highlight(c.replace(/\n$/, ''))}</code></pre>`); return `\u0000${blocks.length - 1}\u0000`; });
  t = esc(t)
    .replace(/`([^`\n]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*\n]+)\*\*/g, '<b>$1</b>')
    .replace(/(^|\s)\*([^*\n]+)\*/g, '$1<i>$2</i>')
    .replace(/^#{1,3} (.+)$/gm, '<b>$1</b>')
    .replace(/^[-*] (.+)$/gm, '• $1')
    .replace(/\n/g, '<br>');
  return t.replace(/\u0000(\d+)\u0000/g, (_, i) => blocks[+i]);
}

/* ---------- settings ---------- */
function applySettings() {
  document.documentElement.dataset.theme = settings.theme === 'light' ? 'light' : 'dark';
  document.documentElement.style.setProperty('--accent', settings.accent);
  $('profName').textContent = settings.name || 'Guest';
  $('profUser').textContent = '@' + (settings.user || 'noble');
  $('avatarImg').src = settings.avatar || 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="38" height="38"><rect width="38" height="38" fill="#6d4aff"/><text x="19" y="26" font-size="20" text-anchor="middle" fill="#fff" font-family="sans-serif">' + esc((settings.name || 'G')[0].toUpperCase()) + '</text></svg>');
  $('setTheme').value = settings.theme; $('setAccent').value = settings.accent; $('setName').value = settings.name;
  $('setUser').value = settings.user; $('setPers').value = settings.pers; $('setEnter').checked = settings.enter;
  $('setAutoSpeak').checked = settings.speak; $('setRate').value = settings.rate;
}
const saveSettings = () => { store(K.set, settings); applySettings(); };
function bindSettings() {
  $('setTheme').onchange = e => { settings.theme = e.target.value; saveSettings(); };
  $('setAccent').oninput = e => { settings.accent = e.target.value; saveSettings(); };
  $('setName').oninput = e => { settings.name = e.target.value.trim(); saveSettings(); };
  $('setUser').oninput = e => { settings.user = e.target.value.trim().replace(/\W/g, ''); saveSettings(); };
  $('setPers').onchange = e => { settings.pers = e.target.value; saveSettings(); };
  $('setEnter').onchange = e => { settings.enter = e.target.checked; saveSettings(); };
  $('setAutoSpeak').onchange = e => { settings.speak = e.target.checked; saveSettings(); };
  $('setRate').oninput = e => { settings.rate = +e.target.value; saveSettings(); };
  $('setVoice').onchange = e => { settings.voice = e.target.value; saveSettings(); };
  $('setAvatar').onchange = e => {
    const f = e.target.files[0]; if (!f) return;
    if (!f.type.startsWith('image/') || f.size > 400000) return toast('Pick an image under 400 KB.');
    const r = new FileReader(); r.onload = () => { settings.avatar = r.result; saveSettings(); }; r.readAsDataURL(f);
  };
  $('resetAll').onclick = () => { if (confirm('Delete ALL chats? This cannot be undone.')) { chats = []; activeId = null; saveChats(); renderAll(); toast('All chats cleared.'); } };
}
function fillVoices() {
  if (!('speechSynthesis' in window)) { $('setVoice').innerHTML = '<option>Not supported</option>'; return; }
  const vs = speechSynthesis.getVoices();
  $('setVoice').innerHTML = '<option value="">Auto</option>' + vs.map(v => `<option value="${esc(v.name)}">${esc(v.name)} (${esc(v.lang)})</option>`).join('');
  $('setVoice').value = settings.voice;
}

/* ---------- chats ---------- */
function newChat() {
  const cur = active(); if (cur && !cur.messages.length) { closeSidebar(); return; }
  const c = {id: uid(), title: 'New chat', created: Date.now(), messages: []};
  chats.unshift(c); activeId = c.id; saveChats(); attachments = []; renderAll(); closeSidebar();
}
function renderList() {
  const q = $('search').value.trim().toLowerCase();
  let list = chats.filter(c => !q || c.title.toLowerCase().includes(q) || c.messages.some(m => m.content.toLowerCase().includes(q)));
  const shown = showAll || q ? list : list.slice(0, 6);
  $('chatList').innerHTML = '';
  shown.forEach(c => {
    const d = document.createElement('div'); d.className = 'chat-item' + (c.id === activeId ? ' active' : '');
    d.innerHTML = `<span>${esc(c.title)}</span><button title="Rename">✎</button><button title="Delete">🗑</button>`;
    d.onclick = () => { activeId = c.id; saveChats(); renderAll(); closeSidebar(); };
    const [, ren, del] = d.children;
    ren.onclick = e => { e.stopPropagation(); renameChat(c); };
    del.onclick = e => { e.stopPropagation(); deleteChat(c); };
    $('chatList').appendChild(d);
  });
  if (!shown.length) $('chatList').innerHTML = '<small style="color:var(--mut);padding:8px">No chats yet.</small>';
  $('moreChats').hidden = q || list.length <= 6;
  $('moreChats').textContent = showAll ? 'Fewer chats' : `More chats (${list.length - 6})`;
}
function renameChat(c) { const t = prompt('Rename chat:', c.title); if (t && t.trim()) { c.title = t.trim().slice(0, 60); saveChats(); renderList(); } }
function deleteChat(c) {
  if (!confirm(`Delete "${c.title}"?`)) return;
  chats = chats.filter(x => x.id !== c.id);
  if (activeId === c.id) activeId = chats[0]?.id || null;
  saveChats(); renderAll();
}
function renderMessages() {
  const c = active(), box = $('messages'); box.innerHTML = '';
  $('hero').classList.toggle('hide', !!(c && c.messages.length));
  if (!c) return;
  c.messages.forEach((m, i) => box.appendChild(msgEl(m, i === c.messages.length - 1)));
  scrollDown();
}
function msgEl(m, last) {
  const d = document.createElement('div'); d.className = 'msg ' + (m.role === 'user' ? 'user' : 'ai');
  let extra = (m.files || []).map(f => `<span class="chip">📎 ${esc(f.name)} · ${fmtSize(f.size)}</span>`).join('');
  d.innerHTML = `<div class="bubble">${m.role === 'user' ? esc(m.content).replace(/\n/g, '<br>') : md(m.content)}${extra ? '<div>' + extra + '</div>' : ''}</div>
    <div class="meta"><span>${m.role === 'user' ? 'You' : 'Noble AI'} · ${fmtTime(m.time)}</span></div>`;
  if (m.role === 'assistant') {
    const meta = d.querySelector('.meta');
    const cp = document.createElement('button'); cp.textContent = 'Copy';
    cp.onclick = () => navigator.clipboard?.writeText(m.content).then(() => toast('Copied'), () => toast('Copy blocked by browser.'));
    const sp = document.createElement('button'); sp.textContent = 'Speak'; sp.onclick = () => speak(m.content);
    meta.append(cp, sp);
    if (last) { const rg = document.createElement('button'); rg.textContent = 'Regenerate'; rg.onclick = regenerate; meta.append(rg); }
  }
  return d;
}
const scrollDown = () => requestAnimationFrame(() => { $('scroll').scrollTop = $('scroll').scrollHeight; });
function renderAll() { renderList(); renderMessages(); }

/* ---------- attachments ---------- */
const OK_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf', 'text/plain'];
function addFiles(fl) {
  [...fl].forEach(f => {
    if (!OK_TYPES.includes(f.type)) return toast(`${f.name}: unsupported type.`);
    if (f.size > 5 * 1024 * 1024) return toast(`${f.name}: over 5 MB.`);
    if (attachments.length >= 4) return toast('Max 4 attachments.');
    attachments.push(f);
    if (f.type === 'application/pdf') toast('PDFs are attached but cannot be analysed yet.');
  });
  renderAttach();
}
function renderAttach() {
  $('attachBar').innerHTML = '';
  attachments.forEach((f, i) => {
    const s = document.createElement('span'); s.className = 'chip';
    s.innerHTML = `${esc(f.name)} · ${fmtSize(f.size)} <button aria-label="Remove">✕</button>`;
    s.querySelector('button').onclick = () => { attachments.splice(i, 1); renderAttach(); };
    $('attachBar').appendChild(s);
  });
}

/* ---------- API ---------- */
function setFace(state) { $('face').dataset.state = state; $('ovFace').dataset.state = state; }
function typing(on) {
  document.getElementById('typing')?.remove();
  if (!on) return;
  const d = document.createElement('div'); d.id = 'typing'; d.className = 'msg ai';
  d.innerHTML = '<div class="bubble dots"><span></span><span></span><span></span></div>';
  $('messages').appendChild(d); scrollDown();
}
async function callApi(c, files) {
  const fd = new FormData();
  fd.append('messages', JSON.stringify(c.messages.slice(-20).map(m => ({role: m.role, content: m.content}))));
  fd.append('model', $('modelSel').value);
  fd.append('personality', settings.pers);
  files.forEach(f => fd.append('files', f, f.name));
  const ctl = new AbortController(), to = setTimeout(() => ctl.abort(), 90000);
  try {
    const r = await fetch(BACKEND + '/chat', {method: 'POST', body: fd, signal: ctl.signal});
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || `Server error (${r.status})`);
    return j;
  } catch (e) {
    throw new Error(e.name === 'AbortError' ? 'Request timed out. The server may be waking up — try again.' : e.message === 'Failed to fetch' ? 'Cannot reach the server. Check your connection.' : e.message);
  } finally { clearTimeout(to); }
}
async function send(text, files = attachments.slice()) {
  text = (text ?? '').trim();
  if (busy || (!text && !files.length)) return;
  if (!active()) newChat();
  const c = active();
  c.messages.push({role: 'user', content: text || '(attachment)', time: Date.now(), files: files.map(f => ({name: f.name, size: f.size}))});
  if (c.title === 'New chat') c.title = (text || files[0].name).slice(0, 40);
  attachments = []; renderAttach(); $('input').value = ''; autosize();
  saveChats(); renderAll(); await getReply(c, files);
}
async function getReply(c, files) {
  busy = true; $('sendBtn').disabled = true; setFace('thinking'); typing(true);
  $('ovStatus').textContent = 'Thinking…';
  try {
    const j = await callApi(c, files);
    c.messages.push({role: 'assistant', content: j.reply, time: Date.now()});
    if (j.notes?.length) toast(j.notes.join(' '));
    saveChats(); typing(false); renderAll();
    if (settings.speak || overlayOpen) speak(j.reply); else setFace('idle');
  } catch (e) {
    typing(false); setFace('idle'); toast(e.message); $('ovStatus').textContent = e.message;
    c.messages.push({role: 'assistant', content: '⚠️ ' + e.message + '\n\nHit **Regenerate** to retry.', time: Date.now()});
    saveChats(); renderAll();
  } finally { busy = false; $('sendBtn').disabled = false; }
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
  if (!('speechSynthesis' in window)) { setFace('idle'); return toast('Text-to-speech not supported here.'); }
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text.replace(/```[\s\S]*?```/g, ' code block ').replace(/[*#`_>]/g, ''));
  u.rate = settings.rate; const v = speechSynthesis.getVoices().find(v => v.name === settings.voice); if (v) u.voice = v;
  u.onstart = () => { setFace('speaking'); $('ovStatus').textContent = 'Speaking…'; };
  u.onend = u.onerror = () => { setFace('idle'); $('ovStatus').textContent = 'Tap the mic and talk.'; };
  speechSynthesis.speak(u);
}
function stopSpeak() { 'speechSynthesis' in window && speechSynthesis.cancel(); setFace('idle'); }
function listen(toOverlay) {
  if (!SR) return toast('Speech recognition is not supported in this browser. Try Chrome, Edge or Safari.');
  if (recog) { recog.stop(); return; }
  recog = new SR(); recog.lang = navigator.language || 'en-US'; recog.interimResults = true;
  recog.onstart = () => { setFace('listening'); $('ovStatus').textContent = 'Listening…'; $('micBtn').textContent = '⏹'; };
  recog.onresult = e => {
    const t = [...e.results].map(r => r[0].transcript).join('');
    if (toOverlay) $('ovStatus').textContent = t; else $('input').value = t;
    if (e.results[e.results.length - 1].isFinal && toOverlay) { const f = t; recog = null; send(f); }
  };
  recog.onerror = e => toast(e.error === 'not-allowed' || e.error === 'service-not-allowed' ? 'Microphone permission denied. Allow it in your browser settings.' : 'Voice error: ' + e.error);
  recog.onend = () => { recog = null; $('micBtn').textContent = '🎤'; if (!busy && !speechSynthesis.speaking) setFace('idle'); autosize(); };
  try { recog.start(); } catch { recog = null; toast('Could not start the microphone.'); }
}
async function startAmp() {
  const bars = $('bars'); bars.innerHTML = '<i></i>'.repeat(24);
  if (!proConfirmed) { $('proTag').textContent = 'Noble AI Pro · confirm the Pro demo to preview amplitude'; return; }
  $('proTag').textContent = 'Noble AI Pro demo · live mic amplitude';
  if (!navigator.mediaDevices?.getUserMedia) return toast('Mic access unavailable for amplitude.');
  try {
    const s = await navigator.mediaDevices.getUserMedia({audio: true});
    const ctx = new (window.AudioContext || window.webkitAudioContext)(), an = ctx.createAnalyser(); an.fftSize = 64;
    ctx.createMediaStreamSource(s).connect(an);
    const data = new Uint8Array(an.frequencyBinCount); let raf;
    const tick = () => { an.getByteFrequencyData(data); [...bars.children].forEach((b, i) => b.style.height = 6 + (data[i] || 0) / 255 * 54 + 'px'); raf = requestAnimationFrame(tick); };
    tick();
    ampStop = () => { cancelAnimationFrame(raf); s.getTracks().forEach(t => t.stop()); ctx.close(); ampStop = null; };
  } catch { toast('Microphone permission denied — amplitude unavailable.'); }
}
function openOverlay() { overlayOpen = true; $('voiceOverlay').hidden = false; $('app').classList.add('blur'); startAmp(); }
function closeOverlay() { overlayOpen = false; $('voiceOverlay').hidden = true; $('app').classList.remove('blur'); recog?.stop(); stopSpeak(); ampStop?.(); }

/* ---------- ui ---------- */
const isMobile = () => matchMedia('(max-width:820px)').matches;
function openSidebar() { $('sidebar').classList.add('open'); $('backdrop').classList.add('show'); }
function closeSidebar() { $('sidebar').classList.remove('open'); $('backdrop').classList.remove('show'); }
function autosize() { const t = $('input'); t.style.height = 'auto'; t.style.height = Math.min(t.scrollHeight, 140) + 'px'; }
const openModal = id => $(id).hidden = false;
function syncPro() { const b = $('confirmPro'); b.disabled = proConfirmed; b.textContent = proConfirmed ? 'Confirmed' : 'Confirm Pro Demo'; }

function init() {
  applySettings(); bindSettings(); fillVoices();
  if ('speechSynthesis' in window) speechSynthesis.onvoiceschanged = fillVoices;
  if (!chats.find(c => c.id === activeId)) activeId = chats[0]?.id || null;
  syncPro(); renderAll();
  if (isMobile()) $('sidebar').classList.remove('closed');

  $('menuBtn').onclick = () => isMobile() ? ($('sidebar').classList.contains('open') ? closeSidebar() : openSidebar()) : $('sidebar').classList.toggle('closed');
  $('backdrop').onclick = closeSidebar;
  $('newChat').onclick = newChat;
  $('search').oninput = renderList;
  $('moreChats').onclick = () => { showAll = !showAll; renderList(); };
  $('openSettings').onclick = () => { closeSidebar(); openModal('settingsModal'); };
  $('openHelp').onclick = () => { closeSidebar(); openModal('helpModal'); };
  $('upgradeCard').onclick = () => { closeSidebar(); openModal('proModal'); };
  document.querySelectorAll('[data-close]').forEach(b => b.onclick = () => $(b.dataset.close).hidden = true);
  document.querySelectorAll('.modal').forEach(m => m.addEventListener('click', e => { if (e.target === m) m.hidden = true; }));
  $('confirmPro').onclick = () => { proConfirmed = true; store(K.pro, true); syncPro(); toast('Pro demo confirmed. (No payment — demo only.)'); };

  $('moreBtn').onclick = e => { e.stopPropagation(); $('moreMenu').hidden = !$('moreMenu').hidden; };
  document.addEventListener('click', () => $('moreMenu').hidden = true);
  $('mmRename').onclick = () => active() ? renameChat(active()) : toast('No chat open.');
  $('mmDelete').onclick = () => active() ? deleteChat(active()) : toast('No chat open.');
  $('mmExport').onclick = () => {
    const c = active(); if (!c) return toast('No chat open.');
    const blob = new Blob([c.messages.map(m => `[${fmtTime(m.time)}] ${m.role}: ${m.content}`).join('\n\n')], {type: 'text/plain'});
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = c.title.replace(/\W+/g, '_') + '.txt'; a.click(); URL.revokeObjectURL(a.href);
  };

  document.querySelectorAll('.card').forEach(b => b.onclick = () => { $('input').value = b.dataset.prompt; $('input').focus(); autosize(); });
  $('attachBtn').onclick = () => $('fileInput').click();
  $('imgBtn').onclick = () => $('imgInput').click();
  $('fileInput').onchange = e => { addFiles(e.target.files); e.target.value = ''; };
  $('imgInput').onchange = e => { addFiles(e.target.files); e.target.value = ''; };
  $('sendBtn').onclick = () => send($('input').value);
  $('input').oninput = autosize;
  $('input').onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey && settings.enter && !e.isComposing) { e.preventDefault(); send($('input').value); } };
  $('micBtn').onclick = () => listen(false);
  $('voiceBtn').onclick = openOverlay;
  $('face').onclick = openOverlay;
  $('face').onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openOverlay(); } };
  $('ovClose').onclick = closeOverlay;
  $('ovStop').onclick = stopSpeak;
  $('ovMic').onclick = () => listen(true);
  document.addEventListener('keydown', e => { if (e.key === 'Escape') { closeOverlay(); document.querySelectorAll('.modal').forEach(m => m.hidden = true); 
