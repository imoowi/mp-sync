// 新增平台测试：API 类用 fetch 桩校验请求，填充类校验打开的地址和注册信息
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import devto from '../adapters/devto.js';
import { hashnodeApi as hashnode } from '../adapters/hashnode.js';
import { notionApi as notion } from '../adapters/notion.js';
import { yuqueApi as yuque } from '../adapters/yuque.js';
import infoq from '../adapters/infoq.js';

const article = { title: '标题', summary: '摘要', html: '<p>正文</p>', markdown: '# 大标题\n\n段落\n\n- 项\n\n```\ncode\n```\n\n![图](https://a.com/x.png)', images: [], cover: '' };
let calls;

function setup(config, respond) {
  calls = [];
  globalThis.chrome = { storage: { local: { get: async () => ({ platformConfig: config }) } } };
  globalThis.fetch = async (url, init) => {
    calls.push({ url, init, body: init.body && JSON.parse(init.body) });
    return { ok: true, json: async () => respond(url), text: async () => '' };
  };
}

beforeEach(() => { calls = []; });

test('未配置令牌：checkLogin 返回 null，publish 抛 notLoggedIn', async () => {
  for (const a of [devto, hashnode, notion, yuque]) {
    setup({}, () => ({}));
    if (a.id === 'hashnode') assert.equal((await a.checkLogin()).needsConfig, true);
    else if (a.id === 'devto') {
      const user = await a.checkLogin();
      assert.equal(user.loginUnknown, true);
      assert.equal(user.needsApiKey, true);
    }
    else assert.equal(await a.checkLogin(), null, a.id);
    await assert.rejects(a.publish(article), (e) => e.notLoggedIn === true, a.id);
    assert.equal(calls.length, 0, a.id + ' 未配置时不应发请求');
  }
});

test('dev.to：POST 草稿，published=false，带 api-key', async () => {
  const draft = { id: 7, title: article.title, body_markdown: article.markdown };
  setup({ devto: { apiKey: 'K' } }, (url) => url.includes('/me/unpublished') ? [draft] : draft);
  const r = await devto.publish(article);
  assert.equal(calls[0].url, 'https://dev.to/api/articles');
  assert.equal(calls[0].init.headers['api-key'], 'K');
  assert.equal(calls[0].body.article.published, false);
  assert.equal(calls[0].body.article.body_markdown, article.markdown);
  assert.equal(r.id, 7);
  await devto.publish(article, { id: 7 });
  assert.equal(calls[2].init.method, 'PUT', '确认仍为草稿后再次同步应更新');
});

test('Hashnode：GraphQL createDraft', async () => {
  const pub = 'a'.repeat(24);
  const id = 'b'.repeat(24);
  const draft = { id, title: article.title, content: { markdown: article.markdown }, author: { id: 'u1' }, publication: { id: pub } };
  setup({ hashnode: { token: 'T', publicationId: pub } }, () => ({ data: {
    me: { id: 'u1', username: 'tester' }, publication: { id: pub },
    createDraft: { draft }, draft,
  } }));
  const r = await hashnode.publish(article);
  assert.equal(calls[0].init.headers.Authorization, 'Bearer T');
  assert.equal(calls[1].body.variables.i.publicationId, pub);
  assert.equal(r.id, id);
  setup({ hashnode: { token: 'T', publicationId: pub } }, () => ({ errors: [{ message: '坏了' }] }));
  await assert.rejects(hashnode.publish(article), /GraphQL 请求失败/);
});

test('Notion：Markdown 转块，超过 100 块分批追加', async () => {
  setup({ notion: { token: 'N', parentId: 'pp' } }, () => ({ id: 'pg', url: 'https://notion.so/pg' }));
  await notion.publish(article);
  const types = calls[0].body.children.map((b) => b.type);
  assert.deepEqual(types, ['heading_1', 'paragraph', 'bulleted_list_item', 'code', 'image']);
  assert.equal(calls[0].body.parent.page_id, 'pp');

  setup({ notion: { token: 'N', parentId: 'pp' } }, () => ({ id: 'pg', url: 'u' }));
  const long = { ...article, markdown: Array.from({ length: 230 }, (_, i) => '段' + i).join('\n\n') };
  await notion.publish(long);
  assert.equal(calls.length, 3, '1 次建页 + 2 次追加');
  assert.equal(calls[0].body.children.length, 100);
  assert.equal(calls[2].body.children.length, 30);
});

test('语雀：私密 Markdown 文档', async () => {
  setup({ yuque: { token: 'Y', repo: 'u/r' } }, () => ({ data: { id: 1, slug: 's' } }));
  const r = await yuque.publish(article);
  assert.equal(calls[0].url, 'https://www.yuque.com/api/v2/repos/u/r/docs');
  assert.equal(calls[0].init.headers['X-Auth-Token'], 'Y');
  assert.equal(calls[0].body.public, 0);
  assert.equal(r.url, 'https://www.yuque.com/u/r/s');
});

const LOGIN = 'https://login.aliyun.com/passport/signin';

test('填充类平台：打开对应编辑器地址，未登录（跳转登录页）时抛 notLoggedIn', async () => {
  const names = ['cnblogs', 'tencentcloud', 'aliyun', 'huaweicloud', 'infoq', 'weibo', 'zsxq', 'netease', 'dayu', 'qie', 'yidian'];
  for (const n of names) {
    const a = (await import(`../adapters/${n}.js`)).default;
    assert.equal(a.id, n);
    assert.ok(a.name && a.home);
    globalThis.chrome = { cookies: { getAll: async () => [] } };
    globalThis.fetch = async () => ({ url: n === 'huaweicloud' ? 'https://bbs.huaweicloud.com/blogs/article' : 'https://example.com/editor' });
    if (n === 'tencentcloud') assert.equal(await a.checkLogin(), null);
    else if (['cnblogs', 'aliyun', 'huaweicloud', 'infoq', 'weibo', 'zsxq', 'netease', 'dayu', 'qie', 'yidian'].includes(n)) assert.equal((await a.checkLogin()).name, '登录状态待确认');
    else assert.equal((await a.checkLogin()).name, '打开后确认', n + ' 无法判断时不应误报未登录');
    const opened = [];
    globalThis.chrome = {
      storage: { local: { get: async () => ({}), set: async () => {} } },
      tabs: {
        query: async () => [{ url: 'https://wx.zsxq.com/group/12345' }],
        create: async ({ url }) => { opened.push(url); return { id: 1, url: LOGIN }; }, // 跳到登录页
        get: async () => ({ id: 1, url: LOGIN, status: 'complete' }),
        remove: async () => {},
        onUpdated: { addListener() {}, removeListener() {} },
      },
      scripting: { executeScript: async () => [{ result: { filled: true, steps: [] } }] },
    };
    await assert.rejects(a.publish({ ...article, title: '测试文章标题' }), (e) => e.notLoggedIn === true, `${n} 应识别为未登录`);
    assert.equal(opened.length, 1, n);
    assert.match(opened[0], /^https:\/\//, n);
  }
});

test('所有新平台都已注册、有官网链接、有 host 权限', async () => {
  const { readFileSync } = await import('node:fs');
  const bg = readFileSync(new URL('../background.js', import.meta.url), 'utf8');
  const popup = readFileSync(new URL('../popup/popup.js', import.meta.url), 'utf8');
  const manifest = JSON.parse(readFileSync(new URL('../manifest.json', import.meta.url), 'utf8'));
  const hosts = manifest.host_permissions.join(' ');
  const hostOf = { cnblogs: 'cnblogs.com', tencentcloud: 'tencent.com', aliyun: 'aliyun.com', huaweicloud: 'huaweicloud.com', infoq: 'infoq.cn', weibo: 'weibo.com', zsxq: 'zsxq.com', netease: '163.com', dayu: 'dayu.com', qie: 'om.qq.com', yidian: 'yidianzixun.com', devto: 'dev.to', hashnode: 'hashnode.com', notion: 'notion.so', yuque: 'yuque.com', medium: 'medium.com' };
  for (const [id, host] of Object.entries(hostOf)) {
    assert.ok(bg.includes(`adapters/${id}.js`), id + ' 未注册');
    assert.match(popup, new RegExp(`\\b${id}: 'https`), id + ' 缺官网链接');
    assert.ok(hosts.includes(host), id + ' 缺 host 权限');
  }
  assert.ok(!manifest.host_permissions.includes('https://*/*'), '固定 host 权限不应包含全站通配符');
  assert.deepEqual(manifest.optional_host_permissions, [
    'https://*/*', 'http://localhost/*', 'http://127.0.0.1/*',
  ], '可选权限仅用于用户主动配置的 AI 域名');
  assert.ok(manifest.options_page);
  assert.ok(readdirSync(new URL('../adapters', import.meta.url)).length >= 35);
});

test('InfoQ 暂时从同步平台列表隐藏，适配器仍保留', async () => {
  const { readFileSync } = await import('node:fs');
  const bg = readFileSync(new URL('../background.js', import.meta.url), 'utf8');
  assert.equal(infoq.id, 'infoq');
  assert.equal(infoq.hidden, true);
  assert.match(bg, /filter\(\(\{ hidden \}\) => !hidden\)/);
});

test('腾讯云开发者社区：按登录 Cookie 判断是否已登录', async () => {
  const a = (await import('../adapters/tencentcloud.js')).default;
  globalThis.fetch = async () => ({ url: 'https://cloud.tencent.com/developer' });
  globalThis.chrome = { cookies: { getAll: async () => [{ name: 'lang', value: 'zh' }] } };
  assert.equal(await a.checkLogin(), null, '只有访客 Cookie 不算登录');
  globalThis.chrome = { cookies: { getAll: async () => [{ name: 'skey', value: 'x' }] } };
  assert.equal((await a.checkLogin()).name, '已登录');
});

test('填充类平台通用登录检测：重定向到登录页 / 登录 Cookie', async () => {
  const a = (await import('../adapters/tencentcloud.js')).default;
  globalThis.chrome = { cookies: { getAll: async () => [{ name: 'skey', value: 'x' }] } };
  globalThis.fetch = async () => ({ url: 'https://cloud.tencent.com/login' });
  assert.equal(await a.checkLogin(), null, '被重定向到登录页');
  globalThis.fetch = async () => ({ url: 'https://cloud.tencent.com/developer/article/write-new' });
  assert.equal((await a.checkLogin()).name, '已登录', '有登录 Cookie');
  globalThis.chrome = { cookies: { getAll: async () => [{ name: 'lang', value: 'zh' }] } };
  assert.equal(await a.checkLogin(), null, '只有访客 Cookie 不算登录');
  const b = (await import('../adapters/cnblogs.js')).default;
  globalThis.chrome = { cookies: { getAll: async () => [{ name: 'sid', value: 'guest' }] } };
  assert.equal((await b.checkLogin()).name, '登录状态待确认', '页面探测失败不能误报已登录');
});
