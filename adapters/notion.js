import { request } from '../lib/http.js';
import { getConfig, NotConfigured } from '../lib/config.js';
import { saveWebDraft } from '../lib/web-drafts.js';

// Notion：在指定父页面下新建子页面，正文按段落/标题/代码/列表转换为块（单次最多 100 块）
const rt = (s) => [{ type: 'text', text: { content: s.slice(0, 2000) } }];

function blocks(md) {
  const out = [];
  let code = null;
  for (const line of md.split('\n')) {
    if (/^```/.test(line)) {
      if (code) { out.push({ type: 'code', code: { rich_text: rt(code.join('\n')), language: 'plain text' } }); code = null; } else code = [];
      continue;
    }
    if (code) { code.push(line); continue; }
    let m;
    if (!line.trim()) continue;
    if ((m = line.match(/^(#{1,3})\s+(.*)/))) out.push({ type: `heading_${m[1].length}`, [`heading_${m[1].length}`]: { rich_text: rt(m[2]) } });
    else if ((m = line.match(/^[-*]\s+(.*)/))) out.push({ type: 'bulleted_list_item', bulleted_list_item: { rich_text: rt(m[1]) } });
    else if ((m = line.match(/^\d+\.\s+(.*)/))) out.push({ type: 'numbered_list_item', numbered_list_item: { rich_text: rt(m[1]) } });
    else if ((m = line.match(/^>\s?(.*)/))) out.push({ type: 'quote', quote: { rich_text: rt(m[1]) } });
    else if ((m = line.match(/^!\[[^\]]*\]\((https?:[^)\s]+)\)/))) out.push({ type: 'image', image: { type: 'external', external: { url: m[1] } } });
    else out.push({ type: 'paragraph', paragraph: { rich_text: rt(line) } });
  }
  return out;
}

export const notionApi = {
  id: 'notion', name: 'Notion', home: 'https://www.notion.so/login',
  async checkLogin() {
    const { token, parentId } = await getConfig('notion');
    return token && parentId ? { name: '已配置令牌' } : null;
  },
  async publish(article) {
    const { token, parentId } = await getConfig('notion');
    if (!token || !parentId) throw new NotConfigured(this.name);
    const all = blocks(article.markdown);
    const r = await request('https://api.notion.com/v1/pages', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Notion-Version': '2022-06-28' },
      json: { parent: { page_id: parentId }, properties: { title: { title: rt(article.title) } }, children: all.slice(0, 100) },
    });
    for (let i = 100; i < all.length; i += 100) {
      await request(`https://api.notion.com/v1/blocks/${r.id}/children`, {
        method: 'PATCH', headers: { Authorization: `Bearer ${token}`, 'Notion-Version': '2022-06-28' },
        json: { children: all.slice(i, i + 100) },
      });
    }
    return { id: r.id, url: r.url, note: 'Notion 页面即为存档，无草稿状态；图片使用公众号外链，可能无法显示' };
  },
};

export default {
  id: 'notion', name: 'Notion', home: 'https://app.notion.com/',
  async checkLogin() {
    try {
      const spaces = await request('https://app.notion.com/api/v3/getSpaces', {
        method: 'POST',
        json: {},
      });
      const user = notionUsers(spaces)[0];
      if (user?.id && user?.name) {
        return {
          name: user.name,
          accountName: user.name,
          avatar: user.profile_photo || '',
          loggedIn: true,
        };
      }
      return { name: '网页登录状态待确认', loginUnknown: true };
    } catch (error) {
      if (/HTTP 401/.test(error.message)) return null;
      return { name: '网页登录状态待确认', loginUnknown: true };
    }
  },
  async publish(article) {
    const tabs = await chrome.tabs.query({ url: 'https://app.notion.com/*' });
    const current = tabs.find((tab) => /\/p\//.test(tab.url));
    return saveWebDraft('notion', article, { url: current?.url || 'https://app.notion.com/' });
  },
};

function notionUsers(spaces) {
  const users = [];
  for (const space of Object.values(spaces || {})) {
    for (const entry of Object.values(space?.notion_user || {})) {
      const user = entry?.value?.value;
      if (user?.id && user?.name) users.push(user);
    }
  }
  return users;
}
