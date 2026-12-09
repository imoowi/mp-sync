import { fillAdapter } from '../lib/simple.js';
import { request } from '../lib/http.js';
// 大鱼号（UC）：打开写文章页填充
const base = fillAdapter({
  id: 'dayu', name: '大鱼号', home: 'https://mp.dayu.com/', url: 'https://mp.dayu.com/dashboard/article/write',
  pageGuard: {
    editorSel: 'iframe#ueditor_0',
    blockedSrc: '您的入驻资料正在审核中，写文章功能暂未开通[^。]*。?|你的入驻资料正在审核中[^。]*。?',
  },
  titleSel: 'input#title.article-write_box-title-input',
  bodySel: 'iframe#ueditor_0',
  verifySavedHtml: true,
  fillOnly: true,
});

export default {
  ...base,
  async checkLogin() {
    try {
      const html = await request('https://mp.dayu.com/', { type: 'text' });
      const match = html.match(/var globalConfig = (\{[\s\S]*?\});\s*(?:\r?\n)?\s*var G =/);
      if (!match) return { name: '登录状态待确认', loginUnknown: true };
      const config = JSON.parse(match[1]);
      if (config.isLogin && config.wmid) {
        return { name: config.weMediaName || config.subjectname || '已登录' };
      }
      return null;
    } catch {
      return { name: '登录状态待确认', loginUnknown: true };
    }
  },
};
