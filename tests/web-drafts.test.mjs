import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';
import { webDraftPage, saveWebDraft } from '../lib/web-drafts.js';
import medium from '../adapters/medium.js';
import notion from '../adapters/notion.js';
import yuque from '../adapters/yuque.js';

const id = 'a'.repeat(32);
const article = { title: 'Draft test', markdown: '## Heading\n\nBody\n\n```js\nconst a = 1;\n```', images: [] };
const urls = { medium: 'https://medium.com/new-story', notion: 'https://app.notion.com/', yuque: 'https://www.yuque.com/dashboard' };
function browser(kind, failure) {
  const calls = [], tabs = new Map();
  let next = 0;
  const saved = kind === 'medium' ? `https://medium.com/p/abc123/edit` :
    kind === 'notion' ? `https://app.notion.com/p/${id}` : 'https://www.yuque.com/u/r/abc';
  const yuqueEditor = 'https://www.yuque.com/u/r/abc/edit';
  globalThis.chrome = {
    storage: { local: { get: async () => ({ platformConfig: {} }) } },
    tabs: {
      query: async () => [],
      create: async (opts) => { const tab = { id: ++next, ...opts, status: 'complete' }; tabs.set(next, tab); calls.push(['open', opts.url]); return tab; },
      get: async (key) => tabs.get(key),
      update: async (key, opts) => { Object.assign(tabs.get(key), opts); calls.push(['leave', opts.url]); },
      onUpdated: { addListener() {}, removeListener() {} },
    },
    scripting: { executeScript: async ({ func, args }) => {
      const [action, input] = args;
      calls.push([action, input]);
      assert.equal(func, webDraftPage);
      if (action === 'new' && kind !== 'medium') {
        const tab = tabs.get(1);
        tab.url = kind === 'yuque' ? yuqueEditor : saved;
        tab.status = 'complete';
      }
      if (action === 'fill' && kind === 'medium') {
        const tab = tabs.get(1);
        tab.url = saved;
        tab.status = 'complete';
      }
      if (action === 'commit' && kind === 'yuque') {
        const tab = tabs.get(1);
        tab.url = saved;
        tab.status = 'complete';
      }
      return [{ result: action === failure ? { error: 'Failed verification' } :
        { ok: true, id, url: saved, repo: 'u/r', repoName: 'Test repo', expected: ['Heading', 'Body', 'const a = 1;'] } }];
    } },
  };
  return calls;
}

test('三种网页流程：Medium 填完即结束，其他网页独立保存后回读，不发布', async () => {
  for (const kind of Object.keys(urls)) {
    const calls = browser(kind);
    const r = kind === 'medium'
      ? await medium.publish(article)
      : await saveWebDraft(kind, article, { url: urls[kind] });
    assert.equal(r.updated, false);
    assert.equal(calls.filter(([action]) => action === 'fill').length, 1);
    if (kind === 'notion') assert.ok(calls.some(([action]) => action === 'leave'));
    else if (kind === 'medium') assert.ok(!calls.some(([action]) => action === 'leave'));
    else assert.ok(calls.findIndex(([action]) => action === 'leave') < calls.findIndex(([action]) => action === 'verify'));
    assert.equal(calls.some(([action]) => action === 'new'), kind !== 'medium');
    assert.equal(calls.some(([action]) => action === 'commit'), kind === 'yuque');
    if (kind === 'notion') {
      assert.match(r.note, /私人.*无草稿状态/);
      assert.ok(!calls.some(([action]) => action === 'verify'));
    } else if (kind === 'medium') {
      assert.equal(r.filledOnly, true);
      assert.match(r.note, /已完成标题和正文填写/);
      assert.match(r.note, /未检查草稿保存状态/);
      assert.ok(!calls.some(([action]) => ['saved', 'verify'].includes(action)));
      assert.equal(r.url, 'https://medium.com/p/abc123/edit');
    }
    assert.ok(!calls.some(([action]) => /publish|share|update/.test(action)));
  }
});

test('每个网页步骤失败不误报成功，副作用不盲目重试', async () => {
  for (const [failure, kind] of [['ready', 'notion'], ['new', 'notion'], ['created', 'notion'],
    ['fill', 'notion'], ['fill', 'medium'], ['commit', 'yuque'], ['verify', 'yuque']]) {
    const calls = browser(kind, failure);
    await assert.rejects(saveWebDraft(kind, article, { url: urls[kind] }), /Failed/);
    assert.equal(calls.filter(([action]) => action === failure).length, 1);
  }
});

test('空内容在打开网页前拦截', async () => {
  const calls = browser('medium');
  await assert.rejects(medium.publish({ ...article, markdown: ' ' }), /不能为空/);
  assert.equal(calls.length, 0);
});

function page(kind, { title = article.title, text = ['Heading', 'Body', 'const a = 1;'],
  privatePage = true, pathname, readOnly = false } = {}) {
  const buttons = privatePage ? [{ textContent: '私人', getClientRects: () => [1], getAttribute: () => null }] : [];
  const leaf = { value: kind === 'yuque' ? title : undefined, textContent: title, getClientRects: () => [1] };
  const root = { innerText: text.join(' '), querySelectorAll: () => text.map((s) => ({ textContent: s })) };
  const document = {
    body: { innerText: [title, ...text, '已保存'].join(' '), clientHeight: 800, scrollHeight: 800, scrollTop: 0, style: {} },
    documentElement: { clientHeight: 800, scrollHeight: 800, scrollTop: 0, style: {} },
    querySelector: (sel) => {
      if (readOnly && /TitleEditor|ne-engine/.test(sel)) return null;
      return /editorTitle|TitleEditor|h1/.test(sel) ? leaf : root;
    },
    querySelectorAll: (sel) => sel.includes('button') ? buttons :
      sel.includes('.graf') ? text.map((s) => ({ textContent: s, getClientRects: () => [1],
        querySelector: () => s.startsWith('const') ? { textContent: s } : null })) : [],
  };
  return (action, data = {}) => runInNewContext(`(${webDraftPage.toString()})(action,input)`, {
    action, input: { kind, title: article.title, markdown: article.markdown,
      expected: ['Heading', 'Body', 'const a = 1;'], timeout: 0, ...data },
    document, location: { pathname: pathname || (kind === 'medium' ? '/p/abc123/edit' : kind === 'yuque' ? '/u/r/abc/edit' : `/p/${id}`), href: 'https://example.com' },
    window: { innerHeight: 800 },
    setTimeout,
  });
}

test('独立页面校验有序完整正文，缺失、顺序错及标题错均失败', async () => {
  for (const kind of Object.keys(urls)) {
    const valid = await page(kind)('verify');
    assert.equal(valid.ok, true);
    for (const opts of [{ title: 'Wrong' }, { text: ['Heading', 'Body'] }, { text: ['Body', 'Heading', 'const a = 1;'] }]) {
      assert.ok((await page(kind, opts)('verify')).error);
    }
  }
});

test('语雀保存后确认进入同 ID 阅读页，未进入时失败', async () => {
  assert.equal((await page('yuque', { pathname: '/u/r/abc', readOnly: true })('verify')).ok, true);
  assert.ok((await page('yuque', {
    pathname: '/u/r', readOnly: true,
  })('verify')).error);
});

test('Notion 无法确认私人归属时不填写、不确认保存', async () => {
  assert.ok((await page('notion', { privatePage: false })('created', { previousId: 'old' })).error);
  assert.ok((await page('notion', { privatePage: false })('verify')).error);
});

test('Notion 保存后只要求标题、正文和私人归属，不依赖全部虚拟化块', async () => {
  assert.equal((await page('notion', { text: ['Heading'] })('saved', { saveDelay: 0 })).ok, true);
  assert.ok((await page('notion', { text: [] })('saved', { saveDelay: 0 })).error);
});

test('Medium 旧编辑地址禁止作为新建入口，不能覆盖旧稿', async () => {
  assert.ok((await page('medium')('ready')).error);
});

test('Medium 粘贴标题和正文后直接结束，不再二次读取校验', async () => {
  const title = 'Title';
  const editor = {
    focus() {},
    dispatchEvent: () => false,
  };
  const document = {
    querySelector(sel) {
      if (sel.includes('editorTitleParagraph')) return { textContent: title };
      if (sel.includes('postArticle-content')) return editor;
      return null;
    },
    querySelectorAll: () => [],
    createElement: () => ({ textContent: '' }),
    execCommand: () => true,
    createRange: () => ({ selectNodeContents() {} }),
  };
  class DataTransfer {
    setData() {}
  }
  class ClipboardEvent {
    constructor(type, opts) {
      this.type = type;
      Object.assign(this, opts);
    }
  }
  const result = await runInNewContext(`(${webDraftPage.toString()})('fill', input)`, {
    input: {
      kind: 'medium',
      title: 'Expected title',
      markdown: 'Body',
      html: '<p>Body</p>',
      fillOnly: true,
      timeout: 0,
    },
    document,
    location: { pathname: '/p/abc123/edit', href: 'https://medium.com/p/abc123/edit' },
    window: { getSelection: () => ({ removeAllRanges() {}, addRange() {} }) },
    DOMParser: class {
      parseFromString() {
        return {
          body: {
            querySelectorAll: () => [{ textContent: 'Body', querySelector: () => null }],
          },
        };
      }
    },
    DataTransfer,
    ClipboardEvent,
  });
  assert.equal(result.ok, true);
  assert.equal(result.id, 'abc123');
  assert.equal(result.expected.join(','), 'Body');
});

test('网页登录不依赖令牌，未知状态保留待确认', async () => {
  globalThis.fetch = async () => { throw new Error('network down'); };
  for (const adapter of [medium, notion, yuque]) {
    browser(adapter.id);
    globalThis.chrome.tabs.query = async () => [{ id: 1, status: 'complete' }];
    globalThis.chrome.scripting.executeScript = async () => [{ result: undefined }];
    assert.equal((await adapter.checkLogin()).loginUnknown, true);
  }
});
