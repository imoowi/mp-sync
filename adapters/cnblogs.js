import { fillAdapter } from '../lib/simple.js';
import { request } from '../lib/http.js';
// 博客园：随笔编辑器默认是 Markdown 模式，直接写入 Markdown 原文，点「存为草稿」
const base = fillAdapter({
  id: 'cnblogs', name: '博客园', home: 'https://account.cnblogs.com/signin', url: 'https://i.cnblogs.com/posts/edit', loginRe: /account\.cnblogs\.com|signin/,
  titleSel: '#post-title, input[placeholder*="标题"]',
  bodySel: '#md-editor, .CodeMirror textarea, textarea',
  mode: 'text',
  text: (a) => a.markdown || '',
  saveRe: /^存为草稿$/,
  verifySavedHtml: true,
  skipSavedReload: true,
});

export default {
  ...base,
  async publish(article) {
    const result = await base.publish(article);
    return {
      ...result,
      url: 'https://i.cnblogs.com/posts?cfg=512',
      note: `${result.note}；草稿箱：https://i.cnblogs.com/posts?cfg=512`,
    };
  },
  async checkLogin() {
    try {
      const settings = await request('https://i.cnblogs.com/api/settings');
      const site = settings?.blogSite;
      if (!site || !(site.application || site.loginName || site.author)) {
        return { name: '登录状态待确认', loginUnknown: true };
      }
      return {
        name: site.title || site.author || site.application || '已登录',
        accountName: site.application || site.loginName || '',
      };
    } catch (error) {
      if (/HTTP 401/.test(error.message)) return null;
      return { name: '登录状态待确认', loginUnknown: true };
    }
  },
};
