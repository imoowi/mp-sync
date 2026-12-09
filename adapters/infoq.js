import { fillAdapter } from '../lib/simple.js';
import { request } from '../lib/http.js';
// InfoQ 写作平台：新建草稿并填充
const base = fillAdapter({
  id: 'infoq',
  name: 'InfoQ 写作平台',
  home: 'https://xie.infoq.cn/',
  url: 'https://xie.infoq.cn/draft/create',
});

export default {
  ...base,
  hidden: true,
  async checkLogin() {
    try {
      const r = await request('https://account.infoq.cn/account/user');
      if (r?.code === 0 && r.data?.uid) {
        return { name: r.data.nickname || '已登录', avatar: r.data.avatar || '' };
      }
      if ([401, 403].includes(Number(r?.code))) return null;
      return { name: '登录状态待确认', loginUnknown: true };
    } catch {
      return { name: '登录状态待确认', loginUnknown: true };
    }
  },
};
