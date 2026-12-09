import { fillInTab } from './fill.js';
import { loginFromPage } from './page-login.js';
import { withTempTab } from './tab.js';
import { readCreatorPage } from './creator-page.js';

const LOGIN_RE = /login|passport|signin|sso/i;

// 「打开编辑器自动填充」类平台的通用适配器：只存草稿，不点发布
// 登录检测：打开编辑器时被重定向到登录页即视为未登录（fillInTab 内处理）
export function fillAdapter({ id, name, home, url, loginRe, titleSel, bodySel, saveRe, saveSel, saveEnterRe, saveEnterSel, saveReadyRe, enterRe, mode, text, note, loginCookies, savedUrlRe, inlineImages, stripImages, editorUrlRe, verifySavedBody, verifySavedHtml, verifySavedCover, verifySavedCoverSel, newDraftRe, pageLogin, pageGuard, requireBlank, requireCover, attachImages, attachCoverToBody, attachImagesAfterBody, imageEntrySel, imageEntryIndex, imageConfirmRe, requireAttachedImages, autoSaveRe, draftListUrl, resolveSavedDraft, coverEntrySel, coverPresentRe, coverClickRe, coverCaptureClick, coverScopeSel, coverVue, coverModeOnly, coverSelectRe, coverAppliedSel, articleCoverOnly, skipSavedReload, fillOnly, validate }) {
  return {
    id,
    name,
    home,
    // 1) 带登录态请求编辑器地址，被服务器重定向到登录页 => 未登录
    // 2) 指定了 loginCookies（已确认的登录 Cookie 名）时按它判断
    // 3) 其余无法确定 => 打开后确认
    async checkLogin() {
      const loginUrl = loginRe || LOGIN_RE;
      if (pageLogin) {
        const result = await loginFromPage(pageLogin);
        let availability = '';
        if (editorUrlRe) {
          try {
            const res = await fetch(url, { credentials: 'include', redirect: 'follow', signal: AbortSignal.timeout(8000) });
            if (res.ok === false || (!loginUrl.test(res.url) && !editorUrlRe.test(res.url))) availability = '写作入口暂不可用';
          } catch { /* 网络失败不能认定写作入口失效 */ }
        }
        if (result === null) return null;
        if (pageGuard) {
          try {
            const { result: state } = await withTempTab(url, readCreatorPage, [{ ...pageGuard, loginSrc: loginUrl.source }]);
            if (state?.login) return null;
            availability = state?.blocked || (state?.ready ? '' : '写作权限待确认');
          } catch { availability = '写作权限待确认'; }
        }
        return { ...(result || { name: '登录状态待确认', loginUnknown: true }), availability };
      }
      try {
        const res = await fetch(url, { credentials: 'include', redirect: 'follow' });
        if (loginUrl.test(res.url)) return null;
        if (editorUrlRe && (res.ok === false || !editorUrlRe.test(res.url))) return { name: '写作入口暂不可用' };
      } catch { /* 网络失败时只靠 Cookie 判断 */ }
      // 没有确认过登录 Cookie 名的平台不猜测（访客也会带 sid 之类的 Cookie），只提示打开后确认
      if (!loginCookies) return { name: '打开后确认' };
      const list = await chrome.cookies.getAll({ domain: loginCookies.domain }).catch(() => []);
      return list.some((c) => loginCookies.names.test(c.name) && c.value) ? { name: '已登录' } : null;
    },
    async publish(article) {
      validate?.(article);
      const actualSaveRe = fillOnly ? null : saveRe || /^(存草稿|保存草稿|保存|存为草稿)$/;
      return fillInTab(name, article, {
        url,
        loginRe: loginRe || LOGIN_RE,
        titleSel: titleSel || '[placeholder*="标题"], input[name="title"], textarea[name="title"]',
        bodySel: bodySel || '.ProseMirror, .ql-editor, [contenteditable="true"], textarea',
        saveRe: actualSaveRe,
        saveSel: fillOnly ? null : saveSel,
        saveEnterRe,
        saveEnterSel,
        saveReadyRe,
        enterRe,
        attachImages,
        attachCoverToBody,
        attachImagesAfterBody,
        imageEntrySel,
        imageEntryIndex,
        imageConfirmRe,
        requireAttachedImages,
        savedUrlRe,
        editorUrlRe,
        verifySavedBody,
        verifySavedHtml,
        verifySavedCover,
        verifySavedCoverSel,
        skipSavedReload,
        newDraftRe,
        inlineImages,
        stripImages,
        mode,
        text: text?.(article),
        pageGuard,
        requireBlank,
        requireCover,
        autoSaveRe: fillOnly ? null : autoSaveRe,
        draftListUrl,
        resolveSavedDraft,
        coverEntrySel,
        coverPresentRe,
        coverClickRe,
        coverCaptureClick,
        coverScopeSel,
        coverVue,
        coverModeOnly,
        coverSelectRe,
        coverAppliedSel,
        articleCoverOnly,
        filledOnly: !!fillOnly,
      }).then((r) => ({ ...r, note: note ? `${note}；${r.note}` : r.note }));
    },
  };
}
