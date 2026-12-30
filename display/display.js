import { action, forgetAll } from './standalone.js';

const $ = id => document.getElementById(id);
const tasks = [
  ['describe', 'Describe scene'], ['read', 'Read text'],
  ['translate', 'Translate to English'], ['ask', 'Ask a question'],
];
const failures = {
  NotFoundError: 'Camera unavailable. Check your glasses software, developer access and how you opened the app.',
  NotAllowedError: 'Camera access denied. Check app permissions before trying again.',
  NotReadableError: 'Camera busy. End other captures or calls, then try again.',
  OverconstrainedError: 'Unsupported camera settings. Try the native app.',
};
let state = action('/admin/state', 'GET');
let provider, task = 0, stream, session = 0, request;
let screen, returnFocus, notice;
const video = $('video');
const photo = $('photo');

function message(text = '') {
  $('error').textContent = text;
  $('error').hidden = !text;
}

function show(id, status, focus) {
  screen = id;
  message();
  for (const section of document.querySelectorAll('section')) section.hidden = section.id !== id;
  $('status').textContent = status;
  $(id).scrollTop = 0;
  $(focus).focus();
}

function destination() {
  const active = state.providers.find(p => p.id === state.provider);
  return new URL(active.baseUrl).host;
}

function stopCamera() {
  session++;
  stream?.getTracks().forEach(track => track.stop());
  stream = null;
  video.srcObject = null;
  $('capture').disabled = true;
}

function clearSession() {
  stopCamera();
  request?.abort();
  request = null;
  photo.width = photo.height = 0;
  $('question').value = $('key').value = $('model').value = $('base').value = '';
  $('reply').textContent = '';
  task = 0;
}

function home() {
  clearSession();
  state = action('/admin/state', 'GET');
  $('destination').textContent = state.configured ? destination() + ' · ' + state.model : '';
  $('settings').textContent = state.configured ? 'Change model' : 'Set up model';
  $('settings').classList.toggle('primary', !state.configured);
  $('start').classList.toggle('primary', state.configured);
  $('forget').hidden = !state.providers.some(p => p.hasKey);
  show('home', 'Experimental', returnFocus || (state.configured ? 'start' : 'settings'));
  message(notice);
  notice = returnFocus = null;
}

// Only navigation state goes into history. Back must never restart capture.
function leave(reason) {
  clearSession();
  notice = reason;
  if (history.state?.display) history.back();
  else home();
}

window.addEventListener('popstate', event => {
  $('key').value = '';
  if (event.state?.display === 'camera' && screen === 'setup' && photo.width) review();
  else home();
});

function selectProvider(index) {
  provider = state.providers[(index + state.providers.length) % state.providers.length];
  $('provider').textContent = 'Provider · ' + provider.name;
  $('server').hidden = provider.id !== 'custom';
  $('base').value = provider.baseUrl;
  $('host').textContent = provider.id === 'custom' ? '' : new URL(provider.baseUrl).host;
  $('model').value = provider.model;
  $('key').value = '';
  $('key').placeholder = provider.hasKey ? 'Leave blank to keep key' : provider.requiresKey ? 'Required' : 'Optional';
  message();
}

function setup() {
  if (screen === 'home') returnFocus = 'settings';
  history.pushState({ display: 'setup' }, '');
  selectProvider(state.providers.findIndex(p => p.id === state.provider));
  show('setup', 'Local settings', 'provider');
}
$('settings').onclick = $('connect').onclick = setup;
$('base').oninput = () => {
  $('key').value = '';
  $('key').placeholder = 'Re-enter if needed';
};
$('cancelSetup').onclick = () => history.back();
$('save').onclick = () => {
  const apiKey = $('key').value.trim();
  if (provider.requiresKey && !provider.hasKey && !apiKey) return message('Enter your provider API key.');
  try {
    state = action('/admin/config', 'PUT', {
      provider: provider.id, model: $('model').value.trim(),
      baseUrl: $('base').value.trim(), apiKey: apiKey || undefined,
    });
    $('key').value = '';
    returnFocus = 'start';
    history.back();
  } catch (error) { message(error.message); }
};
$('forget').onclick = () => {
  forgetAll();
  home();
  message('Keys cleared from this page.');
};

$('start').onclick = async () => {
  if (screen !== 'home' || document.hidden) return;
  returnFocus = 'start';
  history.pushState({ display: 'camera' }, '');
  show('live', 'Starting camera', 'stop');
  if (!navigator.mediaDevices?.getUserMedia) return leave(failures.NotFoundError);
  const started = ++session;
  try {
    const opened = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
    if (started !== session || document.hidden) {
      opened.getTracks().forEach(track => track.stop());
      if (started === session) leave();
      return;
    }
    stream = opened;
    const track = stream.getVideoTracks()[0];
    track.onended = () => {
      if (started === session) leave('Camera disconnected. Start again when ready.');
    };
    video.srcObject = opened;
    await video.play();
    if (started !== session) return;
    if (document.hidden || track.readyState !== 'live') return leave('Preview stopped.');
    $('status').textContent = 'Camera on';
    $('capture').disabled = false;
    $('capture').focus();
  } catch (error) {
    if (started === session) leave(failures[error.name] || 'Camera could not start. Check your device and permissions.');
  }
};

$('capture').onclick = () => {
  if (!stream || document.hidden) return;
  try {
    if (!video.videoWidth || !video.videoHeight || video.readyState < 2) throw new Error();
    const scale = Math.min(1, 1600 / Math.max(video.videoWidth, video.videoHeight));
    photo.width = Math.round(video.videoWidth * scale);
    photo.height = Math.round(video.videoHeight * scale);
    photo.getContext('2d').drawImage(video, 0, 0, photo.width, photo.height);
    stopCamera();
    review();
  } catch { leave('Could not capture a frame. Try again.'); }
};

function selectTask(index) {
  task = (index + tasks.length) % tasks.length;
  $('task').textContent = 'Task · ' + tasks[task][1];
  $('question').hidden = tasks[task][0] !== 'ask';
  message();
}

function review() {
  $('send').hidden = !state.configured;
  $('connect').hidden = state.configured;
  $('recipient').textContent = state.configured ? 'One frame to ' + destination() : 'Choose a model to send this frame.';
  selectTask(task);
  show('review', 'Camera off', 'task');
}

$('send').onclick = async () => {
  if (screen !== 'review' || !photo.width || !state.configured || document.hidden || request) return;
  const [mode] = tasks[task];
  const text = mode === 'ask' ? $('question').value.trim() : '';
  if (mode === 'ask' && !text) return message('Enter a question first.');
  const current = request = new AbortController();
  show('waiting', 'Camera off', 'cancelSend');
  try {
    const jpeg = photo.toDataURL('image/jpeg', 0.86);
    if (!jpeg.startsWith('data:image/jpeg;base64,')) throw new Error('Could not encode the frame.');
    const answer = await action('/chat', 'POST', {
      text, mode, images: [jpeg.split(',')[1]], revision: state.revision,
    }, current.signal);
    if (current.signal.aborted) return;
    action('/conversations/' + answer.conversation_id, 'DELETE');
    photo.width = photo.height = 0;
    $('reply').textContent = answer.text;
    $('reply').scrollTop = 0;
    show('answer', 'Answer', 'reply');
  } catch (error) {
    if (!current.signal.aborted) {
      review();
      message(error.message);
    }
  } finally { if (request === current) request = null; }
};
for (const id of ['stop', 'discard', 'cancelSend', 'done']) $(id).onclick = () => leave();

function cycle(id, step) {
  if (id === 'provider') selectProvider(state.providers.indexOf(provider) + step);
  else selectTask(task + step);
}
for (const id of ['provider', 'task']) $(id).onclick = () => cycle(id, 1);

// Select/Enter already activates buttons. Only move focus or change a choice.
document.addEventListener('keydown', event => {
  if (event.isComposing || event.altKey || event.ctrlKey || event.metaKey) return;
  const { key, target } = event;
  if (event.repeat && (key === 'Enter' || key === ' ') && target instanceof HTMLButtonElement) {
    return event.preventDefault();
  }
  if (key === 'Escape' && screen !== 'home') return history.back();
  if (!key.startsWith('Arrow')) return;
  const horizontal = key === 'ArrowLeft' || key === 'ArrowRight';
  if (horizontal && target instanceof HTMLInputElement) return;
  const step = key === 'ArrowDown' || key === 'ArrowRight' ? 1 : -1;
  event.preventDefault();
  if (horizontal && target.classList?.contains('cycle')) return cycle(target.id, step);
  if (!horizontal && target === $('reply')) {
    const remaining = target.scrollHeight - target.clientHeight - target.scrollTop;
    if (step < 0 ? target.scrollTop > 0 : remaining > 1) {
      target.scrollTop += step * target.clientHeight * 0.75;
      return;
    }
  }
  const controls = [...$(screen).querySelectorAll('button:enabled, input, a, [tabindex]')]
    .filter(node => node.getClientRects().length);
  controls[(controls.indexOf(target) + step + controls.length) % controls.length]?.focus();
});

document.addEventListener('visibilitychange', () => {
  if (!document.hidden) return;
  if (['live', 'review', 'waiting', 'answer'].includes(screen) || photo.width) {
    home();
    history.replaceState(null, '');
  }
});
window.addEventListener('pagehide', () => {
  clearSession();
  forgetAll();
});
window.addEventListener('pageshow', event => { if (event.persisted) home(); });

if (window.top === window.self) {
  home();
} else {
  document.querySelector('main').hidden = true;
  message('Open this page directly on your glasses.');
}
