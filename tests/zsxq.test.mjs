import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';
import zsxq, { resolveTarget, groupIdFromUrl } from '../adapters/zsxq.js';

const article = { title: '测试文章', html: '<h2>标题</h2><p>完整正文</p>', images: [] };
function browser(groups = ['123'], verified = true, stored = {}) {
  let url = '';
  const calls = [];
  globalThis.chrome = {
    storage: { local: {
      get: async () => stored,
      set: async (value) => Object.assign(stored, value),
    } },
    tabs: {
      query: async () => groups.map((id) => ({ url: `https://wx.zsxq.com/group/${id}` })),
      create: async (opts) => { url = opts.url; calls.push(['open', url]); return { id: 1, url }; },
      get: async () => ({ id: 1, url, status: 'complete' }),
      reload: async () => { calls.push(['reload']); },
      onUpdated: { addListener() {}, removeListener() {} },
    },
    scripting: {
      executeScript: async ({ func, args }) => {
        calls.push([func.name, args[0]]);
        if (func.name === 'fill') return [{ result: { filled: true, saved: true, bodyText: '完整正文', imageCount: 0, steps: [] } }];
        return [{ result: verified }];
      },
    },
  };
  return calls;
}

test('知识星球同步完整 HTML 长文章，只保存草稿，刷新后从服务器列表重新打开', async () => {
  const calls = browser();
  await zsxq.publish(article);
  assert.equal(calls[0][1], 'https://wx.zsxq.com/article?groupId=123');
  const opts = calls.find(([name]) => name === 'fill')[1];
  assert.equal(opts.html, article.html);
  assert.equal(opts.titleSel, 'input[placeholder="请在这里输入标题"]');
  assert.equal(opts.bodySel, 'quill-editor .ql-editor[contenteditable="true"]');
  assert.equal(opts.saveSrc, '^保存$');
  assert.equal(new RegExp(opts.saveSrc).test('发布'), false);
  assert.ok(calls.findIndex(([name]) => name === 'reload') < calls.findIndex(([name]) => name === 'reopenDraft'));
  assert.ok(calls.some(([name]) => name === 'verifyHtmlDraft'));
});

test('知识星球没有目标或多个目标星球时，不自动选择、不发文', async () => {
  for (const groups of [[], ['123', '456']]) {
    const calls = browser(groups);
    await assert.rejects(zsxq.publish(article), /先打开目标星球页面/);
    assert.equal(calls.length, 0);
  }
});

test('知识星球关闭所有星球标签页后仍使用记住的目标', async () => {
  browser([], true, { zsxqTarget: '456' });
  assert.equal(await resolveTarget(), '456');
});

test('知识星球多标签页不会阻止使用用户明确配置的目标', async () => {
  browser(['123', '789'], true, { platformConfig: { zsxq: { groupUrl: 'https://wx.zsxq.com/group/456' } }, zsxqTarget: '123' });
  assert.equal(await resolveTarget(), '456');
});

test('知识星球旧版本成功记录可恢复目标，不依赖打开页面', async () => {
  browser([], true, {
    'draft:local:1': { synced: { zsxq: {
      url: 'https://wx.zsxq.com/article?groupId=456', draftTitle: '文章', note: '已重新加载并核对草稿正文',
    } } },
  });
  assert.equal(await resolveTarget(), '456');
});

test('知识星球多个历史目标不随意选择，失败记录不用于恢复', async () => {
  const stored = Object.fromEntries(['123', '456'].map((id) => [`draft:${id}`, {
    synced: { zsxq: { url: `https://wx.zsxq.com/article?groupId=${id}`, draftTitle: '文章', note: '已重新加载并核对草稿正文' } },
  }]));
  browser([], true, stored);
  await assert.rejects(resolveTarget(), /先打开目标星球页面/);
  browser([], true, { 'draft:1': { synced: { zsxq: { url: 'https://wx.zsxq.com/article?groupId=123', note: '失败' } } } });
  await assert.rejects(resolveTarget(), /先打开目标星球页面/);
});

test('知识星球目标地址拒绝外站、非数字 ID 和伪造主机', async () => {
  for (const value of ['https://example.com/group/123', 'https://wx.zsxq.com.evil.com/group/123', 'https://wx.zsxq.com/group/init']) {
    assert.equal(groupIdFromUrl(value), null);
    browser(['123'], true, { platformConfig: { zsxq: { groupUrl: value } } });
    await assert.rejects(resolveTarget(), /格式不正确/);
  }
  assert.equal(groupIdFromUrl('https://wx.zsxq.com/group/456/'), '456');
});

test('知识星球成功同步后记住目标，关闭页面可以再次同步', async () => {
  const stored = {};
  browser(['123'], true, stored);
  await zsxq.publish(article);
  assert.equal(stored.zsxqTarget, '123');
  browser([], true, stored);
  await zsxq.publish(article);
});

test('知识星球标题为空或超过 60 字时，在打开编辑器前报错', async () => {
  for (const title of ['', '测'.repeat(61)]) {
    const calls = browser();
    await assert.rejects(zsxq.publish({ ...article, title }), /标题/);
    assert.equal(calls.length, 0);
  }
});

test('知识星球未找到服务器草稿时，不把本地缓存当成同步成功', async () => {
  browser(['123'], false);
  await assert.rejects(zsxq.publish(article), /服务器草稿箱/);
});

test('知识星球只点击草稿条目的编辑，不点击删除或本地继续编辑', async () => {
  browser();
  let opened = false;
  let edited = false;
  chrome.scripting.executeScript = async ({ func, args }) => {
    if (func.name !== 'reopenDraft') return [{ result: func.name === 'fill'
      ? { filled: true, saved: true, bodyText: '完整正文', imageCount: 0, steps: [] } : true }];
    const result = await runInNewContext(`(${func.toString()})(title)`, {
      title: args[0], setTimeout(fn) { fn(); },
      document: {
        querySelectorAll(sel) {
          if (sel === 'app-header div,app-header span') return [{ textContent: '我的文章', click() { opened = true; } }];
          assert.equal(sel, 'app-article-list .draft-container .item');
          assert.equal(opened, true);
          return [{
            querySelector(sel) {
              if (sel === '.title') return { textContent: article.title };
              assert.equal(sel, '.edit');
              return { click() { edited = true; } };
            },
          }];
        },
      },
    });
    return [{ result }];
  };
  await zsxq.publish(article);
  assert.equal(edited, true);
});

test('知识星球草稿回跳重新打开服务器记录，不点击保存或发布', async () => {
  const calls = browser();
  await zsxq.openDraft({ url: 'https://wx.zsxq.com/article?groupId=123', draftTitle: article.title });
  assert.ok(calls.some(([name]) => name === 'reopenDraft'));
  assert.equal(calls.some(([name]) => name === 'fill'), false);
});

test('知识星球草稿回跳拒绝无效记录或外站地址', async () => {
  const calls = browser();
  await assert.rejects(zsxq.openDraft({ url: 'https://example.com/', draftTitle: article.title }), /记录不完整/);
  await assert.rejects(zsxq.openDraft({ url: 'https://wx.zsxq.com/article?groupId=123' }), /记录不完整/);
  assert.equal(calls.length, 0);
});

test('知识星球移除不可用外链图片，保留图片前后文字并提示', async () => {
  const calls = browser();
  const result = await zsxq.publish({
    ...article, html: '<p>前文</p><img src="https://example.com/i.png"><p>后文</p>', images: ['https://example.com/i.png'],
  });
  assert.equal(calls.find(([name]) => name === 'fill')[1].html, '<p>前文</p><p>后文</p>');
  assert.match(result.note, /已移除 1 张图，请手动上传/);
  assert.equal(result.draftTitle, article.title);
});
