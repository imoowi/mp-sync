// 在后台标签页中打开页面并执行脚本（用于需要真实浏览器环境的平台）
import { showPageStatus } from './page-status-view.js';

export function waitComplete(tabId, timeout = 30000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      chrome.tabs.onUpdated.removeListener(listener);
      reject(new Error('页面加载超时'));
    }, timeout);
    const done = () => {
      clearTimeout(timer);
      chrome.tabs.onUpdated.removeListener(listener);
      resolve();
    };
    const listener = (id, info) => {
      if (id === tabId && info.status === 'complete') done();
    };
    chrome.tabs.onUpdated.addListener(listener);
    // 监听注册前可能已加载完成
    chrome.tabs.get(tabId).then((t) => t.status === 'complete' && done(), () => {});
  });
}

export async function setPageStatus(tabId, status) {
  if (!chrome.tabs?.sendMessage) return false;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      await chrome.tabs.sendMessage(tabId, { type: 'mpSyncStatus', status });
      return true;
    } catch {
      if (attempt < 2) await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }
  if (!chrome.scripting?.executeScript) return false;
  try {
    const tab = await chrome.tabs.get(tabId).catch(() => null);
    if (tab?.status === 'loading') await waitComplete(tabId, 10000).catch(() => {});
    const [{ result }] = await chrome.scripting.executeScript({
      target: { tabId }, func: showPageStatus, args: [status],
    });
    return result === true;
  } catch {
    return false;
  }
}

export async function openTab(url, { active = false, status } = {}) {
  const tab = await chrome.tabs.create({ url, active });
  await waitComplete(tab.id);
  const current = await chrome.tabs.get(tab.id);
  if (status) await setPageStatus(tab.id, status);
  return current;
}

// world: 'ISOLATED'（默认）或 'MAIN'（可访问页面自身的 JS 对象，如 UEditor 实例）
export async function runInTab(tabId, func, args = [], world = 'ISOLATED') {
  const [{ result }] = await chrome.scripting.executeScript({ target: { tabId }, func, args, world });
  return result;
}

// 仅供只读探测使用；填写、保存等有副作用的脚本不能在跳转后盲目重试。
export async function readInTab(tabId, func, args = [], world = 'ISOLATED') {
  for (let attempt = 0; ; attempt++) {
    try {
      return await runInTab(tabId, func, args, world);
    } catch (error) {
      if (attempt >= 2 || !/Frame with ID \d+ was removed|frame was removed|document unloaded/i.test(error.message)) throw error;
      await waitComplete(tabId);
    }
  }
}

// 打开临时标签页 -> 执行 func -> 关闭
export async function withTempTab(url, func, args = []) {
  const tab = await openTab(url);
  try {
    return { url: tab.url, result: await readInTab(tab.id, func, args) };
  } finally {
    chrome.tabs.remove(tab.id).catch(() => {});
  }
}
