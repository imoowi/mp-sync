import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hashnodeApi as hashnode } from '../adapters/hashnode.js';

const pub = 'a'.repeat(24);
const id = 'b'.repeat(24);
const article = { title: 'Hashnode 测试', markdown: '## 标题\n\n**正文**\n\n```js\nconst a = 1;\n```', images: [] };
const draft = { id, title: article.title, content: { markdown: article.markdown }, author: { id: 'u1' }, publication: { id: pub } };
const account = { me: { id: 'u1', username: 'tester' }, publication: { id: pub, title: 'Test Blog' } };
function setup(respond, config = { token: 'TOKEN', publicationId: pub }) {
  const calls = [];
  globalThis.chrome = { storage: { local: { get: async () => ({ platformConfig: { hashnode: config } }) } } };
  globalThis.fetch = async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push({ url, init, body });
    return { ok: true, status: 200, json: async () => respond(body, calls.length) };
  };
  return calls;
}
const response = ({ query }) => ({ data: query.includes('VerifyAccount') ? account :
  query.includes('SaveDraft') ? { createDraft: { draft }, updateDraft: { draft } } : { draft } });

test('Hashnode 未配置或博客 ID 无效：提供配置入口，不发送请求', async () => {
  for (const config of [{}, { token: '   ', publicationId: pub }, { token: 'T', publicationId: '../bad' }]) {
    const calls = setup(response, config);
    assert.equal((await hashnode.checkLogin()).needsConfig, true);
    await assert.rejects(hashnode.publish(article), (e) => e.notConfigured);
    assert.equal(calls.length, 0);
  }
});

test('Hashnode 验证实际账号和目标博客，新版入口使用 Bearer 且不携带 Cookie', async () => {
  const calls = setup(response, { token: ' Bearer TOKEN ', publicationId: pub });
  assert.equal((await hashnode.checkLogin()).name, 'tester');
  assert.equal(calls[0].url, 'https://gql-beta.hashnode.com/');
  assert.equal(calls[0].init.headers.Authorization, 'Bearer TOKEN');
  assert.equal(calls[0].init.credentials, 'omit');
  assert.equal(calls[0].init.redirect, 'error');
});

test('Hashnode 创建后独立回读全文；只使用草稿 mutation，不发布', async () => {
  const calls = setup(response);
  const result = await hashnode.publish(article);
  assert.equal(result.id, id);
  assert.equal(result.url, `https://hashnode.com/draft/${id}`);
  assert.equal(result.updated, false);
  assert.equal(calls.length, 3);
  assert.deepEqual(calls[1].body.variables.i, { title: article.title, contentMarkdown: article.markdown, publicationId: pub });
  assert.ok(calls[2].body.query.includes('ReadDraft'));
  assert.ok(calls.every(({ body }) => !/publishPost|publishDraft|submitDraft/.test(body.query)));
});

test('Hashnode 再次同步更新同一草稿，不重复创建，不修改博客或作者', async () => {
  const calls = setup(response);
  assert.equal((await hashnode.publish(article, { id })).updated, true);
  assert.equal(calls.length, 4);
  assert.ok(calls[1].body.query.includes('ReadDraft'));
  assert.ok(calls[2].body.query.includes('updateDraft'));
  assert.deepEqual(calls[2].body.variables.i, { draftId: id, title: article.title, contentMarkdown: article.markdown });
});

test('Hashnode 已删除或已发布、他人草稿、其他博客、定时或审核草稿禁止更新', async () => {
  for (const old of [null, { ...draft, author: { id: 'other' } }, { ...draft, publication: { id: 'c'.repeat(24) } },
    { ...draft, scheduledDate: '2027-01-01' }, { ...draft, isSubmittedForReview: true }]) {
    const calls = setup(({ query }) => ({ data: query.includes('VerifyAccount') ? account : { draft: old } }));
    await assert.rejects(hashnode.publish(article, { id }), /草稿|更新/);
    assert.ok(calls.every(({ body }) => !body.query.includes('mutation')));
  }
});

test('Hashnode 空内容或无效草稿 ID 在请求前拦截', async () => {
  const calls = setup(response);
  await assert.rejects(hashnode.publish({ ...article, markdown: ' ' }), /不能为空/);
  await assert.rejects(hashnode.publish(article, { id: '../bad' }), /ID 无效/);
  assert.equal(calls.length, 0);
});

test('Hashnode 保存返回错误 ID、正文丢失、标题不符均不误报成功', async () => {
  for (const failure of ['id', 'body', 'title']) {
    setup(({ query }) => {
      if (query.includes('VerifyAccount')) return { data: account };
      if (query.includes('SaveDraft')) return { data: { createDraft: { draft: failure === 'id' ? {} : draft } } };
      return { data: { draft: { ...draft, ...(failure === 'body' ? { content: { markdown: '' } } : {}),
        ...(failure === 'title' ? { title: 'wrong' } : {}) } } };
    });
    await assert.rejects(hashnode.publish(article), /未确认同步成功/);
  }
});

test('Hashnode 认证错误提供设置入口，Pro限制和无权限不重试、不泄露令牌', async () => {
  for (const error of [
    { extensions: { code: 'UNAUTHENTICATED' } },
    { message: 'Publication does not have an active Pro plan TOKEN', extensions: { code: 'FORBIDDEN' } },
    { extensions: { code: 'FORBIDDEN' } },
    { extensions: { code: 'NOT_FOUND' } },
    { message: 'arbitrary TOKEN' },
  ]) {
    const calls = setup(() => ({ errors: [error], data: account }));
    await assert.rejects(hashnode.publish(article), (e) => {
      assert.ok(!e.message.includes('TOKEN'));
      if (error.extensions?.code === 'UNAUTHENTICATED') assert.equal(e.notConfigured, true);
      if (error.message?.includes('Pro plan')) assert.match(e.message, /Pro/);
      return true;
    });
    assert.equal(calls.length, 1);
    const user = await hashnode.checkLogin();
    assert.ok(user.needsConfig || user.loginUnknown);
  }
});

test('Hashnode HTTP失败、超时、格式异常均不误报成功', async () => {
  for (const status of [401, 429, 500]) {
    setup(response);
    globalThis.fetch = async () => ({ ok: false, status });
    await assert.rejects(hashnode.publish(article));
  }
  setup(response);
  globalThis.fetch = async () => { throw new Error('TOKEN'); };
  await assert.rejects(hashnode.publish(article), /先检查草稿箱/);
  setup(() => ({}));
  await assert.rejects(hashnode.publish(article), /数据异常/);
});
