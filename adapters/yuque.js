import { request } from '../lib/http.js';
import { getConfig, NotConfigured } from '../lib/config.js';
import { saveWebDraft } from '../lib/web-drafts.js';

// 语雀：官方 API 在知识库内创建 Markdown 文档（public=0 私密）
export const yuqueApi = {
  id: 'yuque', name: '语雀', home: 'https://www.yuque.com/login',
  async checkLogin() {
    const { token, repo } = await getConfig('yuque');
    return token && repo ? { name: '已配置令牌' } : null;
  },
  async publish(article) {
    const { token, repo } = await getConfig('yuque');
    if (!token || !repo) throw new NotConfigured(this.name);
    const r = await request(`https://www.yuque.com/api/v2/repos/${repo}/docs`, {
      method: 'POST',
      headers: { 'X-Auth-Token': token },
      json: { title: article.title, format: 'markdown', body: article.markdown, public: 0 },
    });
    return { id: r.data.id, url: `https://www.yuque.com/${repo}/${r.data.slug}`, note: '语雀文档默认私密；图片使用公众号外链，可能无法显示' };
  },
};

export default {
  id: 'yuque', name: '语雀', home: 'https://www.yuque.com/dashboard',
  async checkLogin() {
    try {
      const r = await request('https://www.yuque.com/api/mine');
      const user = r?.data;
      if (user?.login) return { name: user.name || user.login, avatar: user.avatar_url || '' };
      return { name: '网页登录状态待确认', loginUnknown: true };
    } catch (error) {
      if (/HTTP 40[13]/.test(error.message)) return null;
      return { name: '网页登录状态待确认', loginUnknown: true };
    }
  },
  async publish(article) {
    const { repo } = await getConfig('yuque');
    if (repo && !/^[\w-]+\/[\w-]+$/.test(repo)) throw new Error('语雀：知识库路径格式应为 user/repo');
    return saveWebDraft('yuque', article, { url: 'https://www.yuque.com/dashboard', repo });
  },
};
