import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loginFromPage, readPageLogin } from '../lib/page-login.js';

test('网页退出登录标记确认登录，不读取 Cookie 或 localStorage', async () => {
  globalThis.document = {
    querySelectorAll: () => [{ textContent: '退出登录' }],
    querySelector: () => null,
  };
  const result = await readPageLogin({ logoutText: '退出登录', timeout: 0 });
  assert.equal(result.loggedIn, true);
  assert.equal(result.name, '已登录');
});

test('可见登录表单才确认未登录，未知页面不会误报', async () => {
  globalThis.document = {
    querySelectorAll: () => [],
    querySelector: () => ({ getClientRects: () => [1] }),
  };
  assert.equal(await readPageLogin({ loggedOutSel: 'form input[type=password]', timeout: 0 }), null);
  document.querySelector = () => null;
  assert.equal(await readPageLogin({ loggedOutSel: 'form input[type=password]', timeout: 0 }), undefined);
});

test('已打开平台页有登录标记时无需临时开页', async () => {
  globalThis.chrome = {
    tabs: { query: async () => [{ id: 1, status: 'complete' }], create: () => { throw new Error('不应开页'); } },
    scripting: { executeScript: async () => [{ result: { name: '已登录', loggedIn: true } }] },
  };
  assert.equal((await loginFromPage({ urls: ['https://developer.aliyun.com/*'], probeUrl: 'https://developer.aliyun.com/' })).loggedIn, true);
});

test('页面加载或注入失败保留未知状态', async () => {
  globalThis.chrome = {
    tabs: {
      query: async () => [{ id: 1, status: 'complete' }],
      create: async () => { throw new Error('网络错误'); },
    },
    scripting: { executeScript: async () => { throw new Error('注入失败'); } },
  };
  assert.equal(await loginFromPage({ urls: ['https://i.cnblogs.com/*'], probeUrl: 'https://i.cnblogs.com/' }), undefined);
});

test('不提供探测地址时只读取已打开页面，不新开标签页', async () => {
  globalThis.chrome = {
    tabs: {
      query: async () => [{ id: 1, status: 'complete' }],
      create: () => { throw new Error('不应新开页面'); },
    },
    scripting: {
      executeScript: async () => [{ result: { name: '已登录', loggedIn: true } }],
    },
  };
  const result = await loginFromPage({
    urls: ['https://medium.com/*'],
    probeUrl: null,
    loggedInSel: '[contenteditable="true"]',
  });
  assert.equal(result.loggedIn, true);
});
