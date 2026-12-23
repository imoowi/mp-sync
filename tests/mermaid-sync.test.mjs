import { test } from 'node:test';
import assert from 'node:assert/strict';
import { listMermaidBlocks, replaceMermaidWithImages } from '../lib/mermaid-sync.js';
import { articleCoverSource, contentImages, rehostImages } from '../lib/images.js';

const markdown = [
  '开头',
  '',
  '```mermaid',
  'flowchart TD',
  '  A --> B',
  '```',
  '',
  '中间',
  '',
  '~~~mermaid',
  'sequenceDiagram',
  '  A->>B: hello',
  '~~~',
  '',
  '结尾',
].join('\n');

test('Mermaid 同步：提取所有 Mermaid 代码块并忽略其他代码', () => {
  assert.deepEqual(listMermaidBlocks(`${markdown}\n\n\`\`\`js\nconst a = 1\n\`\`\``), [
    'flowchart TD\n  A --> B',
    'sequenceDiagram\n  A->>B: hello',
  ]);
  assert.deepEqual(listMermaidBlocks('```js\nconsole.log(1)\n```'), []);
});

test('Mermaid 同步：仅把有缓存图片的代码块替换为图片 Markdown', () => {
  const png = 'data:image/png;base64,AAAA';
  const result = replaceMermaidWithImages(markdown, [
    { source: 'flowchart TD\n  A --> B', dataUrl: png },
    { source: 'sequenceDiagram\n  A->>B: hello', dataUrl: 'data:image/png;base64,BBBB' },
  ]);
  assert.equal(result.changed, true);
  assert.deepEqual(result.missing, []);
  assert.deepEqual(result.usedImages, [png, 'data:image/png;base64,BBBB']);
  assert.match(result.markdown, new RegExp(`!\\[Mermaid 图表\\]\\(${png}\\)`));
  assert.match(result.markdown, /!\[Mermaid 图表\]\(data:image\/png;base64,BBBB\)/);
  assert.doesNotMatch(result.markdown, /```mermaid|~~~mermaid/);
  assert.match(result.markdown, /^开头/);
  assert.match(result.markdown, /结尾$/);
});

test('Mermaid 同步：任何正文图片都不会成为无封面文章的兜底封面', () => {
  const diagram = 'data:image/png;base64,DIAGRAM';
  const photo = 'https://mmbiz.qpic.cn/body.jpg';
  assert.equal(articleCoverSource({ cover: '', images: [diagram], diagramImages: [diagram] }), '');
  assert.equal(articleCoverSource({ cover: '', images: [diagram, photo], diagramImages: [diagram] }), '');
  assert.equal(articleCoverSource({ cover: 'https://example.com/ai-cover.jpg', images: [diagram], diagramImages: [diagram] }),
    'https://example.com/ai-cover.jpg');
  assert.deepEqual(contentImages({ images: [diagram, photo], diagramImages: [diagram] }), [photo]);
});

test('Mermaid 同步：缺少缓存图片时保留原 Mermaid 代码块', () => {
  const result = replaceMermaidWithImages(markdown, [
    { source: 'flowchart TD\n  A --> B', dataUrl: 'data:image/png;base64,AAAA' },
  ]);
  assert.equal(result.changed, true);
  assert.equal(result.missing.length, 1);
  assert.match(result.missing[0], /sequenceDiagram/);
  assert.match(result.markdown, /~~~mermaid\nsequenceDiagram/);
});

test('Mermaid 同步：正文中的 data URL 图片会交给平台图床上传', async () => {
  const png = 'data:image/png;base64,AAAA';
  const uploaded = [];
  const result = await rehostImages({
    images: [png],
    markdown: `前文\n\n![Mermaid 图表](${png})\n\n后文`,
    html: `<p>前文</p><p><img src="${png}" alt="Mermaid 图表" /></p><p>后文</p>`,
    cover: '',
  }, async (src) => {
    uploaded.push(src);
    return 'https://platform.example.com/mermaid.png';
  });
  assert.deepEqual(uploaded, [png]);
  assert.equal(result.failed, 0);
  assert.equal(result.total, 1);
  assert.match(result.article.markdown, /https:\/\/platform\.example\.com\/mermaid\.png/);
  assert.match(result.article.html, /https:\/\/platform\.example\.com\/mermaid\.png/);
  assert.doesNotMatch(result.article.markdown, /data:image\/png/);
});
