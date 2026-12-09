// 平台跳转完成后等待真实编辑器或权限提示；不填写、不保存、不读取凭证。
export async function readCreatorPage({ editorSel, blockedSrc, blockedUrlSrc, loginSrc, timeout = 15000 }) {
  const end = Date.now() + timeout;
  do {
    if (loginSrc && new RegExp(loginSrc, 'i').test(location.href)) return { login: true };
    if (blockedUrlSrc && new RegExp(blockedUrlSrc).test(location.href)) return { blocked: '账号已登录，但尚未完成入驻' };
    const text = document.body?.innerText || '';
    const blocked = blockedSrc && text.match(new RegExp(blockedSrc));
    if (blocked) return { blocked: blocked[0] };
    if (editorSel && document.querySelector(editorSel)) return { ready: true };
    if (Date.now() >= end) return { unavailable: true };
    await new Promise((resolve) => setTimeout(resolve, 300));
  } while (true);
}
