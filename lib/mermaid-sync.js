// 将编辑器渲染并缓存的 Mermaid 图表替换为图片，供不支持 Mermaid 的平台同步。

function fencePattern() {
  return /^(`{3,}|~{3,})[ \t]*mermaid[ \t]*\r?\n([\s\S]*?)^\1[ \t]*$/gm;
}

export function listMermaidBlocks(markdown) {
  const source = String(markdown || '').replace(/\r\n?/g, '\n');
  const blocks = [];
  const re = fencePattern();
  let match;
  while ((match = re.exec(source))) blocks.push(match[2].trim());
  return blocks;
}

export function replaceMermaidWithImages(markdown, images = []) {
  const source = String(markdown || '').replace(/\r\n?/g, '\n');
  const map = new Map((Array.isArray(images) ? images : [])
    .filter((item) => item?.source && /^data:image\//.test(item?.dataUrl || ''))
    .map((item) => [String(item.source).trim(), item.dataUrl]));
  let changed = false;
  const missing = [];
  const usedImages = [];
  const output = source.replace(fencePattern(), (full, _fence, code) => {
    const key = code.trim();
    const dataUrl = map.get(key);
    if (!dataUrl) {
      missing.push(key);
      return full;
    }
    changed = true;
    usedImages.push(dataUrl);
    return `![Mermaid 图表](${dataUrl})`;
  });
  return { markdown: output, changed, missing, usedImages };
}
