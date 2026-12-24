import { getConfig, NotConfigured } from '../lib/config.js';
import { loginFromPage } from '../lib/page-login.js';

// dev.to：草稿仍通过官方 API 保存；登录状态优先验证 API Key，没有 Key 时检测浏览器网页会话。
export default {
  id: 'devto', name: 'dev.to', home: 'https://dev.to/settings/extensions',
  async checkLogin() {
    const { apiKey } = await getConfig('devto');
    const key = apiKey?.trim();
    let apiError = null;
    if (key) {
      try {
        const user = await api('/users/me', key);
        if (!user?.username || !user?.id) throw new Error('dev.to：无法确认 API Key 所属账号');
        return { name: user.username, accountName: user.name || '', loggedIn: true };
      } catch (error) {
        apiError = error;
      }
    }
    const web = await webSession();
    if (web) {
      return {
        name: web.accountName || '网页已登录', webSession: true, loggedIn: true,
        needsApiKey: true, ...(apiError ? { apiKeyInvalid: true } : {}),
      };
    }
    if (apiError) {
      return apiError.notConfigured
        ? { name: 'API Key 无效或已撤销', needsConfig: true }
        : { name: 'API 连接待确认', loginUnknown: true, availability: apiError.message };
    }
    if (web === undefined) return { name: '网页登录状态待确认', loginUnknown: true, needsApiKey: true };
    return null;
  },
  async publish(article, prev) {
    const { apiKey } = await getConfig('devto');
    if (!apiKey?.trim()) throw new NotConfigured(this.name);
    const key = apiKey.trim();
    const title = article.title?.trim();
    const markdown = article.markdown;
    if (!title || typeof markdown !== 'string' || !markdown.trim()) {
      throw new Error('dev.to：标题和 Markdown 正文不能为空，未执行同步');
    }
    const previousId = prev?.id;
    if (previousId !== undefined && !validId(previousId)) throw new Error('dev.to：原草稿 ID 无效，未执行更新');
    if (previousId !== undefined && !await findDraft(previousId, key)) {
      throw new Error('dev.to：原文章已发布、已删除或不属于当前账号，未执行更新；请新建文章后同步');
    }
    const body = { article: {
      title, body_markdown: markdown, published: false,
      description: Array.from(article.summary || '').slice(0, 150).join(''),
    } };
    let result;
    try {
      result = await api(previousId === undefined ? '/articles' : `/articles/${previousId}`, key, {
        method: previousId === undefined ? 'POST' : 'PUT', body,
      });
    } catch (error) {
      if (previousId === undefined && error.status === 422 && /title has already been used/i.test(error.detail || '')) {
        const existing = await findConflictDraft(title, markdown, key);
        if (existing) return savedResult(existing.draft, false, true, article, existing.exact);
      }
      throw error;
    }
    if (!validId(result?.id) || (previousId !== undefined && String(result.id) !== String(previousId))) {
      throw new Error('dev.to：服务器未返回正确草稿 ID，未确认同步成功，请检查草稿箱');
    }
    return savedResult(result, previousId !== undefined, false, article);
  },
};

async function webSession() {
  return loginFromPage({
    urls: ['https://dev.to/*'],
    probeUrl: 'https://dev.to/dashboard',
    loggedInSel: 'a[href="/new"]',
    loggedOutSel: 'a[href^="/enter"]',
  });
}

const validId = (id) => /^[1-9]\d*$/.test(String(id)) && Number.isSafeInteger(Number(id));
const normalize = (value) => typeof value === 'string' ? value.replace(/\r\n?/g, '\n').trim() : null;

function savedResult(draft, updated, reused, article, exact = false) {
  return {
    id: draft.id,
    url: editUrl(draft),
    updated,
    note: (reused
      ? exact
        ? 'dev.to 已存在5分钟内保存的同标题同正文草稿，已直接复用；未重复创建'
        : 'dev.to 拦截了5分钟内同标题新建，已直接返回现有同标题草稿；未覆盖，请检查正文是否为本次内容'
      : 'dev.to API 已保存草稿，保存完成即结束；未执行服务器二次回读') +
      (article.images?.length ? '；正文图片仍使用原地址，请检查外链显示' : ''),
  };
}

function editUrl(draft) {
  const path = typeof draft?.path === 'string' ? draft.path.replace(/\/$/, '') : '';
  return /^\/[A-Za-z0-9._~-]+\/[A-Za-z0-9._~-]+$/.test(path)
    ? `https://dev.to${path}/edit`
    : 'https://dev.to/dashboard/stories';
}

async function findDraft(id, key) {
  const draft = await findDraftRecord((item) => String(item.id) === String(id), key);
  return draft?.published !== true ? draft : null;
}

async function findConflictDraft(title, markdown, key) {
  let fallback = null;
  for (let page = 1; page <= 10; page++) {
    const list = await api(`/articles/me/unpublished?per_page=100&page=${page}`, key);
    if (!Array.isArray(list)) throw new Error('dev.to：服务器草稿列表格式异常');
    const matches = list.filter((item) => item.published !== true && item.title === title);
    const exact = matches.find((item) => normalize(item.body_markdown) === normalize(markdown));
    if (exact) return { draft: exact, exact: true };
    fallback ||= matches[0] || null;
    if (list.length < 100) return fallback ? { draft: fallback, exact: false } : null;
  }
  throw new Error('dev.to：草稿数量过多，未能安全确认目标草稿');
}

async function findDraftRecord(predicate, key) {
  for (let page = 1; page <= 10; page++) {
    const list = await api(`/articles/me/unpublished?per_page=100&page=${page}`, key);
    if (!Array.isArray(list)) throw new Error('dev.to：服务器草稿列表格式异常');
    const matches = list.filter(predicate);
    if (matches.length) return matches[0];
    if (list.length < 100) return null;
  }
  throw new Error('dev.to：草稿数量过多，未能安全确认目标草稿');
}

async function api(path, key, { method = 'GET', body } = {}) {
  let response;
  try {
    response = await fetch(`https://dev.to/api${path}`, {
      method, credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(15000),
      headers: {
        'api-key': key, Accept: 'application/vnd.forem.api-v1+json',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  } catch {
    throw new Error('dev.to：API 请求失败或超时；若正在保存，请先检查草稿箱再重试');
  }
  if (response.status === 401 || response.status === 403) {
    const error = new NotConfigured('dev.to');
    error.message = 'dev.to：API Key 无效或无权限，请在扩展设置中重新配置';
    throw error;
  }
  if (response.status === 429) throw new Error('dev.to：请求过于频繁，请稍后重试');
  if (!response.ok) {
    let detail = '';
    let message = '';
    try {
      const data = await response.json();
      message = data?.error || data?.message ||
        (Array.isArray(data?.errors) ? data.errors.join('；') : '');
      if (message && !String(message).includes(key)) detail = `（${Array.from(String(message)).slice(0, 200).join('')}）`;
    } catch {}
    const error = new Error(`dev.to：API 返回 HTTP ${response.status}${detail}，未确认草稿保存成功`);
    error.status = response.status;
    error.detail = message;
    throw error;
  }
  try { return await response.json(); } catch { throw new Error('dev.to：API 返回格式异常，未确认同步成功'); }
}
