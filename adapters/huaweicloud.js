import { fillAdapter } from '../lib/simple.js';
import { request } from '../lib/http.js';
// 华为云开发者社区：打开写博客页填充
const base = fillAdapter({
  id: 'huaweicloud', name: '华为云开发者社区', home: 'https://bbs.huaweicloud.com/',
  url: 'https://bbs.huaweicloud.com/blogs/article', loginRe: /auth\.huaweicloud\.com|login/,
  editorUrlRe: /^https:\/\/bbs\.huaweicloud\.com\/blogs\/article\/?(?:[?#]|$)/,
  titleSel: 'input[placeholder="请输入标题"], textarea[placeholder="请输入标题"]',
  bodySel: 'iframe#editor_ifr',
  saveRe: /^保存草稿$/,
});

export default {
  ...base,
  async checkLogin() {
    try {
      const r = await request('https://devdata.huaweicloud.com/rest/developer/fwdu/rest/developer/user/hdcommunityservice/v1/member/get-personal-info');
      if (r?.error_code || r?.code) return null;
      const user = r?.data || r;
      if (!user || typeof user !== 'object') return null;
      return {
        name: user.nickName || user.nickname || user.name || user.userName || '已登录',
      };
    } catch (error) {
      if (/HTTP 40[13]/.test(error.message)) return null;
      return { name: '登录状态待确认', loginUnknown: true };
    }
  },
};
