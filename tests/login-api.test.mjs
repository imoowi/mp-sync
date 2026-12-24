import { test } from 'node:test';
import assert from 'node:assert/strict';
import cnblogs from '../adapters/cnblogs.js';
import aliyun from '../adapters/aliyun.js';
import huawei from '../adapters/huaweicloud.js';
import infoq from '../adapters/infoq.js';
import weibo from '../adapters/weibo.js';
import zsxq from '../adapters/zsxq.js';
import netease from '../adapters/netease.js';
import dayu from '../adapters/dayu.js';
import qie from '../adapters/qie.js';
import yidian from '../adapters/yidian.js';
import yuque from '../adapters/yuque.js';
import hashnode from '../adapters/hashnode.js';
import notion from '../adapters/notion.js';
import medium from '../adapters/medium.js';

function response(body, { status = 200, url = '' } = {}) {
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  return {
    ok: status >= 200 && status < 300,
    status,
    url,
    text: async () => text,
    json: async () => typeof body === 'string' ? JSON.parse(body) : body,
  };
}

test('创作者平台使用接口或服务端注入状态判断登录', async () => {
  const checks = [
    [cnblogs, { blogSite: {
      title: '博客园用户', application: 'tester', loginName: 'tester',
    } }, 'https://i.cnblogs.com/api/settings'],
    [aliyun, { success: true, code: '200', data: { aliyunPK: '123' } }, 'https://developer.aliyun.com/developer/api/my/user/getUser'],
    [huawei, { nickName: '华为云用户' }, 'https://devdata.huaweicloud.com/rest/developer/fwdu/rest/developer/user/hdcommunityservice/v1/member/get-personal-info'],
    [infoq, { code: 0, data: { uid: 1, nickname: 'InfoQ 用户' } }, 'https://account.infoq.cn/account/user'],
    [weibo, `<script>window.__WB_GET_CONFIG=function(){return {config:JSON.parse('{"uid":123,"nick":"微博用户"}')}}</script>`, 'https://card.weibo.com/article/v5/editor'],
    [zsxq, { succeeded: true, resp_data: { user: { user_id: 1, name: '星球用户' } } }, 'https://api.zsxq.com/v2/users/self'],
    [netease, { code: 1, data: { wemediaId: 'W1', tname: '网易号用户' } }, 'https://mp.163.com/wemedia/navinfo.do'],
    [dayu, 'var globalConfig = {"isLogin":true,"wmid":"wm1","weMediaName":"大鱼号用户"};\nvar G = {};', 'https://mp.dayu.com/'],
    [qie, '<html>editor</html>', 'https://om.qq.com/main/creation/article'],
    [yidian, { code: 0, result: { viewSum: 1 } }, 'https://mp.yidianzixun.com/api/refact-get-main-data2'],
    [yuque, { data: { login: 'tester', name: '语雀用户' } }, 'https://www.yuque.com/api/mine'],
    [hashnode, { success: true, publications: [{
      _id: 'a'.repeat(24), author: 'b'.repeat(24),
      username: 'hashnode-user', title: 'Hashnode Blog', userRole: 'owner',
    }] }, 'https://hashnode.com/api/publications'],
    [notion, {
      'space-id': {
        notion_user: {
          'user-id': { value: { value: {
            id: 'user-id', name: 'Notion User',
            profile_photo: 'https://example.com/avatar.png',
          } } },
        },
      },
    }, 'https://app.notion.com/api/v3/getSpaces'],
    [medium, '', 'https://medium.com/me'],
  ];

  for (const [adapter, body, expectedUrl] of checks) {
    let called = '';
    globalThis.fetch = async (url) => {
      called = String(url);
      return response(body, {
        url: [qie, medium].includes(adapter)
          ? adapter === medium ? 'https://medium.com/@tester' : expectedUrl
          : undefined,
      });
    };
    const result = await adapter.checkLogin();
    assert.ok(result, `${adapter.id} 应确认登录`);
    assert.equal(called, expectedUrl, `${adapter.id} 应调用当前用户接口`);
  }
});

test('创作者平台不会把登录页、游客态或错误响应误报成已登录', async () => {
  const checks = [
    [cnblogs, { errors: ['Unauthorized'], type: 1 }, 401],
    [aliyun, { success: false, code: '40001', message: '用户未登录或登录已失效' }],
    [huawei, { error_code: 'HD.92010003', error_msg: 'token not found' }, 403],
    [infoq, { code: 401, data: {} }],
    [weibo, `<script>window.__WB_GET_CONFIG=function(){return {config:JSON.parse('{"uid":0,"nick":""}')}}</script>`],
    [zsxq, { succeeded: false }, 401],
    [netease, { code: 100021, msg: '未获取到登录信息' }],
    [dayu, 'var globalConfig = {"isLogin":false,"wmid":""};\nvar G = {};'],
    [qie, '<html>login</html>', 200, 'https://om.qq.com/userAuth/index'],
    [yidian, { code: 401, result: null }],
    [yuque, { message: 'unauthorized' }, 401],
    [hashnode, { success: false }, 401],
    [notion, { isNotionError: true, name: 'UnauthorizedError' }, 401],
    [medium, '', 200, 'https://medium.com/m/signin?operation=login'],
  ];

  for (const [adapter, body, status = 200, url = ''] of checks) {
    globalThis.fetch = async () => response(body, { status, url });
    assert.equal(await adapter.checkLogin(), null, `${adapter.id} 应确认未登录`);
  }
});

test('接口网络异常只返回待确认，不误报未登录', async () => {
  globalThis.fetch = async () => { throw new Error('network down'); };
  for (const adapter of [cnblogs, infoq, hashnode, notion, medium]) {
    const result = await adapter.checkLogin();
    assert.equal(result.loginUnknown, true);
    assert.match(result.name, /待确认/);
  }
});

test('Medium 的 Cloudflare 403 不会误报为未登录', async () => {
  globalThis.fetch = async () => response('Just a moment...', { status: 403 });
  const result = await medium.checkLogin();
  assert.equal(result.loginUnknown, true);
  assert.equal(result.name, '网页登录状态待确认');
});

test('Medium 后台接口被 Cloudflare 拦截时临时打开 /me 读取网页登录态', async () => {
  globalThis.fetch = async () => response('Just a moment...', { status: 403 });
  const calls = [];
  globalThis.chrome = {
    tabs: {
      query: async () => [],
      create: async ({ url }) => {
        calls.push(['create', url]);
        return { id: 12, status: 'complete', url: 'https://medium.com/@tester' };
      },
      get: async () => ({ id: 12, status: 'complete', url: 'https://medium.com/@tester' }),
      remove: async (id) => { calls.push(['remove', id]); },
      onUpdated: { addListener() {}, removeListener() {} },
    },
    scripting: {
      executeScript: async ({ world, target, args }) => {
        calls.push(['inject', world, target.tabId, args?.[0]?.loggedInSel]);
        return [{ result: { name: '已登录', accountName: '', loggedIn: true } }];
      },
    },
  };
  const result = await medium.checkLogin();
  assert.equal(result.name, '已登录');
  assert.equal(result.loggedIn, true);
  assert.deepEqual(calls, [
    ['create', 'https://medium.com/me'],
    ['inject', 'ISOLATED', 12, 'a[href^="/me/stories"], a[href^="/me/stats"], .postArticle-content[contenteditable="true"]'],
    ['remove', 12],
  ]);
});

test('知识星球接口偶发 401 时，从已打开页面补读当前账号', async () => {
  globalThis.fetch = async () => response({ succeeded: false, error: 'Unauthorized' }, { status: 401 });
  globalThis.chrome = {
    tabs: {
      query: async () => [{ id: 7, status: 'complete', url: 'https://wx.zsxq.com/group/123' }],
      create: () => { throw new Error('不应新开页面'); },
    },
    scripting: {
      executeScript: async () => [{ result: {
        name: '星球用户', loggedIn: true,
      } }],
    },
  };
  const result = await zsxq.checkLogin();
  assert.equal(result.name, '星球用户');
  assert.equal(result.loggedIn, true);
});

test('知识星球未打开页面时临时打开首页读取网页登录态', async () => {
  globalThis.fetch = async () => response({ succeeded: false, error: 'Unauthorized' }, { status: 401 });
  const calls = [];
  globalThis.chrome = {
    tabs: {
      query: async () => [],
      create: async ({ url }) => {
        calls.push(['create', url]);
        return { id: 9, status: 'complete', url: 'https://wx.zsxq.com/group/123' };
      },
      get: async () => ({ id: 9, status: 'complete', url: 'https://wx.zsxq.com/group/123' }),
      remove: async (id) => { calls.push(['remove', id]); },
      onUpdated: { addListener() {}, removeListener() {} },
    },
    scripting: {
      executeScript: async ({ world, target }) => {
        calls.push(['inject', world, target.tabId]);
        return [{ result: { name: '星球用户', loggedIn: true } }];
      },
    },
  };
  const result = await zsxq.checkLogin();
  assert.equal(result.name, '星球用户');
  assert.equal(result.loggedIn, true);
  assert.deepEqual(calls, [
    ['create', 'https://wx.zsxq.com/'],
    ['inject', 'MAIN', 9],
    ['remove', 9],
  ]);
});
