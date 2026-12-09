import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';
import aliyun from '../adapters/aliyun.js';
import huawei from '../adapters/huaweicloud.js';
import weibo from '../adapters/weibo.js';

const article = { title: '测试标题', markdown: '## 标题\n\n正文\n\n```sql\nSELECT 1;\n```', html: '<p>正文</p>', images: [] };
const COVER_DATA = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

function browser(savedUrl, execute) {
  let url = 'https://developer.aliyun.com/article/new';
  const calls = [];
  globalThis.chrome = {
    tabs: {
      create: async (opts) => { url = opts.url; calls.push(['open', url]); return { id: 1, url }; },
      get: async () => ({ id: 1, url, status: 'complete' }),
      reload: async () => { calls.push(['reload']); },
      onUpdated: { addListener() {}, removeListener() {} },
    },
    scripting: {
      executeScript: async ({ func, args }) => {
        calls.push([func.name, args[0]]);
        const result = await execute(func, args[0]);
        if (func.name === 'fill' && savedUrl) url = savedUrl;
        return [{ result }];
      },
    },
  };
  return calls;
}

test('阿里云精确定位 Mditor，保存后重新加载并校验 Markdown', async () => {
  const calls = browser('https://developer.aliyun.com/article/new?edit=123#/', async (func) =>
    func.name === 'fill' ? { filled: true, steps: [] } : true);
  const result = await aliyun.publish(article);
  const opts = calls.find(([name]) => name === 'fill')[1];
  assert.equal(opts.bodySel, '.mditor .editor textarea');
  assert.equal(opts.text, article.markdown);
  assert.equal(opts.saveSrc, '^存为草稿$');
  assert.equal(opts.verifySavedBody, true);
  assert.ok(calls.some(([name]) => name === 'reload'));
  assert.match(result.note, /核对草稿正文/);
});

test('阿里云不使用自动封面，避免平台草稿不保留图片却误报成功', async () => {
  const calls = browser('https://developer.aliyun.com/article/new?edit=123#/', async (func) =>
    func.name === 'fill' ? { filled: true, steps: ['已填标题', '已填正文', '已提交封面图片，请检查封面是否更换'] } : true);
  await aliyun.publish({ ...article, cover: COVER_DATA });
  const opts = calls.find(([name]) => name === 'fill')[1];
  assert.deepEqual(opts.coverClickSrc, []);
  assert.equal(opts.coverCaptureClick, false);
  assert.equal(opts.coverScopeSel, '');
  assert.equal(opts.requireCover, false);
  assert.equal(opts.verifySavedCover, false);
  assert.equal(opts.verifySavedCoverSel, '');
  assert.equal(opts.cover, null);
});

test('阿里云不再执行会失败的草稿封面回读', async () => {
  const selector = 'div.next-form-item[label="文章图片"]';
  for (const valid of [true, false]) {
    let time = 0;
    const calls = browser('https://developer.aliyun.com/article/new?edit=123#/', async (func, args) => {
      if (func.name === 'fill') return { filled: true, steps: [] };
      if (func.name === 'verifyTextDraft') return true;
      if (func.name !== 'verifyCoverDraft') return true;
      assert.equal(args.selector, selector);
      return runInNewContext(`(${func.toString()})(opts)`, {
        opts: args,
        Date: { now: () => (time += 1000) },
        setTimeout(fn) { fn(); },
        document: {
          querySelector(sel) {
            assert.equal(sel, selector);
            return {
              querySelector(listSel) {
                assert.match(listSel, /next-upload-list/);
                return {
                  querySelector(mediaSel) {
                    return valid && mediaSel === 'img[src]' ? {} : null;
                  },
                };
              },
            };
          },
        },
      });
    });
    if (valid) {
      await aliyun.publish({ ...article, cover: COVER_DATA });
    } else {
      await aliyun.publish({ ...article, cover: COVER_DATA });
    }
    assert.equal(calls.some(([name]) => name === 'verifyCoverDraft'), false);
  }
});

test('阿里云不自动点击正文工具栏里的“上传图片”', async () => {
  class TextControl {
    constructor(value = '') {
      this._value = value;
      this.tagName = 'TEXTAREA';
      this.offsetParent = {};
    }
    get value() { return this._value; }
    set value(value) { this._value = value; }
    focus() {}
    matches() { return false; }
    dispatchEvent() {}
  }
  class FakeInput {
    constructor() {
      this.type = 'file';
      this.accept = 'image/*';
      this.offsetParent = {};
      this.files = null;
    }
    click() {}
    dispatchEvent(event) {
      if (event.type === 'change') uploads++;
    }
  }
  class FakeBlob {}
  class FakeFile extends FakeBlob {
    constructor(parts, name, options = {}) {
      super(parts);
      this.name = name;
      this.type = options.type;
    }
  }
  class FakeDataTransfer {
    constructor() {
      this.items = { add() {} };
      this.files = [];
    }
  }
  class FakeEvent {
    constructor(type) { this.type = type; }
  }

  const title = new TextControl();
  const body = new TextControl();
  const fileInput = new FakeInput();
  let uploads = 0;
  let globalClicks = 0;
  let coverClicks = 0;
  const toolbarButton = {
    textContent: '上传图片',
    offsetParent: {},
    children: [],
    matches: (sel) => sel.includes('button'),
    closest: (sel) => sel.includes('button') ? toolbarButton : null,
    click() { globalClicks++; },
  };
  const coverButton = {
    textContent: '上传图片',
    offsetParent: {},
    children: [],
    matches: (sel) => sel.includes('button'),
    closest: (sel) => sel.includes('button') ? coverButton : null,
    click() {
      coverClicks++;
      fileInput.click();
    },
  };
  const thumb = {
    src: 'https://example.com/cover.png',
    offsetParent: {},
    getBoundingClientRect: () => ({ width: 120 }),
    click() {},
  };
  const uploadList = {
    querySelectorAll(sel) {
      assert.match(sel, /img\[src\]/);
      return uploads ? [thumb] : [];
    },
  };
  const coverScope = {
    querySelectorAll(sel) {
      return sel === 'button,div,span,a' ? [coverButton] : [];
    },
    querySelector(sel) {
      return sel.includes('next-upload-list') ? uploadList : null;
    },
  };
  const document = {
    body: coverScope,
    querySelector(sel) {
      if (sel === 'title') return title;
      if (sel === 'body') return body;
      if (sel === 'scope') return coverScope;
      return null;
    },
    querySelectorAll(sel) {
      if (sel === 'title') return [title];
      if (sel === 'body') return [body];
      if (sel === 'button,div,span,a') return [toolbarButton];
      return [];
    },
    createRange() { throw new Error('标题框不需要 contenteditable 选区'); },
  };

  browser('https://developer.aliyun.com/article/new?edit=123#/', async (func, args) => {
    if (func.name !== 'fill') return true;
    return runInNewContext(`(${func.toString()})(opts)`, {
      opts: {
        ...args,
        titleSel: 'title',
        bodySel: 'body',
        bodyScopeSel: '',
        coverScopeSel: 'scope',
      },
      document,
      window: {},
      location: { href: 'https://developer.aliyun.com/article/new' },
      console,
      HTMLTextAreaElement: TextControl,
      HTMLInputElement: FakeInput,
      DOMParser: class {
        parseFromString() { return { body: { textContent: '正文' } }; }
      },
      Event: FakeEvent,
      Blob: FakeBlob,
      File: FakeFile,
      DataTransfer: FakeDataTransfer,
      fetch: async () => ({ blob: async () => new FakeBlob() }),
      getComputedStyle: () => ({ backgroundImage: 'none' }),
      setTimeout(fn) { fn(); },
      Date,
    });
  });

  await aliyun.publish({ ...article, markdown: '正文', cover: COVER_DATA });
  assert.equal(coverClicks, 0);
  assert.equal(globalClicks, 0);
  assert.equal(uploads, 0);
});

test('阿里云重新加载后正文丢失，不返回同步成功', async () => {
  browser('https://developer.aliyun.com/article/new?edit=123#/', async (func) =>
    func.name === 'fill' ? { filled: true, steps: [] } : false);
  await assert.rejects(aliyun.publish(article), /重新加载后标题或正文不完整/);
});

test('阿里云新草稿地址不变时先从草稿箱打开，再核对正文', async () => {
  const calls = browser(null, async (func) => {
    if (func.name === 'fill') return { filled: true, steps: [] };
    if (func.name === 'openTextDraft') {
      chrome.tabs.get = async () => ({ id: 1, status: 'complete', url: 'https://developer.aliyun.com/article/new?edit=456#/' });
    }
    return true;
  });
  const result = await aliyun.publish(article);
  assert.match(result.url, /edit=456/);
  assert.ok(calls.some(([name]) => name === 'openTextDraft'));
  assert.ok(calls.some(([name]) => name === 'verifyTextDraft'));
});

test('阿里云草稿箱入口是 p.draft-box，点击草稿标题而非列表容器', async () => {
  let opened = false;
  let selected = false;
  const trigger = { click() { opened = true; } };
  const row = {
    textContent: article.title + ' 2026-12-06',
    querySelector() { return { click() { selected = true; } }; },
    click() { throw new Error('应点击标题节点'); },
  };
  browser(null, async (func, args) => {
    if (func.name === 'fill') return { filled: true, steps: [] };
    if (func.name === 'openTextDraft') {
      const result = await runInNewContext(`(${func.toString()})(title)`, {
        title: args,
        document: {
          querySelector(sel) { assert.equal(sel, 'p.draft-box'); return trigger; },
          querySelectorAll(sel) { assert.equal(sel, '.draft-list-dialog li'); return opened ? [row] : []; },
        },
        setTimeout(fn) { fn(); },
      });
      chrome.tabs.get = async () => ({ id: 1, status: 'complete', url: 'https://developer.aliyun.com/article/new?edit=789#/' });
      return result;
    }
    return true;
  });
  await aliyun.publish(article);
  assert.equal(opened, true);
  assert.equal(selected, true);
});

test('华为云失效写作地址在填充前拦截', async () => {
  for (const redirect of ['https://bbs.huaweicloud.com/common/404.html', 'https://developer.huaweicloud.com/']) {
    let injected = false;
    browser(null, async () => { injected = true; });
    chrome.tabs.get = async () => ({ id: 1, url: redirect, status: 'complete' });
    await assert.rejects(huawei.publish(article), /写作入口已失效/);
    assert.equal(injected, false);
  }
});

test('华为云使用正确写博客地址和独立正文 iframe，不匹配摘要或发表按钮', async () => {
  const calls = browser(null, async () => ({ filled: true, steps: [] }));
  chrome.tabs.get = async () => ({
    id: 1, status: 'complete', url: 'https://bbs.huaweicloud.com/blogs/article',
  });
  await huawei.publish(article);
  assert.equal(calls[0][1], 'https://bbs.huaweicloud.com/blogs/article');
  const opts = calls.find(([name]) => name === 'fill')[1];
  assert.equal(opts.bodySel, 'iframe#editor_ifr');
  assert.equal(opts.saveSrc, '^保存草稿$');
  assert.equal(new RegExp(opts.saveSrc).test('发表'), false);
});

function page(initialBody = '') {
  class TextArea {
    constructor(value = '') { this._value = value; this.tagName = 'TEXTAREA'; this.offsetParent = {}; }
    get value() { return this._value; }
    set value(value) { this._value = value; }
    focus() {}
    matches(sel) { return sel === 'title' && this === title; }
    dispatchEvent() {}
  }
  const title = new TextArea();
  const body = new TextArea(initialBody);
  let saves = 0;
  const location = { href: 'https://developer.aliyun.com/article/new' };
  const button = { offsetParent: {}, textContent: '存为草稿', children: [], closest() { return this; }, click() { saves++; location.href += '?edit=123'; } };
  const document = {
    querySelectorAll(sel) { return sel === 'title' ? [title] : sel === 'body' ? [body] : sel === 'button,div,span,a' ? [button] : []; },
    querySelector(sel) { return sel === 'title' ? title : body; },
  };
  const context = {
    document, window: {}, location, console, navigator: {},
    HTMLTextAreaElement: TextArea, Event: class {},
    DOMParser: class { parseFromString() { return { body: { textContent: '正文' } }; } },
    setTimeout(fn) { fn(); },
  };
  return { context, body, title, saves: () => saves };
}

async function fillPage(p, changes = {}) {
  browser('https://developer.aliyun.com/article/new?edit=123#/', async (func, args) => {
    if (func.name !== 'fill') return true;
    return runInNewContext(`(${func.toString()})(opts)`, {
      ...p.context,
      opts: { ...args, titleSel: 'title', bodySel: 'body', ...changes },
    });
  });
  return aliyun.publish(article);
}

test('填充已有正文时按实际值验证，不依赖字符数增长', async () => {
  const p = page('更长的旧正文'.repeat(100));
  await fillPage(p);
  assert.equal(p.body.value, article.markdown);
  assert.equal(p.saves(), 1);
});

test('空 Markdown 不填正文、不保存', async () => {
  const p = page();
  await assert.rejects(fillPage(p, { text: '' }), /Markdown 正文为空/);
  assert.equal(p.body.value, '');
  assert.equal(p.saves(), 0);
});

test('正文输入事件导致编辑器重置时，不保存空草稿', async () => {
  const p = page();
  p.body.dispatchEvent = () => { p.body.value = ''; };
  await assert.rejects(fillPage(p), /自动填充正文失败/);
  assert.equal(p.saves(), 0);
});

test('微博新版编辑器强制新建草稿，精确定位正文，只保存不发布', async () => {
  const calls = browser('https://card.weibo.com/article/v5/editor#/draft/123', async (func) =>
    func.name === 'fill' ? { filled: true, saved: true, bodyText: '正文', imageCount: 0, steps: [] } : true);
  const result = await weibo.publish(article);
  const opts = calls.find(([name]) => name === 'fill')[1];
  assert.equal(calls[0][1], 'https://card.weibo.com/article/v5/editor');
  assert.equal(opts.newDraftSrc, '^写文章$');
  assert.equal(opts.titleSel, 'textarea[placeholder="请输入标题"]');
  assert.equal(opts.bodySel, '.tiptap.ProseMirror[contenteditable="true"]');
  assert.equal(opts.verifySavedHtml, true);
  assert.equal(new RegExp(opts.saveSrc).test('保存草稿'), true);
  assert.equal(new RegExp(opts.saveSrc).test('下一步'), false);
  assert.ok(calls.some(([name]) => name === 'verifyHtmlDraft'));
  assert.match(result.note, /核对草稿正文/);
});

test('微博刷新后正文丢失或没有点击保存，不返回同步成功', async () => {
  for (const saved of [true, false]) {
    browser('https://card.weibo.com/article/v5/editor#/draft/123', async (func) =>
      func.name === 'fill' ? { filled: true, saved, bodyText: '正文', imageCount: 0, steps: [] } : false);
    await assert.rejects(weibo.publish(article), /未确认同步成功/);
  }
});

test('微博新建没有切换到空白新草稿时，不填写或覆盖旧稿', async () => {
  const p = page('旧稿正文');
  const oldUrl = 'https://card.weibo.com/article/v5/editor#/draft/1';
  let time = 0;
  let clicks = 0;
  browser('https://card.weibo.com/article/v5/editor#/draft/2', async (func, args) => {
    if (func.name !== 'fill') return true;
    return runInNewContext(`(${func.toString()})(opts)`, {
      ...p.context,
      location: { href: oldUrl },
      Date: { now: () => (time += 1000) },
      document: {
        ...p.context.document,
        querySelectorAll(sel) {
          if (sel === 'button,div,span,a') return [{
            textContent: '写文章', offsetParent: {}, children: [],
            closest() { return this; }, click() { clicks++; },
          }];
          return p.context.document.querySelectorAll(sel);
        },
      },
      opts: { ...args, titleSel: 'title', bodySel: 'body' },
    });
  });
  await assert.rejects(weibo.publish(article), /未确认空白新草稿/);
  assert.equal(clicks, 1);
  assert.equal(p.body.value, '旧稿正文');
  assert.equal(p.title.value, '');
  assert.equal(p.saves(), 0);
});

test('微博草稿重新加载校验完整正文和图片数量', async () => {
  for (const valid of [true, false]) {
    let time = 0;
    browser('https://card.weibo.com/article/v5/editor#/draft/123', async (func, args) => {
      if (func.name === 'fill') return { filled: true, saved: true, bodyText: '第一段\n第二段', imageCount: 1, steps: [] };
      return runInNewContext(`(${func.toString()})(opts)`, {
        opts: args, Date: { now: () => (time += 1000) }, setTimeout(fn) { fn(); },
        document: {
          querySelector(sel) {
            return sel.startsWith('textarea') ? { value: article.title } : {
              innerText: '第一段\n第二段',
              querySelectorAll(sel) {
                assert.equal(sel, 'img[src]:not(.ProseMirror-separator)');
                return valid ? [{}] : [];
              },
            };
          },
        },
      });
    });
    if (valid) await weibo.publish(article);
    else await assert.rejects(weibo.publish(article), /正文不完整/);
  }
});

test('微博旧入口或异常重定向不填充，登录页明确报未登录', async () => {
  let injected = false;
  browser(null, async () => { injected = true; });
  chrome.tabs.get = async () => ({ id: 1, status: 'complete', url: 'https://card.weibo.com/article/v3/editor' });
  await assert.rejects(weibo.publish(article), /写作入口已失效/);
  assert.equal(injected, false);
  chrome.tabs.get = async () => ({ id: 1, status: 'complete', url: 'https://passport.weibo.com/login' });
  await assert.rejects(weibo.publish(article), (error) => error.notLoggedIn === true);
});

test('微博移除阻止草稿保存的外链图片，保留前后正文并提示手动上传', async () => {
  const calls = browser('https://card.weibo.com/article/v5/editor#/draft/123', async (func) =>
    func.name === 'fill' ? { filled: true, saved: true, bodyText: '前文后文', imageCount: 0, steps: [] } : true);
  const result = await weibo.publish({
    ...article, html: '<p>前文</p><img src="https://example.com/image.png"><p>后文</p>',
    images: ['https://example.com/image.png'],
  });
  assert.equal(calls.find(([name]) => name === 'fill')[1].html, '<p>前文</p><p>后文</p>');
  assert.match(result.note, /已移除 1 张图，请手动上传/);
});
