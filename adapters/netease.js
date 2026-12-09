import { fillAdapter } from '../lib/simple.js';
import { request } from '../lib/http.js';

const titleSel = 'textarea.netease-textarea[placeholder*="标题"]';
const bodySel = '#editor_wyh .public-DraftEditor-content';
const base = fillAdapter({
  id: 'netease', name: '网易号', home: 'https://mp.163.com/',
  url: 'https://mp.163.com/#/article-publish',
  loginRe: /login|passport/i,
  titleSel, bodySel,
  requireBlank: true,
  verifySavedHtml: true,
  stripImages: true,
  fillOnly: true,
  pageGuard: {
    editorSel: bodySel,
    blockedSrc: '尚未完成网易号入驻|请选择账号类别|选择账号类别|填写账号信息|账号.*审核中',
    blockedUrlSrc: '#/layout/register(?:[/?]|$)',
  },
  validate(article) {
    const length = Array.from(article.title.trim()).length;
    if (length < 5 || length > 64) throw new Error('网易号：标题须为 5~64 字，未执行填充');
  },
});

export default {
  ...base,
  async checkLogin() {
    try {
      const r = await request('https://mp.163.com/wemedia/navinfo.do');
      if (r?.code === 1 && r.data?.wemediaId) {
        return { name: r.data.tname || r.data.ename || '已登录' };
      }
      if ([100021, 100037].includes(Number(r?.code))) return null;
      return { name: '登录状态待确认', loginUnknown: true };
    } catch {
      return { name: '登录状态待确认', loginUnknown: true };
    }
  },
};
