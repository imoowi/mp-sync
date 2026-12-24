import { test } from 'node:test';
import assert from 'node:assert/strict';
import woshipm from '../adapters/woshipm.js';

const loggedInHtml = `<!doctype html><script>
var PURE = {"ajax_url":"https://www.woshipm.com/wp-admin/admin-ajax.php","nonce":"n","is_user_logged_in":"1","user_id":"1673115","jltoken":"token-123"};
</script>`;
const loggedOutHtml = `<!doctype html><script>
var PURE = {"ajax_url":"https://www.woshipm.com/wp-admin/admin-ajax.php","is_user_logged_in":""};
</script>`;
const article = {
  title: '人人都是产品经理保存测试',
  markdown: '正文内容',
  html: '<p>正文内容</p>',
  images: [],
};

function setup(html, draft = { post_id: 123, url: 'https://www.woshipm.com/new?post_id=123' }) {
  const calls = [];
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url, init });
    if (url === 'https://www.woshipm.com/new') {
      return { ok: true, text: async () => html };
    }
    if (url === 'https://www.woshipm.com/wp-admin/admin-ajax.php') {
      return { ok: true, text: async () => JSON.stringify(draft) };
    }
    throw new Error('unexpected ' + url);
  };
  return calls;
}

test('人人都是产品经理：从 /new 的 PURE 配置识别登录状态', async () => {
  let calls = setup(loggedInHtml);
  assert.deepEqual(await woshipm.checkLogin(), { name: '已登录' });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://www.woshipm.com/new');

  setup(loggedOutHtml);
  assert.equal(await woshipm.checkLogin(), null);
  assert.equal(woshipm.home, 'https://www.woshipm.com/new');
});

test('人人都是产品经理：使用新编辑器同款 add_draft 请求保存草稿', async () => {
  const calls = setup(loggedInHtml);
  const result = await woshipm.publish(article);
  assert.equal(result.id, '123');
  assert.equal(result.url, 'https://www.woshipm.com/new?post_id=123');

  const post = calls[1];
  assert.equal(post.url, 'https://www.woshipm.com/wp-admin/admin-ajax.php');
  assert.equal(post.init.method, 'POST');
  assert.equal(post.init.headers['X-Requested-With'], 'XMLHttpRequest');
  assert.equal(post.init.headers.Origin, 'https://www.woshipm.com');
  assert.equal(post.init.headers.Referer, 'https://www.woshipm.com/new');
  assert.equal(post.init.body.get('action'), 'add_draft');
  assert.equal(post.init.body.get('post_title'), article.title);
  assert.equal(post.init.body.get('post_content'), article.html);
});

test('人人都是产品经理：未登录时不发送草稿请求', async () => {
  const calls = setup(loggedOutHtml);
  await assert.rejects(woshipm.publish(article), (error) => error.notLoggedIn === true);
  assert.equal(calls.length, 1);
});
