import { fillAdapter } from '../lib/simple.js';
// 腾讯云开发者社区：打开写文章页填充
export default fillAdapter({ id: 'tencentcloud', name: '腾讯云开发者社区', home: 'https://cloud.tencent.com/login', url: 'https://cloud.tencent.com/developer/article/write-new',
  titleSel: 'textarea.cdc-article-editor__title-input', bodySel: '.cdc-rich-editor, .ProseMirror', savedUrlRe: /[?&]draftId=\d+/, stripImages: true,
  // 登录腾讯云后会写入 uin / skey 等 Cookie（访客没有）
  loginCookies: { domain: 'tencent.com', names: /^(uin|p_uin|skey|p_skey|qcloud_uid|qcmainCSRFToken)$/ } });
