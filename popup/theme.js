import { resolveTheme, period } from '../lib/theme.js';
import { festivals, settingsFor } from '../lib/festivals.js';
import { dateLabel, dayNumber } from '../lib/calendar.js';

const picker = document.querySelector('#theme-mode');
const status = document.querySelector('#theme-status');
const form = document.querySelector('#festival-form');
let mode = 'auto';
let config = {};
let timer;

function paint(root, festival, year) {
  root.dataset.theme = festival?.id || 'classic';
  root.toggleAttribute('data-festival', !!festival);
  for (const key of ['accent', 'dark', 'tint']) {
    root.style.setProperty('--fest-' + key, festival?.[key] || '');
  }
  root.style.setProperty('--art', festival
    ? 'url("' + chrome.runtime.getURL('popup/themes/' + festival.id + '.svg') + '")' : '');
  const banner = root.querySelector('.festival-banner');
  if (!banner || !festival) return;
  banner.querySelector('time').textContent = year;
  banner.querySelector('strong').textContent = festival.id === 'new-year' ? '元旦快乐' : festival.label;
  banner.querySelector('span').textContent = festival.greeting;
}

function rangeLabel({ start, end }) {
  return start === end ? dateLabel(start) : dateLabel(start) + ' 至 ' + dateLabel(end);
}

function refresh() {
  const now = new Date();
  const result = resolveTheme(mode, now, config);
  const festival = festivals.find(f => f.id === result.name);
  paint(document.documentElement, festival, result.year);
  if (picker) {
    picker.value = mode;
    document.querySelector('#current-theme').textContent = '当前主题　' +
      (festival ? festival.label + ' · ' + festival.title : '经典 · 清新绿') +
      (result.start != null ? '　' + rangeLabel(result) : '');
  }
  if (window.parent !== window && new URLSearchParams(location.search).has('embed')) {
    const colors = festival ? { accent: festival.accent, dark: festival.dark } : {};
    window.parent.postMessage({ mpSyncTheme: colors }, 'https://mp.weixin.qq.com');
  }
  clearTimeout(timer);
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  timer = setTimeout(refresh, midnight - now);
}

function upcoming(f, values) {
  const now = new Date();
  const year = now.getFullYear();
  const today = dayNumber(year, now.getMonth() + 1, now.getDate());
  for (const y of [year - 1, year, year + 1]) {
    const range = period(f, y, values);
    if (range && range.end >= today) return { ...range, year: y };
  }
}

function renderRows(values) {
  document.querySelector('#festival-list').replaceChildren(...festivals.map(f => {
    const prefs = settingsFor(f, values);
    const row = document.createElement('div');
    row.className = 'festival-row';
    row.dataset.id = f.id;
    const range = upcoming(f, values);
    const date = range ? dateLabel(range.day) : '日期未收录';
    row.innerHTML = `
      <input type="checkbox" aria-label="启用${f.label}" ${prefs.enabled ? 'checked' : ''}>
      <div><b>${f.label}</b><small>${date}</small></div>
      <input type="number" aria-label="${f.label}提前天数" required min="0" max="7" value="${prefs.advanceDays}">
      <input type="number" aria-label="${f.label}持续天数" required min="1" max="30" value="${prefs.duration}">
      <button type="button" aria-label="预览${f.label}">预览</button>`;
    row.querySelector('b').style.borderColor = f.accent;
    row.querySelector('button').onclick = () => {
      if (![...row.querySelectorAll('input')].every(input => input.reportValidity())) return;
      const dialog = document.querySelector('#theme-preview');
      const windowRange = upcoming(f, readRows());
      paint(dialog, f, windowRange?.year || new Date().getFullYear());
      document.querySelector('#preview-name').textContent = f.label + ' · ' + f.title;
      document.querySelector('#preview-range').textContent = windowRange
        ? '计划展示　' + rangeLabel(windowRange) : '该年份暂未收录';
      dialog.showModal();
    };
    return row;
  }));
}

function readRows() {
  return Object.fromEntries([...form.querySelectorAll('[data-id]')].map(row => {
    const [enabled, advance, duration] = row.querySelectorAll('input');
    return [row.dataset.id, { enabled: enabled.checked, advanceDays: advance.valueAsNumber, duration: duration.valueAsNumber }];
  }));
}

async function save(data, message) {
  try {
    await chrome.storage.local.set(data);
    status.textContent = message;
  } catch {
    picker.value = mode;
    status.textContent = '保存失败，请重试';
  }
}

async function init() {
  const stored = await chrome.storage.local.get(['themeMode', 'festivalSettings']);
  mode = stored.themeMode || 'auto';
  config = stored.festivalSettings || {};
  if (picker) {
    festivals.forEach(f => picker.add(new Option(f.label + ' · ' + f.title, f.id)));
    renderRows(config);
    picker.onchange = () => save({ themeMode: picker.value }, '主题已保存');
    document.querySelector('#end-preview').onclick = () => document.querySelector('#theme-preview').close();
    document.querySelector('#reset-festivals').onclick = () => {
      renderRows({});
      status.textContent = '已填入默认值，保存节日配置后生效';
    };
    form.oninput = () => { status.textContent = '节日配置尚未保存'; };
    form.onsubmit = event => {
      event.preventDefault();
      save({ festivalSettings: readRows() }, '节日配置已保存');
    };
  }
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || (!changes.themeMode && !changes.festivalSettings)) return;
    if (changes.themeMode) mode = changes.themeMode.newValue || 'auto';
    if (changes.festivalSettings) {
      config = changes.festivalSettings.newValue || {};
      if (picker) renderRows(config);
    }
    refresh();
  });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) refresh();
  });
  refresh();
}
init();
