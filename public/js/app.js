import { analyzePhoto, PhotoRejected } from './analyzer.js';
import { warmUp } from './embedder.js';
import { comboKey } from './hotkey.js';
import { captureFrame, readFile, shrinkForArchive } from './photo.js';
import { addReadings, LIMITS, parseReading } from './readings.js';
import { recordToText } from './record.js';
import { playClick, playError, playScan } from './sounds.js';
import { AI_MODES, createStore, filterHistory, successRate } from './store.js';
import { createTerminal } from './terminal.js';

const BOOT_MS = 1000;
const WARM_UP_DELAY_MS = 500;
const BOOT_MESSAGES = [
  'INITIALIZING SOIL-PASSPORT SYSTEMS...',
  'LOADING ANALYSIS MODULE...',
  'CALIBRATING OPTICAL ANALYZER...',
  'LOADING AI MODULES...',
  'CHECKING CONFIGURATION...',
  'SYSTEM READY'
];
// The Jetson step is an animation only: nothing is sent to a Jetson.
const JETSON_ANIMATION_MS = 1400;
const MAX_FILE_BYTES = 25 * 1024 * 1024;
const MAX_TIMED_ANALYSES = 20;
const SUMMARY_LENGTH = 50;

const byId = (id) => document.getElementById(id);
const el = {
  feed: byId('camera-feed'),
  cameraControls: byId('camera-controls'),
  zoomSlider: byId('zoom-slider'),
  zoomValue: byId('zoom-value'),
  resolution: byId('resolution-select'),
  captured: byId('captured-image'),
  viewfinder: byId('viewfinder'),
  analyze: byId('btn-analyze'),
  upload: byId('file-upload'),
  footer: byId('footer'),
  historyContainer: byId('history-container'),
  historyEmpty: byId('history-empty'),
  modeBadge: byId('ai-mode-badge'),
  radioOffline: byId('radio-offline'),
  radioOnline: byId('radio-online'),
  autoSave: byId('toggle-autosave'),
  modal: byId('dossier-modal'),
  admin: byId('admin-modal'),
  tabs: document.querySelectorAll('.nav-tab'),
  sections: document.querySelectorAll('.content-section'),
  filters: document.querySelectorAll('.filter-btn')
};

function browserStorage() {
  try {
    return window.localStorage;
  } catch {
    return { getItem: () => null, setItem: () => {} };
  }
}

const store = createStore(browserStorage());
const terminal = createTerminal(byId('terminal-output'), byId('terminal-status'));

/* State that only lasts while the app is open. */
const session = {
  startedAt: Date.now(),
  stream: null,
  photoUrl: null,
  analysis: null,       // AbortController of the running analysis
  analysisTimes: [],
  lastActivity: 'SYSTEM INITIALIZED',
  filter: { status: 'all', search: '' },
  openRecord: null      // { entry, saved } for the record on screen
};

const formatTime = (iso) => new Date(iso).toLocaleString();
const pad = (value) => String(value).padStart(2, '0');

function setActivity(text) {
  session.lastActivity = text;
}

/* ---------- photo ---------- */

function setPhoto(url) {
  session.photoUrl = url;
  el.captured.hidden = !url;
  if (url) el.captured.src = url;
  else el.captured.removeAttribute('src');
  refreshAnalyzeButton();
}

function refreshAnalyzeButton() {
  el.analyze.disabled = !session.photoUrl || Boolean(session.analysis);
}

function countScan() {
  store.state.scanCount += 1;
  store.save();
  renderStats();
}

function flashScreen() {
  const flash = document.createElement('div');
  flash.className = 'camera-flash';
  document.body.append(flash);
  setTimeout(() => flash.remove(), 100);
}

/* ---------- camera ---------- */

function stopCamera() {
  session.stream?.getTracks().forEach((track) => track.stop());
  session.stream = null;
}

async function startCamera() {
  stopCamera();
  const [width, height] = store.state.resolution.split('x').map(Number);
  try {
    session.stream = await navigator.mediaDevices.getUserMedia({
      video: {
        facingMode: { ideal: 'environment' },
        width: { ideal: width },
        height: { ideal: height }
      }
    });
    el.feed.srcObject = session.stream;
    el.cameraControls.hidden = false;
  } catch {
    terminal.print('> CAMERA NOT AVAILABLE', 'error');
    terminal.print('> ALLOW CAMERA ACCESS OR USE UPLOAD IMAGE', 'error');
  }
  renderStats();
}

function capture() {
  if (!session.stream || !el.feed.videoWidth) {
    playError();
    terminal.print('> ERROR: NO CAMERA FEED DETECTED', 'error');
    return;
  }
  playScan();
  flashScreen();
  setPhoto(captureFrame(el.feed, store.state.zoom));
  countScan();
  terminal.print('> IMAGE CAPTURED');
  terminal.print('> READY FOR ANALYSIS');
  terminal.setStatus('SCAN COMPLETE');
  setActivity('IMAGE SCAN CAPTURED');
}

function applyZoom() {
  el.zoomSlider.value = store.state.zoom;
  el.zoomValue.textContent = `${store.state.zoom.toFixed(1)}x`;
  el.feed.style.transform = `scale(${store.state.zoom})`;
}

/* ---------- upload ---------- */

async function upload(file) {
  if (!file) return;
  if (!file.type.startsWith('image/')) {
    playError();
    terminal.print('> ERROR: PLEASE SELECT A VALID IMAGE FILE', 'error');
    return;
  }
  if (file.size > MAX_FILE_BYTES) {
    playError();
    terminal.print(`> ERROR: IMAGE TOO LARGE (MAX ${MAX_FILE_BYTES / 1024 / 1024}MB)`, 'error');
    return;
  }
  try {
    const photo = await readFile(file);
    setPhoto(photo.url);
    countScan();
    terminal.print(`> IMAGE UPLOADED: ${file.name}`);
    terminal.print(`> DIMENSIONS: ${photo.width}x${photo.height}px`);
    terminal.print(`> SIZE: ${(file.size / 1024).toFixed(1)}KB`);
    terminal.print('> READY FOR ANALYSIS');
    terminal.setStatus('UPLOAD COMPLETE');
    setActivity(`IMAGE UPLOADED: ${file.name}`);
  } catch {
    playError();
    terminal.print('> ERROR: THAT IMAGE COULD NOT BE OPENED', 'error');
  }
}

/* ---------- analysis ---------- */

function waitFor(ms, signal) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener('abort', () => {
      clearTimeout(timer);
      reject(signal.reason);
    }, { once: true });
  });
}

function setProcessing(active) {
  el.viewfinder.classList.toggle('processing', active);
  el.footer.classList.toggle('processing', active);
  refreshAnalyzeButton();
}

async function buildEntry(fields) {
  return {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    takenAt: new Date().toISOString(),
    image: await shrinkForArchive(session.photoUrl),
    ...fields
  };
}

function archive(entry) {
  store.addEntry(entry);
  renderHistory();
}

/** The readings saved in the admin menu, as numbers (null when not measured). */
function currentReadings() {
  const { temperature, moisture } = store.state.readings;
  return {
    temperature: parseReading(temperature, LIMITS.temperature),
    moisture: parseReading(moisture, LIMITS.moisture)
  };
}

function describeReadings({ temperature, moisture }) {
  if (temperature === null && moisture === null) return 'NO FIELD READINGS';
  const show = (value, unit) => (value === null ? 'NOT MEASURED' : `${value}${unit}`);
  return `FIELD READINGS: ${show(temperature, '°C')}, MOISTURE ${show(moisture, '%')}`;
}

/* ---------- admin menu (O + P) ---------- */

const adminKeys = new Set();

function openAdmin() {
  byId('reading-temperature').value = store.state.readings.temperature ?? '';
  byId('reading-moisture').value = store.state.readings.moisture ?? '';
  byId('admin-status').textContent = `NOW: ${describeReadings(currentReadings())}`;
  el.admin.hidden = false;
  byId('reading-temperature').focus();
}

function closeAdmin() {
  el.admin.hidden = true;
  adminKeys.clear();
}

function saveAdmin() {
  const typed = { temperature: byId('reading-temperature').value.trim(), moisture: byId('reading-moisture').value.trim() };
  const problems = [];
  if (typed.temperature && parseReading(typed.temperature, LIMITS.temperature) === null) {
    problems.push(`TEMPERATURE MUST BE A NUMBER FROM ${LIMITS.temperature.min} TO ${LIMITS.temperature.max}`);
  }
  if (typed.moisture && parseReading(typed.moisture, LIMITS.moisture) === null) {
    problems.push('MOISTURE MUST BE A NUMBER FROM 0 TO 100');
  }
  if (problems.length) {
    playError();
    byId('admin-status').textContent = problems.join('. ');
    return;
  }
  store.state.readings = typed;
  store.save();
  setActivity('FIELD READINGS SAVED');
  closeAdmin();
}

function isTyping(target) {
  return target instanceof HTMLElement && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));
}

function bindAdminKeys() {
  window.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !el.admin.hidden) {
      closeAdmin();
      return;
    }
    if (isTyping(event.target)) return;
    const key = comboKey(event);
    if (!key) return;
    adminKeys.add(key);
    if (adminKeys.has('o') && adminKeys.has('p')) {
      event.preventDefault();
      if (el.admin.hidden) openAdmin();
      else closeAdmin();
      adminKeys.clear();
    }
  });
  window.addEventListener('keyup', (event) => adminKeys.delete(comboKey(event)));
  window.addEventListener('blur', () => adminKeys.clear());

  // The status dot next to ONLINE/OFFLINE opens it too, for phones without a keyboard.
  const dot = byId('admin-dot');
  dot.addEventListener('click', () => {
    playClick();
    openAdmin();
  });
  dot.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    openAdmin();
  });
}

async function recordSuccess(measured, readings, startedAt) {
  const record = addReadings(measured, readings);
  store.state.analysisCount += 1;
  store.state.successCount += 1;
  session.analysisTimes = [...session.analysisTimes, Date.now() - startedAt].slice(-MAX_TIMED_ANALYSES);

  const entry = await buildEntry({ status: 'success', level: record.level, text: recordToText(record) });
  const saved = store.state.autoSave;
  if (saved) archive(entry);
  showRecord(record, entry, saved);
  setActivity('ANALYSIS COMPLETED');
}

async function recordFailure(error) {
  const message = error instanceof PhotoRejected ? error.message : `ANALYSIS FAILED: ${error.message}`;
  playError();
  terminal.print('> ERROR: ANALYSIS FAILED', 'error');
  terminal.print(`> ${message.toUpperCase()}`, 'error');
  store.state.analysisCount += 1;
  store.state.errorCount += 1;
  if (store.state.autoSave) archive(await buildEntry({ status: 'error', text: `ERROR: ${message}` }));
  setActivity('ANALYSIS FAILED');
}

async function runAnalysis() {
  if (!session.photoUrl || session.analysis) return;
  const controller = new AbortController();
  const { signal } = controller;
  const startedAt = Date.now();
  const readings = currentReadings();
  session.analysis = controller;
  setProcessing(true);
  terminal.setStatus('PROCESSING');
  terminal.print('> INITIATING ANALYSIS...');
  terminal.print('> JETSON LINK: DEMO ANIMATION, NOTHING IS SENT');

  try {
    await waitFor(JETSON_ANIMATION_MS, signal);
    terminal.print(store.state.aiMode === AI_MODES.ONLINE
      ? '> SENDING PHOTO TO ONLINE AI...'
      : '> ANALYSING ON THIS PHONE...');

    const { record, engine } = await analyzePhoto(session.photoUrl, {
      mode: store.state.aiMode,
      readings,
      signal,
      onFallback: () => terminal.print('> ONLINE AI UNAVAILABLE, ANALYSING ON THIS PHONE...')
    });

    terminal.print(`> ANALYSIS COMPLETE (${engine === 'online' ? 'ONLINE AI' : 'THIS PHONE'})`);
    terminal.print(`> ${record.verdict.toUpperCase()}`, 'analysis');
    await recordSuccess(record, readings, startedAt);
  } catch (error) {
    if (!signal.aborted) await recordFailure(error);
  } finally {
    if (session.analysis === controller) {
      session.analysis = null;
      setProcessing(false);
      terminal.setStatus('READY');
    }
    store.save();
    renderStats();
  }
}

function clearScanner() {
  session.analysis?.abort();
  session.analysis = null;
  setProcessing(false);
  setPhoto(null);
  terminal.reset([
    '> SOIL-PASSPORT SOIL ANALYSIS SYSTEM',
    '> AI MODULE LOADED',
    '> TERMINAL CLEARED',
    '> AWAITING SCAN: SOIL OR FLOWER...'
  ]);
  terminal.setStatus('READY');
}

/* ---------- soil record modal ---------- */

function showRecord(record, entry, saved) {
  session.openRecord = { entry, saved };
  byId('dossier-ref').textContent = String(Math.floor(Math.random() * 10000)).padStart(4, '0');
  byId('dossier-img').src = entry.image;
  byId('dossier-heading').textContent = `>> ${record.labels.heading}`;
  byId('dossier-temperature').textContent = record.temperature;
  byId('dossier-moisture').textContent = record.moisture;
  byId('dossier-status-label').textContent = record.labels.status;
  record.labels.facts.forEach((label, i) => { byId(`dossier-fact-${i}`).textContent = label; });
  byId('dossier-colour').textContent = record.colour;
  byId('dossier-plants').textContent = record.plantCover;
  byId('dossier-surface').textContent = record.surface;
  byId('dossier-title').textContent = record.verdict;
  byId('dossier-title').className = `section-content lvl-${record.level}`;
  byId('dossier-description').textContent = record.description;
  byId('dossier-recommendation').textContent = record.recommendation;
  byId('dossier-recommendation').className = `section-content warning lvl-${record.level}`;
  el.modal.hidden = false;
  playScan();
}

function closeRecord(keep) {
  if (!session.openRecord) return;
  const { entry, saved } = session.openRecord;
  session.openRecord = null;
  el.modal.hidden = true;
  if (keep && !saved) archive(entry);
  if (!keep && saved) {
    store.removeEntry(entry.id);
    renderHistory();
  }
  terminal.print(keep ? '> RECORD ARCHIVED SUCCESSFULLY' : '> RECORD DISCARDED');
  renderStats();
}

/* ---------- DATA tab ---------- */

function renderEntry(entry) {
  const image = document.createElement('img');
  image.src = entry.image;
  image.alt = 'Scan';
  const thumbnail = document.createElement('div');
  thumbnail.className = 'history-thumbnail';
  thumbnail.append(image);

  const badge = document.createElement('span');
  badge.className = 'status-badge';
  badge.textContent = entry.status === 'success' ? '✓ SUCCESS' : '✗ ERROR';
  const status = document.createElement('div');
  status.className = `history-status ${entry.status}`;
  status.append(badge);

  const time = document.createElement('div');
  time.className = 'history-time';
  time.textContent = formatTime(entry.takenAt);

  const firstLine = entry.text.split('\n')[0];
  const summary = document.createElement('div');
  summary.className = 'history-summary';
  summary.textContent = firstLine.length > SUMMARY_LENGTH
    ? `${firstLine.slice(0, SUMMARY_LENGTH)}...`
    : firstLine;

  const info = document.createElement('div');
  info.className = 'history-info';
  info.append(status, time, summary);

  const row = document.createElement('div');
  row.className = 'history-entry';
  row.append(thumbnail, info);
  row.addEventListener('click', () => {
    playClick();
    openHistoryEntry(entry);
  });
  return row;
}

function renderHistory() {
  const shown = filterHistory(store.state.history, session.filter, formatTime);
  byId('history-count').textContent = shown.length;
  el.historyEmpty.hidden = shown.length > 0;
  el.historyContainer.querySelectorAll('.history-entry').forEach((row) => row.remove());
  el.historyContainer.append(...shown.map(renderEntry));
}

function openHistoryEntry(entry) {
  switchTab('scanner');
  terminal.reset([
    '> RECORD RETRIEVED',
    `> TIMESTAMP: ${formatTime(entry.takenAt)}`,
    `> STATUS: ${entry.status.toUpperCase()}`
  ]);
  terminal.print(entry.text, 'analysis');
  terminal.print('> IMAGE RESTORED - READY FOR RE-ANALYSIS');
  setPhoto(entry.image);
  setActivity(`VIEWED RECORD: ${formatTime(entry.takenAt)}`);
}

/* ---------- STAT tab ---------- */

function uptime() {
  const total = Math.floor((Date.now() - session.startedAt) / 1000);
  return `${pad(Math.floor(total / 3600))}:${pad(Math.floor(total / 60) % 60)}:${pad(total % 60)}`;
}

function averageAnalysisTime() {
  const times = session.analysisTimes;
  if (times.length === 0) return 'N/A';
  return `${(times.reduce((a, b) => a + b, 0) / times.length / 1000).toFixed(1)}s`;
}

function renderStats() {
  const { state } = store;
  const set = (id, value) => { byId(id).textContent = value; };
  set('system-uptime', uptime());
  set('memory-status', `${(JSON.stringify(state.history).length / 1024).toFixed(1)}KB USED`);
  set('camera-status', session.stream ? 'ACTIVE' : 'INACTIVE');
  set('camera-resolution', session.stream ? state.resolution : 'N/A');
  set('scan-count', state.scanCount);
  set('analysis-count', state.analysisCount);
  set('success-rate', successRate(state));
  set('error-count', state.errorCount);
  set('avg-analysis-time', averageAnalysisTime());
  set('last-activity', session.lastActivity);
}

function renderClock() {
  byId('current-date').textContent = new Date().toLocaleString('en-US', {
    month: 'short', day: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit'
  });
}

/* ---------- SETTINGS tab ---------- */

function renderSettings() {
  const online = store.state.aiMode === AI_MODES.ONLINE;
  el.modeBadge.textContent = online ? 'ONLINE' : 'OFFLINE';
  el.modeBadge.classList.toggle('online', online);
  el.radioOnline.checked = online;
  el.radioOffline.checked = !online;
  el.autoSave.checked = store.state.autoSave;
}

function setMode(mode) {
  store.state.aiMode = mode;
  store.save();
  renderSettings();
  setActivity(`AI MODE: ${mode.toUpperCase()}`);
}

/* ---------- navigation and wiring ---------- */

function switchTab(name) {
  el.tabs.forEach((tab) => tab.classList.toggle('active', tab.dataset.tab === name));
  el.sections.forEach((section) => section.classList.toggle('active', section.id === `${name}-section`));
}

function onClick(id, handler) {
  byId(id).addEventListener('click', () => {
    playClick();
    handler();
  });
}

function bindEvents() {
  onClick('btn-scan', capture);
  onClick('btn-upload', () => el.upload.click());
  onClick('btn-analyze', runAnalysis);
  onClick('btn-clear', clearScanner);
  onClick('btn-save-dossier', () => closeRecord(true));
  onClick('btn-admin-save', saveAdmin);
  onClick('btn-admin-close', closeAdmin);
  onClick('btn-admin-clear', () => {
    byId('reading-temperature').value = '';
    byId('reading-moisture').value = '';
  });
  bindAdminKeys();
  onClick('btn-close-dossier', () => closeRecord(false));
  onClick('btn-clear-history', () => {
    store.clearHistory();
    renderHistory();
    setActivity('HISTORY CLEARED');
  });
  onClick('btn-save-settings', () => {
    store.save();
    terminal.print('> SETTINGS SAVED');
    setActivity('SETTINGS SAVED');
  });
  onClick('btn-reset-settings', () => {
    store.resetSettings();
    renderSettings();
    terminal.print('> SETTINGS RESET TO DEFAULT');
    setActivity('SETTINGS RESET');
  });

  el.upload.addEventListener('change', () => {
    const [file] = el.upload.files;
    el.upload.value = ''; // lets the same photo be picked twice in a row
    upload(file);
  });
  el.tabs.forEach((tab) => tab.addEventListener('click', () => {
    playClick();
    switchTab(tab.dataset.tab);
  }));
  el.radioOffline.addEventListener('change', () => setMode(AI_MODES.OFFLINE));
  el.radioOnline.addEventListener('change', () => setMode(AI_MODES.ONLINE));
  el.autoSave.addEventListener('change', () => {
    store.state.autoSave = el.autoSave.checked;
    store.save();
  });
  byId('history-search').addEventListener('input', ({ target }) => {
    session.filter.search = target.value;
    renderHistory();
  });
  el.filters.forEach((button) => button.addEventListener('click', () => {
    playClick();
    el.filters.forEach((other) => other.classList.toggle('active', other === button));
    session.filter.status = button.dataset.filter;
    renderHistory();
  }));
  el.zoomSlider.addEventListener('input', () => {
    store.state.zoom = Number(el.zoomSlider.value);
    applyZoom();
    store.save();
  });
  el.resolution.addEventListener('change', () => {
    store.state.resolution = el.resolution.value;
    store.save();
    startCamera();
  });
}

function playBootSequence() {
  const status = byId('boot-status');
  const bar = byId('boot-progress-bar');
  BOOT_MESSAGES.forEach((message, index) => {
    setTimeout(() => {
      status.textContent = message;
      bar.style.width = `${((index + 1) / BOOT_MESSAGES.length) * 100}%`;
    }, (BOOT_MS / BOOT_MESSAGES.length) * index);
  });
  setTimeout(() => byId('boot-screen').classList.add('hidden'), BOOT_MS);
}

function registerOfflineSupport() {
  if (!('serviceWorker' in navigator)) return;
  // When a new version takes over, reload once so the page runs the new code.
  const hadController = Boolean(navigator.serviceWorker.controller);
  let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || reloaded) return;
    reloaded = true;
    window.location.reload();
  });
  navigator.serviceWorker.register('sw.js').catch(() => {
    // The app still works online; it just would not open without internet.
  });
}

function start() {
  bindEvents();
  el.resolution.value = store.state.resolution;
  applyZoom();
  renderSettings();
  renderHistory();
  renderStats();
  renderClock();
  setInterval(() => {
    renderClock();
    renderStats();
  }, 1000);
  playBootSequence();
  startCamera();
  registerOfflineSupport();
  setTimeout(warmUp, BOOT_MS + WARM_UP_DELAY_MS);
}

start();
