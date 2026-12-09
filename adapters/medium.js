import { request } from '../lib/http.js';
import { loginFromPage } from '../lib/page-login.js';
import { saveWebDraft } from '../lib/web-drafts.js';

const loginMarkers = {
  loggedInSel: '.postArticle-content[contenteditable="true"]',
  loggedOutSel: 'a[href*="/m/signin"]',
};

export default {
  id: 'medium', name: 'Medium', home: 'https://medium.com/new-story',
  async checkLogin() {
    let status = { name: '网页登录状态待确认', loginUnknown: true };
    try {
      const response = await request('https://medium.com/me', { type: 'response' });
      const path = new URL(response.url).pathname;
      const username = path.match(/^\/@([^/?#]+)\/?$/)?.[1];
      if (username) {
        const name = decodeURIComponent(username);
        return { name, accountName: name, loggedIn: true };
      }
      if (/^\/(?:m\/signin|login|signin)(?:\/|$)/.test(path)) return null;
    } catch (error) {
      if (/HTTP 401/.test(error.message)) return null;
    }
    // Medium 会对扩展后台请求返回 Cloudflare 403。此兜底只读取已经打开的标签页，不新建页面。
    if (globalThis.chrome?.tabs) {
      const existing = await loginFromPage({
        urls: ['https://medium.com/*'],
        probeUrl: null,
        ...loginMarkers,
      });
      if (existing !== undefined) return existing;
    }
    return status;
  },
  publish(article) {
    return saveWebDraft('medium', article, { url: 'https://medium.com/new-story', fillOnly: true });
  },
};
