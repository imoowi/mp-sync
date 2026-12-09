import { openTab, runInTab, readInTab, waitComplete, setPageStatus } from './tab.js';
import { md2html } from './md2html.js';

export async function saveWebDraft(kind, article, { url, repo, fillOnly = false } = {}) {
  if (!article.title?.trim() || !article.markdown?.trim()) throw new Error('标题和正文不能为空，未执行同步');
  const input = {
    kind,
    title: article.title.trim(),
    markdown: article.markdown,
    html: md2html(article.markdown),
    repo,
    fillOnly,
  };
  const platform = { medium: 'Medium', notion: 'Notion', yuque: '语雀' }[kind] || '文章同步助手';
  const tab = await openTab(url, {
    active: true,
    status: { platform, state: 'working', message: '正在打开编辑页面…', progress: 5, detail: '页面加载可能需要几秒，请稍候' },
  });
  const status = (message, progress, state = 'working', detail = '') =>
    setPageStatus(tab.id, { platform, message, progress, state, detail });
  try {
  const step = async (action, data = {}, read = false, tabId = tab.id) => {
    const result = await (read ? readInTab : runInTab)(tabId, webDraftPage, [action, { ...input, ...data }]);
    if (!result?.ok) {
      const error = new Error(result?.error || `${kind}：${action} 步骤未返回结果，未确认保存，请检查草稿`);
      if (result?.notLoggedIn) error.notLoggedIn = true;
      throw error;
    }
    return result;
  };
  await status('编辑器已打开，正在检查页面…', 12);
  let ready = await step('ready', {}, true);
  if (kind !== 'medium') {
    await status('正在新建文档…', 20);
    await step('new', ready);
    await waitTabUrl(tab.id, (value) => kind === 'yuque' ? /\/edit(?:[?#]|$)/.test(value) :
      /app\.notion\.com\/p\/[a-f0-9]+/i.test(value));
    ready = await step('created', ready, true);
  }
  await status('正在填写标题和正文…', 38);
  const filled = await step('fill', ready);
  if (fillOnly) {
    const note = '已完成标题和正文填写，未检查草稿保存状态，未发布' +
      '；图片使用原文外链，上传及外链有效性未验证';
    await status('内容已填写，可以继续操作', 100, 'action', '请检查当前页面内容，确认后自行保存或发布');
    return {
      id: filled.id,
      url: filled.url,
      updated: false,
      filledOnly: true,
      note,
    };
  }
  await status('内容已填写，正在确认保存…', 62);
  if (kind === 'yuque') {
    await status('正在点击更新保存文档…', 72);
    await step('commit', { ...ready, ...filled });
    await waitTabUrl(tab.id, (value) => {
      const pathname = new URL(value).pathname;
      return pathname !== ready.previousPath && !/\/edit(?:[?#]|$)/.test(pathname);
    });
    await status('文档已保存，正在核对…', 88);
  }
  const saved = kind === 'notion' || kind === 'medium'
    ? filled
    : await step('saved', { ...ready, ...filled }, true);
  if (kind === 'notion') {
    await chrome.tabs.update(tab.id, { url: 'https://app.notion.com/' });
    await waitComplete(tab.id);
    await status('同步完成，私人页面已保存', 100, 'done', '可以继续打开或管理这个 Notion 页面');
    return {
      id: saved.id,
      url: saved.url,
      updated: false,
      note: '已新建私人存档页面并自动保存（Notion 无草稿状态），未发布或分享；图片使用原文外链，上传及外链有效性未验证',
    };
  }
  if (kind === 'medium') {
    let url = saved.url;
    for (let i = 0; i < 20; i++) {
      const current = await chrome.tabs.get(tab.id).catch(() => null);
      if (current?.url) url = current.url;
      if (/\/p\/[a-f0-9]+\/edit(?:[?#]|$)/.test(url)) break;
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    await status('同步完成，当前编辑页已保留', 100, 'done', '文章会自动保存，可以在当前页面继续检查或发布');
    return {
      id: saved.id,
      url,
      updated: false,
      note: '已保留在 Medium 编辑页并等待自动保存，未发布；图片使用原文外链，上传及外链有效性未验证',
    };
  }
  // 关闭编辑会话后独立回读，避免同稿锁和客户端编辑状态影响校验。
  await chrome.tabs.update(tab.id, { url: kind === 'medium' ? 'https://medium.com/me/stories/drafts' :
    kind === 'yuque' ? 'https://www.yuque.com/dashboard' : 'https://app.notion.com/' });
  await waitComplete(tab.id);
  const verifier = await openTab(saved.url, {
    active: true,
    status: { platform, state: 'working', progress: 88, message: '正在重新打开草稿核对…' },
  });
  try {
    await setPageStatus(verifier.id, {
      platform, state: 'working', progress: 90,
      message: '正在重新打开草稿核对…', detail: '请稍候',
    });
    await step('verify', { ...filled, ...saved }, true, verifier.id);
    const note = kind === 'yuque'
      ? '已在目标知识库新建 Markdown 文档并点击更新保存；原稿保留，不自动发布或分享；文档可见范围沿用知识库设置'
      : (kind === 'notion' ? '已新建私人存档页面（Notion 无草稿状态）' : '已新建并自动保存草稿') +
        '，独立重新打开核对标题及正文；原稿保留，不自动发布或分享';
    const completeNote = note +
      (article.images?.length ? '；图片使用原文外链，上传及外链有效性未验证' : '');
    await setPageStatus(verifier.id, {
      platform, state: 'done', progress: 100,
      message: '同步完成，草稿核对通过', detail: completeNote,
    });
    return {
      id: saved.id, url: saved.url, updated: false,
      note: completeNote,
    };
  } catch (error) {
    await setPageStatus(verifier.id, {
      platform, state: 'error', progress: 100,
      message: '同步未完成', detail: error.message,
    });
    // 保留校验页供检查，但绝不自动补写不完整稿件。
    throw error;
  }
  } catch (error) {
    await status('同步未完成', 100, 'error', error.message);
    throw error;
  }
}

async function waitTabUrl(tabId, matched, timeout = 20000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    const tab = await chrome.tabs.get(tabId);
    if (tab.status === 'complete' && matched(tab.url || '')) return tab;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error('网页新文档加载超时，未确认保存，请检查草稿箱');
}

export async function webDraftPage(action, input) {
  try {
  const { kind } = input;
  const norm = (s) => String(s ?? '').replace(/\u200b/g, '').replace(/\s+/g, ' ').trim();
  const visible = (el) => el && el.getClientRects().length;
  const all = (sel) => [...document.querySelectorAll(sel)].filter(visible);
  const find = (text, sel = 'button,[role="button"]') => all(sel).find((el) =>
    norm(el.textContent) === text || el.getAttribute('aria-label') === text);
  const fail = (s) => ({ error: `${kind}：${s}` });
  const wait = async (fn) => {
    const end = Date.now() + (input.timeout ?? 20000);
    do {
      const value = fn();
      if (value) return value;
      if (Date.now() >= end) break;
      await new Promise((resolve) => setTimeout(resolve, 250));
    } while (true);
    return null;
  };
  const login = () => /\/(login|signin|m\/signin)(\/|$)/.test(location.pathname);
  const titleEl = () => kind === 'medium' ? document.querySelector('[data-testid="editorTitleParagraph"]') :
    kind === 'yuque' ? document.querySelector('textarea[data-testid="TitleEditor:input"]') :
      document.querySelector('h1[data-content-editable-leaf="true"]');
  const editor = () => kind === 'medium' ? document.querySelector('.postArticle-content[contenteditable="true"]') :
    kind === 'yuque' ? document.querySelector('.ne-engine[contenteditable="true"]') :
      document.querySelector('.notion-page-content');
  const pageId = () => kind === 'medium' ? location.pathname.match(/^\/p\/([a-f0-9]+)\/edit$/)?.[1] :
    kind === 'yuque' ? location.pathname.match(/^\/([^/]+\/[^/]+)\/([^/]+)(?:\/edit)?$/)?.[2] :
      location.pathname.match(/([a-f0-9]{32})$/)?.[1];
  const readTitle = () => norm(titleEl()?.value ?? titleEl()?.textContent ??
    (kind === 'yuque' ? document.querySelector('.ne-viewer-body h1, h1')?.textContent : ''));
  const texts = () => {
    if (kind === 'yuque' && !editor()) return [norm(document.body.innerText)];
    if (!editor()) return [];
    if (kind === 'medium') return all('.postArticle-content .graf:not(.graf--title)')
      .map((el) => norm((el.querySelector('.pre--content') || el).textContent)).filter(Boolean);
    if (kind === 'notion') return [...editor().querySelectorAll('[data-content-editable-leaf="true"]')].map((el) => norm(el.textContent)).filter(Boolean);
    const blocks = [...editor().querySelectorAll('[ne-brick="true"]')]
      .filter((el) => !el.parentElement?.closest('[ne-brick="true"]'))
      .map((el) => norm(el.innerText || el.textContent)).filter(Boolean);
    return blocks.length ? blocks : [norm(editor().innerText)];
  };
  const leafText = (html) => {
    const d = new DOMParser().parseFromString(html, 'text/html');
    return [...d.body.querySelectorAll('h1,h2,h3,h4,h5,h6,p,li,pre,td,th')].filter((el) =>
      !el.querySelector('p,li,pre')).map((el) => norm(el.textContent)).filter(Boolean);
  };
  const select = (el) => {
    el.focus();
    const range = document.createRange(); range.selectNodeContents(el);
    const selection = window.getSelection(); selection.removeAllRanges(); selection.addRange(range);
  };
  const paste = (el, html) => {
    el.focus();
    const dt = new DataTransfer(); dt.setData('text/html', html);
    dt.setData('text/plain', new DOMParser().parseFromString(html, 'text/html').body.innerText);
    const event = new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true });
    const handled = !el.dispatchEvent(event);
    if (!handled) document.execCommand('insertHTML', false, html);
  };
  const setTitle = (value) => {
    const el = titleEl();
    if (kind === 'yuque') {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(el, value);
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    } else if (kind === 'notion') {
      select(el);
      const dt = new DataTransfer(); dt.setData('text/plain', value);
      el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
    } else { select(el); document.execCommand('insertText', false, value); }
  };
  const orderedIn = (text, expected) => {
    const actual = norm(text);
    // 编辑器会给代码块附加语言、复制等装饰文字；要求每个正文片段按顺序出现，
    // 仍能可靠发现缺段、乱序和截断，但不能仅以末尾标记或“已保存”判定完整。
    let cursor = 0;
    for (const part of expected.map(norm).filter(Boolean)) {
      const at = actual.indexOf(part, cursor);
      if (at < 0) return { ok: false, missing: part };
      cursor = at + part.length;
    }
    return { ok: true };
  };
  const orderedMatch = (expected) => orderedIn(texts().join(' '), expected);
  const matches = (expected) => orderedMatch(expected).ok;
  const clickText = (text, root = document) => {
    const el = [...root.querySelectorAll('*')].filter(visible).find((el) =>
      norm(el.textContent) === text && ![...el.children].some((child) => norm(child.textContent) === text));
    tap(el);
    return !!el;
  };
  const tap = (el) => {
    if (!el) return;
    const target = el.closest('button,[role="button"],[role="menuitem"],[class*="dropDown"],[class*="itemWrapper"]') || el;
    for (const type of ['pointerover', 'pointerenter', 'mouseover', 'mouseenter', 'mousemove',
      'pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) {
      target.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, view: window }));
    }
  };
  if (action === 'ready') {
    const ready = await wait(() => login() ? 'login' : kind === 'medium' ? titleEl() && editor() :
      kind === 'yuque' ? document.querySelector('a[href="/dashboard/books"]') :
        find('新页面') || find('New page'));
    if (ready === 'login') return { ...fail('请先网页登录'), notLoggedIn: true };
    if (!ready) return fail('页面或写作权限未就绪');
    if (kind === 'medium' && location.pathname !== '/new-story') return fail('不是空白新文章入口，不覆盖原稿');
    if (kind === 'yuque') {
      if (!await wait(() => document.querySelector('li[data-type="books"] a[href]'))) return fail('知识库列表未加载或没有可用知识库');
      const links = [...document.querySelectorAll('li[data-type="books"] a[href]')].filter((el) =>
        /^\/[^/]+\/[^/]+$/.test(el.getAttribute('href')));
      const repos = [...new Set(links.map((el) => el.getAttribute('href').slice(1)))];
      const repo = input.repo || (repos.length === 1 ? repos[0] : null);
      const link = links.find((el) => el.getAttribute('href') === `/${repo}`);
      const name = link?.getAttribute('title') || link?.textContent.trim();
      if (!repo || !name) return fail('请配置目标知识库路径，多个知识库不会自动选择');
      return { ok: true, repo, repoName: name, previousPath: location.pathname };
    }
    return { ok: true, previousId: pageId() || '' };
  }
  if (action === 'new') {
    if (kind === 'notion') {
      const button = all('button,[role="button"]').find((el) =>
        ['新页面', 'New page'].includes(norm(el.textContent)) && !el.getAttribute('aria-haspopup'));
      if (!button) return fail('没有找到新页面按钮');
      button.click();
      return { ok: true };
    }
    if (!await wait(() => clickText('新建文档'))) return fail('新建文档入口尚未加载');
    if (!await wait(() => all('[role="menu"]').find((el) => el.textContent.includes('新建文档')))) return fail('新建菜单未就绪');
    const menus = all('[role="menu"]');
    if (!menus.some((menu) => clickText('新建文档', menu))) return fail('没有找到文档类型');
    const dialog = await wait(() => all('[role="dialog"]').find((el) => el.textContent.includes('选择一个知识库')));
    if (!dialog) return fail('目标知识库选择窗口未就绪');
    // 对多库选择要求可见知识库名唯一，不能靠默认排序挑选。
    const items = [...dialog.querySelectorAll('li')].filter(visible);
    const selected = items.filter((el) => norm(el.textContent).endsWith(norm(input.repoName)));
    if (selected.length !== 1) return fail('无法唯一确认目标知识库，未选择');
    // 选中知识库会立即路由到新文档；先返回结果，再触发跳转，避免脚本结果被导航丢弃。
    setTimeout(() => tap(selected[0]), 50);
    return { ok: true };
  }
  if (action === 'created') {
    const ready = await wait(() => pageId() && pageId() !== input.previousId && titleEl() && editor());
    if (!ready) return fail('未确认独立的新页面，不填写旧文档');
    if (kind === 'yuque' && !location.pathname.startsWith(`/${input.repo}/`)) return fail('新文档不在目标知识库');
    if (kind === 'yuque' && location.pathname === input.previousPath) return fail('未确认已离开工作台，未填写旧文档');
    if (kind === 'notion' && !(find('私人') || find('Private'))) return fail('无法确认私人归属，未填写');
    return { ok: true, id: pageId(), repo: input.repo };
  }
  if (action === 'fill') {
    // 语雀新建文档会在页面标题和标题框初始化阶段短暂显示默认名；等待编辑器稳定后再判断内容。
    if (kind === 'yuque') {
      await wait(() => titleEl() && editor());
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
    const currentTitle = readTitle();
    const emptyTitle = kind === 'yuque' && ['无标题', '无标题文档', 'Untitled', 'Untitled Document'].includes(currentTitle)
      ? '' : currentTitle;
    if (emptyTitle && !(kind === 'medium' && emptyTitle === 'Title')) return fail('新页面包含已有标题，已停止保护旧稿');
    if (texts().filter(Boolean).some((s) => !/^(Tell your story…|直接输入正文，也可选择一个模板：)$/.test(s))) {
      return fail('新页面包含已有正文，已停止保护旧稿');
    }
    const expected = leafText(input.html);
    if (!expected.length) return fail('正文没有可验证文字，未填写');
    if (kind === 'medium') {
      select(editor());
      const d = document.createElement('div'); d.textContent = input.title;
      paste(editor(), `<h1>${d.innerHTML}</h1>${input.html}`);
    } else {
      setTitle(input.title);
      // Notion 在标题上粘贴 HTML 时将其转换为正文块，不需要模拟回车。
      const target = await wait(() => kind === 'notion' ? titleEl() : editor());
      if (!target) return fail('正文输入区未就绪，标题可能已保存，请检查新页面');
      if (kind === 'yuque') {
        // 语雀的 HTML paste 会截断长文；只发送 text/plain，让编辑器按自身规则写入完整 Markdown。
        select(target);
        const dt = new DataTransfer();
        dt.setData('text/plain', input.markdown);
        const handled = !target.dispatchEvent(new ClipboardEvent('paste', {
          clipboardData: dt, bubbles: true, cancelable: true,
        }));
        if (!handled) document.execCommand('insertText', false, input.markdown);
      } else {
        if (kind !== 'notion') select(target);
        paste(target, input.html);
      }
    }
    // 语雀按 Markdown 原文落库；长文编辑器会虚拟化节点，字符数和 DOM 片段都不能作为完成条件。
    if (kind === 'yuque') {
      await new Promise((resolve) => setTimeout(resolve, 500));
      return readTitle() === input.title && editor()
        ? { ok: true, expected }
        : fail('网页未接受标题，不确认成功');
    }
    if (kind === 'notion') {
      const sample = expected.slice(0, Math.min(5, expected.length));
      const accepted = await wait(() => readTitle() === input.title && orderedIn(texts().join(' '), sample).ok);
      if (!accepted) return fail('网页未接受 Notion 标题或开头正文，不确认成功');
      await new Promise((resolve) => setTimeout(resolve, 3000));
      return { ok: true, id: pageId(), url: location.href, expected };
    }
    if (kind === 'medium') {
      return { ok: true, id: pageId(), url: location.href, expected };
    }
    let mismatch = null;
    const accepted = await wait(() => {
      if (readTitle() !== input.title) return false;
      mismatch = orderedMatch(expected);
      return mismatch.ok;
    });
    const detail = mismatch?.missing ? `；未按顺序找到：${mismatch.missing.slice(0, 80)}` : '';
    return accepted ? { ok: true, expected } : fail(`网页未接受完整标题或正文${detail}，不确认成功`);
  }
  if (action === 'commit') {
    if (kind !== 'yuque') return fail('当前平台不需要网页提交步骤');
    // 直接保留 Markdown 文本。点击“更新”会进入阅读页，先返回脚本结果再触发导航。
    const update = all('button,[role="button"]').find((el) => norm(el.textContent) === '更新');
    if (!update) return fail('没有找到保存草稿用的更新按钮');
    if (update.disabled) return fail('更新按钮不可用，未保存');
    // 点击更新会导航到阅读页，先返回脚本结果再触发，避免结果随页面卸载丢失。
    setTimeout(() => tap(update), 50);
    return { ok: true };
  }
  if (action === 'saved' || action === 'verify') {
    if (kind === 'yuque' && !/\/edit(?:[?#]|$)/.test(location.pathname)) {
      const complete = await wait(() => pageId());
      if (!complete) return fail('语雀未进入保存后的阅读页，未确认保存');
      if (input.id && pageId() !== input.id) return fail('重新打开的文档 ID 不符');
      return { ok: true, id: pageId(), url: location.href };
    }
    const ready = await wait(() => titleEl() && editor() && pageId());
    if (!ready) return fail('没有找到保存后的编辑器和文档 ID');
    if (kind === 'notion' && !(find('私人') || find('Private'))) return fail('无法确认私人页面归属');
    if (action === 'saved' && kind === 'notion') {
      await new Promise((resolve) => setTimeout(resolve, input.saveDelay ?? 6000));
      if (readTitle() !== input.title || !editor() || !texts().length) {
        return fail('未确认 Notion 页面标题或正文已保存');
      }
      return { ok: true, id: pageId(), url: location.href };
    }
    if (action === 'saved' && kind !== 'yuque') {
      await new Promise((resolve) => setTimeout(resolve, 6000));
    }
    if (input.id && pageId() !== input.id) return fail('重新打开的文档 ID 不符');
    if (!await wait(() => readTitle() === input.title && matches(input.expected))) return fail('重新读取的标题或完整正文不符，未确认保存');
    return { ok: true, id: pageId(), url: location.href };
  }
  return fail('未知操作');
  } catch (error) {
    return { error: `${input?.kind || '网页'}：页面脚本异常（${error?.message || '未知错误'}），未确认保存` };
  }
}
