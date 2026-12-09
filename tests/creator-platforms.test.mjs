import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';
import { readInTab, runInTab } from '../lib/tab.js';
import dayu from '../adapters/dayu.js';
import yidian from '../adapters/yidian.js';
import qie from '../adapters/qie.js';

const article = { title: '测试草稿文章标题', html: '<p>完整正文</p>', markdown: '完整正文', images: [] };
function browser(respond) {
  const calls = [];
  let url;
  globalThis.chrome = {
    tabs: {
      create: async (opts) => { url = opts.url; return { id: 1, url }; },
      get: async () => ({ id: 1, url, status: 'complete' }),
      reload: async () => {},
      update: async (_id, opts) => { url = opts.url; },
      onUpdated: { addListener() {}, removeListener() {} },
    },
    scripting: { executeScript: async ({ func, args }) => {
      calls.push([func.name, args[0]]);
      return [{ result: await respond(func, args[0]) }];
    } },
  };
  return calls;
}

test('只读探测在页面跳转后最多重试三次，保存脚本绝不重试', async () => {
  let count = 0;
  browser(() => { if (++count < 3) throw new Error('Frame with ID 0 was removed.'); return true; });
  assert.equal(await readInTab(1, function probe() {}), true);
  assert.equal(count, 3);
  count = 0;
  await assert.rejects(runInTab(1, function save() {}), /Frame/);
  assert.equal(count, 1);
  count = 0;
  browser(() => { count++; throw new Error('Frame with ID 0 was removed.'); });
  await assert.rejects(readInTab(1, function probe() {}), /Frame/);
  assert.equal(count, 3);
});
test('大鱼号审核中：明确报权限限制，不调用填写脚本', async () => {
  const calls = browser(() => ({ blocked: '您的入驻资料正在审核中，写文章功能暂未开通。' }));
  await assert.rejects(dayu.publish(article), /您的入驻资料正在审核中/);
  assert.ok(!calls.some(([name]) => name === 'fill'));
});

test('大鱼号填写标题和 UEditor 正文后立即完成，不保存也不检查草稿', async () => {
  const calls = browser((func, arg) => {
    if (func.name === 'readCreatorPage') return { ready: true };
    if (func.name === 'fill') return {
      filled: true,
      saved: false,
      bodyText: '完整正文',
      imageCount: 0,
      steps: ['已填标题', '已填正文'],
    };
    return null;
  });

  const result = await dayu.publish(article);
  const opts = calls.find(([name]) => name === 'fill')[1];
  assert.equal(opts.titleSel, 'input#title.article-write_box-title-input');
  assert.equal(opts.bodySel, 'iframe#ueditor_0');
  assert.equal(opts.saveSrc, '');
  assert.equal(opts.autoSaveSrc, '');
  assert.equal(opts.requireBlank, false);
  assert.equal(opts.verifySavedHtml, true);
  assert.equal(result.filledOnly, true);
  assert.match(result.note, /已填正文/);
  assert.ok(!calls.some(([name]) => ['verifyHtmlDraft', 'findServerDraft'].includes(name)));
});

test('一点号新版 MediumEditor 可填写，只保存草稿并刷新核对', async () => {
  const savedUrl = 'https://mp.yidianzixun.com/#/Writing/1154756155507840';
  const calls = browser((func) => {
    if (func.name === 'readCreatorPage') return { ready: true };
    if (func.name === 'fill') return { filled: true, saved: true, bodyText: '完整正文', imageCount: 0, steps: [] };
    if (func.name === 'findServerDraft') return savedUrl;
    if (func.name === 'verifyHtmlDraft') return true;
    if (func.name === 'verifyCoverDraft') return true;
    return null;
  });
  const result = await yidian.publish(article);
  const opts = calls.find(([name]) => name === 'fill')[1];
  assert.equal(opts.titleSel, 'input.post-title.input, input[placeholder^="标题(5-64个字)"]');
  assert.equal(opts.bodySel, 'div.editor-content.medium-editor-element[contenteditable="true"], [contenteditable="true"][data-placeholder="请输入正文"]');
  assert.equal(opts.saveSrc, '^存草稿$');
  assert.deepEqual(opts.saveEnterSrc, ['^无需声明$']);
  assert.equal(opts.requireCover, true);
  assert.equal(opts.coverVue, true);
  assert.equal(opts.verifySavedCover, true);
  assert.equal(result.url, savedUrl);
  assert.match(result.note, /核对草稿正文/);
  assert.match(result.note, /核对草稿封面/);
});

test('企鹅号新版入口、单图封面，点击存草稿即完成', async () => {
  const calls = browser((func) => {
    if (func.name === 'readCreatorPage') return { ready: true };
    if (func.name === 'fill') return {
      filled: true, saved: true, bodyText: '完整正文', imageCount: 0,
      steps: ['已点击存草稿'],
    };
    return null;
  });
  const result = await qie.publish(article);
  const opts = calls.find(([name]) => name === 'fill')[1];
  assert.equal(opts.bodySel, '.ProseMirror[data-exeditor-root]');
  assert.match(opts.titleSel, /data-placeholder/);
  assert.equal(opts.saveSrc, '^存草稿$');
  assert.deepEqual(opts.saveEnterSrc, ['^添加内容自主声明$', '^个人观点，仅供参考$', '^确认$']);
  assert.equal(opts.saveReadySrc, '^作者声明：个人观点，仅供参考$');
  assert.equal(opts.requireBlank, true);
  assert.equal(opts.requireCover, true);
  assert.deepEqual(opts.coverEntrySel, ['button[class*="addCoverBtn"]']);
  assert.equal(opts.coverPresentSrc, '^更换$');
  assert.deepEqual(opts.coverClickSrc, ['^本地上传$', '^上传图片$']);
  assert.equal(opts.coverCaptureClick, true);
  assert.equal(result.url, 'https://om.qq.com/main/creation/article');
  assert.match(result.note, /已点击存草稿/);
  assert.ok(!calls.some(([name]) => ['findServerDraft', 'verifyHtmlDraft'].includes(name)));
});

test('企鹅号没有实际点击存草稿时不报成功', async () => {
  const calls = browser((func) => {
    if (func.name === 'readCreatorPage') return { ready: true };
    if (func.name === 'fill') return {
      filled: true, saved: false, bodyText: '完整正文', imageCount: 0,
      steps: ['未找到存草稿按钮，请手动保存'],
    };
    return null;
  });
  await assert.rejects(qie.publish(article), /未确认正文填写和草稿保存/);
  assert.ok(!calls.some(([name]) => ['findServerDraft', 'verifyHtmlDraft'].includes(name)));
});
