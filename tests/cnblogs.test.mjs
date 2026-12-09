import { test } from 'node:test';
import assert from 'node:assert/strict';
import cnblogs from '../adapters/cnblogs.js';

function browser(fillResult) {
  const calls = [];
  let url = 'https://i.cnblogs.com/posts/edit';
  globalThis.chrome = {
    tabs: {
      create: async (opts) => {
        url = opts.url;
        calls.push(['open', url]);
        return { id: 1, url, status: 'complete' };
      },
      get: async () => ({ id: 1, url, status: 'complete' }),
      reload: async () => { calls.push(['reload']); },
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

const article = {
  title: '博客园保存测试',
  markdown: '正文内容',
  html: '<p>正文内容</p>',
  images: [],
};

test('博客园点击存为草稿后立即完成，不检查草稿 URL', async () => {
  const calls = browser({
    filled: true, saved: true, bodyText: '正文内容', imageCount: 0,
    steps: ['已填标题', '已填正文', '已点击存为草稿'],
  });
  const result = await cnblogs.publish(article);
  const opts = calls.find(([name]) => name === 'fill')[1];

  assert.equal(result.url, 'https://i.cnblogs.com/posts?cfg=512');
  assert.equal(result.filledOnly, false);
  assert.match(result.note, /已点击存为草稿/);
  assert.match(result.note, /posts\?cfg=512/);
  assert.equal(opts.saveSrc, '^存为草稿$');
  assert.equal(opts.savedUrlSrc, '');
  assert.ok(!calls.some(([name]) => name === 'reload'));
});

test('博客园没有实际点击存为草稿时不返回成功', async () => {
  browser({
    filled: true, saved: false, bodyText: '正文内容', imageCount: 0,
    steps: ['已填标题', '已填正文', '未找到存草稿按钮，请手动保存'],
  });
  await assert.rejects(cnblogs.publish(article), /未确认正文填写和草稿保存/);
});
