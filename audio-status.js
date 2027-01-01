'use strict';

// One live region follows the current audio operation. Quick starts never show it.
const AUDIO_STATUS_TASKS = new Set();
let audioStatusRegion = null;

function renderAudioStatus() {
  const tasks = [...AUDIO_STATUS_TASKS].filter(task => !task.host || task.host.isConnected);
  const current = tasks.filter(task => task.visible).pop();
  if (!current) {
    audioStatusRegion?.remove();
    audioStatusRegion = null;
    return;
  }
  const host = current.host || tasks.filter(task => task.host).pop()?.host;
  const score = host?.closest?.('.sp-root') || host?.querySelector?.('.sp-root');
  const slot = score?.querySelector('.sp-audio-status');
  if (!audioStatusRegion) {
    audioStatusRegion = document.createElement('div');
    audioStatusRegion.setAttribute('role', 'status');
    audioStatusRegion.setAttribute('aria-atomic', 'true');
  }
  const region = audioStatusRegion;
  region.className = slot ? 'audio-status audio-status-strip' : 'audio-status audio-status-corner';
  const parent = slot || document.body;
  if (region.parentNode !== parent) parent.append(region);
  if (region.textContent !== current.message) region.textContent = current.message;
}

function beginAudioStatus(message, host = null) {
  const task = { message, host, visible: false };
  AUDIO_STATUS_TASKS.add(task);
  const timer = setTimeout(() => {
    task.visible = true;
    renderAudioStatus();
  }, 150);
  return () => {
    clearTimeout(timer);
    if (AUDIO_STATUS_TASKS.delete(task)) renderAudioStatus();
  };
}

// Observe the app's own contexts without changing the browser's AudioContext prototype.
function trackAudioStartup(context) {
  const resume = context.resume.bind(context);
  let pending;
  context.resume = host => {
    const result = resume();
    if (context.state === 'running' || pending) return result;
    const done = beginAudioStatus('Starting audio…', host);
    const finish = () => {
      clearTimeout(timeout);
      done();
      if (pending === finish) pending = null;
    };
    const timeout = setTimeout(finish, 2000);
    pending = finish;
    result.then(finish, finish);
    return result;
  };
  return context;
}
