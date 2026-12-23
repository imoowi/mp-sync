import { NotLoggedIn } from './http.js';
import { openTab, runInTab, readInTab, waitComplete, setPageStatus } from './tab.js';
import { readCreatorPage } from './creator-page.js';
import { articleCoverSource, fetchImage } from './images.js';

// 下载封面并转成 data URL 传入页面（公众号图片防盗链，只能在后台下载）
async function coverData(src) {
  if (!src) return null;
  try {
    const { blob, name } = await fetchImage(src);
    const buf = new Uint8Array(await blob.arrayBuffer());
    let bin = '';
    for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
    return { dataUrl: `data:${blob.type || 'image/jpeg'};base64,${btoa(bin)}`, name, type: blob.type || 'image/jpeg' };
  } catch (e) {
    console.warn('[fill] 封面下载失败', e);
    return null;
  }
}

// 正文图片（如抖音图文要求多图）：按顺序下载前 max 张，转成 data URL
async function imagesData(srcs, max) {
  const out = [];
  for (const src of (srcs || []).slice(0, max)) {
    const d = await coverData(src);
    if (d) out.push(d);
  }
  return out;
}

// 没有可用草稿接口的平台：前台打开平台编辑器，在页面中自动填写标题和正文
// 只会点击「存草稿」类按钮，绝不点击「发布」；填充失败时把正文复制到剪贴板，由用户手动粘贴
// opts: { url, loginRe, titleSel, bodySel, saveRe, saveSel, saveEnterRe, saveEnterSel, enterRe,
//         mode: 'html' | 'text', coverClickRe, attachImages }
// saveEnterSel：存草稿前要先点的无字图标按钮（如 X 的关闭按钮），点后才弹出保存对话框
// attachImages：正文图片上传数量上限（如抖音图文，先传图编辑器才出现标题/正文输入框）
// coverClickRe：设置封面前依次点击的按钮文字（如「单图」「选择封面」「本地上传」），之后把封面写入图片上传框
// coverCaptureClick：封面入口点击后直接弹系统文件选择框时，拦截 HTMLInputElement.click，
//                    拿到页面动态创建的 file input 再写入文件，避免系统选择框卡住流程
// afterSaveRe：保存后页面会跳到发布页时，自动点这里的按钮（如抖音的「继续编辑」）回到草稿编辑页
// 同时勾选多个此类平台时依次执行，避免多个前台标签页互相抢焦点（粘贴、剪贴板依赖焦点）
let queue = Promise.resolve();
export function fillInTab(platform, article, opts) {
  const run = queue.then(() => doFill(platform, article, opts));
  queue = run.catch(() => {});
  return run;
}

// 把正文里的公众号图片下载后内联为 data URL，避免平台编辑器请求被防盗链的外链
async function inlineImages(html, srcs, max = 20) {
  for (const src of [...new Set(srcs || [])].slice(0, max)) {
    const d = await coverData(src);
    if (!d) continue;
    html = html.split(src).join(d.dataUrl).split(src.replace(/&/g, '&amp;')).join(d.dataUrl);
  }
  return html;
}

async function doFill(platform, article, opts) {
  let tab = await openTab(opts.url, {
    active: true,
    status: {
      platform, state: 'working', progress: 5,
      message: '正在打开编辑页面…', detail: '页面加载可能需要几秒，请稍候',
    },
  });
  const status = (message, progress, state = 'working', detail = '') =>
    setPageStatus(tab.id, { platform, message, progress, state, detail });
  const filledOnly = !!opts.filledOnly;
  try {
  if ((opts.loginRe || /login|passport|signin/).test(tab.url)) {
    await status('需要登录后才能同步', 100, 'error', '请在当前平台完成登录后重新同步');
    throw new NotLoggedIn(platform);
  }
  if (opts.pageGuard) {
    await status('正在检查写作权限…', 12);
    const state = await readInTab(tab.id, readCreatorPage, [{
      ...opts.pageGuard, loginSrc: opts.loginRe?.source,
    }]);
    if (state?.login) throw new NotLoggedIn(platform);
    if (state?.blocked) throw new Error(`${platform}：${state.blocked}；未填写或发布文章`);
    if (!state?.ready) throw new Error(`${platform}：未找到可用编辑器，请确认账号权限；未填写或发布文章`);
    tab = await chrome.tabs.get(tab.id);
  }
  if ((opts.loginRe || /login|passport|signin/).test(tab.url)) throw new NotLoggedIn(platform);
  if (opts.editorUrlRe && !opts.editorUrlRe.test(tab.url)) {
    throw new Error(`${platform}：写作入口已失效或被重定向，未执行填充和保存`);
  }
  await status('编辑器已打开，正在准备同步内容', 18);
  const text = opts.mode === 'text' ? opts.text : '';
  await status('正在准备封面和正文图片…', 28);
  const coverSource = opts.articleCoverOnly ? article.cover : articleCoverSource(article);
  const coverExpected = !!coverSource;
  const cover = opts.coverClickRe || opts.coverVue ? await coverData(coverSource) : null;
  if (opts.requireCover && coverExpected && !cover && !opts.coverModeOnly) {
    throw new Error(`${platform}：原文封面下载失败，请检查图片地址后重试`);
  }
  const imageSources = opts.attachCoverToBody && article.cover
    ? [article.cover, ...(article.images || []).filter((src) => src !== article.cover)]
    : article.images;
  const images = opts.attachImages ? await imagesData(imageSources, opts.attachImages) : [];
  await status('正在填写标题和正文…', 38);
  // 在页面主环境中执行，才能调用页面编辑器自身的 API（如百家号的 UEditor）
  let r;
  try {
    r = await runInTab(tab.id, fill, [{
      title: article.title,
      html: opts.stripImages
        ? article.html.replace(/<img\b[^>]*>/gi, (tag) => (/\bsrc=["']data:image\//i.test(tag) ? tag : ''))
        : opts.inlineImages ? await inlineImages(article.html, article.images) : article.html,
      text,
      titleSel: opts.titleSel || '',
      bodySel: opts.bodySel,
      saveSrc: opts.saveRe?.source || '',
      saveSel: opts.saveSel || '',
      saveEnterSrc: (opts.saveEnterRe || []).map((re) => re.source),
      saveEnterSel: opts.saveEnterSel || [],
      saveReadySrc: opts.saveReadyRe?.source || '',
      savedUrlSrc: opts.verifySavedBody || opts.resolveSavedDraft ? '' : opts.savedUrlRe?.source || '',
      enterSrc: (opts.enterRe || []).map((re) => re.source),
      cover,
      coverEntrySel: opts.coverEntrySel || [],
      coverPresentSrc: opts.coverPresentRe?.source || '',
      coverClickSrc: (opts.coverClickRe || []).map((re) => re.source),
      coverCaptureClick: !!opts.coverCaptureClick,
      coverScopeSel: opts.coverScopeSel || '',
      coverVue: !!opts.coverVue,
      coverModeOnly: !!opts.coverModeOnly,
      coverSelectSrc: opts.coverSelectRe?.source || '',
      coverAppliedSel: opts.coverAppliedSel || '',
      articleCoverOnly: !!opts.articleCoverOnly,
      images,
      attachCoverToBody: !!opts.attachCoverToBody,
      attachImagesAfterBody: !!opts.attachImagesAfterBody,
      imageEntrySel: opts.imageEntrySel || '',
      imageEntryIndex: Number.isInteger(opts.imageEntryIndex) ? opts.imageEntryIndex : -1,
      imageConfirmSrc: opts.imageConfirmRe?.source || '',
      requireAttachedImages: !!opts.requireAttachedImages,
      requireCover: !!opts.requireCover,
      verifySavedBody: !!opts.verifySavedBody,
      verifySavedHtml: !!opts.verifySavedHtml,
      verifySavedCover: !!opts.verifySavedCover,
      verifySavedCoverSel: opts.verifySavedCoverSel || '',
      newDraftSrc: opts.newDraftRe?.source || '',
      requireBlank: !!opts.requireBlank,
      autoSaveSrc: opts.autoSaveRe?.source || '',
    }], 'MAIN');
  } catch (error) {
    if (/Frame with ID \d+ was removed|frame was removed|document unloaded/i.test(error.message)) {
      throw new Error(`${platform}：编辑器在操作中跳转，未确认草稿保存成功，请检查平台草稿箱后重试`);
    }
    throw error;
  }
  console.log(`[${platform}] fill`, r);
  if (!r.filled) {
    await status('内容没有完整填写', 100, 'error', r.steps.join('；'));
    throw new Error(`${platform}：${r.steps.join('；')}（编辑器页面已打开，请检查）`);
  }
  if (!filledOnly) await status('内容已填写，正在确认保存状态…', 68);
  let draftListOnly = false;
  if (!filledOnly && opts.resolveSavedDraft) {
    if (!r.saved) throw new Error(`${platform}：未确认草稿保存，编辑器页面已保留`);
    await status('草稿已提交，正在从草稿列表确认…', 80);
    await chrome.tabs.update(tab.id, { url: opts.draftListUrl });
    await waitComplete(tab.id);
    await status('草稿已提交，正在从草稿列表确认…', 84);
    const draftUrl = await runInTab(tab.id, opts.resolveSavedDraft, [article.title], 'MAIN');
    if (typeof draftUrl !== 'string' || !opts.savedUrlRe?.test(draftUrl)) {
      throw new Error(`${platform}：未从服务器草稿箱找到刚保存的文章，未确认同步成功`);
    }
    const pageUrl = (value) => {
      const url = new URL(value);
      return url.origin + url.pathname.replace(/\/$/, '') + url.search + url.hash;
    };
    draftListOnly = pageUrl(draftUrl) === pageUrl(opts.draftListUrl);
    if (draftListOnly) r.steps.push('已从服务器草稿列表确认保存');
    await chrome.tabs.update(tab.id, { url: draftUrl });
    await waitComplete(tab.id);
    await status('正在重新打开草稿核对…', 90);
  }
  // 存草稿后编辑器会把地址改成带草稿 ID 的地址（如百家号 &article_id=...），等它变化后再取
  let url = tab.url;
  if (!filledOnly && !opts.skipSavedReload) {
    for (let i = 0; i < 10; i++) {
      const t = await chrome.tabs.get(tab.id).catch(() => null);
      if (!t) break;
      url = t.url;
      if (url !== tab.url) break;
      await new Promise((res) => setTimeout(res, 500));
    }
  }
  // 抖音保存文章后会跳回「发布页」，需要再点「继续编辑」才能拿到带 creation_id 的草稿编辑地址
  if (!filledOnly && opts.afterSaveRe) {
    let clicked = false;
    for (let i = 0; i < 20 && !clicked; i++) {
      await waitComplete(tab.id, 10000).catch(() => {});
      clicked = await runInTab(tab.id, clickByText, [opts.afterSaveRe.source]).catch(() => false);
      // 点击可能触发同步跳转，注入脚本来不及返回；直接看地址是否已经变成草稿编辑页
      if (!clicked) {
        const t = await chrome.tabs.get(tab.id).catch(() => null);
        if (t && /[?&]creation_id=/.test(t.url)) {
          url = t.url;
          clicked = true;
          break;
        }
      }
      if (!clicked) await new Promise((res) => setTimeout(res, 500));
    }
    if (clicked) {
      r.steps.push('已打开草稿');
      for (let i = 0; i < 20; i++) {
        const t = await chrome.tabs.get(tab.id).catch(() => null);
        if (!t) break;
        url = t.url;
        if (/[?&]creation_id=/.test(url)) break;
        await new Promise((res) => setTimeout(res, 500));
      }
    }
  }
  if (!filledOnly && opts.verifySavedBody && opts.savedUrlRe && !opts.savedUrlRe.test(url)) {
    await runInTab(tab.id, openTextDraft, [article.title], 'MAIN');
    for (let i = 0; i < 20; i++) {
      url = (await chrome.tabs.get(tab.id)).url;
      if (opts.savedUrlRe.test(url)) break;
      await new Promise((resolve) => setTimeout(resolve, 300));
    }
  }
  if (!filledOnly && opts.savedUrlRe && !opts.savedUrlRe.test(url)) {
    throw new Error(`${platform}：未确认草稿保存成功（编辑器页面已保留，请检查）`);
  }
  if (!filledOnly && opts.verifySavedBody) {
    await status('正在重新加载并核对草稿…', 88);
    await chrome.tabs.reload(tab.id);
    await waitComplete(tab.id);
    await status('正在核对标题和正文…', 94);
    const verified = await runInTab(tab.id, verifyTextDraft, [{
      title: article.title, text, titleSel: opts.titleSel, bodySel: opts.bodySel,
    }], 'MAIN');
    if (!verified) throw new Error(`${platform}：草稿重新加载后标题或正文不完整，未确认同步成功`);
    r.steps.push('已重新加载并核对草稿正文');
  }
  if (!filledOnly && opts.verifySavedHtml && (!r.bodyText?.trim() || !r.saved)) {
    throw new Error(`${platform}：未确认正文填写和草稿保存，未确认同步成功`);
  }
  if (!filledOnly && opts.verifySavedHtml && !opts.skipSavedReload && !draftListOnly) {
    await status('正在重新加载草稿…', 86);
    await chrome.tabs.reload(tab.id);
    await waitComplete(tab.id);
    if (opts.reopenSaved) {
      const reopened = await runInTab(tab.id, opts.reopenSaved, [article.title], 'MAIN');
      if (!reopened) throw new Error(`${platform}：未从服务器草稿箱找到刚保存的文章，未确认同步成功`);
      url = (await chrome.tabs.get(tab.id)).url;
    }
    await status('正在核对标题、正文和图片…', 94);
    const verified = await readInTab(tab.id, verifyHtmlDraft, [{
      title: article.title, bodyText: r.bodyText, imageCount: r.imageCount,
      titleSel: opts.titleSel, bodySel: opts.bodySel,
    }], 'MAIN');
    if (!verified) throw new Error(`${platform}：草稿重新加载后标题或正文不完整，未确认同步成功`);
    r.steps.push('已重新加载并核对草稿正文');
  }
  if (!filledOnly && opts.verifySavedCover && (!opts.verifySavedCoverSel || coverExpected) && !draftListOnly) {
    await status('正在核对草稿封面…', 96);
    const coverVerified = await readInTab(tab.id, verifyCoverDraft, [{
      selector: opts.verifySavedCoverSel || '',
    }], 'MAIN');
    if (!coverVerified) throw new Error(`${platform}：草稿重新加载后未找到封面，未确认同步成功`);
    r.steps.push('已核对草稿封面');
  }
  const strippedImages = opts.stripImages
    ? (article.images || []).filter((src) => !/^data:image\//i.test(src)).length
    : 0;
  const note = (strippedImages ? `该平台编辑器无法载入外链图片，已移除 ${strippedImages} 张图，请手动上传；` : '') + r.steps.join('；');
  const filledDetail = /未能|未确认|未找到|失败|请手动|请检查/.test(note)
    ? note
    : '已保留当前编辑页面，请检查内容并自行点击发布';
  await status(
    filledOnly ? '内容已填写，请确认后发布' : '同步完成，草稿已保存',
    100,
    filledOnly ? 'action' : 'done',
    filledOnly ? filledDetail : note,
  );
  return { url, tabId: tab.id, filledOnly, note };
  } catch (error) {
    await status('同步未完成', 100, 'error', error.message);
    throw error;
  }
}

// 阿里云保存新草稿后不改地址，需要从草稿箱打开刚保存的记录。
async function openTextDraft(title) {
  const wait = async (read) => {
    const end = Date.now() + 10000;
    while (Date.now() < end) {
      const result = read();
      if (result) return result;
      await new Promise((resolve) => setTimeout(resolve, 300));
    }
    return null;
  };
  const trigger = await wait(() => document.querySelector('p.draft-box'));
  if (!trigger) return false;
  trigger.click();
  const row = await wait(() => Array.from(document.querySelectorAll('.draft-list-dialog li'))
    .find((el) => el.textContent.trim().startsWith(title.trim())));
  if (!row) return false;
  (row.querySelector('.title') || row).click();
  return true;
}

// 重新加载后等待编辑器恢复数据，不能把空正文草稿当成同步成功。
async function verifyTextDraft({ title, text, titleSel, bodySel }) {
  const normalize = (value) => (value || '').replace(/\r\n?/g, '\n').trim();
  if (!normalize(text)) return false;
  const end = Date.now() + 15000;
  while (Date.now() < end) {
    const titleEl = document.querySelector(titleSel);
    const bodyEl = document.querySelector(bodySel);
    if (normalize(titleEl?.value) === normalize(title) && normalize(bodyEl?.value) === normalize(text)) return true;
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  return false;
}

async function verifyHtmlDraft({ title, bodyText, imageCount, titleSel, bodySel }) {
  const normalize = (value) => (value || '').replace(/\s+/g, ' ').trim();
  if (!normalize(bodyText)) return false;
  const end = Date.now() + 15000;
  while (Date.now() < end) {
    const titleEl = document.querySelector(titleSel);
    const bodyEl = document.querySelector(bodySel);
    const bodyRoot = bodyEl?.tagName === 'IFRAME' ? bodyEl.contentDocument?.body : bodyEl;
    const bodyValue = bodyRoot?.isContentEditable ? bodyRoot.innerText : bodyRoot?.value ?? bodyRoot?.innerText;
    if (normalize(titleEl?.isContentEditable ? titleEl.innerText : titleEl?.value) === normalize(title) &&
      normalize(bodyValue) === normalize(bodyText) &&
      (bodyRoot?.querySelectorAll?.('img[src]:not(.ProseMirror-separator)').length || 0) === imageCount) return true;
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  return false;
}

async function verifyCoverDraft({ selector } = {}) {
  if (selector) {
    const end = Date.now() + 15000;
    while (Date.now() < end) {
      const root = document.querySelector(selector);
      const list = root?.querySelector('.next-upload-list, [class*="upload-list"]') || root;
      const uploaded = list && (
        list.querySelector('img[src]')
        || list.querySelector('[style*="background-image"]')
        || list.querySelector('.next-upload-list-item-done, [class*="upload-list-item-done"]')
      );
      if (uploaded) return true;
      await new Promise((resolve) => setTimeout(resolve, 300));
    }
    return false;
  }
  const root = [...document.querySelectorAll('*')].find((el) => el.__vue__)?.__vue__;
  let component = null;
  const walk = (vm) => {
    if (!vm || component) return;
    if (vm.$options?.name === 'mp-covers') {
      component = vm;
      return;
    }
    (vm.$children || []).forEach(walk);
  };
  walk(root);
  return !!(component?.singleCover?.url
    || component?.largeCover?.url
    || component?.threeCovers?.some((item) => item?.url));
}

// 在页面中按文字点击按钮（自包含，供 executeScript 使用）
function clickByText(src) {
  const re = new RegExp(src);
  const btn = [...document.querySelectorAll('button,a,div,span'),
    ...document.querySelectorAll('li,h1,h2,h3,h4,h5,h6')]
    .filter((el) => el.offsetParent && re.test((el.textContent || '').trim()) && (el.textContent || '').trim().length < 12)
    .sort((a, b) => a.children.length - b.children.length)[0];
  if (!btn) return false;
  (btn.closest('button,a') || btn).click();
  return true;
}

// 在平台页面中执行（必须自包含）
async function fill({ title, html, text, titleSel, bodySel, saveSrc, saveSel, saveEnterSrc, saveEnterSel, saveReadySrc, savedUrlSrc, enterSrc, cover, coverEntrySel, coverPresentSrc, coverClickSrc, coverCaptureClick, coverScopeSel, coverVue, coverModeOnly, coverSelectSrc, coverAppliedSel, images, attachImagesAfterBody, imageEntrySel, imageEntryIndex, imageConfirmSrc, requireAttachedImages, requireCover, verifySavedBody, verifySavedHtml, verifySavedCover, verifySavedCoverSel, newDraftSrc, requireBlank, autoSaveSrc }) {
  const steps = [];
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const wait = async (fn, ms = 20000) => {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      const el = fn();
      if (el) return el;
      await sleep(300);
    }
    return null;
  };
  const findByText = (re, maxLength = Infinity) => [...document.querySelectorAll('button,div,span,a'),
    ...document.querySelectorAll('li,h1,h2,h3,h4,h5,h6')]
    .filter((el) => el.offsetParent && re.test((el.textContent || '').trim()) && (el.textContent || '').trim().length < maxLength)
    .sort((a, b) => a.children.length - b.children.length)[0];
  const byText = (re) => findByText(re, 12);
  const coverRoot = () => coverScopeSel ? document.querySelector(coverScopeSel) : document.body;
  const findByTextInCover = (re, maxLength = Infinity) => {
    const root = coverRoot();
    if (!root) return null;
    return [...root.querySelectorAll('button,div,span,a'),
      ...root.querySelectorAll('li,h1,h2,h3,h4,h5,h6')]
      .filter((el) => el.offsetParent && re.test((el.textContent || '').trim()) && (el.textContent || '').trim().length < maxLength)
      .sort((a, b) => a.children.length - b.children.length)[0];
  };
  const byTextInCover = (re) => findByTextInCover(re, 12);
  // 文字最短的节点常常只是按钮外层文字容器；优先点击自身或子节点中的真实控件。
  const clickTarget = (el) => el?.closest?.('button,a,label')
    || (el?.matches?.('button,a,label') ? el : null)
    || el?.querySelector?.('button,a,label')
    || el;
  const controlByText = (re) => Array.from(document.querySelectorAll('button,a,label'))
    .find((el) => el.offsetParent && re.test((el.textContent || '').trim()));
  const parsed = new DOMParser().parseFromString(html, 'text/html').body;
  const plain = text || parsed.innerText || parsed.textContent || '';
  if (verifySavedBody && !text?.trim()) return { filled: false, steps: ['Markdown 正文为空，未执行保存'] };
  if (verifySavedHtml && !plain.trim()) return { filled: false, steps: ['正文为空，未执行保存'] };
  let reuseDraft = false;
  if (requireBlank) {
    const titleEl = await wait(() => document.querySelector(titleSel));
    const bodyEl = await wait(() => {
      const el = document.querySelector(bodySel);
      return el && (el.tagName !== 'IFRAME' || el.contentDocument?.body) ? el : null;
    });
    const currentTitle = (titleEl?.value || titleEl?.innerText || '').trim();
    const bodyRoot = bodyEl?.tagName === 'IFRAME' ? bodyEl.contentDocument?.body : bodyEl;
    const currentBody = bodyRoot?.innerText?.trim() || bodyRoot?.value?.trim() || '';
    const normalize = (value) => (value || '').replace(/\s+/g, ' ').trim();
    const sameDraft = normalize(currentTitle) === normalize(title) && !!normalize(currentBody);
    if (!titleEl || !bodyEl || (currentTitle || currentBody) && !sameDraft) {
      return { filled: false, steps: ['未确认空白新草稿，未执行填充，原草稿未改动'] };
    }
    if (currentTitle && currentBody) {
      reuseDraft = true;
      steps.push('已沿用上次未完成的同内容草稿');
    }
  }

  if (newDraftSrc) {
    const oldUrl = location.href;
    const btn = await wait(() => byText(new RegExp(newDraftSrc)));
    if (!btn) return { filled: false, steps: ['未找到新建草稿入口，未执行填充'] };
    clickTarget(btn).click();
    const emptyDraft = await wait(() => {
      const titleEl = document.querySelector(titleSel);
      const bodyEl = document.querySelector(bodySel);
      return location.href !== oldUrl && /#\/draft\/\d+$/.test(location.href) &&
        titleEl && bodyEl && !titleEl.value.trim() && !bodyEl.innerText.trim();
    });
    if (!emptyDraft) return { filled: false, steps: ['未确认空白新草稿，未执行填充，原草稿未改动'] };
    steps.push('已新建草稿');
  }

  // 1. 可能需要先点入口按钮（如「写文章」）
  for (const src of enterSrc) {
    const btn = await wait(() => byText(new RegExp(src)), 8000);
    if (btn) {
      clickTarget(btn).click();
      steps.push('点击' + btn.textContent.trim());
      await sleep(1500);
    }
  }

  // 2. 正文图片。部分平台要求先上传图片再填写，另一些平台需要在正文填入后插入。
  const attachImagesNow = async () => {
    try {
      if (imageEntrySel) {
        const buttons = Array.from(document.querySelectorAll(imageEntrySel)).filter((el) => el.offsetParent);
        const entry = imageEntryIndex >= 0 ? buttons[imageEntryIndex] : buttons[0];
        if (!entry) throw new Error('未找到图片工具栏入口');
        clickTarget(entry).click();
        await sleep(1000);
      }
      const input = await wait(() => Array.from(document.querySelectorAll('input[type="file"]'))
        .filter((i) => (!i.accept || /image/.test(i.accept)) && i.offsetParent !== null).pop(), 10000)
        || await wait(() => Array.from(document.querySelectorAll('input[type="file"]'))
          .filter((i) => !i.accept || /image/.test(i.accept)).pop(), 3000);
      if (!input) throw new Error('未找到图片上传入口');
      const dt = new DataTransfer();
      for (const im of images) {
        const blob = await (await fetch(im.dataUrl)).blob();
        dt.items.add(new File([blob], im.name, { type: im.type }));
      }
      input.files = dt.files;
      if (input.files?.length !== images.length) throw new Error('图片文件未能写入上传框');
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
      steps.push(`已上传 ${images.length} 张图片`);
      await sleep(4000);
      if (imageConfirmSrc) {
        const confirm = await wait(() => {
          const label = byText(new RegExp(imageConfirmSrc));
          const control = clickTarget(label);
          return control && !control.disabled ? control : null;
        }, 15000);
        if (!confirm) throw new Error('未找到图片确认按钮');
        confirm.click();
        await sleep(2000);
        steps.push('已确认插入正文图片');
      }
      return true;
    } catch (e) {
      steps.push('图片未能自动上传（' + e.message + '），请手动添加');
      return !requireAttachedImages;
    }
  };
  if (images?.length && !attachImagesAfterBody && !await attachImagesNow()) {
    return { filled: false, steps };
  }

  // 3. 标题：编辑器初始化可能会重置标题，所以正文填完后再检查一次，没填上就重填
  const titleOf = (el) => (el.isContentEditable ? el.innerText : el.value || '').trim();
  const fillTitle = async () => {
    const el = await wait(() => Array.from(document.querySelectorAll(titleSel)).find((e) => e.offsetParent), 15000);
    if (!el) return false;
    el.focus();
    if (el.isContentEditable) {
      // 只选中标题元素自身，避免 selectAll 选中整页
      const range = document.createRange();
      range.selectNodeContents(el);
      const sel = getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
      document.execCommand('insertText', false, title);
    } else {
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set.call(el, title);
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    }
    el.dispatchEvent(new Event('blur', { bubbles: true }));
    await sleep(300);
    return titleOf(el) === title.trim();
  };
  let titleOk = reuseDraft;
  if (titleSel && !reuseDraft) titleOk = await fillTitle();

  // 4. 正文：UEditor（百家号等）优先用编辑器自身 API 写入，模拟粘贴会经过它的粘贴过滤，可能混入杂字符
  let filled = reuseDraft;
  // 多个选择器按书写顺序取优先级（不能用 querySelector 的文档顺序，否则 textarea 标题框会抢先命中）
  const pickBody = () => {
    for (const sel of bodySel.split(/,(?![^\[]*\])/)) {
      const el = Array.from(document.querySelectorAll(sel.trim())).find((e) =>
        e.offsetParent && !(titleSel && e.matches(titleSel)) &&
        (e.tagName !== 'IFRAME' || e.contentDocument?.body));
      if (el) return el;
    }
    return null;
  };
  const found = await wait(pickBody);
  // 新版百家号不再把 UEditor 实例挂到 top window.UE，实例位于正文 iframe 的 contentWindow.editor。
  const ueFrame = found?.tagName === 'IFRAME'
    ? found
    : document.querySelector('iframe#ueditor_0, iframe[id^="ueditor"]');
  const ue = !reuseDraft && !text && (
    Object.values(window.UE?.instants || {})[0]
    || Object.values(window.UE?.instances || {})[0]
    || ueFrame?.contentWindow?.editor
  );
  if (found && ue?.setContent) {
    try {
      ue.setContent(html);
      ue.fireEvent?.('contentchange');
      await sleep(800);
      filled = ue.getContentTxt().trim().length > 5;
    } catch (e) {
      console.warn('[mp-sync] UEditor setContent', e);
    }
  }
  if (found && !filled && !reuseDraft) {
    let doc = document;
    let target = found;
    if (found.tagName === 'IFRAME') {
      doc = found.contentDocument;
      target = doc?.body;
    }
    if (target) {
      target.focus();
      const before = (target.value || target.innerText || '').length;
      const len = () => (target.value || target.innerText || '').length;
      if (target.tagName === 'TEXTAREA') {
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(target, plain);
        target.dispatchEvent(new Event('input', { bubbles: true }));
        target.dispatchEvent(new Event('change', { bubbles: true }));
        await sleep(800);
      } else {
        const dt = new DataTransfer();
        if (!text) dt.setData('text/html', html);
        dt.setData('text/plain', plain);
        target.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
        await sleep(800);
        if (len() <= before + 5) {
          doc.execCommand(text ? 'insertText' : 'insertHTML', false, text || html);
          await sleep(800);
        }
      }
      filled = target.tagName === 'TEXTAREA'
        ? !!plain.trim() && target.value.replace(/\r\n?/g, '\n').trim() === plain.replace(/\r\n?/g, '\n').trim()
        : len() > before + 5;
    }
  }
  if (filled) {
    if (!reuseDraft) {
      // 清理首尾只有花括号等杂字符的段落（编辑器粘贴/写入过滤时可能残留）
      const body = found.tagName === 'IFRAME' ? found.contentDocument?.body : found;
      const junk = /^[\s{}]+$/;
      const clean = () => {
        for (const pick of ['firstChild', 'lastChild']) {
          let n = body?.[pick];
          while (n && (n.nodeType === Node.TEXT_NODE || n.nodeType === Node.ELEMENT_NODE) &&
            !n.querySelector?.('img') && junk.test(n.textContent || '') && /[{}]/.test(n.textContent || '')) {
            const next = n[pick === 'firstChild' ? 'nextSibling' : 'previousSibling'];
            n.remove();
            n = next;
          }
          // 段落内首尾的花括号文本（代码块里的花括号是真实内容，不处理）
          const edge = body?.[pick];
          const walker = edge && !edge.closest?.('pre,code') && !edge.querySelector?.('pre,code') &&
            document.createTreeWalker(edge, NodeFilter.SHOW_TEXT);
          if (walker) {
            let t = walker.nextNode();
            if (pick === 'lastChild') { let last = t; while ((t = walker.nextNode())) last = t; t = last; }
            if (t) t.textContent = pick === 'firstChild' ? t.textContent.replace(/^[\s{}]+/, '') : t.textContent.replace(/[\s{}]+$/, '');
          }
        }
      };
      if (body) {
        clean();
        ue?.fireEvent?.('contentchange');
      }
      steps.push('已填正文');
    } else {
      steps.push('已沿用草稿正文');
    }
  } else {
    try {
      await navigator.clipboard.write([new ClipboardItem({
        'text/html': new Blob([html], { type: 'text/html' }),
        'text/plain': new Blob([plain], { type: 'text/plain' }),
      })]);
      steps.push('自动填充正文失败，已复制正文，请在编辑器中粘贴（Ctrl+V）');
    } catch {
      steps.push('自动填充正文失败');
    }
    return { filled: false, steps };
  }

  // 正文填完后复查标题（粘贴可能把焦点或内容带到标题框，或编辑器初始化清空了标题）
  if (titleSel && !reuseDraft) {
    const el = Array.from(document.querySelectorAll(titleSel)).find((e) => e.offsetParent);
    if (!el || titleOf(el) !== title.trim()) titleOk = await fillTitle();
    steps.unshift(titleOk ? '已填标题' : '标题未能自动填写，请手动填写');
  }

  if (images?.length && attachImagesAfterBody && !await attachImagesNow()) {
    return { filled: false, steps };
  }

  // 封面：依次点击打开封面上传入口，再把图片写入 <input type=file> 并触发 change
  let coverApplied = false;
  if (coverModeOnly) {
    try {
      const radio = await wait(() => controlByText(new RegExp(coverSelectSrc)), 5000);
      if (!radio) throw new Error('未找到单图封面选项');
      clickTarget(radio).click();
      await sleep(1000);
      const selected = !!radio.closest('label')?.querySelector('input[type="radio"]')?.checked;
      const preview = coverAppliedSel ? await wait(() => document.querySelector(coverAppliedSel), 5000) : true;
      coverApplied = selected && !!preview;
      steps.push(coverApplied ? '已使用单图封面' : '单图封面未选中');
    } catch (e) {
      steps.push('单图封面未能设置（' + e.message + '）');
    }
  } else if (coverVue) {
    if (!cover) {
      steps.push('原文无封面或封面下载失败，请手动设置封面');
    } else {
      try {
        const root = [...document.querySelectorAll('*')].find((el) => el.__vue__)?.__vue__;
        let component = null;
        const walk = (vm) => {
          if (!vm || component) return;
          if (vm.$options?.name === 'mp-covers') {
            component = vm;
            return;
          }
          (vm.$children || []).forEach(walk);
        };
        walk(root);
        if (!component?.m_uploadFiles) throw new Error('未找到一点号封面组件');
        const blob = await (await fetch(cover.dataUrl)).blob();
        const file = new File([blob], cover.name, { type: cover.type });
        const uploaded = await component.m_uploadFiles([file], { type: 'local', limits: 1 });
        const url = uploaded?.[0]?.url;
        if (!url) throw new Error('封面上传未返回图片地址');
        const next = { source: url, url };
        component.singleCover = next;
        component.currentCover = next;
        component.update();
        component.$forceUpdate?.();
        await sleep(500);
        coverApplied = component.singleCover?.url === url;
        steps.push(coverApplied ? '已设置单图封面' : '已上传封面，请检查封面预览');
      } catch (e) {
        steps.push('封面未能自动设置（' + e.message + '），请手动设置');
      }
    }
  } else if (coverPresentSrc && await wait(() => (coverScopeSel ? byTextInCover : byText)(new RegExp(coverPresentSrc)), 1500)) {
    coverApplied = true;
    steps.push('已保留编辑器中的封面');
  } else if (coverEntrySel?.length || coverClickSrc?.length) {
    if (!cover) {
      steps.push('原文无封面或封面下载失败，请手动设置封面');
    } else {
      let captured = null;
      try {
        const proto = HTMLInputElement.prototype;
        const origClick = proto.click;
        // 有些编辑器点封面入口时动态创建 input 并立即 click() 弹系统选择框，DOM 里查不到这个 input。
        // 先拦截 click，把动态 input 留下来，再直接写入文件并触发 change。
        if (coverCaptureClick) {
          proto.click = function () {
            if (this.type === 'file') {
              captured = this;
              return;
            }
            return origClick.call(this);
          };
        }
        try {
          for (const sel of coverEntrySel || []) {
            const btn = await wait(() => {
              const root = coverScopeSel ? coverRoot() : document;
              return root && Array.from(root.querySelectorAll(sel)).find((el) => el.offsetParent);
            }, 5000);
            if (btn) {
              btn.click();
              await sleep(800);
            }
          }
          for (const src of coverClickSrc || []) {
            const btn = await wait(() => (coverScopeSel ? byTextInCover : byText)(new RegExp(src)), 3000);
            if (btn) {
              clickTarget(btn).click();
              await sleep(800);
            }
          }
          if (coverCaptureClick) captured = await wait(() => captured, 5000);
        } finally {
          if (coverCaptureClick) proto.click = origClick;
        }
        // 已启用点击拦截时只能使用本次封面入口创建的 input，避免误写到页面其他图片上传框。
        const input = captured || (coverCaptureClick ? null : await wait(() => {
          const root = coverScopeSel ? coverRoot() : document;
          if (root) {
            return Array.from(root.querySelectorAll('input[type="file"]'))
              .filter((i) => !i.accept || /image/.test(i.accept)).pop();
          }
          return null;
        }, 3000));
        if (!input) throw new Error(coverScopeSel
          ? '未在文章图片区域找到封面上传入口'
          : '未找到封面上传入口');
        // 动态创建的 input 需要挂到 DOM，部分平台的事件委托才会处理 change。
        if (captured && !captured.isConnected) {
          captured.style.position = 'fixed';
          captured.style.left = '-9999px';
          captured.style.width = '1px';
          captured.style.height = '1px';
          document.body.appendChild(captured);
        }
        // 记下上传前已有的图片，上传后找出新出现的缩略图并选中它
        const thumbs = () => {
          const root = coverRoot();
          if (!root) return [];
          const list = root.querySelector('.next-upload-list, [class*="upload-list"]') || root;
          return [...list.querySelectorAll('img[src], [style*="background-image"]')]
            .filter((i) => i.offsetParent && i.getBoundingClientRect().width < 220);
        };
        const thumbKey = (el) => el.src || getComputedStyle(el).backgroundImage;
        const before = new Set(thumbs().map(thumbKey));
        const blob = await (await fetch(cover.dataUrl)).blob();
        const dt = new DataTransfer();
        dt.items.add(new File([blob], cover.name, { type: cover.type }));
        input.files = dt.files;
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
        const added = await wait(() => thumbs().filter((i) => !before.has(thumbKey(i))).pop(), 10000);
        if (added) {
          added.click();
          await sleep(1000);
          coverApplied = true;
          if (coverScopeSel) await sleep(2500);
        } else {
          await sleep(coverCaptureClick ? 4000 : 2000);
        }
        // 上传后可能弹出裁剪框或选择框，点确认
        let ok = byText(/^(?:确定|确认|完成)(?:\s*\(\d+\))?$/);
        if (ok) {
          ok = await wait(() => {
            const label = byText(/^(?:确定|确认|完成)(?:\s*\(\d+\))?$/);
            const control = clickTarget(label);
            return control && !control.disabled ? control : null;
          }, 5000);
          if (ok) {
            ok.click();
            coverApplied = true;
            await sleep(1000);
          }
        }
        captured?.remove?.();
        steps.push(coverApplied ? '已选中封面' : '已提交封面图片，请检查封面是否更换');
      } catch (e) {
        captured?.remove?.();
        steps.push('封面未能自动设置（' + e.message + '），请手动设置');
      }
    }
  }
  if (requireCover && (cover || coverModeOnly) && !coverApplied) {
    return { filled: false, steps: [...steps, '封面未成功选中，未执行保存'] };
  }

  // 5. 存草稿（只匹配草稿类按钮，不会点击发布）
  const savedBody = found?.tagName === 'IFRAME' ? found.contentDocument?.body : found;
  const bodyText = verifySavedHtml ? (savedBody?.isContentEditable ? savedBody.innerText : savedBody?.value || savedBody?.innerText || '') : '';
  // ProseMirror 用无 src 的 separator 图片辅助光标定位，不属于文章图片。
  const imageCount = verifySavedHtml ? savedBody?.querySelectorAll?.('img[src]:not(.ProseMirror-separator)').length || 0 : 0;
  if (verifySavedHtml && (!titleOk || !bodyText.trim())) {
    return { filled: false, steps: [...steps, '保存前标题或正文校验失败，未执行保存'] };
  }
  let saved = false;
  if (autoSaveSrc) {
    saved = !!await wait(() => new RegExp(autoSaveSrc).test(document.body.innerText), 45000);
    steps.push(saved ? '已确认自动保存' : '未确认自动保存成功');
  }
  if (verifySavedBody && (!titleOk || found?.value?.trim() !== text.trim())) {
    return { filled: false, steps: [...steps, '保存前标题或正文校验失败，未执行保存'] };
  }
  // saveEnterSrc：存草稿前要先点的按钮（如美篇的「返回文章列表」，点后才弹出「保存草稿」）
  // saveEnterSel：存草稿前要先点的无字图标按钮（如 X 的关闭按钮，点后弹出保存对话框）
  // saveSel：没有文字的图标按钮（如豆瓣），用选择器定位
  if (!autoSaveSrc && (saveSrc || saveSel)) {
    await sleep(1500);
    for (const src of saveEnterSrc || []) {
      const re = new RegExp(src);
      const b = byText(re);
      const control = controlByText(re);
      if (b || control) {
        const anchor = b || control;
        const label = control?.matches?.('label')
          ? control
          : control?.closest?.('label') || anchor?.closest?.('label');
        const input = label && re.test((label.textContent || '').trim())
          ? label.querySelector('input[type="radio"],input[type="checkbox"]')
          : null;
        if (input) {
          if (!input.checked) input.click();
          input.dispatchEvent(new Event('change', { bubbles: true }));
          steps.push('已选择' + anchor.textContent.trim());
        } else if (control) {
          control.click();
          steps.push('已点击' + control.textContent.trim());
        } else {
          clickTarget(anchor).click();
          steps.push('已点击' + anchor.textContent.trim());
        }
        await sleep(1000);
      }
    }
    for (const sel of saveEnterSel || []) {
      const b = Array.from(document.querySelectorAll(sel)).find((e) => e.offsetParent);
      if (b) {
        (b.closest('button') || b).click();
        await sleep(1000);
      }
    }
    if (saveReadySrc && !await wait(() => findByText(new RegExp(saveReadySrc)), 5000)) {
      return { filled: false, steps: [...steps, '自主声明未确认，未执行保存'] };
    }
    const btn = await wait(() => (saveSel && Array.from(document.querySelectorAll(saveSel)).find((e) => e.offsetParent))
      || (saveSrc && byText(new RegExp(saveSrc))), 5000);
    if (btn) {
      clickTarget(btn).click();
      saved = true;
      steps.push('已点击' + (btn.textContent.trim() || btn.getAttribute('title') || btn.getAttribute('aria-label') || '保存'));
      await sleep(1500);
      // 保存成功后地址会带上草稿 ID；没变化说明点击没生效（正文刚写入时常见），重试几次
      if (savedUrlSrc) {
        const re = new RegExp(savedUrlSrc);
        for (let i = 0; i < 3 && !re.test(location.href); i++) {
          await wait(() => re.test(location.href), 4000);
          if (re.test(location.href)) break;
          const again = byText(new RegExp(saveSrc));
          if (again) clickTarget(again).click();
        }
        steps.push(re.test(location.href) ? '草稿已保存' : '未确认草稿保存成功，请检查');
      }
    } else {
      steps.push('未找到存草稿按钮，请手动保存');
    }
  }
  return { filled: true, steps, ...(verifySavedHtml ? { bodyText, imageCount, saved } : {}) };
}
