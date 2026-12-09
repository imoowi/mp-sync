import { fillAdapter } from '../lib/simple.js';
import { request } from '../lib/http.js';
// 新版入口默认选中旧草稿，必须先新建，不能直接填充。
const base = fillAdapter({
  id: 'weibo', name: '微博头条文章', home: 'https://weibo.com/',
  url: 'https://card.weibo.com/article/v5/editor',
  loginRe: /passport\.weibo|login|visitor/,
  editorUrlRe: /^https:\/\/card\.weibo\.com\/article\/v5\/editor(?:[?#]|$)/,
  newDraftRe: /^写文章$/,
  titleSel: 'textarea[placeholder="请输入标题"]',
  bodySel: '.tiptap.ProseMirror[contenteditable="true"]',
  saveRe: /^保存草稿$/,
  savedUrlRe: /#\/draft\/\d+$/,
  verifySavedHtml: true,
  stripImages: true,
});

export default {
  ...base,
  async checkLogin() {
    try {
      const html = await request('https://card.weibo.com/article/v5/editor', { type: 'text' });
      const match = html.match(/"uid":(\d+),"nick":"((?:\\.|[^"\\])*)"/);
      if (!html.includes('__WB_GET_CONFIG')) {
        return { name: '登录状态待确认', loginUnknown: true };
      }
      if (!match || Number(match[1]) <= 0) return null;
      let name = match[2];
      try { name = JSON.parse(`"${name}"`); } catch { /* 保留原始昵称 */ }
      return { name: name || '已登录' };
    } catch {
      return { name: '登录状态待确认', loginUnknown: true };
    }
  },
};
