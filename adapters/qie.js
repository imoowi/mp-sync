import { fillAdapter } from '../lib/simple.js';
import { request } from '../lib/http.js';
// 企鹅号：打开发文页填充
const base = fillAdapter({
  id: 'qie', name: '企鹅号', home: 'https://om.qq.com/', url: 'https://om.qq.com/main/creation/article',
  loginRe: /userAuth|login|passport/i,
  titleSel: '[contenteditable="true"][data-placeholder="请输入标题（5-64个字）"]',
  bodySel: '.ProseMirror[data-exeditor-root]',
  saveRe: /^存草稿$/,
  saveEnterRe: [/^添加内容自主声明$/, /^个人观点，仅供参考$/, /^确认$/],
  saveReadyRe: /^作者声明：个人观点，仅供参考$/,
  requireBlank: true,
  requireCover: true,
  verifySavedHtml: true,
  skipSavedReload: true,
  stripImages: true,
  pageGuard: { editorSel: '.ProseMirror[data-exeditor-root]' },
  coverEntrySel: ['button[class*="addCoverBtn"]'],
  coverPresentRe: /^更换$/,
  coverClickRe: [/^本地上传$/, /^上传图片$/],
  coverCaptureClick: true,
  validate(article) {
    const length = Array.from(article.title.trim()).length;
    if (length < 5 || length > 64) throw new Error('企鹅号：标题须为 5~64 字，未执行填充');
  },
});

export default {
  ...base,
  async checkLogin() {
    try {
      const r = await request('https://om.qq.com/main/creation/article', { type: 'response' });
      if (/\/userAuth\/|\/login|passport/i.test(r.url)) return null;
      const path = new URL(r.url).pathname;
      if (path === '/main/creation/article') return { name: '已登录' };
      return { name: '登录状态待确认', loginUnknown: true };
    } catch {
      return { name: '登录状态待确认', loginUnknown: true };
    }
  },
};
