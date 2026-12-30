import { festivals, settingsFor } from './festivals.js';
import { dayNumber, festivalDay } from './calendar.js';

export function period(festival, year, config) {
  const day = festivalDay(festival, year);
  if (day === null) return null;
  const { advanceDays, duration } = settingsFor(festival, config);
  return { day, start: day - advanceDays, end: day + duration - 1 };
}

export function resolveTheme(mode, date = new Date(), config = {}) {
  const year = date.getFullYear();
  const classic = { name: 'classic', year };
  if (mode === 'classic') return classic;
  const fixed = festivals.find(f => f.id === mode);
  if (fixed) return { name: fixed.id, year: year + Number(mode === 'new-year' && date.getMonth() === 11) };

  const today = dayNumber(year, date.getMonth() + 1, date.getDate());
  const matches = [];
  for (const f of festivals) {
    if (!settingsFor(f, config).enabled) continue;
    for (const y of [year - 1, year, year + 1]) {
      const range = period(f, y, config);
      if (!range || today < range.start || today > range.end) continue;
      // 当天开始的节日优先，其次是已开始的节日，最后才是提前展示。
      const rank = range.day === today ? 2 : range.day < today ? 1 : 0;
      matches.push({ name: f.id, year: y, rank, priority: f.priority, ...range });
    }
  }
  matches.sort((a, b) => b.rank - a.rank ||
    (a.rank ? b.day - a.day : a.day - b.day) || b.priority - a.priority);
  return matches[0] || classic;
}
