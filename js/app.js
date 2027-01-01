// ---------------------------------------------------------------------------
// app.js - the main program: buttons, pages, and the loop that keeps the
// gauges moving. The other files do the car talk:
//   ble.js       Bluetooth connection to the adapter
//   elm327.js    OBD2 requests and decoding
//   simulator.js the pretend car for Demo mode
//   gauge.js     round dial drawing
//   dtc.js       trouble code meanings
//   extras.js    brand-specific data (doors etc.)
// ---------------------------------------------------------------------------

import { BleTransport, webBluetoothAvailable } from './ble.js';
import { ObdCar } from './elm327.js';
import { DemoCar } from './simulator.js';
import { Gauge } from './gauge.js';
import { PIDS, PID_BY_NUMBER, pidHex } from './pids.js';
import { convert, formatValue } from './units.js';
import { describeCode, SEVERITY } from './dtc.js';
import { PROFILES, readExtra } from './extras.js';
import { TILES, remember, clearHistory } from './health.js';
import { partsForCode, partsForTile, STORES, searchText } from './parts.js';

// ---------- Small helpers -------------------------------------------------

const $ = (sel) => document.querySelector(sel);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Make an element: h('div', {class: 'x'}, 'text', child) */
function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (v !== false && v !== null && v !== undefined) el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) if (kid !== null && kid !== undefined && kid !== false) el.append(kid instanceof Node ? kid : String(kid));
  return el;
}

function toast(msg, ms = 3500) {
  const t = $('#toast');
  t.textContent = msg; t.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { t.hidden = true; }, ms);
}

const timeText = (ms) => new Date(ms).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

// ---------- Settings (saved in this browser) ------------------------------

const SETTINGS_KEY = 'obd-dash-settings';
const settings = { units: 'us', redline: 6500, showAll: false, car: '', ...JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}') };
const saveSettings = () => localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));

// ---------- Saved codes ------------------------------------------------------
// The last REAL scan is saved so you can look at it later with no adapter.
// Older versions of the app also saved DEMO codes here by mistake, so any
// saved demo codes are thrown away.
const CODES_KEY = 'obd-dash-last-codes';
function loadSavedCodes() {
  try {
    const saved = JSON.parse(localStorage.getItem(CODES_KEY) || 'null');
    if (saved && !saved.demo) return saved;
  } catch { /* unreadable: forget it */ }
  localStorage.removeItem(CODES_KEY);
  return null;
}

// ---------- App state -----------------------------------------------------

const state = {
  car: null,          // ObdCar or DemoCar while connected
  transport: null,    // BleTransport (real adapter only)
  demo: false,
  connected: false,
  page: 'dash',
  values: {},         // latest live values { pid: metricValue }
  voltage: null,
  paused: 0,          // >0 while a one-off read (codes, VIN...) runs
  codes: loadSavedCodes(),
  freeze: null,
  selectedCode: null,
  livePos: 0,
  slowPos: 0,
};

// ---------- Gauges --------------------------------------------------------

function gaugeOptions() {
  const us = settings.units === 'us';
  const red = Number(settings.redline) || 6500;
  return {
    rpm: { title: 'RPM', unit: 'rpm', min: 0, max: Math.ceil((red + 1000) / 1000) * 1000, major: 1000, minor: 5, warn: red - 500, danger: red, labelDiv: 1000 },
    speed: us ? { title: 'Speed', unit: 'mph', min: 0, max: 160, major: 20, minor: 4 }
      : { title: 'Speed', unit: 'km/h', min: 0, max: 260, major: 20, minor: 4 },
    coolant: us ? { title: 'Coolant', unit: '°F', min: 100, max: 260, major: 40, minor: 4, warn: 230, danger: 245 }
      : { title: 'Coolant', unit: '°C', min: 40, max: 140, major: 20, minor: 4, warn: 110, danger: 118 },
    throttle: { title: 'Throttle', unit: '%', min: 0, max: 100, major: 20, minor: 4 },
    load: { title: 'Engine load', unit: '%', min: 0, max: 100, major: 20, minor: 4 },
    boost: us ? { title: 'Boost / vacuum', unit: 'psi', min: -15, max: 25, major: 5, minor: 5, decimals: 1, warn: 18, danger: 22 }
      : { title: 'Boost / vacuum', unit: 'kPa', min: -100, max: 150, major: 50, minor: 5, warn: 120, danger: 150 },
  };
}

const gauges = {};
function setupGauges() {
  const o = gaugeOptions();
  for (const key of Object.keys(o)) gauges[key] = new Gauge($(`#g-${key}`), o[key]);
}
function reconfigureGauges() {
  const o = gaugeOptions();
  for (const key of Object.keys(o)) gauges[key].configure(o[key]);
}

// Which PID feeds which gauge (boost is worked out from two PIDs).
const GAUGE_PIDS = { rpm: 0x0c, speed: 0x0d, coolant: 0x05, throttle: 0x11, load: 0x04, boost: 0x0b };

function updateGauges() {
  const v = state.values;
  const show = (key, kind, metric) => gauges[key].set(metric === undefined || metric === null ? null : convert(kind, metric, settings.units).value);
  show('rpm', 'rpm', v[0x0c]);
  show('speed', 'speed', v[0x0d]);
  show('coolant', 'temp', v[0x05]);
  show('throttle', 'percent', v[0x11]);
  show('load', 'percent', v[0x04]);
  const baro = v[0x33] ?? 101.3;
  show('boost', 'boost', v[0x0b] === undefined ? null : v[0x0b] - baro);
}

/** Dim the gauges this car doesn't support. */
function markUnsupportedGauges() {
  for (const [key, pid] of Object.entries(GAUGE_PIDS)) {
    if (state.car && !state.car.supported.has(pid)) gauges[key].setUnsupported();
    else gauges[key].set(null);
  }
}

// ---------- Dashboard status tiles -------------------------------------------
// The tiles, their green/yellow/red rules and explanations live in health.js.

function tileValue(t) {
  if (t.special === 'voltage') return state.voltage ?? state.values[0x42] ?? null;
  if (t.special === 'mil') return state.codes?.milOn ?? null;
  return state.values[t.pid] ?? null;
}

function tileContext() {
  const rpm = state.values[0x0c] ?? 0;
  const running = rpm > 400 || (state.voltage ?? 0) > 13.2;
  return { running, idle: running && (state.values[0x0d] ?? 0) < 2 };
}

/** Rate one tile: returns {tone, word, text, unit, value}. */
function rateTile(t) {
  const v = tileValue(t);
  if (v === null) return { tone: '', word: t.special === 'mil' ? 'Tap Codes' : '', text: '--', unit: '', value: null };
  const r = t.rate(v, tileContext());
  if (t.special === 'mil') return { ...r, text: r.word, word: '', unit: '', value: v };
  const kind = t.kind ?? PID_BY_NUMBER.get(t.pid).kind;
  const c = convert(kind, v, settings.units);
  let text = typeof c.value === 'number' ? c.value.toFixed(c.decimals) : String(c.value);
  let unit = c.unit;
  if (t.id === 'runtime') { text = `${Math.floor(v / 60)}:${String(Math.floor(v % 60)).padStart(2, '0')}`; unit = 'min'; }
  return { ...r, text, unit, value: v };
}

function setupTiles() {
  $('#dash-tiles').replaceChildren(...TILES.map((t) => h('button', { class: 'tile', id: `tile-${t.id}`, onclick: () => showTileInfo(t) },
    h('div', { class: 'label' }, t.label),
    h('div', { class: 'value' }, '--'),
    h('div', { class: 'word' }, ''))));
}

function updateTiles() {
  for (const t of TILES) {
    const el = $(`#tile-${t.id}`);
    if (!el) continue;
    // Hide readings this car doesn't report (battery and check engine always show).
    el.hidden = !!(state.car && t.pid && !state.car.supported.has(t.pid));
    if (el.hidden) continue;
    const r = rateTile(t);
    el.className = `tile ${r.tone}`;
    el.querySelector('.value').replaceChildren(r.text, r.unit ? h('small', {}, r.unit) : '');
    el.querySelector('.word').textContent = r.word;
  }
}

function showTileInfo(t) {
  const r = rateTile(t);
  const parts = r.tone === 'warn' || r.tone === 'bad' ? partsForTile(t.id, r.value) : [];
  showModal(h('div', {},
    h('div', { class: 'row spread' }, h('h3', {}, t.label), r.word ? h('span', { class: `badge ${r.tone || 'plain'}` }, r.word) : null),
    h('div', { class: `big-value ${r.tone}` }, r.text, r.unit ? h('small', {}, ' ' + r.unit) : ''),
    h('h4', {}, 'What it is'), h('p', {}, t.info.what),
    h('h4', {}, 'Normal'), h('p', {}, t.info.normal),
    h('h4', {}, 'If it\'s off'), h('p', {}, t.info.off),
    parts.length ? shopParts(parts) : null), [['Close']]);
}

/** The "Shop parts" block: each likely part with search links at a few stores. */
function shopParts(parts) {
  const car = settings.car?.trim();
  return h('div', { class: 'shop' },
    h('h4', {}, 'Shop parts'),
    h('p', { class: 'muted small' }, car
      ? `Searching for your ${car}. These are the usual suspects, not a diagnosis: check the part fits before you buy.`
      : 'These are the usual suspects, not a diagnosis. Add your car in Settings so the searches match it.'),
    parts.map((part) => h('div', { class: 'shop-row' },
      h('span', { class: 'shop-part' }, part),
      h('span', { class: 'shop-links' }, STORES.map((s) =>
        h('a', { class: 'btn small', href: s.url(searchText(part, car)), target: '_blank', rel: 'noopener noreferrer' }, s.name))))));
}

// ---------- Navigation -----------------------------------------------------

function showPage(page) {
  state.page = page;
  document.querySelectorAll('.nav button').forEach((b) => b.classList.toggle('active', b.dataset.page === page));
  document.querySelectorAll('.page').forEach((p) => p.classList.toggle('active', p.id === `page-${page}`));
  window.scrollTo({ top: 0 });
  if (!state.connected) return;
  // Read fresh data when a page opens.
  if (page === 'codes' && !state.codes?.live) scanCodes();
  if (page === 'misfire') readMisfires();
  if (page === 'ready') readReadiness();
  if (page === 'vehicle') readVehicle();
  if (page === 'live') buildLiveTable();
}

// ---------- Connecting -----------------------------------------------------

function setStatus(text, tone) {
  const s = $('#status');
  s.textContent = text;
  s.className = `pill ${tone}`;
}

function setConnectedUi() {
  const demoOn = state.connected && state.demo;
  const realOn = state.connected && !state.demo;
  // Connect button: hidden in Demo mode, says Disconnect when a real car is connected.
  $('#btn-connect').hidden = demoOn;
  $('#btn-connect').textContent = realOn ? 'Disconnect' : 'Connect';
  $('#btn-connect').classList.toggle('primary', !realOn);
  // Demo button works as an on/off switch.
  $('#btn-demo').hidden = realOn;
  $('#btn-demo').textContent = demoOn ? 'Exit demo' : 'Demo';
  $('#btn-demo').classList.toggle('demo-on', demoOn);
  $('#demo-banner').hidden = !demoOn;
  document.body.classList.toggle('demo', demoOn);
  $('#dash-hint').hidden = state.connected;
}

async function connect(demo) {
  if (state.connected) return disconnect();
  if (!demo && !webBluetoothAvailable()) {
    showModal(h('div', {}, h('h3', {}, 'Bluetooth is not available in this browser'),
      isIos()
        ? h('p', {}, 'Safari and Chrome on iPhone can\'t use Bluetooth adapters. Open this same link in the free Bluefy app (a browser made for Web Bluetooth) and connect from there.')
        : h('p', {}, 'Open this app in Chrome or Edge on Windows, or Chrome on Android.'),
      h('p', { class: 'muted' }, 'You can still try everything with the Demo button.')), [['OK']]);
    return;
  }
  let car;
  try {
    setStatus(demo ? 'Starting demo…' : 'Pick your adapter…', 'busy');
    if (demo) {
      car = new DemoCar();
    } else {
      const t = new BleTransport();
      await t.connect(settings.showAll);        // opens the browser's device picker
      t.onDisconnect = () => { if (state.connected && !state.demo) { toast('The adapter disconnected.'); disconnect(); } };
      state.transport = t;
      car = new ObdCar(t);
    }
    await car.connect((msg) => setStatus(msg, 'busy'));
  } catch (e) {
    if (state.transport) await state.transport.disconnect();
    state.transport = null;
    setStatus('Not connected', 'off');
    if (e?.name === 'NotFoundError' || e?.name === 'AbortError' || /cancel/i.test(e?.message || '')) return;   // you closed the picker
    showModal(h('div', {}, h('h3', {}, 'Could not connect'), h('p', {}, e.message || String(e)), h('p', { class: 'muted small' }, `Details: ${e?.name || 'Error'}`), connectTips()), [['OK']]);
    return;
  }
  state.car = car;
  state.demo = demo;
  state.connected = true;
  state.values = {};
  setStatus(demo ? 'DEMO' : `Connected · ${car.protocolName.replace(/^AUTO, ?/i, '') || 'OBD2'}`, demo ? 'demo' : 'on');
  setConnectedUi();
  markUnsupportedGauges();
  keepScreenOn(true);
  pollLoop();
  showPage(state.page);
  scanCodes(true);   // quick first look at codes so the check engine tile fills in
}

function isIos() {
  return /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

function connectTips() {
  return h('ul', { class: 'muted' },
    h('li', {}, 'Plug the adapter into the OBD2 port (under the dash, near your knees) and turn the ignition ON.'),
    h('li', {}, 'Close any other app that might be connected to the adapter (it takes one connection at a time).'),
    h('li', {}, 'Don\'t pair it in Windows or Android Bluetooth settings. This app connects to it directly.'),
    h('li', {}, 'On Android, allow Chrome "Nearby devices" (and Location on older phones) if it asks.'),
    h('li', {}, 'Adapter not in the list? Turn on "Show every Bluetooth device" in Settings.'),
    isIos() ? h('li', {}, 'On iPhone, use the Bluefy app, and allow it to use Bluetooth in the iPhone Settings app (Settings > Bluefy).') : null);
}

async function disconnect() {
  state.connected = false;
  const car = state.car;
  state.car = null;
  state.transport = null;
  try { await car?.disconnect(); } catch { /* ignore */ }
  setStatus('Not connected', 'off');
  setConnectedUi();
  keepScreenOn(false);
  Object.values(gauges).forEach((g) => g.set(null));
  state.voltage = null;
  state.values = {};
  clearHistory();
  if (state.demo) {
    // Leaving Demo mode: forget every fake reading and code.
    state.demo = false;
    state.codes = loadSavedCodes();
    state.freeze = null;
    state.selectedCode = null;
    $('#misfire-bars').replaceChildren();
    $('#misfire-codes').replaceChildren();
    $('#ready-summary').textContent = '';
    $('#ready-list').replaceChildren();
    $('#vehicle-table').replaceChildren(h('div', { class: 'muted' }, 'Connect to read your car\'s VIN and details.'));
    $('#live-table tbody').replaceChildren();
    $('#live-count').textContent = '';
    $('#adapter-log').textContent = 'Nothing yet.';
    toast('Demo mode is off.');
  }
  setConnectedUi();
  renderCodes();
  renderExtras();
  updateTiles();
}

// Keep a phone screen awake while it's being used as a dash.
let wakeLock = null;
async function keepScreenOn(on) {
  try {
    if (on && 'wakeLock' in navigator) wakeLock = await navigator.wakeLock.request('screen');
    else if (wakeLock) { await wakeLock.release(); wakeLock = null; }
  } catch { /* not allowed right now */ }
}
document.addEventListener('visibilitychange', () => { if (state.connected && document.visibilityState === 'visible') keepScreenOn(true); });

// ---------- The live data loop ---------------------------------------------

const FAST = [0x0c, 0x0d, 0x11, 0x04, 0x0b, 0x14];   // read every time round (0x14 = front O2 sensor)
const SLOW = [0x05, 0x0f, 0x2f, 0x5c, 0x10, 0x0e, 0x06, 0x07, 0x15, 0x3c, 0x46, 0x5e, 0x1f, 0x33, 0x42];

async function pollLoop() {
  let errors = 0;
  let lastVolt = 0;
  while (state.connected) {
    const car = state.car;
    if (state.paused > 0 || document.visibilityState === 'hidden') { await sleep(150); continue; }
    try {
      let pids;
      if (state.page === 'live') {
        const all = livePids();
        pids = all.slice(state.livePos, state.livePos + 6);
        state.livePos = state.livePos + 6 >= all.length ? 0 : state.livePos + 6;
      } else {
        const slow = SLOW.filter((p) => car.supported.has(p));
        const extra = slow.length ? [slow[state.slowPos++ % slow.length], slow[state.slowPos++ % slow.length]] : [];
        pids = [...new Set([...FAST.filter((p) => car.supported.has(p)), ...extra])];
      }
      const got = await car.readPids(pids);
      Object.assign(state.values, got);
      for (const [pid, v] of Object.entries(got)) remember(Number(pid), v);
      if (Date.now() - lastVolt > 4000) { state.voltage = await car.readVoltage(); lastVolt = Date.now(); }
      errors = 0;
    } catch (e) {
      if (!state.connected || car !== state.car) return;
      errors++;
      console.warn(e);
      if (errors === 5) toast('Having trouble reading the car. Is the ignition still on?');
      await sleep(500);
    }
    if (car !== state.car) return;
    if (state.page === 'dash') { updateGauges(); updateTiles(); }
    if (state.page === 'live') updateLiveTable();
    await sleep(state.demo ? 100 : 20);
  }
}

/** Run a one-off read while the live loop waits (so it finishes faster). */
async function paused(fn) {
  state.paused++;
  try { return await fn(); } finally { state.paused--; }
}

// ---------- Trouble codes ----------------------------------------------------

const GROUPS = [
  { key: 'stored', title: 'Stored codes', desc: 'Confirmed problems. These usually turn on the check engine light.' },
  { key: 'pending', title: 'Pending codes', desc: 'Seen once but not confirmed yet. If it happens again on another drive, it becomes a stored code.' },
  { key: 'permanent', title: 'Permanent codes', desc: 'Can\'t be cleared with a scanner. They go away by themselves after the problem is fixed and the car re-tests it while driving.' },
];
const SYSTEM_ORDER = ['P', 'B', 'C', 'U'];

async function scanCodes(quiet = false) {
  if (!state.connected) return;
  const btn = $('#btn-scan');
  btn.disabled = true; btn.textContent = 'Scanning…';
  try {
    const codes = await paused(() => state.car.readCodes());
    state.codes = { ...codes, live: true, demo: state.demo };
    if (!state.demo) localStorage.setItem(CODES_KEY, JSON.stringify({ ...state.codes, live: false, demo: false }));
    state.freeze = null;
    if (codes.stored.length) {
      try { state.freeze = await paused(() => state.car.readFreezeFrame()); } catch { /* not supported */ }
    }
    renderCodes();
    updateTiles();
  } catch (e) {
    if (!quiet) toast(`Could not read codes: ${e.message}`);
  } finally {
    btn.disabled = false; btn.textContent = 'Scan for codes';
  }
}

/** Freeze frame card: shown only when the current scan has one. */
function renderFreeze() {
  const fc = $('#freeze-card');
  if (state.freeze && Object.keys(state.freeze.values).length) {
    fc.hidden = false;
    $('#freeze-code').textContent = state.freeze.dtc || 'the first code';
    $('#freeze-table').replaceChildren(...Object.entries(state.freeze.values).flatMap(([pid, val]) => {
      const def = PID_BY_NUMBER.get(Number(pid));
      return [h('div', {}, def.name), h('div', {}, formatValue(def.kind, val, settings.units))];
    }));
  } else {
    fc.hidden = true;
    $('#freeze-table').replaceChildren();
  }
}

function renderCodes() {
  renderFreeze();
  const c = state.codes;
  const list = $('#codes-list');
  const all = c ? [...new Set([...c.stored, ...c.pending, ...c.permanent])] : [];
  const badge = $('#nav-code-count');
  const active = c ? new Set([...c.stored, ...c.pending]).size : 0;
  badge.hidden = !active; badge.textContent = active;

  const mil = $('#mil-status');
  if (!c) {
    mil.textContent = 'Check engine light: unknown'; mil.className = 'big-status';
    $('#codes-when').textContent = state.connected ? 'Tap "Scan for codes" to read your car.' : 'Connect to read your car\'s codes.';
    list.replaceChildren();
    $('#code-detail').replaceChildren(h('div', { class: 'muted' }, 'Tap a code to see what it means.'));
    return;
  }
  mil.textContent = c.milOn == null ? `${all.length} code${all.length === 1 ? '' : 's'} found` : `Check engine light: ${c.milOn ? 'ON' : 'OFF'}`;
  mil.className = `big-status ${c.milOn || c.stored.length ? 'bad' : 'good'}`;
  $('#codes-when').textContent = `${all.length ? `${all.length} code${all.length === 1 ? '' : 's'}` : 'No codes'} · ${c.live ? 'scanned' : 'last scan'} ${timeText(c.time)}${c.demo ? ' (demo)' : ''}`;

  const parts = [];
  for (const g of GROUPS) {
    const codes = c[g.key] || [];
    parts.push(h('div', { class: 'group' },
      h('div', { class: 'group-head' }, h('h4', {}, g.title), h('span', { class: 'count' }, codes.length)),
      h('div', { class: 'group-desc' }, g.desc),
      codes.length ? groupBySystem(codes, g.key) : h('div', { class: 'empty' }, `No ${g.title.toLowerCase()}.`)));
  }
  list.replaceChildren(...parts);

  if (state.selectedCode && all.includes(state.selectedCode)) showCodeDetail(state.selectedCode, false);
  else $('#code-detail').replaceChildren(h('div', { class: 'muted' }, all.length ? 'Tap a code to see what it means.' : 'No codes. Nice.'));
}

function groupBySystem(codes, groupKey) {
  const out = [];
  for (const letter of SYSTEM_ORDER) {
    const these = codes.filter((x) => x[0] === letter);
    if (!these.length) continue;
    out.push(h('div', { class: 'system' }, describeCode(these[0]).system.name));
    for (const code of these) {
      const d = describeCode(code);
      const sev = SEVERITY[d.severity];
      out.push(h('button', {
        class: `code-row${state.selectedCode === code ? ' selected' : ''}`,
        'data-code': code, 'data-group': groupKey,
        onclick: () => showCodeDetail(code, true),
      }, h('span', { class: `dot ${sev.tone}`, title: sev.label }), h('span', { class: 'code-chip' }, code), h('span', { class: 'code-title' }, d.title)));
    }
  }
  return out;
}

function codeDetailContent(code) {
  const d = describeCode(code);
  const sev = SEVERITY[d.severity];
  const c = state.codes || { stored: [], pending: [], permanent: [] };
  const where = GROUPS.filter((g) => c[g.key]?.includes(code)).map((g) => g.title.replace(' codes', '')).join(', ');
  return h('div', {},
    h('div', { class: 'row spread' }, h('h2', {}, code), h('span', { class: `badge ${sev.tone}` }, sev.label)),
    h('div', { class: 'big-status', style: 'margin-top:6px' }, d.title),
    h('p', { class: 'muted' }, d.category),
    where ? h('p', {}, h('b', {}, 'Found as: '), where) : null,
    h('h4', {}, 'What to do'),
    h('p', {}, sev.advice),
    h('h4', {}, d.known ? 'Common causes' : 'Next step'),
    h('ul', {}, d.causes.map((x) => h('li', {}, x))),
    partsForCode(code, d.causeKey).length ? shopParts(partsForCode(code, d.causeKey)) : null,
    state.freeze?.dtc === code ? h('p', { class: 'muted' }, 'The freeze frame below shows what the engine was doing when this code was saved.') : null,
    h('p', {}, h('a', { href: `https://www.google.com/search?q=${encodeURIComponent(code + ' code')}`, target: '_blank', rel: 'noopener', style: 'color: var(--blue)' }, `Search ${code} online`)));
}

function showCodeDetail(code, userClick) {
  state.selectedCode = code;
  document.querySelectorAll('.code-row').forEach((r) => r.classList.toggle('selected', r.dataset.code === code));
  const content = codeDetailContent(code);
  // On phones the detail opens as a pop-up; on wide screens it shows beside the list.
  if (userClick && window.matchMedia('(max-width: 999px)').matches) showModal(content, [['Close']]);
  else $('#code-detail').replaceChildren(content);
}

async function confirmClear() {
  if (!state.connected) { toast('Connect first.'); return; }
  const ok = await showModal(h('div', {},
    h('h3', {}, 'Clear trouble codes?'),
    h('p', {}, 'This will:'),
    h('ul', {},
      h('li', {}, 'Turn off the check engine light. If the problem is still there, it will come back.'),
      h('li', {}, 'Erase the freeze frame snapshot.'),
      h('li', {}, 'Reset the emissions readiness tests. The car won\'t pass an emissions test until you\'ve driven enough for them to finish again.')),
    h('p', { class: 'muted' }, 'Clearing codes does not fix anything. Write them down first. Do this with the engine OFF and the ignition ON.')),
  [['Cancel'], ['Yes, clear codes', 'danger', true]]);
  if (!ok) return;
  try {
    await paused(() => state.car.clearCodes());
    toast('Codes cleared.');
    state.selectedCode = null;
    state.freeze = null;   // the car erases its freeze frame when codes are cleared
    renderCodes();
    await scanCodes();
  } catch (e) {
    showModal(h('div', {}, h('h3', {}, 'Codes were not cleared'), h('p', {}, e.message)), [['OK']]);
  }
}

// ---------- Misfires ---------------------------------------------------------

async function readMisfires() {
  if (!state.connected) return;
  const box = $('#misfire-bars');
  if (!box.children.length) box.replaceChildren(h('div', { class: 'muted' }, 'Reading…'));
  let data;
  try { data = await paused(() => state.car.readMisfires()); } catch (e) { box.replaceChildren(h('div', { class: 'empty' }, `Could not read misfires: ${e.message}`)); return; }
  if (!data.supported) {
    box.replaceChildren(h('div', { class: 'empty' }, data.reason, ' You can still watch for misfire codes (P0300 to P0312) on the Codes page.'));
  } else {
    const max = Math.max(20, ...data.cylinders.map((c) => Math.max(c.current ?? 0, c.average ?? 0)));
    box.replaceChildren(...data.cylinders.map((c) => {
      const v = c.current ?? 0;
      const tone = v >= 10 ? 'danger' : v > 0 ? 'warn' : '';
      return h('div', { class: 'bar-row' },
        h('b', {}, `Cylinder ${c.cylinder}`),
        h('div', { class: 'bar' }, h('i', { class: tone, style: `width:${Math.max(2, (v / max) * 100)}%` })),
        h('div', { class: 'nums' }, `${c.current ?? '--'} this drive · ${c.average ?? '--'} avg`));
    }));
  }
  const mis = state.codes ? [...new Set([...state.codes.stored, ...state.codes.pending])].filter((x) => /^P03(0\d|1[0-6])$/.test(x)) : [];
  $('#misfire-codes').replaceChildren(mis.length
    ? h('p', {}, h('b', {}, 'Misfire codes: '), mis.map((x) => `${x} (${describeCode(x).title})`).join(', '))
    : h('p', { class: 'muted' }, state.codes ? 'No misfire codes in the last scan.' : ''));
}
setInterval(() => { if (state.connected && state.page === 'misfire' && document.visibilityState === 'visible') readMisfires(); }, 8000);

// ---------- Readiness ------------------------------------------------------

async function readReadiness() {
  if (!state.connected) return;
  let r;
  try { r = await paused(() => state.car.readReadiness()); } catch (e) { toast(e.message); return; }
  if (!r) { $('#ready-summary').textContent = 'This car did not report readiness.'; return; }
  const avail = r.monitors.filter((m) => m.available);
  const done = avail.filter((m) => m.complete).length;
  const s = $('#ready-summary');
  s.textContent = `${done} of ${avail.length} tests ready · check engine light ${r.mil ? 'ON' : 'OFF'}`;
  s.className = `big-status ${done === avail.length && !r.mil ? 'good' : ''}`;
  const sorted = [...avail, ...r.monitors.filter((m) => !m.available)];
  $('#ready-list').replaceChildren(...sorted.map((m) => h('div', { class: 'monitor' },
    h('span', {}, m.name),
    h('span', { class: `state ${!m.available ? 'na' : m.complete ? 'ok' : 'warn'}` }, !m.available ? 'Not on this car' : m.complete ? '✓ Ready' : 'Not ready yet'))));
}

// ---------- Live data table ------------------------------------------------

function livePids() {
  return PIDS.map((p) => p.pid).filter((p) => state.car?.supported.has(p));
}

function buildLiveTable() {
  const rows = livePids().map((pid) => {
    const def = PID_BY_NUMBER.get(pid);
    return h('tr', { 'data-pid': pid, 'data-name': def.name.toLowerCase() },
      h('td', {}, pidHex(pid)), h('td', {}, def.name), h('td', { class: 'num' }, formatValue(def.kind, state.values[pid], settings.units)));
  });
  $('#live-table tbody').replaceChildren(...rows);
  $('#live-count').textContent = `(${rows.length} supported)`;
  filterLive();
}

function updateLiveTable() {
  document.querySelectorAll('#live-table tbody tr').forEach((tr) => {
    const pid = Number(tr.dataset.pid);
    const def = PID_BY_NUMBER.get(pid);
    tr.lastChild.textContent = formatValue(def.kind, state.values[pid], settings.units);
  });
}

function filterLive() {
  const q = $('#live-filter').value.trim().toLowerCase();
  document.querySelectorAll('#live-table tbody tr').forEach((tr) => {
    tr.hidden = q && !tr.dataset.name.includes(q) && !tr.firstChild.textContent.toLowerCase().includes(q);
  });
}

// ---------- Vehicle info ---------------------------------------------------

async function readVehicle() {
  if (!state.connected) return;
  const box = $('#vehicle-table');
  box.replaceChildren(h('div', {}, 'Reading…'), h('div', {}, ''));
  let info;
  try { info = await paused(() => state.car.readVehicleInfo()); } catch (e) { box.replaceChildren(h('div', {}, 'Error'), h('div', {}, e.message)); return; }
  const p = info.pids || {};
  const fmt = (pid) => (p[pid] === undefined ? 'Not reported' : formatValue(PID_BY_NUMBER.get(pid).kind, p[pid], settings.units));
  const rows = [
    ['VIN', info.vin || 'Not reported'],
    ['Calibration ID', info.calibration || 'Not reported'],
    ['Engine computer', info.ecuName || 'Not reported'],
    ['OBD standard', fmt(0x1c)],
    ['Fuel type', fmt(0x51)],
    ['Protocol', info.protocol || '--'],
    ['Adapter', info.adapter || '--'],
    ['Battery', info.voltage == null ? '--' : `${info.voltage.toFixed(1)} V`],
    ['Distance since codes cleared', fmt(0x31)],
    ['Warm-ups since codes cleared', fmt(0x30)],
    ['Time since codes cleared', fmt(0x4e)],
    ['Distance with check engine light on', fmt(0x21)],
    ['Supported live values', `${livePids().length}`],
  ];
  box.replaceChildren(...rows.flatMap(([k, v]) => [h('div', {}, k), h('div', {}, v)]));
  $('#adapter-log').textContent = state.transport ? state.transport.log.join('\n') || 'Nothing yet.' : 'Demo mode: no adapter.';
}

// ---------- Extras (brand-specific) -----------------------------------------

function renderExtras() {
  const list = $('#extras-list');
  const profiles = PROFILES.filter((p) => !p.demoOnly || (state.connected && state.demo));
  if (!profiles.length) {
    list.replaceChildren(h('div', { class: 'empty' }, 'No brand-specific values added for your car yet. See js/extras.js for how to add them. Tap Demo to see an example with fake door data.'));
    return;
  }
  list.replaceChildren(...profiles.map((p) => {
    const rows = p.items.map((it) => [h('div', {}, it.label), h('div', { 'data-item': it.label }, '--')]).flat();
    const kv = h('div', { class: 'kv' }, rows);
    const btn = h('button', { class: 'btn' }, 'Read');
    btn.addEventListener('click', async () => {
      if (!state.connected) { toast(p.demoOnly ? 'Tap Demo first to see the demo values.' : 'Connect first.'); return; }
      btn.disabled = true;
      for (const it of p.items) {
        const cell = kv.querySelector(`[data-item="${CSS.escape(it.label)}"]`);
        try { cell.textContent = await paused(() => readExtra(it, state.car, state.demo)); } catch (e) { cell.textContent = e.message; }
      }
      btn.disabled = false;
    });
    return h('div', { class: 'card' }, h('div', { class: 'row spread' }, h('h3', {}, p.name), btn), p.note ? h('p', { class: 'muted' }, p.note) : null, kv);
  }));
}

// ---------- Pop-up dialog ---------------------------------------------------

/**
 * Show a pop-up. buttons = [[label, style, returnValue], ...].
 * Resolves with the returnValue of the button pressed (or undefined).
 */
function showModal(content, buttons = [['OK']]) {
  const dlg = $('#modal');
  $('#modal-body').replaceChildren(content);
  return new Promise((resolve) => {
    $('#modal-actions').replaceChildren(...buttons.map(([label, style = '', value]) =>
      h('button', { class: `btn ${style}`, onclick: () => { resolve(value); dlg.close(); } }, label)));
    dlg.onclose = () => resolve(undefined);
    dlg.showModal();
  });
}

// ---------- Settings page ---------------------------------------------------

function setupSettings() {
  $('#set-units').value = settings.units;
  $('#set-redline').value = settings.redline;
  $('#set-showall').checked = settings.showAll;
  $('#btn-reset').addEventListener('click', async () => {
    const ok = await showModal(h('div', {}, h('h3', {}, 'Reset the app?'),
      h('p', {}, 'This forgets saved codes and your settings on this device. It doesn\'t touch your car.')),
    [['Cancel'], ['Reset', 'danger', true]]);
    if (!ok) return;
    if (state.connected) await disconnect();
    localStorage.removeItem(CODES_KEY);
    localStorage.removeItem(SETTINGS_KEY);
    location.reload();
  });
  $('#set-car').value = settings.car || '';
  $('#set-car').addEventListener('change', (e) => { settings.car = e.target.value.trim(); saveSettings(); });
  $('#set-units').addEventListener('change', (e) => { settings.units = e.target.value; saveSettings(); reconfigureGauges(); if (state.car) markUnsupportedGauges(); updateGauges(); updateTiles(); renderCodes(); buildLiveTable(); });
  $('#set-redline').addEventListener('change', (e) => { settings.redline = Math.max(3000, Math.min(12000, Number(e.target.value) || 6500)); saveSettings(); reconfigureGauges(); });
  $('#set-showall').addEventListener('change', (e) => { settings.showAll = e.target.checked; saveSettings(); });
  if (!webBluetoothAvailable()) {
    $('#browser-note').textContent = isIos()
      ? 'This browser can\'t use Bluetooth. On iPhone, open this link in the Bluefy app instead. Demo mode still works here.'
      : 'This browser can\'t use Bluetooth. Use Chrome or Edge on Windows, or Chrome on Android. Demo mode still works.';
  }
}

// ---------- Offline support and updates --------------------------------------

function setupServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('sw.js').catch(() => { /* offline support is optional */ });
  // A newer version has been downloaded. Offer a reload, but never reload by
  // itself, so you're not thrown out of Demo mode or a live session.
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadController) $('#update-banner').hidden = false; });
  $('#btn-reload').onclick = () => location.reload();
}

// ---------- Start ------------------------------------------------------------

function start() {
  setupGauges();
  setupTiles();
  setupSettings();
  setConnectedUi();
  renderCodes();
  renderExtras();
  document.querySelectorAll('.nav button').forEach((b) => b.addEventListener('click', () => showPage(b.dataset.page)));
  $('#btn-connect').addEventListener('click', () => connect(false));
  $('#btn-demo').addEventListener('click', () => (state.connected && state.demo ? disconnect() : connect(true)));
  $('#btn-exit-demo').addEventListener('click', () => disconnect());
  $('#btn-scan').addEventListener('click', () => (state.connected ? scanCodes() : toast('Connect first.')));
  $('#btn-clear').addEventListener('click', confirmClear);
  $('#btn-misfire').addEventListener('click', readMisfires);
  $('#btn-ready').addEventListener('click', readReadiness);
  $('#btn-vehicle').addEventListener('click', readVehicle);
  $('#live-filter').addEventListener('input', filterLive);
  // Re-draw the extras list when demo mode starts or stops.
  const observer = new MutationObserver(renderExtras);
  observer.observe($('#status'), { childList: true });
  updateTiles();
  setupServiceWorker();
}

start();

// Handy for testing from the browser console: window.obd.state
window.obd = { state, settings };
