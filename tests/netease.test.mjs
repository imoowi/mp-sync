import { test } from 'node:test';
import assert from 'node:assert/strict';
import netease from '../adapters/netease.js';
import { readCreatorPage } from '../lib/creator-page.js';
import { runInNewContext } from 'node:vm';

const article = { title: '网易号草稿测试标题', html: '<p>完整正文</p>', images: [] };
function browser(initialUrl, respond = () => true) {
  let url = initialUrl;
  const calls = [];
  globalThis.chrome = {
    tabs: {
      create: async (opts) => { calls.push(['open', opts.url]); return { id: 1, url }; },
      get: async () => ({ id: 1, url, status: 'complete' }),
      update: async (_id, opts) => { url = opts.url; calls.push(['navigate', url]); },
      reload: async () => { calls.push(['reload']); },
      onUpdated: { addListener() {}, removeListener() {} },
    },
    scripting: { executeScript: async ({ func, args }) => {
      calls.push([func.name, args[0]]);
      return [{ result: await respond(func, args[0]) }];
    } },
  };
  return calls;
}

test('网易号新版入口：未入驻时明确报错，不填充或发布', async () => {
  const calls = browser('https://mp.163.com/subscribe_v4/index.html#/layout/register', () => ({ blocked: '账号已登录，但尚未完成入驻' }));
  await assert.rejects(netease.publish(article), /账号已登录.*尚未完成入驻/);
  assert.equal(calls[0][1], 'https://mp.163.com/#/article-publish');
  assert.ok(!calls.some(([name]) => name === 'fill'));
});

test('网易号登录页明确报未登录', async () => {
  browser('https://mp.163.com/login.html', () => ({ login: true }));
  await assert.rejects(netease.publish(article), (error) => error.notLoggedIn === true);
});

test('网易号未知后台页面不会误报草稿同步成功或填充', async () => {
  const calls = browser('https://mp.163.com/#/home', () => ({ unavailable: true }));
  await assert.rejects(netease.publish(article), /未找到可用编辑器/);
  assert.ok(!calls.some(([name]) => name === 'fill'));
});

test('网易号填写完内容立即完成，不操作封面、不查草稿箱', async () => {
  const calls = browser('https://mp.163.com/#/article-publish', (func) => {
    if (func.name === 'readCreatorPage') return { ready: true };
    if (func.name === 'fill') return {
      filled: true, saved: false, bodyText: '完整正文', imageCount: 0,
      steps: ['已填标题', '已填正文'],
    };
    return true;
  });
  const result = await netease.publish(article);
  assert.equal(result.url, 'https://mp.163.com/#/article-publish');
  assert.equal(result.filledOnly, true);
  assert.match(result.note, /已填正文/);
  assert.ok(!calls.some(([name, url]) => name === 'navigate' && String(url).includes('draft-manage')));
  assert.ok(!calls.some(([name]) => ['reload', 'resolveSavedDraft', 'verifyHtmlDraft'].includes(name)));
  const opts = calls.find(([name]) => name === 'fill')[1];
  assert.equal(opts.requireBlank, true);
  assert.equal(opts.saveSrc, '');
  assert.equal(opts.autoSaveSrc, '');
  assert.equal(opts.bodySel, '#editor_wyh .public-DraftEditor-content');
  assert.equal(opts.cover, null);
  assert.equal(opts.coverModeOnly, false);
  assert.equal(opts.images.length, 0);
});

test('网易号正文没有填写完整时不返回成功', async () => {
  const calls = browser('https://mp.163.com/#/article-publish', (func) => {
    if (func.name === 'readCreatorPage') return { ready: true };
    if (func.name === 'fill') return { filled: false, steps: ['保存前标题或正文校验失败，未执行保存'] };
    return true;
  });
  await assert.rejects(netease.publish(article), /正文校验失败/);
  assert.ok(!calls.some(([name]) => ['reload', 'resolveSavedDraft', 'verifyHtmlDraft'].includes(name)));
});

test('平台权限探测：入驻和审核提示优先于编辑器，不修改页面', async () => {
  for (const blocked of ['您的媒体账号正在审核中', '您的入驻资料正在审核中，写文章功能暂未开通。']) {
    const result = await runInNewContext(`(${readCreatorPage.toString()})(opts)`, {
      opts: { blockedSrc: blocked, editorSel: '.editor', timeout: 0 },
      location: { href: 'https://example.com/editor' },
      document: { body: { innerText: blocked }, querySelector: () => ({}) },
    });
    assert.equal(result.blocked, blocked);
  }
});
