// date 为公历月日。农历及清明由 calendar.js 按年份查询。
function festival(id, label, title, greeting, date, duration, priority, accent, dark, tint) {
  return { id, label, title, greeting, date, duration, priority, accent, dark, tint };
}

export const festivals = [
  festival('new-year', '元旦', '烟花迎新', '新岁落笔，万事可期', 101, 3, 80, '#c62b30', '#901329', '#ffebd9'),
  festival('spring', '春节', '新春纳福', '灯火迎春，福满人间', null, 8, 100, '#cd3621', '#971028', '#ffe7c6'),
  festival('lantern', '元宵节', '花灯映月', '灯月相映，人间团圆', null, 1, 75, '#ab3663', '#622048', '#ffe8e6'),
  festival('women', '妇女节', '春日芳华', '自在书写，尽情绽放', 308, 1, 50, '#ac4068', '#762651', '#ffe6f0'),
  festival('qingming', '清明节', '清风寄思', '一帘春雨，遥寄思念', null, 3, 70, '#42776e', '#284e4a', '#e2f1e9'),
  festival('labour', '劳动节', '致敬奋斗', '每一份耕耘都值得记录', 501, 5, 60, '#b24719', '#8c2717', '#ffe8cf'),
  festival('children', '儿童节', '童心未泯', '保留好奇，放飞想象', 601, 1, 40, '#167596', '#355094', '#def5ff'),
  festival('dragon-boat', '端午节', '粽叶飘香', '一叶粽香，端午安康', null, 3, 70, '#087952', '#155342', '#def4de'),
  festival('qixi', '七夕节', '星河相会', '星河为笺，落笔成诗', null, 1, 55, '#754495', '#372763', '#f3e6ff'),
  festival('teachers', '教师节', '桃李芬芳', '一笔一画，皆念师恩', 910, 1, 50, '#277068', '#16434a', '#e3f3eb'),
  festival('mid-autumn', '中秋节', '月满人间', '今夜月明，千里共赏', null, 3, 85, '#385c9c', '#192f62', '#e3edff'),
  festival('national', '国庆节', '盛世华章', '万里山河，锦绣如画', 1001, 7, 90, '#c52229', '#861120', '#ffe6d4'),
  festival('chongyang', '重阳节', '秋韵重阳', '登高望远，岁岁安康', null, 1, 45, '#995122', '#703617', '#ffefc9'),
  festival('christmas', '圣诞节', '冬日祝福', '雪落松枝，愿你平安', 1225, 2, 65, '#126955', '#113e38', '#e1f1ec'),
];

export function settingsFor(f, config = {}) {
  const item = config?.[f.id];
  const valid = (n, min, max) => Number.isInteger(n) && n >= min && n <= max;
  return {
    enabled: item?.enabled !== false,
    advanceDays: valid(item?.advanceDays, 0, 7) ? item.advanceDays : 0,
    duration: valid(item?.duration, 1, 30) ? item.duration : f.duration,
  };
}
