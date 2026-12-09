import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setPageStatus, openTab } from '../lib/tab.js';

test('页面状态：向同步标签页发送平台、步骤、进度和最终状态', async () => {
  const sent = [];
  globalThis.chrome = {
    tabs: { sendMessage: async (tabId, message) => sent.push([tabId, message]) },
  };
  const status = {
    platform: '掘金',
    state: 'working',
    progress: 38,
    message: '正在填写标题和正文…',
    detail: '请不要关闭页面',
  };
  assert.equal(await setPageStatus(7, status), true);
  assert.deepEqual(sent, [[7, { type: 'mpSyncStatus', status }]]);
});

test('页面状态：openTab 在页面完成后发送初始进度', async () => {
  const sent = [];
  globalThis.chrome = {
    tabs: {
      create: async (options) => ({ id: 9, url: options.url, status: 'complete' }),
      get: async () => ({ id: 9, url: 'https://example.com/editor', status: 'complete' }),
      sendMessage: async (tabId, message) => sent.push([tabId, message]),
      onUpdated: { addListener() {}, removeListener() {} },
    },
  };
  const tab = await openTab('https://example.com/editor', {
    active: true,
    status: { platform: '测试平台', state: 'working', progress: 5, message: '正在打开页面…' },
  });
  assert.equal(tab.id, 9);
  assert.equal(sent.length, 1);
  assert.equal(sent[0][1].status.platform, '测试平台');
  assert.equal(sent[0][1].status.progress, 5);
});

test('页面状态：消息失败时使用脚本注入兜底', async () => {
  const injected = [];
  globalThis.chrome = {
    tabs: {
      sendMessage: async () => { throw new Error('Receiving end does not exist'); },
      get: async () => ({ id: 9, status: 'complete' }),
    },
    scripting: {
      executeScript: async ({ func, args }) => {
        injected.push([func.name, args[0]]);
        return [{ result: true }];
      },
    },
  };
  assert.equal(await setPageStatus(9, { message: '进度兜底' }), true);
  assert.equal(injected[0][0], 'showPageStatus');
  assert.equal(injected[0][1].message, '进度兜底');
});

test('页面状态：不可注入时返回 false，不影响同步流程', async () => {
  globalThis.chrome = { tabs: {} };
  assert.equal(await setPageStatus(1, { message: '测试' }), false);
});
