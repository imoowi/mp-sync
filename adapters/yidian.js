import { fillAdapter } from '../lib/simple.js';
import { request } from '../lib/http.js';
// 一点号：打开发文页填充
const titleSel = 'input.post-title.input, input[placeholder^="标题(5-64个字)"]';
const bodySel = 'div.editor-content.medium-editor-element[contenteditable="true"], [contenteditable="true"][data-placeholder="请输入正文"]';

const base = fillAdapter({
  id: 'yidian', name: '一点号', home: 'https://mp.yidianzixun.com/', url: 'https://mp.yidianzixun.com/#/Writing/articleEditor',
  titleSel,
  bodySel,
  saveRe: /^存草稿$/,
  saveEnterRe: [/^无需声明$/],
  pageGuard: {
    editorSel: `${titleSel}, ${bodySel}`,
    blockedSrc: '您的媒体账号正在审核中',
  },
  requireBlank: true,
  requireCover: true,
  coverVue: true,
  verifySavedHtml: true,
  verifySavedCover: true,
  savedUrlRe: /^https:\/\/mp\.yidianzixun\.com\/#\/(?:Writing\/\d+|ArticleManual\/original\/draft)$/,
  draftListUrl: 'https://mp.yidianzixun.com/#/ArticleManual/original/draft',
  resolveSavedDraft: findServerDraft,
});

export default {
  ...base,
  async checkLogin() {
    try {
      const r = await request('https://mp.yidianzixun.com/api/refact-get-main-data2');
      if (r?.code === 0 && r.result && typeof r.result === 'object') return { name: '已登录' };
      if ([401, 403].includes(Number(r?.code))) return null;
      return { name: '登录状态待确认', loginUnknown: true };
    } catch (error) {
      if (/HTTP 40[13]/.test(error.message)) return null;
      return { name: '登录状态待确认', loginUnknown: true };
    }
  },
};

async function findServerDraft(title) {
  const end = Date.now() + 10000;
  do {
    const rows = Array.from(document.querySelectorAll('.article'))
      .filter((row) => row.querySelector('h4')?.textContent.trim() === title.trim());
    if (rows.length === 1) {
      const edit = Array.from(rows[0].querySelectorAll('.operate-btn'))
        .find((el) => el.textContent.trim() === '修改');
      if (edit) {
        edit.click();
        const waitEnd = Date.now() + 5000;
        while (Date.now() < waitEnd) {
          if (/^#\/Writing\/\d+$/.test(location.hash)) return location.href;
          await new Promise((resolve) => setTimeout(resolve, 200));
        }
      }
    }
    if (rows.length > 1) return location.href;
    await new Promise((resolve) => setTimeout(resolve, 300));
  } while (Date.now() < end);
  return null;
}
