import { fillInTab } from '../lib/fill.js';
import { openTab, runInTab, setPageStatus } from '../lib/tab.js';
import { request } from '../lib/http.js';

const titleSel = 'input[placeholder="请在这里输入标题"]';
const bodySel = 'quill-editor .ql-editor[contenteditable="true"]';

export function groupIdFromUrl(value) {
  try {
    const url = new URL(value);
    if (url.origin !== 'https://wx.zsxq.com') return null;
    const id = url.pathname.match(/^\/group\/(\d+)\/?$/)?.[1] ||
      (url.pathname === '/article' && url.searchParams.get('groupId'));
    return /^\d+$/.test(id || '') ? id : null;
  } catch { return null; }
}

export async function resolveTarget() {
  const storage = await chrome.storage.local.get(null);
  const configured = storage.platformConfig?.zsxq?.groupUrl?.trim();
  if (configured) {
    const id = groupIdFromUrl(configured);
    if (!id) throw new Error('知识星球：目标星球地址格式不正确，请填写 https://wx.zsxq.com/group/星球ID');
    return id;
  }
  if (/^\d+$/.test(storage.zsxqTarget || '')) return storage.zsxqTarget;
  // 兼容旧版本：从已验证成功的同步记录恢复唯一目标。
  const previous = [...new Set(Object.entries(storage)
    .filter(([key]) => key.startsWith('draft:'))
    .map(([, draft]) => draft?.synced?.zsxq)
    .filter((record) => record?.draftTitle && /已重新加载并核对草稿正文/.test(record.note || ''))
    .map((record) => groupIdFromUrl(record.url)).filter(Boolean))];
  if (previous.length === 1) return previous[0];
  const tabs = await chrome.tabs.query({ url: ['https://wx.zsxq.com/group/*', 'https://wx.zsxq.com/article*'] });
  const groups = [...new Set(tabs.map(({ url }) => groupIdFromUrl(url)).filter(Boolean))];
  if (groups.length === 1) return groups[0];
  throw new Error('知识星球：请先打开目标星球页面再重新同步，扩展会自动识别；同步成功后无需再次打开');
}

export async function readZsxqPageUser() {
  try {
    const response = await fetch('https://api.zsxq.com/v2/users/self', { credentials: 'include' });
    if (!response.ok) return null;
    const data = await response.json();
    const user = data?.resp_data?.user;
    if (!data?.succeeded || !user?.user_id) return null;
    return {
      name: user.name || '已登录',
      avatar: user.avatar_url || '',
      loggedIn: true,
    };
  } catch {
    return undefined;
  }
}

async function loginFromOpenTabs() {
  if (!globalThis.chrome?.tabs) return undefined;
  const tabs = await chrome.tabs.query({ url: ['https://wx.zsxq.com/*'] }).catch(() => []);
  let loggedOut = false;
  for (const tab of tabs.filter((item) => item.status !== 'unloaded')) {
    try {
      const user = await runInTab(tab.id, readZsxqPageUser, [], 'MAIN');
      if (user?.loggedIn) return user;
      if (user === null) loggedOut = true;
    } catch { /* 页面加载中或注入失败时保留未知状态 */ }
  }
  if (loggedOut) return null;
  // 用户可能已登录但关闭了知识星球页面：临时打开首页，在页面主环境用同一套 Cookie 读取当前账号。
  let probe;
  try {
    probe = await openTab('https://wx.zsxq.com/');
    const user = await runInTab(probe.id, readZsxqPageUser, [], 'MAIN');
    return user === undefined ? undefined : user;
  } catch {
    return undefined;
  } finally {
    if (probe?.id != null) chrome.tabs.remove(probe.id).catch(() => {});
  }
}

export default {
  id: 'zsxq', name: '知识星球', home: 'https://wx.zsxq.com/',
  async checkLogin() {
    try {
      const r = await request('https://api.zsxq.com/v2/users/self');
      const user = r?.resp_data?.user;
      if (r?.succeeded && user?.user_id) {
        return { name: user.name || '已登录', avatar: user.avatar_url || '' };
      }
      const fromPage = await loginFromOpenTabs();
      return fromPage === undefined ? null : fromPage;
    } catch (error) {
      if (/HTTP 40[13]/.test(error.message)) {
        const fromPage = await loginFromOpenTabs();
        return fromPage === undefined ? null : fromPage;
      }
      return { name: '登录状态待确认', loginUnknown: true };
    }
  },
  async publish(article) {
    const groupId = await resolveTarget();
    if (!article.title?.trim()) throw new Error('知识星球：文章标题不能为空');
    if ([...article.title].length > 60) throw new Error('知识星球：文章标题超过 60 字，请先缩短标题');
    const result = await fillInTab('知识星球', article, {
      url: `https://wx.zsxq.com/article?groupId=${groupId}`,
      loginRe: /login|passport/,
      editorUrlRe: /^https:\/\/wx\.zsxq\.com\/article\?groupId=\d+$/,
      titleSel, bodySel, saveRe: /^保存$/,
      verifySavedHtml: true,
      stripImages: true,
      reopenSaved: reopenDraft,
    });
    await chrome.storage.local.set({ zsxqTarget: groupId });
    return { ...result, draftTitle: article.title };
  },
  async openDraft({ url, draftTitle }) {
    if (!/^https:\/\/wx\.zsxq\.com\/article\?groupId=\d+$/.test(url || '') || !draftTitle?.trim()) {
      throw new Error('知识星球：草稿记录不完整，请重新同步');
    }
    const tab = await openTab(url, {
      active: true,
      status: { platform: this.name, state: 'working', progress: 10, message: '正在打开服务器草稿…' },
    });
    if (!await runInTab(tab.id, reopenDraft, [draftTitle], 'MAIN')) {
      await setPageStatus(tab.id, {
        platform: this.name, state: 'error', progress: 100,
        message: '未找到对应草稿', detail: '请到“我的文章”中手动检查',
      });
      throw new Error('知识星球：未找到对应服务器草稿，请在我的文章中检查');
    }
    await setPageStatus(tab.id, {
      platform: this.name, state: 'done', progress: 100,
      message: '草稿已打开', detail: '可以在当前页面继续检查或编辑',
    });
    return { tabId: tab.id };
  },
};

// 刷新后只从服务器草稿列表恢复，不点击“继续编辑”的本地缓存。
async function reopenDraft(title) {
  const wait = async (read) => {
    const end = Date.now() + 15000;
    while (Date.now() < end) {
      const result = read();
      if (result) return result;
      await new Promise((resolve) => setTimeout(resolve, 300));
    }
    return null;
  };
  const entry = await wait(() => Array.from(document.querySelectorAll('app-header div,app-header span'))
    .find((el) => el.textContent.trim() === '我的文章'));
  if (!entry) return false;
  entry.click();
  const row = await wait(() => Array.from(document.querySelectorAll('app-article-list .draft-container .item'))
    .find((el) => el.querySelector('.title')?.textContent.trim() === title.trim()));
  const edit = row?.querySelector('.edit');
  if (!edit) return false;
  edit.click();
  return true;
}
