import { test } from 'node:test';
import assert from 'node:assert/strict';
import toutiao from '../adapters/toutiao.js';

function browser(fillResult) {
  const calls = [];
  let url = '';
  globalThis.chrome = {
    tabs: {
      create: async (opts) => {
        url = opts.url;
        calls.push(['open', url]);
        return { id: 1, url, status: 'complete' };
      },
      get: async () => ({ id: 1, url, status: 'complete' }),
      onUpdated: { addListener() {}, removeListener() {} },
    },
    scripting: {
      executeScript: async ({ func, args }) => {
        calls.push([func.name, args[0]]);
        return [{ result: func.name === 'fill' ? fillResult : true }];
      },
    },
  };
  return calls;
}

test('今日头条只填写标题和正文，完成后立即结束', async () => {
  const calls = browser({
    filled: true, saved: false, bodyText: '正文', imageCount: 0,
    steps: ['已填标题', '已填正文'],
  });
  const result = await toutiao.publish({
    title: '今日头条纯填充测试',
    html: '<p>正文</p>',
    images: [],
  });
  const opts = calls.find(([name]) => name === 'fill')[1];

  assert.equal(result.filledOnly, true);
  assert.equal(opts.saveSrc, '');
  assert.equal(opts.autoSaveSrc, '');
  assert.deepEqual(opts.coverEntrySel, []);
  assert.deepEqual(opts.coverClickSrc, []);
  assert.equal(opts.cover, null);
  assert.equal(opts.requireCover, false);
  assert.match(result.note, /已填正文/);
});

test('今日头条标题或正文没有填写完整时不返回成功', async () => {
  browser({ filled: false, steps: ['保存前标题或正文校验失败，未执行保存'] });
  await assert.rejects(toutiao.publish({
    title: '今日头条填充失败测试',
    html: '<p>正文</p>',
    images: [],
  }), /正文校验失败/);
});
