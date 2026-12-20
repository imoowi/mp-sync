// 适配器行为测试：不依赖真实浏览器/网络的分支（chrome API 用桩替代）：node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import douyin from '../adapters/douyin.js';
import baijiahao from '../adapters/baijiahao.js';

function mockChrome(fillSteps) {
  const created = [];
  const fillOptions = [];
  const calls = [];
  let tabUrl = '';
  globalThis.chrome = {
    tabs: {
      create: async ({ url }) => {
        tabUrl = url;
        created.push(url);
        return { id: 999, url, status: 'complete' };
      },
      get: async () => ({ id: 999, url: tabUrl, status: 'complete' }),
      remove: async () => {},
      onUpdated: { addListener() {}, removeListener() {} },
    },
    scripting: {
      executeScript: async ({ func, args }) => {
        calls.push(func.name);
        if (func.name !== 'fill') throw new Error(`不应执行 ${func.name}`);
        fillOptions.push(args[0]);
        const steps = fillSteps ? [...fillSteps] : ['已填标题', '已填正文'];
        if (!fillSteps && args[0].cover) steps.push('已选中封面');
        return [{ result: { filled: true, saved: false, steps } }];
      },
    },
  };
  created.fillOptions = fillOptions;
  created.calls = calls;
  return created;
}

const image = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

test('抖音：所有形式都只填写并上传图片，停留在当前发布页，不保存草稿或发布', async () => {
  let created = mockChrome();
  const withImages = await douyin.publish({
    title: '每日一Go-MySQL-17', html: '<p>正文</p>', images: [image, image],
  });
  assert.match(created[0], /default-tab=3/, '有图时应打开发布图文');
  assert.match(withImages.note, /抖音图文/);
  assert.match(withImages.note, /上传图片/);
  assert.match(withImages.note, /当前发布页/);
  assert.match(withImages.note, /点击发布/);
  assert.doesNotMatch(withImages.note, /存草稿|保存草稿|暂存离开/);
  assert.equal(withImages.filledOnly, true);
  assert.equal(created.fillOptions[0].saveSrc, '');
  assert.equal(created.fillOptions[0].autoSaveSrc, '');
  assert.equal(created.fillOptions[0].images.length, 2, '应先上传正文图片');
  assert.equal(withImages.url, created[0], '应返回当前编辑标签页');
  assert.deepEqual(created.calls, ['fill'], '填完后不应再触发保存、跳转或核对');

  created = mockChrome();
  const noImages = await douyin.publish({ title: '每日一Go-MySQL-17', html: '<p>正文</p>', images: [] });
  assert.match(created[0], /content\/post\/article/, '无图时应直接打开发布文章编辑器');
  assert.doesNotMatch(created[0], /content\/upload/, '不能停在发布页的视频/图文 tab');
  assert.match(noImages.note, /文章/);
  assert.match(noImages.note, /没有可用封面/);
  assert.match(noImages.note, /自行发布/);
  assert.doesNotMatch(noImages.note, /存草稿|保存草稿|暂存离开/);
  assert.equal(noImages.filledOnly, true);
  assert.equal(created.fillOptions[0].saveSrc, '');
  assert.equal(created.fillOptions[0].cover, null);
  assert.equal(noImages.url, created[0]);
  assert.deepEqual(created.calls, ['fill']);

  created = mockChrome();
  const withCover = await douyin.publish({
    title: '每日一Go-MySQL-17',
    html: '<p>正文</p>',
    images: [],
    cover: image,
  });
  assert.equal(created.fillOptions[0].saveSrc, '');
  assert.equal(created.fillOptions[0].coverCaptureClick, true);
  assert.deepEqual(created.fillOptions[0].coverClickSrc, ['^点击上传封面图$']);
  assert.match(withCover.note, /上传封面/);
  assert.match(withCover.note, /点击发布/);
  assert.doesNotMatch(withCover.note, /存草稿|保存草稿|暂存离开|打开草稿/);
  assert.equal(withCover.filledOnly, true);
  assert.equal(withCover.url, created[0], '有封面时也应停在文章编辑页');
  assert.doesNotMatch(withCover.url, /creation_id=/, '不应跳回草稿入口');
  assert.deepEqual(created.calls, ['fill'], '填完后不应再点击保存或继续编辑');
});

test('抖音：文章封面未确认上传成功时不误报', async () => {
  mockChrome(['已填标题', '已填正文', '封面未能自动设置（未找到封面上传入口），请手动设置']);
  const result = await douyin.publish({
    title: '每日一Go-MySQL-17',
    html: '<p>正文</p>',
    images: [],
    cover: image,
  });
  assert.equal(result.filledOnly, true);
  assert.match(result.note, /封面未能自动上传/);
  assert.doesNotMatch(result.note, /并上传封面/);
});

test('抖音：文章标题按 30 字截断，图文标题按 55 字截断', async () => {
  const long = '标'.repeat(80);

  mockChrome();
  const article = await douyin.publish({ title: long, html: '<p>正文</p>', images: [] });
  assert.match(article.note, /标题超过 30 字，已截断/);

  mockChrome();
  const imageText = await douyin.publish({
    title: long, html: '<p>正文</p>', images: [image, image],
  });
  assert.match(imageText.note, /标题超过 55 字，已截断/);
});

test('百家号：填写正文并上传封面后停留在当前编辑页，不点击存草稿或发布', async () => {
  const created = mockChrome();
  const result = await baijiahao.publish({
    title: '百家号手动发布测试',
    html: '<p>正文</p><pre><code class="language-js">const a = 1 &lt; 2;</code></pre>',
    cover: image,
    images: [],
  });
  const opts = created.fillOptions[0];
  assert.match(created[0], /baijiahao\.baidu\.com\/builder\/rc\/edit/);
  assert.equal(opts.saveSrc, '');
  assert.equal(opts.autoSaveSrc, '');
  assert.notEqual(opts.cover, null, '有封面时应先下载并准备上传');
  assert.equal(opts.coverCaptureClick, false);
  assert.ok(opts.coverClickSrc.some((src) => new RegExp(src).test('单图')));
  assert.ok(opts.coverClickSrc.some((src) => new RegExp(src).test('本地上传')));
  assert.match(opts.html, /data-bjh-box="codeBlock"/);
  assert.equal(result.filledOnly, true);
  assert.match(result.note, /百家号图文/);
  assert.match(result.note, /上传封面/);
  assert.match(result.note, /当前编辑页/);
  assert.match(result.note, /点击发布/);
  assert.doesNotMatch(result.note, /存草稿|保存草稿|草稿已保存/);
  assert.equal(result.url, created[0]);
  assert.deepEqual(created.calls, ['fill'], '填完后不应触发保存或跳转');
});

test('百家号：封面未确认选中或上传失败时不误报上传成功', async () => {
  for (const [step, expected] of [
    ['已提交封面图片，请检查封面是否更换', /已上传但未确认选中/],
    ['封面未能自动设置（未找到封面上传入口），请手动设置', /封面未能自动上传/],
  ]) {
    mockChrome(['已填标题', '已填正文', step]);
    const result = await baijiahao.publish({
      title: '百家号封面失败提示测试',
      html: '<p>正文</p>',
      cover: image,
      images: [],
    });
    assert.equal(result.filledOnly, true);
    assert.match(result.note, expected);
    assert.doesNotMatch(result.note, /并上传封面/);
  }
});
