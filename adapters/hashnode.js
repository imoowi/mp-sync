import { getConfig, NotConfigured } from '../lib/config.js';
import { request } from '../lib/http.js';
import { openTab, runInTab, readInTab, setPageStatus } from '../lib/tab.js';

const draftFields = 'id title content { markdown } author { id } publication { id } scheduledDate isSubmittedForReview';
const draftQuery = `query ReadDraft($id: ObjectId!) { draft(id: $id) { ${draftFields} } }`;

// 只使用草稿 mutation，不调用 publishPost、publishDraft 或提交审核。
export const hashnodeApi = {
  id: 'hashnode', name: 'Hashnode', home: 'https://hashnode.com/settings/developer',
  async checkLogin() {
    let config;
    try { config = await configuration(); } catch { return { name: '配置 Token 和博客 ID', needsConfig: true }; }
    try {
      const { me, publication } = await account(config);
      return { name: me.username, accountName: publication.title || me.name || '', loggedIn: true };
    } catch (error) {
      return error.notConfigured
        ? { name: error.message, needsConfig: true }
        : { name: 'API 连接或博客权限待确认', loginUnknown: true, availability: error.message };
    }
  },
  async publish(article, prev) {
    const config = await configuration();
    const title = article.title?.trim();
    if (!title || typeof article.markdown !== 'string' || !article.markdown.trim()) {
      throw new Error('Hashnode：标题和 Markdown 正文不能为空，未执行同步');
    }
    if (prev?.id !== undefined && !validId(prev.id)) throw new Error('Hashnode：原草稿 ID 无效，未执行更新');
    const { me } = await account(config);
    if (prev?.id !== undefined) {
      const previous = (await gql(config, draftQuery, { id: prev.id })).draft;
      assertEditable(previous, config, me);
    }
    const updating = prev?.id !== undefined;
    const operation = updating ? 'updateDraft' : 'createDraft';
    const input = {
      title, contentMarkdown: article.markdown,
      ...(updating ? { draftId: prev.id } : { publicationId: config.publicationId }),
    };
    const data = await gql(config,
      `mutation SaveDraft($i: ${updating ? 'UpdateDraftInput' : 'CreateDraftInput'}!) { ${operation}(input: $i) { draft { id } } }`,
      { i: input });
    const id = data?.[operation]?.draft?.id;
    if (!validId(id) || (updating && id !== prev.id)) {
      throw new Error('Hashnode：服务器返回的草稿 ID 异常，未确认同步成功，请先检查草稿箱');
    }
    const saved = (await gql(config, draftQuery, { id })).draft;
    assertEditable(saved, config, me);
    if (saved.id !== id || saved.title !== title || normalize(saved.content?.markdown) !== normalize(article.markdown)) {
      throw new Error('Hashnode：重新读取后标题或正文不完整，未确认同步成功，请先检查草稿箱');
    }
    return {
      id, url: `https://hashnode.com/draft/${id}`, updated: updating,
      note: '已重新读取服务器草稿并核对标题和 Markdown 正文' +
        (article.images?.length ? '；正文图片仍使用原地址，请检查外链显示' : ''),
    };
  },
};

export default {
  id: 'hashnode', name: 'Hashnode', home: 'https://hashnode.com/drafts',
  async checkLogin() {
    try {
      const result = await request('https://hashnode.com/api/publications');
      const publications = Array.isArray(result?.publications) ? result.publications : [];
      const { publicationId } = await getConfig('hashnode');
      const publication = publications.find((item) =>
        validId(item?._id) && typeof item.author === 'string' && item.author &&
        (!publicationId?.trim() || item._id === publicationId.trim()));
      if (result?.success === true && publication) {
        return {
          name: publication.username || publication.title || '已登录',
          accountName: publication.title || '',
          loggedIn: true,
        };
      }
      return { name: '网页登录状态待确认', loginUnknown: true };
    } catch (error) {
      if (/HTTP 401/.test(error.message)) return null;
      return { name: '网页登录状态待确认', loginUnknown: true };
    }
  },
  async publish(article, prev) {
    if (!article.title?.trim() || typeof article.markdown !== 'string' || !article.markdown.trim()) {
      throw new Error('Hashnode：标题和 Markdown 正文不能为空，未执行同步');
    }
    if (article.title.trim().length > 150) throw new Error('Hashnode：标题超过150字符，请缩短后再同步，不会自动截断');
    const { publicationId: configuredId } = await getConfig('hashnode');
    const publicationId = configuredId?.trim();
    if (!validId(publicationId)) {
      const error = new NotConfigured('Hashnode');
      error.message = 'Hashnode：请在扩展设置填写目标博客的24位 Publication ID；网页同步无需 Token';
      throw error;
    }
    const tab = await openTab(`https://hashnode.com/dashboards/${publicationId}/general`, {
      active: true,
      status: { platform: this.name, state: 'working', progress: 5, message: '正在打开 Hashnode 博客控制台…' },
    });
    const status = (message, progress, state = 'working', detail = '') =>
      setPageStatus(tab.id, { platform: this.name, message, progress, state, detail });
    try {
    const dashboard = await readInTab(tab.id, hashnodePage, ['dashboard', { publicationId, timeout: 20000 }]);
    ensurePage(dashboard);
    await status('博客已确认，正在进入编辑器…', 20);
    ensurePage(await runInTab(tab.id, hashnodePage, ['write', {}]));
    const editor = await readInTab(tab.id, hashnodePage, ['editor', { timeout: 20000 }]);
    ensurePage(editor);
    // Write 可能恢复旧草稿；始终通过 New draft 新建，绝不填写恢复的旧内容。
    ensurePage(await runInTab(tab.id, hashnodePage, ['new', { previousId: editor.id }]));
    const blank = await readInTab(tab.id, hashnodePage, ['editor', { previousId: editor.id, timeout: 20000 }]);
    ensurePage(blank);
    const input = { title: article.title.trim(), markdown: article.markdown, blogName: dashboard.blogName, id: blank.id };
    await status('正在填写标题和 Markdown 正文…', 45);
    ensurePage(await runInTab(tab.id, hashnodePage, ['fill', input]));
    // Hashnode 页面没有稳定的“已保存”文本。等待自动保存后保留当前编辑页。
    await status('内容已填写，等待自动保存…', 80, 'working', '通常需要几秒');
    await new Promise((resolve) => setTimeout(resolve, 6000));
    const current = await chrome.tabs.get(tab.id);
    const url = /^https:\/\/hashnode\.com\/draft\/[a-f0-9]{24}$/i.test(current.url || '')
      ? current.url
      : `https://hashnode.com/draft/${blank.id}`;
    const note = '已保留在当前 Hashnode 编辑页并等待自动保存，未发布' +
      (prev?.id ? '；原草稿保留，未覆盖' : '') +
      (article.images?.length ? '；图片使用原地址，请检查外链显示' : '');
    await status('同步完成，当前编辑页已保留', 100, 'done', '可以继续检查或发布');
    return {
      id: blank.id, url, updated: false,
      note,
    };
    } catch (error) {
      await status('同步未完成', 100, 'error', error.message);
      throw error;
    }
  },
};

function ensurePage(result) {
  if (result?.ok) return;
  const error = new Error(result?.error || 'Hashnode：页面流程未完成，未确认同步成功，请检查草稿箱');
  if (result?.notLoggedIn) error.notLoggedIn = true;
  throw error;
}

// 注入函数必须自包含；只操作已观察到的网页控件，不调用内部 API，也不点击 Publish。
export async function hashnodePage(action, input) {
  const norm = (s) => String(s ?? '').replace(/\r\n?/g, '\n').trim();
  const visible = (el) => el && el.getClientRects().length;
  const buttons = () => [...document.querySelectorAll('button')].filter(visible);
  const button = (text) => buttons().find((el) => norm(el.textContent) === text || el.getAttribute('aria-label') === text);
  const titleField = () => document.querySelector('textarea[placeholder="Article title..."]');
  const bodyField = () => document.querySelector('textarea[placeholder="Start writing markdown..."]');
  const draftId = () => location.pathname.match(/^\/draft\/([a-f0-9]{24})$/i)?.[1];
  const fail = (error) => ({ error: `Hashnode：${error}` });
  const wait = async (predicate, timeout = input.timeout || 15000) => {
    const end = Date.now() + timeout;
    do {
      const result = predicate();
      if (result) return result;
      if (Date.now() >= end) break;
      await new Promise((resolve) => setTimeout(resolve, 250));
    } while (true);
    return null;
  };
  const loggedOut = () => /\/(login|signin|sign-in|onboard)(\/|$)/i.test(location.pathname) ||
    visible(document.querySelector('a[href="/login"],a[href="/signin"]'));
  const blogButton = (name) => buttons().find((el) =>
    el.getAttribute('aria-haspopup') === 'menu' && norm(el.querySelector('span.truncate')?.textContent) === name);
  const markdown = async () => {
    if (bodyField()) return true;
    const tab = [...document.querySelectorAll('[role="tab"]')].find((el) => norm(el.textContent) === 'Markdown');
    if (!visible(tab)) return false;
    tab.click();
    await wait(() => bodyField() || button('Edit'));
    if (!bodyField()) button('Edit')?.click();
    return !!await wait(bodyField);
  };
  const set = (el, value) => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    el.blur();
  };
  if (action === 'dashboard') {
    const field = await wait(() => document.querySelector('input[placeholder="Enter publication name"]') || (loggedOut() && 'logout'));
    if (field === 'logout') return { ...fail('请先网页登录'), notLoggedIn: true };
    if (!field || location.pathname !== `/dashboards/${input.publicationId}/general` || !button('Write') || !norm(field.value)) {
      return fail('无法确认目标博客及写作权限，未执行同步');
    }
    return { ok: true, blogName: norm(field.value) };
  }
  if (action === 'write') {
    const write = button('Write');
    if (!write) return fail('没有找到 Write 入口');
    write.click();
    return { ok: true };
  }
  if (action === 'editor') {
    const ready = await wait(() => draftId() && draftId() !== input.previousId && titleField() && button('New draft'));
    return ready ? { ok: true, id: draftId() } : fail('新草稿编辑器未就绪，未填写任何内容');
  }
  if (action === 'new') {
    if (draftId() !== input.previousId || !button('New draft')) return fail('无法确认新建草稿入口，未执行同步');
    button('New draft').click();
    return { ok: true };
  }
  if (action === 'fill' || action === 'verify') {
    const ready = await wait(() => (draftId() === input.id && titleField()) ||
      (/Draft is being edited/.test(document.body.innerText) && 'locked'));
    if (ready === 'locked') return fail('草稿仍被另一编辑会话锁定，请关闭对应编辑页后重试，未确认同步成功');
    if (!ready) return fail('草稿地址或编辑器异常');
    // 不自动切换博客，以免改变已有归属；不匹配时直接停止。
    if (!blogButton(input.blogName)) return fail('编辑器当前博客与配置的博客不一致，未填写或确认保存');
    if (!await markdown()) return fail('没有找到原生 Markdown 输入框');
    if (action === 'verify') {
      const matched = await wait(() => norm(titleField()?.value) === input.title && norm(bodyField()?.value) === norm(input.markdown));
      return matched ? { ok: true } : fail('重新打开后标题或正文不完整，未确认同步成功，请检查草稿箱');
    }
    if (norm(titleField().value) || norm(bodyField().value)) return fail('新建页面含已有正文，已停止以保护原草稿');
    if (titleField().maxLength > 0 && input.title.length > titleField().maxLength) return fail('标题超过网页长度限制');
    set(titleField(), input.title);
    set(bodyField(), input.markdown);
    return norm(titleField().value) === input.title && norm(bodyField().value) === norm(input.markdown)
      ? { ok: true } : fail('网页未接受完整内容，未确认同步成功');
  }
  if (action === 'list') {
    const saved = await wait(() => [...document.querySelectorAll(`a[href="/draft/${input.id}"]`)]
      .find((el) => norm(el.textContent) === input.title));
    return saved ? { ok: true } : fail('草稿箱未找到对应标题，未确认同步成功');
  }
  return fail('未知网页操作');
}

const validId = (id) => typeof id === 'string' && /^[a-f0-9]{24}$/i.test(id);
const normalize = (value) => typeof value === 'string' ? value.replace(/\r\n?/g, '\n').trim() : null;

async function configuration() {
  const config = await getConfig('hashnode');
  const token = config.token?.trim().replace(/^Bearer\s+/i, '');
  const publicationId = config.publicationId?.trim();
  if (!token || !validId(publicationId)) {
    const error = new NotConfigured('Hashnode');
    error.message = 'Hashnode：请在扩展设置填写 Token 和24位 Publication ID';
    throw error;
  }
  return { token, publicationId };
}

async function account(config) {
  const data = await gql(config, 'query VerifyAccount($id: ObjectId!) { me { id username name } publication(id: $id) { id title } }',
    { id: config.publicationId });
  if (!data.me?.id || !data.me?.username) {
    throw new NotConfigured('Hashnode');
  }
  if (data.publication?.id !== config.publicationId) throw new Error('Hashnode：目标博客不存在或不可访问，未执行同步');
  return data;
}

function assertEditable(draft, config, user) {
  if (!draft || draft.author?.id !== user.id || draft.publication?.id !== config.publicationId) {
    throw new Error('Hashnode：草稿已发布、已删除或不属于当前账号及博客，未确认保存或执行更新');
  }
  if (draft.scheduledDate || draft.isSubmittedForReview) {
    throw new Error('Hashnode：草稿已定时或提交审核，不能自动更新');
  }
}

async function gql(config, query, variables) {
  let response;
  try {
    response = await fetch('https://gql-beta.hashnode.com/', {
      method: 'POST', credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(15000),
      headers: {
        Authorization: `Bearer ${config.token}`, 'Content-Type': 'application/json',
        'x-hashnode-client': 'mp-sync',
      },
      body: JSON.stringify({ query, variables }),
    });
  } catch {
    throw new Error('Hashnode：API 请求失败或超时；若正在保存，请先检查草稿箱再重试');
  }
  if ([401, 403].includes(response.status)) throw new NotConfigured('Hashnode');
  if (response.status === 429) throw new Error('Hashnode：请求过于频繁，请稍后重试');
  if (!response.ok) throw new Error(`Hashnode：API 返回 HTTP ${response.status}，未确认同步成功`);
  let result;
  try { result = await response.json(); } catch { throw new Error('Hashnode：API 返回格式异常'); }
  if (result?.errors?.length) {
    if (result.errors.some((e) => /UNAUTHENTICATED|UNAUTHORIZED/.test(e.extensions?.code || ''))) {
      throw new NotConfigured('Hashnode');
    }
    if (result.errors.some((e) => /pro plan/i.test(e.message || ''))) {
      throw new Error('Hashnode：目标博客未开放官方 API 草稿权限（需要 Pro），未确认同步成功');
    }
    const codes = result.errors.map((e) => e.extensions?.code);
    if (codes.includes('FORBIDDEN')) throw new Error('Hashnode：没有操作目标博客的权限，未确认同步成功');
    if (codes.includes('NOT_FOUND')) throw new Error('Hashnode：目标博客或草稿不存在、已发布或不可访问，未执行更新');
    throw new Error('Hashnode：GraphQL 请求失败，未确认同步成功，请检查博客权限和输入');
  }
  if (!result?.data || typeof result.data !== 'object') throw new Error('Hashnode：API 返回数据异常');
  return result.data;
}
