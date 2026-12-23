// 发布前自检：node --test tests/
// 覆盖：manifest 与文件、权限说明与 host_permissions 一致、所有脚本语法、Markdown -> HTML 转换
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { md2html } from '../lib/md2html.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(root, p), 'utf8');
const manifest = JSON.parse(read('manifest.json'));

test('manifest：名称、版本、引用文件都存在', () => {
  assert.equal(manifest.name, '公众号文章同步助手');
  assert.match(manifest.version, /^\d+\.\d+\.\d+$/);
  assert.ok(manifest.description.length <= 132, 'Chrome 商店描述不能超过 132 字符');
  const files = [
    manifest.background.service_worker,
    manifest.options_page,
    ...Object.values(manifest.icons),
    ...Object.values(manifest.action.default_icon),
    ...manifest.content_scripts.flatMap((c) => c.js),
  ];
  for (const f of files) assert.ok(existsSync(join(root, f)), `缺少文件 ${f}`);
});

test('图标是对应尺寸的 PNG', () => {
  for (const [size, f] of Object.entries(manifest.icons)) {
    const b = readFileSync(join(root, f));
    assert.equal(b.toString('hex', 0, 8), '89504e470d0a1a0a', `${f} 不是 PNG`);
    assert.equal(b.readUInt32BE(16), Number(size), `${f} 宽度不对`);
    assert.equal(b.readUInt32BE(20), Number(size), `${f} 高度不对`);
  }
});

test('权限说明覆盖所有 permissions 和 host_permissions', () => {
  const doc = read('docs/permissions.md');
  for (const p of manifest.permissions) assert.ok(doc.includes('`' + p + '`'), `权限说明缺少 ${p}`);
  for (const h of manifest.host_permissions) {
    const host = h.replace(/^https:\/\//, '').replace(/\/\*$/, '');
    assert.ok(doc.includes('`' + host + '`'), `权限说明缺少站点 ${host}`);
  }
  for (const h of manifest.optional_host_permissions || []) {
    assert.ok(doc.includes('`' + h + '`'), `权限说明缺少可选站点 ${h}`);
  }
});

test('隐私政策：联系邮箱、名称、所有图片存储服务', () => {
  const html = read('docs/privacy.html');
  assert.ok(html.includes('simpleyuan@gmail.com'));
  assert.ok(html.includes('公众号文章同步助手'));
  for (const s of ['ImageX', '七牛云', '阿里云']) assert.ok(html.includes(s), `隐私政策缺少 ${s}`);
  for (const s of ['Limited Use', 'localStorage', '不向开发者', 'Microsoft Edge', 'Chrome Web Store']) {
    assert.ok(html.includes(s), `隐私政策缺少 ${s}`);
  }
});

test('审核测试说明：包含测试路径、账号占位符和权限解释', () => {
  const md = read('docs/review-notes.md');
  for (const s of ['Notes for Certification', 'PUBLIC_WECHAT_ARTICLE_URL', 'CSDN_TEST_USERNAME',
    'declarativeNetRequestWithHostAccess', '只保存草稿']) {
    assert.ok(md.includes(s), `审核测试说明缺少 ${s}`);
  }
});

test('不再残留旧名称', () => {
  const files = ['manifest.json', 'README.md', 'docs/privacy.html', 'docs/permissions.md',
    'content/panel.js', 'popup/popup.html', 'popup/editor.html'];
  for (const f of files) assert.doesNotMatch(read(f), /MP-Sync|微信文章同步助手/, f);
});

test('所有脚本语法正确', () => {
  const dirs = ['.', 'adapters', 'content', 'lib', 'popup', 'options'];
  for (const d of dirs) {
    for (const f of readdirSync(join(root, d)).filter((n) => n.endsWith('.js'))) {
      execFileSync(process.execPath, ['--check', join(root, d, f)]);
    }
  }
});

test('页面同步状态：固定右上角并覆盖所有终态', () => {
  const script = read('content/sync-status.js');
  const view = read('lib/page-status-view.js');
  assert.match(script, /position:fixed;top:16px;right:16px/);
  assert.match(script, /z-index:2147483647/);
  assert.match(script, /进行中|已完成|等待你操作|未完成/);
  assert.match(script, /mpSyncStatus/);
  assert.match(script, /aria-live="polite"/);
  assert.match(view, /position:fixed;top:16px;right:16px/);
  assert.match(view, /export function showPageStatus/);
});

test('作者支持入口：赞赏码资源与弹窗交互完整', () => {
  const html = read('popup/editor.html');
  const css = read('popup/editor.css');
  const script = read('popup/editor.js');
  const qr = readFileSync(join(root, 'popup/reward-qr.jpg'));
  assert.match(html, /id="open-support"[^>]*>☕ 请作者喝咖啡</);
  assert.match(html, /id="support-modal"[^>]*hidden/);
  assert.match(html, /role="dialog"[^>]*aria-modal="true"[^>]*aria-labelledby="support-title"/);
  assert.match(html, /src="reward-qr\.jpg"[^>]*alt="作者微信赞赏码"/);
  assert.match(html, /微信扫码，请作者喝咖啡/);
  assert.match(html, /id="support-done"[^>]*>已赞赏</);
  assert.doesNotMatch(html, /关注作者公众号|Codee君|已关注/);
  assert.match(script, /\$\('#open-support'\)/);
  assert.match(script, /supportTrigger\.addEventListener\('click'/);
  assert.match(script, /supportModal\.hidden = false/);
  assert.match(script, /e\.key === 'Escape'/);
  assert.match(css, /\.support-modal\s*\{[^}]*position:\s*fixed/s);
  assert.equal(qr[0], 0xff, '二维码应为 JPEG');
  assert.equal(qr[1], 0xd8, '二维码应为 JPEG');
  assert.equal(qr[2], 0xff, '二维码应为 JPEG');
});

test('编辑器：封面展示与 AI 助手入口完整', () => {
  const html = read('popup/editor.html');
  const css = read('popup/editor.css');
  const script = read('popup/editor.js');
  const aiScript = read('popup/ai.js');
  const coverAiScript = read('popup/cover-ai.js');
  assert.match(html, /id="cover-preview"[^>]*aria-label="查看文章封面大图"/);
  assert.match(html, /id="cover-thumb"[^>]*alt="文章封面"[^>]*referrerpolicy="no-referrer"/);
  assert.match(html, /id="cover-modal"[^>]*hidden/);
  assert.match(script, /coverThumb\.src = coverSrc/);
  assert.match(script, /coverThumb\.onerror/);
  assert.match(css, /\.meta\s*\{[^}]*grid-template-columns:\s*184px/s);
  assert.match(html, /id="open-ai"[^>]*>✨ AI 助手</);
  assert.match(html, /id="ai-panel"[^>]*hidden/);
  assert.match(html, /id="ai-settings"[^>]*>⚙ 设置</);
  for (const action of ['polish', 'shorten', 'expand', 'proofread', 'continue', 'summary', 'titles']) {
    assert.match(html, new RegExp(`data-ai-action="${action}"`));
  }
  assert.match(html, /id="ai-instruction"/);
  assert.match(html, /id="ai-result"[^>]*readonly/);
  assert.match(aiScript, /type: 'aiGenerate'/);
  assert.match(aiScript, /type: 'aiCancel'/);
  assert.match(aiScript, /\$\('#ai-settings'\)\.addEventListener\('click', \(\) => chrome\.runtime\.openOptionsPage\(\)\)/);
  assert.match(aiScript, /changes\.aiConfig && !panel\.hidden/);
  assert.match(aiScript, /document\.execCommand\('insertText'/);
  assert.match(aiScript, /AI_MAX_INPUT_CHARS/);
  assert.match(html, /id="open-cover-ai"[^>]*>✨ AI 处理封面</);
  assert.match(html, /id="cover-ai-modal"[^>]*hidden/);
  assert.match(html, /id="cover-ai-settings"[^>]*>⚙ 设置</);
  assert.match(html, /id="cover-ai-run"[^>]*>✨ 生成封面</);
  assert.match(html, /id="cover-ai-apply"[^>]*>设为封面</);
  assert.match(html, /id="cover-ai-restore"/);
  assert.match(coverAiScript, /type: 'aiImageGenerate'/);
  assert.match(coverAiScript, /\$\('#cover-ai-settings'\)\.addEventListener\('click', \(\) => chrome\.runtime\.openOptionsPage\(\)\)/);
  assert.match(coverAiScript, /changes\.aiConfig && !modal\.hidden/);
  assert.match(coverAiScript, /canvas\.toDataURL\('image\/jpeg'/);
  assert.match(coverAiScript, /function renderDesignedCover/);
  assert.match(coverAiScript, /response\.mode === 'design'/);
  assert.match(script, /edited\.cover = editedCover/);
  assert.match(read('popup/popup.js'), /if \(e\?\.cover\) a\.cover = e\.cover/);
});

test('编辑器：Mermaid 使用本地库并支持错误回退', () => {
  const html = read('popup/editor.html');
  const css = read('popup/editor.css');
  const script = read('popup/editor.js');
  const vendor = join(root, 'popup/vendor/mermaid.min.js');
  assert.ok(existsSync(vendor), '缺少 Mermaid 本地构建');
  assert.ok(readFileSync(vendor).length > 2_000_000, 'Mermaid 构建文件不完整');
  assert.match(read('popup/vendor/MERMAID-LICENSE.txt'), /MIT License/);
  assert.match(read('popup/vendor/MERMAID-THIRD-PARTY-NOTICES.txt'), /Third-party notices/i);
  assert.match(html, /<article id="preview"><\/article>/);
  assert.match(script, /popup\/vendor\/mermaid\.min\.js/);
  assert.match(script, /securityLevel: 'strict'/);
  assert.match(script, /code\.language-mermaid/);
  assert.match(script, /await mermaid\.render/);
  assert.match(script, /rasterizeMermaidSvg/);
  assert.match(script, /canvas\.toDataURL\('image\/png'/);
  assert.match(script, /draft\.mermaidImages/);
  assert.match(script, /listMermaidBlocks/);
  assert.match(script, /mermaidFallback/);
  assert.match(script, /mermaid-error/);
  assert.match(css, /#preview \.mermaid-block/);
  assert.match(css, /#preview \.mermaid-block svg/);
  assert.match(read('popup/popup.js'), /replaceMermaidWithImages\(a\.markdown, draft\.mermaidImages\)/);
  assert.match(read('popup/popup.js'), /a\.diagramImages = converted\.usedImages/);
  assert.match(read('lib/images.js'), /data:image\\\//);
  assert.match(read('lib/images.js'), /export function articleCoverSource/);
  for (const file of [
    'adapters/csdn.js', 'adapters/cto51.js', 'adapters/wechat.js', 'adapters/sohu.js',
    'adapters/bilibili.js', 'adapters/xueqiu.js', 'adapters/douyin.js', 'lib/fill.js',
  ]) {
    const source = read(file);
    assert.doesNotMatch(source, /article\.cover \|\| article\.images/, `${file} 仍会把正文图片兜底成封面`);
  }
  assert.match(read('adapters/wechat.js'), /articleCoverSource\(article\)/);
  assert.match(read('adapters/wechat.js'), /cgi-bin\/filetransfer/);
  assert.match(read('adapters/wechat.js'), /wxData\.ticket/);
  assert.match(read('adapters/wechat.js'), /world/);
  assert.match(read('adapters/csdn.js'), /article\.diagramImages/);
  assert.match(read('adapters/cto51.js'), /article\.diagramImages/);
  assert.match(read('lib/fill.js'), /data:image\\\//);
});

test('AI 设置页与后台处理完整', () => {
  const optionsHtml = read('options/options.html');
  const optionsJs = read('options/options.js');
  const background = read('background.js');
  for (const id of [
    'ai-preset', 'ai-style', 'ai-base', 'ai-model', 'ai-key', 'ai-temp', 'ai-remember',
    'ai-image-mode', 'ai-image-model', 'ai-image-size', 'ai-image-base', 'ai-image-key', 'ai-save', 'ai-test',
  ]) {
    assert.match(optionsHtml, new RegExp(`id="${id}"`));
  }
  assert.match(optionsJs, /chrome\.permissions\.request\(\{ origins \}\)/);
  assert.match(optionsJs, /chrome\.storage\.session\.set\(\{ aiApiKey/);
  assert.match(background, /async aiStatus\(\)/);
  assert.match(background, /async aiGenerate\(msg\)/);
  assert.match(background, /async aiCancel\(\{ requestId \}\)/);
  assert.match(background, /async aiImageGenerate\(msg\)/);
  assert.match(background, /requestAi\(config, buildConnectionTestPrompt\(\)/);
  assert.match(background, /requestCoverImage\(config, prompt/);
  assert.match(background, /generateCoverDesign\(config, info/);
});

test('background.js 注册的平台都有对应适配器文件', () => {
  const bg = read('background.js');
  const imports = [...bg.matchAll(/from '\.\/adapters\/(\w+)\.js'/g)].map((m) => m[1]);
  assert.equal(imports.length, 35, '应有 35 个平台');
  for (const a of imports) assert.ok(existsSync(join(root, 'adapters', a + '.js')), a);
});

test('md2html：标题、段落、强调、链接、图片', () => {
  const h = md2html('## 标题\n\n一段 **粗体** 和 *斜体*、`code`。\n\n[链接](https://a.com)\n\n![图](https://a.com/x.png)');
  assert.match(h, /<h2[^>]*>标题<\/h2>/);
  assert.match(h, /<strong>粗体<\/strong>/);
  assert.match(h, /<em>斜体<\/em>/);
  assert.match(h, /<code>code<\/code>/);
  assert.match(h, /<a [^>]*href="https:\/\/a\.com"/);
  assert.match(h, /<img [^>]*src="https:\/\/a\.com\/x\.png"/);
});

test('md2html：代码块保留换行和缩进、转义尖括号', () => {
  const h = md2html('```go\nfunc main() {\n    a := 1 < 2\n}\n```');
  assert.match(h, /<pre[\s\S]*<code[\s\S]*func main\(\) \{\n    a := 1 &lt; 2\n\}/);
  assert.doesNotMatch(h, /<p>/);
});

test('md2html：列表、引用、表格', () => {
  const h = md2html('- a\n- b\n\n1. x\n2. y\n\n> 引用\n\n| A | B |\n|---|---|\n| 1 | 2 |');
  assert.match(h, /<ul>[\s\S]*<li>a<\/li>[\s\S]*<li>b<\/li>[\s\S]*<\/ul>/);
  assert.match(h, /<ol>[\s\S]*<li>x<\/li>/);
  assert.match(h, /<blockquote>[\s\S]*引用/);
  assert.match(h, /<table[\s\S]*<th[^>]*>A<\/th>[\s\S]*<td[^>]*>2<\/td>/);
});

test('md2html：Mermaid 代码块保留语言标记供预览渲染', () => {
  const h = md2html('```mermaid\ngraph TD\n  A --> B\n```');
  assert.match(h, /<pre><code class="language-mermaid">graph TD/);
  assert.match(h, /A --&gt; B/);
  assert.doesNotMatch(h, /<div class="mermaid-block"/);
});

test('md2html：不产生空列表项，防止 XSS 标签直通', () => {
  const h = md2html('- a\n-\n- b');
  assert.doesNotMatch(h, /<li>\s*<\/li>/);
  assert.doesNotMatch(md2html('<script>alert(1)</script>'), /<script>/);
});
