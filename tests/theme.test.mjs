import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { resolveTheme, period } from '../lib/theme.js';
import { festivals, settingsFor } from '../lib/festivals.js';
import { dateLabel, festivalDay } from '../lib/calendar.js';

const auto = (month, day, config, year = 2027) => resolveTheme('auto', new Date(year, month - 1, day), config).name;

test('元旦默认仅显示 1 月 1 日到 3 日', () => {
  assert.equal(auto(12, 31), 'classic');
  assert.equal(auto(1, 1), 'new-year');
  assert.equal(resolveTheme('auto', new Date(2027, 0, 3, 23, 59)).name, 'new-year');
  assert.equal(auto(1, 4), 'classic');
});

test('14 个主题均有本地插画，按计划日期和默认天数切换', () => {
  const days = [101, 206, 220, 308, 405, 501, 601, 609, 808, 910, 915, 1001, 1008, 1225];
  assert.deepEqual(festivals.map(f => f.duration), [3,8,1,1,3,5,1,3,1,1,3,7,1,2]);
  festivals.forEach((f, i) => {
    assert.ok(existsSync(new URL('../popup/themes/' + f.id + '.svg', import.meta.url)));
    const m = Math.floor(days[i] / 100);
    const d = days[i] % 100;
    for (let j = 0; j < f.duration; j++) assert.equal(auto(m, d + j), f.id);
    assert.notEqual(auto(m, d + f.duration), f.id);
    assert.equal(auto(m, d, { [f.id]: { enabled: false } }), 'classic');
  });
});

test('跨年提前显示和延长持续天数分别计算', () => {
  const c = { 'new-year': { advanceDays: 3, duration: 2 }, christmas: { duration: 15 } };
  const range = period(festivals[0], 2027, c);
  assert.equal(dateLabel(range.start), '2026-12-29');
  assert.equal(dateLabel(range.end), '2027-01-02');
  assert.equal(auto(12, 30, c), 'christmas');
  assert.equal(auto(1, 2, c), 'new-year');
  assert.equal(auto(1, 3, c), 'christmas');
  c.christmas.enabled = false;
  assert.equal(resolveTheme('auto', new Date(2026, 11, 30), c).year, 2027);
});

test('闰月不重复，清明日期按年变化，同日国庆优先于中秋', () => {
  assert.equal(auto(6, 1, {}, 2033), 'dragon-boat');
  assert.equal(auto(6, 1, { 'dragon-boat': { enabled: false } }, 2033), 'children');
  assert.equal(auto(6, 1, {}, 2025), 'children');
  assert.equal(auto(6, 27, {}, 2009), 'classic');
  assert.equal(auto(5, 31, {}, 2025), 'dragon-boat');
  assert.equal(auto(8, 29, {}, 2025), 'qixi');
  assert.equal(auto(4, 4, {}, 2024), 'qingming');
  assert.equal(auto(4, 4, {}, 2027), 'classic');
  assert.equal(auto(10, 1, {}, 2020), 'national');
  assert.equal(auto(10, 1, { national: { enabled: false } }, 2020), 'mid-autumn');
  assert.equal(auto(10, 1, { 'mid-autumn': { duration: 15 } }, 2026), 'national');
});

test('手动选择优先，异常数值恢复默认', () => {
  assert.equal(resolveTheme('classic', new Date(2027, 0, 1)).name, 'classic');
  assert.equal(resolveTheme('new-year', new Date(2027, 5, 1), { 'new-year': { enabled: false } }).name, 'new-year');
  assert.deepEqual(settingsFor(festivals[0], { 'new-year': { duration: 0, advanceDays: 8 } }),
    { enabled: true, advanceDays: 0, duration: 3 });
});

test('离线年表各年均覆盖七个浮动日期', () => {
  for (let year = 1901; year <= 2100; year++) {
    const dates = festivals.filter(f => !f.date).map(f => festivalDay(f, year));
    assert.equal(dates[1] - dates[0], 14);
    assert.deepEqual(dates, dates.toSorted((a, b) => a - b));
    for (const day of dates) assert.equal(dateLabel(day).slice(0, 4), String(year));
  }
});
