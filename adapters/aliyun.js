import { fillAdapter } from '../lib/simple.js';
import { request } from '../lib/http.js';
// 阿里云开发者社区：打开写文章页填充。
// 阿里云没有可区分登录态的 Cookie（cookie2、_tb_token_ 未登录也有），改用开发者社区当前用户接口。
const base = fillAdapter({
  id: 'aliyun', name: '阿里云开发者社区', home: 'https://developer.aliyun.com/',
  url: 'https://developer.aliyun.com/article/new', loginRe: /login\.aliyun\.com|passport|signin/,
  titleSel: 'input[placeholder="请填写标题"]',
  bodySel: '.mditor .editor textarea',
  mode: 'text', text: (article) => article.markdown,
  saveRe: /^存为草稿$/, savedUrlRe: /[?&]edit=\d+/,
  verifySavedBody: true,
});

export default {
  ...base,
  async checkLogin() {
    try {
      const r = await request('https://developer.aliyun.com/developer/api/my/user/getUser');
      const user = r?.data;
      if (r?.success && user?.aliyunPK) return { name: '已登录' };
      if (String(r?.code) === '40001') return null;
      return { name: '登录状态待确认', loginUnknown: true };
    } catch {
      return { name: '登录状态待确认', loginUnknown: true };
    }
  },
};
