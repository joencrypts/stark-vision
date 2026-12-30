const $ = id => document.getElementById(id);
const icons = {
  devices: 'M8 19H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h13a2 2 0 0 1 2 2v1M6 22h5M9 19v3M2 15h9 M15 10h6a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1h-6a1 1 0 0 1-1-1V11a1 1 0 0 1 1-1M18 19h.1',
  sliders: 'M3 7h3m6 0h9M3 17h9m6 0h3M12 7a3 3 0 1 1-6 0 3 3 0 1 1 6 0M18 17a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  expand:'M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6',
  camera:'M9 4h6l2 3h3a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2h3ZM16 13a4 4 0 1 1-8 0 4 4 0 1 1 8 0',
  glasses:'M2 14l2-8 2-2h2m14 10-2-8-2-2h-2M2 13q4-2 8 0v3q0 3-4 3t-4-3Zm12 0q4-2 8 0v3q0 3-4 3t-4-3Zm-4 1q2-2 4 0',
  image:'M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2M3 17l5-5 4 4 4-5 5 5M10 8a1.5 1.5 0 1 1-3 0 1.5 1.5 0 1 1 3 0',
  capture:'M5 9V5h4m6 0h4v4m0 6v4h-4m-6 0H5v-4M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  x:'M6 6l12 12M6 18 18 6',
  chip:'M5 5h14v14H5zM9 9h6v6H9zM9 2v3m6-3v3m-6 14v3m6-3v3M2 9h3m-3 6h3m14-6h3m-3 6h3',
  chevron:'M9 6l6 6-6 6',
  mute:'M3 9h4l5-4v14l-5-4H3ZM17 10l5 5m-5 0 5-5',
  sound:'M3 9h4l5-4v14l-5-4H3ZM16 9a5 5 0 0 1 0 6m3-9a9 9 0 0 1 0 12',
  new:'M12 4H5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h13a2 2 0 0 0 2-2v-7M17 3l4 4M10 14l1-4 8-8 3 3-8 8Z',
  focus:'M2 8V5a2 2 0 0 1 2-2h4m8 0h4a2 2 0 0 1 2 2v3m0 8v3a2 2 0 0 1-2 2h-4m-8 0H4a2 2 0 0 1-2-2v-3M5 12q7-9 14 0-7 9-14 0M12 12h.1',
  arrow:'M6 18 18 6M7 6h11v11',
  scan:'M3 8V4h4m10 0h4v4m0 8v4h-4M7 20H3v-4M8 9h8m-4 0v7m-2 0h4',
  globe:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M3 12h18M12 3q-8 9 0 18 8-9 0-18',
  mic:'M9 5a3 3 0 0 1 6 0v7a3 3 0 0 1-6 0ZM5 11v1a7 7 0 0 0 14 0v-1M12 19v3',
  send:'M12 20V4m-7 7 7-7 7 7',
  stop:'M6 6h12v12H6z',
  shield:'M12 2l8 3v6q0 7-8 11-8-4-8-11V5ZM8.5 11.5l2.5 2.5 5-5',
};
function icon(element, name) {
  // Icon geometry is constant. All user and provider content goes through textContent.
  element.innerHTML = '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="' + icons[name] + '"/></svg>';
}
document.querySelectorAll('[data-icon]').forEach(i => icon(i, i.dataset.icon));
const el = (tag, text) => Object.assign(document.createElement(tag), { textContent: text });
function show(id, text = '') {
  $(id).textContent = text;
  $(id).hidden = !text;
}

const standalone = document.documentElement.hasAttribute('data-standalone');
const device = standalone ? await import('./standalone.js') : null;

async function api(path, method = 'GET', data, signal) {
  if (standalone) return device.action(path, method, data, signal);
  const response = await fetch(path, {
    method, signal, redirect: 'error', headers: { 'X-Stark-Vision': 'desktop', 'Content-Type': 'application/json' },
    body: data === undefined ? undefined : JSON.stringify(data),
  });
  if (response.status === 204) return;
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'Check the connection and try again.');
  return result;
}

let state, stream, frame, conversation, active, recognition;

let speak = false;
let forget = false;
const video = $('camera');
const cameras = $('swap');
let mediaVersion = 0;
let starting = false;
const dialog = $('dialog');
const question = $('question');
const modes = {
  describe: 'Describe this scene.', read: 'Transcribe all visible text verbatim.', translate: 'Translate the visible text to English.',
};

function displaySource() {
  const media = Boolean(stream || frame);
  $('idle').hidden = media;
  $('capture').hidden = !media;
  $('change').hidden = !stream;
  $('freeze').hidden = !stream;
  video.hidden = !stream;
  $('source').textContent = stream ? stream.getVideoTracks()[0].label || 'Camera live' : frame ? 'Still image' : 'Camera off';
  $('led').classList.toggle('live', !!stream);
  $('payload').textContent = media ? 'One frame per message' : 'Text only';
  if (!state) return;
  if (standalone && !state.configured) {
    $('provider').textContent = 'Connect a model';
    $('modelId').textContent = 'Add your own API key';
    $('privacy').textContent = 'Preview stays on this device. Choose a provider before sending.';
    return;
  }
  const p = state.providers.find(p => p.id === state.provider);
  const target = p?.name ?? 'ChatGPT';
  $('provider').textContent = target + (p?.local ? ' · Local' : '') + (state.configured ? '' : ' · Setup required');
  $('modelId').textContent = state.model;
  $('plan').hidden = state.provider !== 'chatgpt';
  const dest = p?.local ? 'the local ' + target + ' server' : p?.id === 'custom' ? new URL(p.baseUrl).host : target;
  $('privacy').textContent = media
    ? 'Send shares one frame and your question with ' + dest + '. No continuous upload.'
    : 'Your camera is off. Messages go to ' + dest + '.';
}

function closeMedia() {
  mediaVersion++;
  starting = false;
  if (stream) stream.getTracks().forEach(t => t.stop());
  video.srcObject = null;
  stream = frame = undefined;
  $('photo')?.remove();
  displaySource();
}

async function chooseCamera() {
  closeMedia();
  const version = mediaVersion;
  show('feedback');
  openDialog('sources', 'Set up glasses');
  cameras.replaceChildren(new Option('Choose a camera', ''));
  cameras.disabled = true;
  $('start').disabled = true;
  if (!navigator.mediaDevices?.getUserMedia) {
    show('problem', 'Browser camera access is unavailable. Try importing a photo.');
    return;
  }
  // Unsupported constraints can be silently ignored. Only offer named
  // devices if the browser recognizes deviceId. Never start a probe stream.
  const media = navigator.mediaDevices;
  const devices = media.getSupportedConstraints?.().deviceId
    ? await media.enumerateDevices?.().catch(() => []) : [];
  if (version !== mediaVersion || !dialog.open || $('sources').hidden) return;
  for (const device of devices || []) {
    if (device.kind === 'videoinput' && device.deviceId && device.deviceId !== 'default' && device.label) {
      cameras.add(new Option(device.label, device.deviceId));
    }
  }
  cameras.add(new Option('Default camera on this device', ''));
  cameras.disabled = false;
}

async function startCamera() {
  if (starting || cameras.disabled || cameras.selectedIndex < 1) return;
  const version = mediaVersion;
  const id = cameras.value;
  starting = cameras.disabled = $('start').disabled = true;
  show('problem');
  try {
    const opened = await navigator.mediaDevices.getUserMedia({
      audio: false, video: id ? { deviceId: { exact: id }, width: { ideal: 1920 } } : true,
    });
    if (version !== mediaVersion || document.hidden || !dialog.open || $('sources').hidden) {
      opened.getTracks().forEach(t => t.stop());
      if (version === mediaVersion) closeMedia();
      return;
    }
    stream = opened;
    const track = stream.getVideoTracks()[0];
    if (id && track.getSettings().deviceId !== id) throw new Error('Unverified camera');
    track.onended = () => {
      if (version !== mediaVersion) return;
      if (starting) dialog.close();
      closeMedia();
      show('feedback', 'Camera disconnected. Open Set up glasses to reconnect.');
    };
    video.srcObject = stream;
    await video.play();
    if (version !== mediaVersion) return;
    if (document.hidden || !dialog.open || $('sources').hidden) return closeMedia();
    starting = false;
    dialog.close();
    displaySource();
  } catch {
    if (version !== mediaVersion) return;
    closeMedia();
    cameras.disabled = $('start').disabled = false;
    show('problem', 'Could not open that camera. Check the connection and browser permissions, or import a photo.');
  }
}

function jpeg(source, w, h) {
  if (!w || !h) throw new Error('The camera is still starting. Try again in a moment.');
  const scale = Math.min(1, 1600 / Math.max(w, h));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(w * scale));
  canvas.height = Math.max(1, Math.round(h * scale));
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.86);
}

function still(data) {
  closeMedia();
  const photo = new Image();
  photo.id = 'photo';
  photo.alt = 'Selected frame';
  photo.src = frame = data;
  video.after(photo);
  displaySource();
  show('feedback');
}
$('glasses').onclick = $('change').onclick = chooseCamera;
$('start').onclick = startCamera;
$('clear').onclick = closeMedia;
cameras.onchange = () => { $('start').disabled = cameras.selectedIndex < 1; };
$('freeze').onclick = () => {
  try { still(jpeg(video, video.videoWidth, video.videoHeight)); }
  catch (error) { show('feedback', error.message); }
};
$('upload').onclick = () => $('file').click();
$('file').onchange = async () => {
  const [file] = $('file').files;
  $('file').value = '';
  if (!file) return;
  if (!['image/jpeg','image/webp','image/png'].includes(file.type) || file.size > 20 * 1024 * 1024) {
    return show('feedback', 'Choose a JPEG, PNG or WebP under 20 MiB.');
  }
  const version = ++mediaVersion;
  try {
    const bitmap = await createImageBitmap(file);
    try { if (version === mediaVersion) still(jpeg(bitmap, bitmap.width, bitmap.height)); }
    finally { bitmap.close(); }
  } catch { show('feedback', 'This image could not be opened. Try a different file.'); }
};
if (!document.fullscreenEnabled) $('expand').hidden = true;
$('expand').onclick = () => document.fullscreenElement ? document.exitFullscreen() : $('finder').requestFullscreen();

function addMessage(role, text, withImage = false) {
  const article = el('article','');
  article.className = role;
  if (role === 'assistant') article.append(el('strong', 'Stark Vision'));
  else if (withImage) article.append(el('small', 'Frame attached'));
  const content = el('span', text);
  article.append(content);
  $('messages').append(article);
  $('intro').hidden = true;
  $('scroll').scrollTop = $('scroll').scrollHeight;
  return article;
}

function cancel() {
  active?.abort();
  speechStop();
}

function reset() {
  cancel();
  if (conversation) api('/conversations/' + conversation, 'DELETE').catch(() => {});
  conversation = null;
  $('messages').replaceChildren();
  $('intro').hidden = false;
  question.value = '';
  show('feedback');
}
$('reset').onclick = reset;

async function send(mode = 'ask') {
  if (active) return cancel();
  if (!state?.configured) {
    if (standalone && modes[mode]) question.value = modes[mode];
    return settings();
  }
  const text = modes[mode] || question.value.trim();
  if (!text && !stream && !frame) return show('feedback', 'Enter a question or choose an image first.');
  if (mode !== 'ask' && !stream && !frame) {
    question.value = text;
    question.focus();
    return show('feedback', 'Import a photo or start a preview, then send your question.');
  }
  speechStop();
  show('feedback');
  const controller = active = new AbortController();
  const button = $('send');
  button.setAttribute('aria-label', button.title = 'Cancel request');
  icon(button.firstElementChild, 'stop');
  let user, pending;
  try {
    const image = stream ? jpeg(video, video.videoWidth, video.videoHeight) : frame;
    user = addMessage('user', text || 'What do you see?', !!image);
    question.value = '';
    pending = addMessage('assistant', 'Thinking…');
    const result = await api('/chat', 'POST', {
      mode, text, images: image ? [image.split(',')[1]] : [], conversation_id: conversation, revision: state.revision,
    }, controller.signal);
    if (controller.signal.aborted) return;
    conversation = result.conversation_id;
    pending.lastElementChild.textContent = result.text;
    $('scroll').scrollTop = Math.min(pending.offsetTop - 8, $('scroll').scrollHeight);
    if (speak && !document.hidden) window.speechSynthesis.speak(new SpeechSynthesisUtterance(result.text));
  } catch (error) {
    if (user?.isConnected) {
      user.remove();
      pending.remove();
      if (!question.value) question.value = text;
      $('intro').hidden = $('messages').childElementCount > 0;
    }
    if (!controller.signal.aborted) show('feedback', error.message);
  } finally {
    active = undefined;
    button.setAttribute('aria-label', button.title = 'Send question');
    icon(button.firstElementChild, 'send');
  }
}
$('composer').onsubmit = event => { event.preventDefault(); send(); };
question.onkeydown = event => {
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
    event.preventDefault();
    if (!active) send();
  }
};
document.querySelectorAll('[data-mode]').forEach(b => b.onclick = () => send(b.dataset.mode));

const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
$('mic').hidden = !Recognition;
$('voice').hidden = !window.speechSynthesis;
function speechStop() {
  recognition?.abort();
  window.speechSynthesis?.cancel();
}
$('voice').onclick = () => {
  speak = !speak;
  $('voice').setAttribute('aria-pressed', String(speak));
  icon($('voice').firstElementChild, speak ? 'sound' : 'mute');
  if (!speak) window.speechSynthesis.cancel();
};
$('mic').onclick = () => {
  if (recognition) return recognition.stop();
  if (!confirm('Your browser may send audio to its speech service for transcription. Continue?')) return;
  const rec = recognition = new Recognition();
  rec.lang = navigator.language;
  rec.onresult = e => { question.value = (question.value + ' ' + e.results[0][0].transcript).trim().slice(0,8000); };
  rec.onerror = e => { if (e.error !== 'aborted') show('feedback', 'Dictation unavailable. Type your question instead.'); };
  rec.onend = () => { recognition = undefined; $('mic').setAttribute('aria-pressed','false'); };
  $('mic').setAttribute('aria-pressed','true');
  rec.start();
};
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    if (starting && !$('sources').hidden) dialog.close();
    if (stream || starting) closeMedia();
    speechStop();
  }
});
window.addEventListener('pagehide', closeMedia);

function openDialog(id, title) {
  ['config','pairing','notice','sources'].forEach(name => $(name).hidden = id !== name);
  show('title', title);
  show('problem');
  dialog.showModal();
}
$('close').onclick = $('ok').onclick = () => dialog.close();
dialog.onclose = () => {
  if (dialog.open) return;
  if (starting) closeMedia();
  $('key').value = '';
  $('pairing').replaceChildren();
  cameras.replaceChildren();
};

function fields() {
  const id = $('providerSelect').value;
  const p = state.providers.find(p => p.id === id);
  const plan = id === 'chatgpt';
  $('available').hidden = true;
  $('discover').hidden = !p?.local;
  $('subscription').hidden = !plan;
  $('keyFields').hidden = plan;
  for (const field of ['modelField','base','key']) $(field).disabled = plan;
  $('save').hidden = plan && !state.chatgpt.connected;
  $('key').value = '';
  forget = false;
  show('problem');
  if (plan) {
    const { connected, accounts } = state.chatgpt;
    $('accounts').hidden = !accounts.length;
    $('account').replaceChildren(...accounts.map(a => new Option(a.label + (a.active ? ' · Connected' : ''), a.id, false, a.active)), new Option('Add another account', 'new'));
    $('logout').hidden = !connected;
    return;
  }
  $('modelField').value = p.model;
  $('base').value = p.baseUrl;
  $('baseLabel').hidden = p.requiresKey;
  $('base').disabled = p.requiresKey;
  $('key').placeholder = p.hasKey ? 'Key set · Leave blank to keep' : p.requiresKey ? 'Required for this provider' : 'Optional';
  $('forget').hidden = !p.hasKey;
  $('key').required = p.requiresKey && !p.hasKey;
  if (standalone) {
    show('hint', device.setupHint(p));
    $('forget').textContent = 'Clear this key on save';
    return;
  }
  show('hint', p.local ? 'Start your local server and load a vision model. Use its exact model ID. Only loopback addresses are allowed.'
    : p.id === 'custom' ? 'Use a trusted OpenAI-compatible API root, including its version path. Changing servers clears the saved key.'
    : 'Requests go to ' + new URL(p.baseUrl).host + '. Your provider may charge for API use. Keys stay in gateway memory.');
}

async function settings() {
  try {
    const updated = await api('/admin/state');
    if (state && updated.revision !== state.revision) { reset(); closeMedia(); }
    state = updated;
    displaySource();
    const options = state.providers.map(p => new Option(p.name, p.id));
    if (!standalone) options.unshift(new Option('ChatGPT plan', 'chatgpt'));
    $('providerSelect').replaceChildren(...options);
    $('providerSelect').value = state.provider;
    fields();
    openDialog('config', 'Connection settings');
  } catch { show('feedback', 'Could not load connections. Reload the page and try again.'); }
}
$('settings').onclick = $('model').onclick = settings;
$('providerSelect').onchange = fields;
$('forget').onclick = () => {
  forget = true;
  $('key').value = '';
  $('key').placeholder = 'Will clear on save';
  $('forget').hidden = true;
};
function connection() {
  const data = { provider: $('providerSelect').value, revision: state.revision };
  if (data.provider !== 'chatgpt') {
    if (!$('base').disabled) data.baseUrl = $('base').value.trim();
    if (forget || $('key').value) data.apiKey = $('key').value.trim();
  }
  return data;
}
$('base').oninput = () => {
  $('available').hidden = true;
  if (standalone) {
    $('key').value = '';
    $('key').placeholder = 'Re-enter key for this server if required';
  }
};
$('discover').onclick = async () => {
  const data = connection();
  $('discover').disabled = true;
  $('available').hidden = true;
  show('problem');
  try {
    const { models } = await api('/admin/models', 'POST', data);
    if (!dialog.open || $('providerSelect').value !== data.provider || $('base').value.trim() !== data.baseUrl) return;
    if (!models.length) return show('problem', 'No models found. Download or load a vision model first.');
    const list = $('modelList');
    list.replaceChildren(new Option('Choose a vision-capable model', ''), ...models.map(id => new Option(id, id)));
    $('available').hidden = false;
    list.focus();
  } catch (error) { show('problem', error.message); }
  finally { $('discover').disabled = false; }
};
$('modelList').onchange = () => {
  if ($('modelList').value) $('modelField').value = $('modelList').value;
};
$('config').onsubmit = async event => {
  event.preventDefault();
  const data = connection();
  if (data.provider !== 'chatgpt') data.model = $('modelField').value.trim();
  $('save').disabled = true;
  try {
    const firstUse = standalone && !state.configured;
    state = await api('/admin/config', 'PUT', data);
    if (firstUse) {
      displaySource();
      show('feedback');
    } else {
      reset();
      closeMedia();
    }
    dialog.close();
  } catch (error) { show('problem', error.message); }
  finally { $('save').disabled = false; }
};

$('login').onclick = async () => {
  $('login').disabled = true;
  try {
    const id = $('accounts').hidden ? undefined : $('account').value;
    const { url } = await api('/admin/connect', 'POST', { id });
    closeMedia();
    location.assign(url);
  } catch (error) { show('problem', error.message); }
  finally { $('login').disabled = false; }
};
$('logout').onclick = async () => {
  $('logout').disabled = true;
  try {
    state = await api('/admin/disconnect','POST');
    reset();
    closeMedia();
    dialog.close();
  } catch (error) {
    await settings();
    show('problem', error.message);
  } finally { $('logout').disabled = false; }
};

function renderPairing() {
  const panel = $('pairing');
  panel.replaceChildren();
  if (!state.links.length) {
    panel.append(el('h3','This computer only'), el('p','For Meta glasses, pair in Meta AI and use the native app. To use this gateway from the iPhone app, restart it on a trusted private network.'),
      el('code','npm start -- --lan'), el('p','Reopen Pair device for the gateway address and token. LAN traffic is unencrypted. Use a trusted TLS certificate for encrypted pairing.'));
    panel.append(el('p','The iOS simulator can pair on this Mac using the address below.'), el('code', location.origin));
  } else {
    panel.append(el('p','In the iPhone app, enter the address for your network and the pairing token. Only share it with devices you trust.'));
  }
  for (const link of state.links) panel.append(el('code',link));
  if (state.links.some(link => link.startsWith('http:'))) panel.append(el('p','Unencrypted connection. Keep both devices on a trusted private network.'));
  const reveal = el('button','Reveal token');
  const rotate = el('button','Revoke all device access');
  rotate.className = 'text';
  const token = el('code','');
  token.hidden = true;
  async function action(path) {
    try {
      const result = await api('/admin/' + path,'POST');
      if (!dialog.open || !panel.contains(token)) return;
      token.textContent = result.token;
      token.hidden = false;
      reveal.hidden = true;
      if (path === 'rotate') reset();
    } catch (error) { show('problem', error.message); }
  }
  reveal.onclick = () => action('pair');
  rotate.onclick = () => {
    if (confirm('Disconnect all paired devices and clear current conversations?')) action('rotate');
  };
  panel.append(reveal,token,rotate);
}
$('pair').onclick = () => {
  if (standalone) {
    device.guide($('pairing'));
    openDialog('pairing', 'Install web app');
    return;
  }
  if (!state) return show('feedback','Gateway unavailable. Reload this page.');
  renderPairing();
  openDialog('pairing','Pair device');
};

if (standalone) {
  window.addEventListener('pagehide', () => {
    dialog.close();
    $('key').value = '';
    reset();
    device.forgetAll();
  });
  window.addEventListener('pageshow', async event => {
    if (event.persisted) {
      state = await api('/admin/state');
      displaySource();
    }
  });
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js', { scope: './', updateViaCache: 'none' })
      .catch(() => show('feedback', 'Offline launch unavailable. You can still use this app online.'));
  }
}

try {
  state = await api('/admin/state');
  displaySource();
  if (standalone && location.hash === '#settings') await settings();
  if (location.hash === '#glasses') await chooseCamera();
  const result = !standalone && new URLSearchParams(location.search).get('connection');
  if (result) history.replaceState(null,'','/');
  if (result === 'failed') show('feedback','Sign-in was cancelled or the plan was unavailable. Check your account and try again in Settings.');
  if (result === 'connected' && state.chatgpt.connected) {
    const activeId = state.chatgpt.accounts.find(a => a.active)?.id;
    const preference = 'plan-notice-' + activeId;
    if (!localStorage.getItem(preference)) {
      openDialog('notice','You’re using your ChatGPT plan');
      localStorage.setItem(preference,'shown');
    }
  }
} catch { show('feedback', standalone ? 'Could not start. Reload the app in a current browser.' : 'Could not reach the gateway. Open the local address printed at startup.'); }
