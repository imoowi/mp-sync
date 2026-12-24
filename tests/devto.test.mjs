import { test } from 'node:test';
import assert from 'node:assert/strict';
import devto from '../adapters/devto.js';

const article = {
  title: '测试 dev.to 草稿', markdown: '## 标题\n\n**正文**\n\n```js\nconst a = 1;\n```',
  summary: '描述', images: [],
};
const saved = {
  id: 42, title: article.title, body_markdown: article.markdown, published: false,
  path: '/tester/test-dev-to-draft', created_at: new Date().toISOString(),
};
function setup(respond, key = 'KEY') {
  const calls = [];
  globalThis.chrome = { storage: { local: { get: async () => ({ platformConfig: { devto: { apiKey: key } } }) } } };
  globalThis.fetch = async (url, init) => {
    calls.push({ url, init, body: init.body && JSON.parse(init.body) });
    const result = await respond(url, init, calls.length);
    if (result?.$http) {
      return {
        ok: result.$http.status >= 200 && result.$http.status < 300,
        status: result.$http.status,
        json: async () => result.$http.body,
      };
    }
    return { ok: true, status: 200, json: async () => result };
  };
  return calls;
}

function mockWebSession(state) {
  globalThis.chrome.tabs = {
    query: async () => [],
    create: async ({ url }) => ({ id: 999, url, status: 'complete' }),
    get: async () => ({ id: 999, url: 'https://dev.to/dashboard', status: 'complete' }),
    remove: async () => {},
    onUpdated: { addListener() {}, removeListener() {} },
  };
  globalThis.chrome.scripting = {
    executeScript: async () => [{ result: state }],
  };
}

test('dev.to 缺少 API Key 不发送 API 请求，网页状态未知时显示待确认', async () => {
  for (const key of ['', '   ']) {
    const calls = setup(() => { throw new Error('不应请求'); }, key);
    const user = await devto.checkLogin();
    assert.equal(user.loginUnknown, true);
    assert.equal(user.needsApiKey, true);
    await assert.rejects(devto.publish(article), (e) => e.notConfigured === true);
    assert.equal(calls.length, 0);
  }
});

test('dev.to 无 API Key 时可通过浏览器网页会话检测登录', async () => {
  const calls = setup(() => { throw new Error('不应请求 API'); }, '');
  mockWebSession({ name: '已登录', accountName: '', loggedIn: true });
  const user = await devto.checkLogin();
  assert.equal(user.name, '网页已登录');
  assert.equal(user.webSession, true);
  assert.equal(user.loggedIn, true);
  assert.equal(user.needsApiKey, true);
  assert.equal(user.apiKeyInvalid, undefined);
  assert.equal(calls.length, 0);
});

test('dev.to 网页明确未登录时返回 null', async () => {
  setup(() => { throw new Error('不应请求 API'); }, '');
  mockWebSession(null);
  assert.equal(await devto.checkLogin(), null);
});

test('dev.to API Key 无效但网页已登录时保留网页登录状态并提示更新 Key', async () => {
  setup(() => ({ $http: { status: 401, body: { error: 'unauthorized' } } }), 'BAD');
  mockWebSession({ name: '已登录', accountName: '', loggedIn: true });
  const user = await devto.checkLogin();
  assert.equal(user.name, '网页已登录');
  assert.equal(user.webSession, true);
  assert.equal(user.needsApiKey, true);
  assert.equal(user.apiKeyInvalid, true);
});

test('dev.to 通过 users/me 确认令牌对应账号，不把填写令牌当成已登录', async () => {
  const calls = setup(() => ({ id: 9, username: 'tester', name: '测试用户' }), ' KEY ');
  const user = await devto.checkLogin();
  assert.equal(user.name, 'tester');
  assert.equal(calls[0].url, 'https://dev.to/api/users/me');
  assert.equal(calls[0].init.headers['api-key'], 'KEY');
  assert.equal(calls[0].init.credentials, 'omit');
  assert.equal(calls[0].init.redirect, 'error');
});

test('dev.to 创建成功后直接完成，返回当前草稿编辑页，不二次回读', async () => {
  const calls = setup((url) => url.includes('/me/unpublished') ? [saved] : saved);
  const result = await devto.publish(article);
  assert.equal(result.id, 42);
  assert.equal(result.url, 'https://dev.to/tester/test-dev-to-draft/edit');
  assert.equal(result.updated, false);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].init.method, 'POST');
  assert.equal(calls[0].body.article.published, false);
  assert.equal(calls[0].body.article.body_markdown, article.markdown);
  assert.match(result.note, /保存完成即结束/);
  assert.doesNotMatch(result.note, /图片/);
});

test('dev.to 更新前确认自己未发布的草稿，更新成功即结束', async () => {
  const calls = setup((url) => url.includes('/me/unpublished') ? [saved] : saved);
  const result = await devto.publish(article, { id: 42 });
  assert.equal(result.updated, true);
  assert.equal(result.url, 'https://dev.to/tester/test-dev-to-draft/edit');
  assert.equal(calls[0].init.method, 'GET');
  assert.equal(calls[1].init.method, 'PUT');
  assert.equal(calls[1].body.article.published, false);
  assert.equal(calls.length, 2);
});

test('dev.to 旧稿已发布、已删除或他人文章：不更新也不新建', async () => {
  for (const list of [[], [{ ...saved, published: true }], [{ ...saved, id: 99 }]]) {
    const calls = setup(() => list);
    await assert.rejects(devto.publish(article, { id: 42 }), /未执行更新/);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].init.method, 'GET');
  }
});

test('dev.to 非法 ID 和空文章在发送写请求前拦截', async () => {
  const calls = setup(() => { throw new Error('不应请求'); });
  for (const id of ['../users/me', 0, -1, NaN, '9007199254740992']) {
    await assert.rejects(devto.publish(article, { id }), /ID 无效/);
  }
  await assert.rejects(devto.publish({ ...article, title: '' }), /不能为空/);
  await assert.rejects(devto.publish({ ...article, markdown: ' ' }), /不能为空/);
  assert.equal(calls.length, 0);
});

test('dev.to 草稿分页查找，不误把第一页找不到当作文章已发布', async () => {
  let lists = 0;
  const calls = setup((url) => {
    if (!url.includes('/me/unpublished')) return saved;
    lists++;
    return lists === 1 ? Array.from({ length: 100 }, (_, i) => ({ id: 1000 + i })) : [saved];
  });
  await devto.publish(article, { id: 42 });
  assert.ok(calls[1].url.endsWith('page=2'));
  assert.equal(calls[2].init.method, 'PUT');
});

test('dev.to 保存响应异常或更新 ID 不一致均不返回成功', async () => {
  setup((url, init) => init.method === 'POST' ? {} : saved);
  await assert.rejects(devto.publish(article), /未返回正确草稿 ID/);
  setup((url, init) => url.includes('/me/unpublished') ? [saved] : { ...saved, id: 43 });
  await assert.rejects(devto.publish(article, { id: 42 }), /未返回正确草稿 ID/);
});

test('dev.to 遇到近期同标题同正文草稿时直接复用，不重复创建', async () => {
  const calls = setup((url, init) => {
    if (init.method === 'POST') {
      return { $http: { status: 422, body: { error: 'Title has already been used in the last five minutes' } } };
    }
    if (url.includes('/me/unpublished')) return [saved];
    throw new Error('不应发送其他请求');
  });
  const result = await devto.publish(article);
  assert.equal(result.id, 42);
  assert.equal(result.url, 'https://dev.to/tester/test-dev-to-draft/edit');
  assert.equal(result.updated, false);
  assert.match(result.note, /直接复用/);
  assert.deepEqual(calls.map(({ init }) => init.method), ['POST', 'GET']);
});

test('dev.to 同标题冲突但无法比对正文时安全返回现有草稿，不覆盖', async () => {
  const differentBody = { ...saved, body_markdown: '另一篇近期草稿' };
  setup((url, init) => {
    if (init.method === 'POST') {
      return { $http: { status: 422, body: { error: 'Title has already been used in the last five minutes' } } };
    }
    return [differentBody];
  });
  const result = await devto.publish(article);
  assert.equal(result.id, 42);
  assert.equal(result.url, 'https://dev.to/tester/test-dev-to-draft/edit');
  assert.match(result.note, /未覆盖/);
});

test('dev.to HTTP 错误及网络失败不泄露 API Key，并返回配置或重试提示', async () => {
  for (const status of [401, 403, 422, 429, 500]) {
    setup(() => ({}));
    globalThis.fetch = async () => ({ ok: false, status });
    await assert.rejects(devto.publish(article), (error) => {
      assert.ok(!error.message.includes('KEY'));
      if ([401, 403].includes(status)) assert.equal(error.notConfigured, true);
      if (status === 429) assert.match(error.message, /过于频繁/);
      return true;
    });
    if (status === 401) assert.equal((await devto.checkLogin()).needsConfig, true);
  }
  setup(() => { throw new Error('network KEY'); });
  const user = await devto.checkLogin();
  assert.equal(user.loginUnknown, true);
  assert.ok(!user.availability.includes('KEY'));
  await assert.rejects(devto.publish(article), /先检查草稿箱/);
});
