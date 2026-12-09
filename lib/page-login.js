import { readInTab, withTempTab } from './tab.js';

async function bounded(task, timeout) {
  let timer;
  try {
    return await Promise.race([task, new Promise((resolve) => {
      timer = setTimeout(() => resolve(undefined), timeout);
    })]);
  } finally {
    clearTimeout(timer);
  }
}

// 只读平台自己的登录界面标记，不猜测 Cookie，也不读取或返回凭证。
export async function loginFromPage({ urls, probeUrl, ...markers }) {
  const tabs = (await chrome.tabs?.query?.({ url: urls }).catch(() => []) || [])
    .filter((tab) => tab.status !== 'unloaded');
  let loggedOut = false;
  for (const tab of tabs) {
    try {
      const result = await bounded(readInTab(tab.id, readPageLogin, [{ ...markers, timeout: 0 }]), 2000);
      if (result) return result;
      if (result === null) loggedOut = true;
    } catch { /* 加载中或休眠的页面不能作为未登录的证据 */ }
  }
  if (probeUrl) {
    try {
      const { result } = await bounded(withTempTab(probeUrl, readPageLogin, [{ ...markers, timeout: 12000 }]), 15000) || {};
      if (result !== undefined) return result;
    } catch { /* 网络或注入失败时保留未知状态 */ }
  }
  return loggedOut ? null : undefined;
}

export async function readPageLogin({ loggedInSel, logoutText, loggedOutSel, nameSel, timeout = 12000 }) {
  const end = Date.now() + timeout;
  do {
    const roots = [document];
    const seen = new Set(roots);
    const addRoot = (root) => {
      if (root && !seen.has(root)) { seen.add(root); roots.push(root); }
    };
    // 先检查主页面；账号栏可能在 Web Component 或同源 iframe 中。
    for (let i = 0; i < roots.length; i++) {
      const root = roots[i];
      const marker = loggedInSel && root.querySelector(loggedInSel);
      const logout = logoutText && Array.from(root.querySelectorAll('a,button'))
        .find((el) => el.textContent.trim() === logoutText);
      if (marker || logout) {
        const name = nameSel && root.querySelector(nameSel)?.textContent.trim();
        return { name: '已登录', accountName: name || '', loggedIn: true };
      }
      for (const el of roots[i].querySelectorAll('*')) {
        addRoot(el.shadowRoot);
        if (el.tagName === 'IFRAME') {
          try { addRoot(el.contentDocument); } catch { /* 跨域不可读 */ }
        }
      }
    }
    const pick = (sel) => roots.map((root) => root.querySelector(sel)).find(Boolean);
    if (loggedOutSel) {
      const login = pick(loggedOutSel);
      if (login && login.getClientRects().length) return null;
    }
    if (Date.now() >= end) break;
    await new Promise((resolve) => setTimeout(resolve, 300));
  } while (Date.now() < end);
  return undefined;
}
