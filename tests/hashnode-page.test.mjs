import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';
import hashnode, { hashnodePage } from '../adapters/hashnode.js';

const pub = 'a'.repeat(24), old = 'b'.repeat(24), id = 'c'.repeat(24);
const article = { title: 'Web draft', markdown: '## Heading\n\n- First\n\n```js\nconst a = 1;\n```\n\nEND', images: [] };

function page({ title = '', body = '', blog = 'Test Blog', locked = false, rich = false, preview = false } = {}) {
  const clicks = [], events = [];
  class Textarea {
    constructor(value) { this._value = value; this.maxLength = 150; }
    get value() { return this._value; }
    set value(value) { this._value = value; }
    dispatchEvent(event) { events.push(event.type); }
    blur() {}
  }
  const titleEl = new Textarea(title), bodyEl = new Textarea(body);
  const makeButton = (text, popup = false) => ({
    textContent: text, getClientRects: () => [1],
    getAttribute: (attr) => attr === 'aria-haspopup' && popup ? 'menu' : null,
    querySelector: () => popup ? { textContent: blog } : null,
    click: () => clicks.push(text),
  });
  const buttons = [makeButton(blog, true), makeButton('New draft'), makeButton('Publish'), makeButton('Write')];
  if (preview) buttons.push({ ...makeButton('Edit'), click: () => { preview = false; clicks.push('Edit'); } });
  const document = {
    body: { innerText: locked ? 'Draft is being edited' : '' },
    querySelector: (sel) => {
      if (locked) return null;
      if (sel.includes('Article title')) return titleEl;
      if (sel.includes('Start writing markdown')) return rich || preview ? null : bodyEl;
      if (sel.includes('Enter publication name')) return { value: blog };
      return null;
    },
    querySelectorAll: (sel) => {
      if (sel === 'button') return buttons;
      if (sel === '[role="tab"]') return [{
        textContent: 'Markdown', getClientRects: () => [1], click: () => { rich = false; clicks.push('Markdown'); },
      }];
      if (sel.startsWith('a[href=')) return [{ textContent: title }];
      return [];
    },
  };
  const run = (action, input = {}) => runInNewContext(`(${hashnodePage.toString()})(action,input)`, {
    action, input: { id, title: article.title, markdown: article.markdown, blogName: 'Test Blog', timeout: 1, ...input },
    document, location: { pathname: input.pathname || `/draft/${id}` },
    HTMLTextAreaElement: Textarea, Event: class { constructor(type) { this.type = type; } },
    setTimeout,
  });
  return { run, clicks, events, titleEl, bodyEl };
}

test('Hashnode 网页：切换 Markdown 并触发输入事件，完整保留代码和列表，绝不发布', async () => {
  const p = page({ rich: true });
  assert.equal((await p.run('fill')).ok, true);
  assert.equal(p.titleEl.value, article.title);
  assert.equal(p.bodyEl.value, article.markdown);
  assert.deepEqual(p.events, ['input', 'change', 'input', 'change']);
  assert.deepEqual(p.clicks, ['Markdown']);
});

test('Hashnode 网页：Preview 状态先切回 Edit 再填写，不点击发布', async () => {
  const p = page({ preview: true });
  assert.equal((await p.run('fill')).ok, true);
  assert.deepEqual(p.clicks, ['Markdown', 'Edit']);
  assert.equal(p.bodyEl.value, article.markdown);
});

test('Hashnode 网页：旧标题、旧正文、博客不符及长标题均阻止写入', async () => {
  for (const opts of [{ title: 'Old' }, { body: 'Old' }, { blog: 'Other' }]) {
    const p = page(opts);
    assert.ok((await p.run('fill')).error);
    assert.equal(p.events.length, 0);
    assert.ok(!p.clicks.includes('Publish'));
  }
  const p = page();
  assert.ok((await p.run('fill', { title: 'x'.repeat(151) })).error);
  assert.equal(p.events.length, 0);
});

test('Hashnode 网页：重新打开校验全文，缺标题、缺正文及锁定不误报成功', async () => {
  const good = page({ title: article.title, body: article.markdown });
  assert.equal((await good.run('verify')).ok, true);
  for (const opts of [{ title: article.title }, { body: article.markdown }, { locked: true }]) {
    const p = page(opts);
    assert.ok((await p.run('verify')).error);
    assert.equal(p.events.length, 0);
    assert.ok(!p.clicks.includes('Publish'));
  }
});

test('Hashnode 网页：New draft 只点新建，必须得到不同的草稿 ID 才能填写', async () => {
  const p = page({ title: 'Old' });
  assert.equal((await p.run('new', { previousId: id })).ok, true);
  assert.deepEqual(p.clicks, ['New draft']);
  assert.ok((await p.run('editor', { previousId: id })).error);
  assert.equal((await p.run('editor', { previousId: old })).id, id);
  assert.equal(p.events.length, 0);
});

test('Hashnode 网页：博客控制台地址严格校验，草稿箱必须有对应 ID 和标题', async () => {
  const p = page({ title: article.title });
  assert.equal((await p.run('dashboard', { publicationId: pub, pathname: `/dashboards/${pub}/general` })).blogName, 'Test Blog');
  assert.ok((await p.run('dashboard', { publicationId: pub })).error);
  assert.equal((await p.run('list')).ok, true);
  assert.ok((await page({ title: 'Old title' }).run('list')).error);
});

function browser(failure) {
  const calls = [], tabs = new Map();
  let next = 0;
  globalThis.chrome = {
    storage: { local: { get: async () => ({ platformConfig: { hashnode: { publicationId: pub } } }) } },
    tabs: {
      create: async (opts) => { const tab = { ...opts, id: ++next, status: 'complete' }; tabs.set(next, tab); calls.push(['open', opts]); return tab; },
      get: async (key) => tabs.get(key),
      update: async (key, opts) => { Object.assign(tabs.get(key), opts); calls.push(['navigate', opts.url]); },
      remove: async (key) => { calls.push(['close', key]); },
      onUpdated: { addListener() {}, removeListener() {} },
    },
    scripting: { executeScript: async ({ args }) => {
      const [action, input] = args;
      calls.push([action, input]);
      if (action === failure) return [{ result: { error: `Hashnode：${failure} failed` } }];
      if (action === 'fill') tabs.get(1).url = `https://hashnode.com/draft/${id}`;
      return [{ result: action === 'dashboard' ? { ok: true, blogName: 'Test Blog' } :
        action === 'editor' ? { ok: true, id: input.previousId ? id : old } : { ok: true } }];
    } },
  };
  return calls;
}

test('Hashnode 网页：无需 Token，新建后保留编辑页并直接返回，不覆盖原稿', async () => {
  const calls = browser();
  const result = await hashnode.publish(article, { id: old });
  assert.equal(result.id, id);
  assert.equal(result.url, `https://hashnode.com/draft/${id}`);
  assert.equal(result.updated, false);
  assert.match(result.note, /原草稿保留/);
  assert.equal(calls.filter(([action]) => action === 'fill').length, 1);
  const opened = calls.filter(([action]) => action === 'open');
  assert.equal(opened.length, 1);
  assert.equal(opened[0][1].active, true);
  assert.ok(!calls.some(([action]) => ['navigate', 'list', 'verify', 'close'].includes(action)));
});

test('Hashnode 网页：控制台、新建及填写失败不盲目重试', async () => {
  for (const failure of ['dashboard', 'new', 'fill']) {
    const calls = browser(failure);
    await assert.rejects(hashnode.publish(article), /failed/);
    assert.equal(calls.filter(([action]) => action === failure).length, 1);
    assert.ok(!calls.some(([action]) => action === 'verify'));
  }
});

test('Hashnode 网页：输入及博客配置校验在打开页面前完成', async () => {
  const calls = browser();
  await assert.rejects(hashnode.publish({ ...article, markdown: ' ' }), /不能为空/);
  await assert.rejects(hashnode.publish({ ...article, title: 'x'.repeat(151) }), /150/);
  globalThis.chrome.storage.local.get = async () => ({ platformConfig: {} });
  await assert.rejects(hashnode.publish(article), (error) => error.notConfigured);
  assert.equal(calls.length, 0);
});

test('Hashnode 网页登录直接读取当前账号和博客归属，不需要 Token 或页面 DOM', async () => {
  let called = '';
  globalThis.fetch = async (url) => {
    called = String(url);
    return {
      ok: true, status: 200,
      json: async () => ({ success: true, publications: [{
        _id: pub, author: old,
        username: 'codeejun', title: 'CodeeJun', userRole: 'owner',
      }] }),
    };
  };
  globalThis.chrome = { storage: { local: { get: async () => ({ platformConfig: {} }) } } };
  const user = await hashnode.checkLogin();
  assert.equal(called, 'https://hashnode.com/api/publications');
  assert.equal(user.name, 'codeejun');
  assert.equal(user.accountName, 'CodeeJun');
  assert.equal(user.loggedIn, true);
});
