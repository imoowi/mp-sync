// 同步前的 Markdown 编辑页：编辑结果存到 chrome.storage.local 的 draft:<文章地址>，同步面板会实时读取
import { html2md } from '../lib/html2md.js';
import { md2html } from '../lib/md2html.js';
import { initAi } from './ai.js';
import { initCoverAi } from './cover-ai.js';
import { listMermaidBlocks } from '../lib/mermaid-sync.js';

const $ = (s) => document.querySelector(s);
$('#app-version').textContent = 'v' + chrome.runtime.getManifest().version;
const key = 'draft:' + new URLSearchParams(location.search).get('url');
const md = $('#md');
const coverButton = $('#cover-preview');
const coverThumb = $('#cover-thumb');
const coverEmpty = $('#cover-empty');
const coverModal = $('#cover-modal');
const coverFull = $('#cover-full');

let draft = null;
let coverSrc = '';
let editedCover = null;
const mermaidImageMap = new Map();

async function load() {
  draft = (await chrome.storage.local.get(key))[key];
  if (!draft) {
    document.body.innerHTML = '<p style="padding:40px;text-align:center">没有找到要编辑的文章，请在公众号文章页的同步面板中点击「编辑并同步」打开。</p>';
    return;
  }
  mermaidImageMap.clear();
  for (const item of draft.mermaidImages || []) {
    if (item?.source && item?.dataUrl) mermaidImageMap.set(item.source, item.dataUrl);
  }
  try {
    if (localStorage.getItem('mpSyncNoPreview')) $('#preview-toggle').checked = false;
  } catch {}
  togglePreview();
  render(draft.edited);
}

function render(edited) {
  const o = draft.original;
  $('#title').value = edited?.title ?? o.title;
  $('#summary').value = edited?.summary ?? o.summary ?? '';
  // 旧版编辑器保存的是 HTML，这里一并兼容
  md.value = edited?.markdown ?? html2md(edited?.html ?? o.html);
  editedCover = edited?.cover || null;
  setCover(editedCover ?? o.cover ?? '');
  preview();
  $('#saved').textContent = edited ? '已编辑' : '原文';
}

function setCover(src) {
  coverSrc = String(src || '').trim();
  coverThumb.onload = null;
  coverThumb.onerror = null;
  coverThumb.hidden = true;
  coverThumb.removeAttribute('src');
  coverButton.disabled = true;
  coverButton.title = '暂无封面';
  if (!coverSrc) {
    coverEmpty.textContent = '暂无封面';
    coverEmpty.hidden = false;
    return;
  }
  coverEmpty.textContent = '加载封面…';
  coverEmpty.hidden = false;
  coverButton.title = '正在加载封面';
  coverThumb.onload = () => {
    coverThumb.hidden = false;
    coverEmpty.hidden = true;
    coverButton.disabled = false;
    coverButton.title = '查看封面大图';
  };
  coverThumb.onerror = () => {
    coverThumb.hidden = true;
    coverEmpty.textContent = '封面加载失败';
    coverEmpty.hidden = false;
    coverButton.title = '封面加载失败';
  };
  coverThumb.src = coverSrc;
}

function openCover() {
  if (!coverSrc) return;
  coverFull.src = coverSrc;
  coverModal.hidden = false;
  $('#cover-close').focus();
}

function closeCover() {
  if (coverModal.hidden) return;
  coverModal.hidden = true;
  coverFull.removeAttribute('src');
  coverButton.focus();
}

let timer;
let mermaidLoader = null;
let mermaidRenderVersion = 0;
function preview() {
  $('#char-count').textContent = md.value.length.toLocaleString() + ' 字符';
  clearTimeout(timer);
  timer = setTimeout(() => {
    const previewEl = $('#preview');
    previewEl.innerHTML = md2html(md.value);
    renderMermaid(previewEl);
  }, 150);
}

function loadMermaid() {
  if (window.mermaid) return Promise.resolve(window.mermaid);
  if (mermaidLoader) return mermaidLoader;
  mermaidLoader = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = chrome.runtime.getURL('popup/vendor/mermaid.min.js');
    script.onload = () => {
      if (!window.mermaid) {
        reject(new Error('Mermaid 脚本未初始化'));
        return;
      }
      window.mermaid.initialize({
        startOnLoad: false,
        securityLevel: 'strict',
        theme: 'default',
        htmlLabels: false,
        flowchart: { htmlLabels: false },
        fontFamily: '"Segoe UI","Microsoft YaHei",sans-serif',
      });
      resolve(window.mermaid);
    };
    script.onerror = () => reject(new Error('Mermaid 本地脚本加载失败'));
    document.head.append(script);
  }).catch((error) => {
    mermaidLoader = null;
    throw error;
  });
  return mermaidLoader;
}

async function rasterizeMermaidSvg(svgText) {
  const doc = new DOMParser().parseFromString(svgText, 'image/svg+xml');
  const svg = doc.documentElement;
  if (!svg || svg.nodeName.toLowerCase() === 'parsererror') throw new Error('Mermaid SVG 无法解析');
  const box = (svg.getAttribute('viewBox') || '').trim().split(/[\s,]+/).map(Number);
  let width = box.length === 4 && Number.isFinite(box[2]) ? box[2] : Number(svg.getAttribute('width'));
  let height = box.length === 4 && Number.isFinite(box[3]) ? box[3] : Number(svg.getAttribute('height'));
  if (!(width > 0) || !(height > 0)) {
    width = 800;
    height = 600;
  }
  const scale = Math.min(2, 1800 / width, 1800 / height);
  const outputWidth = Math.max(1, Math.round(width * scale));
  const outputHeight = Math.max(1, Math.round(height * scale));
  svg.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  svg.setAttribute('width', String(outputWidth));
  svg.setAttribute('height', String(outputHeight));
  if (box.length === 4) svg.setAttribute('viewBox', box.join(' '));
  const xml = new XMLSerializer().serializeToString(svg);
  const blob = new Blob([xml], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('Mermaid SVG 转图片失败'));
      image.src = url;
    });
    const canvas = document.createElement('canvas');
    canvas.width = outputWidth;
    canvas.height = outputHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('浏览器无法创建 Mermaid 画布');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, outputWidth, outputHeight);
    ctx.drawImage(img, 0, 0, outputWidth, outputHeight);
    return canvas.toDataURL('image/png');
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function cacheMermaidImage(source, svgText) {
  if (mermaidImageMap.has(source)) return;
  try {
    const dataUrl = await rasterizeMermaidSvg(svgText);
    mermaidImageMap.set(source, dataUrl);
    await save();
  } catch (error) {
    console.warn('[mermaid] 图表图片缓存失败', error);
  }
}

function mermaidFallback(source, error) {
  const wrap = document.createElement('div');
  wrap.className = 'mermaid-block mermaid-error';
  const title = document.createElement('div');
  title.className = 'mermaid-error-title';
  title.textContent = `Mermaid 语法错误：${error?.message || '无法渲染该图表'}`;
  const pre = document.createElement('pre');
  const code = document.createElement('code');
  code.className = 'language-mermaid';
  code.textContent = source;
  pre.append(code);
  wrap.append(title, pre);
  return wrap;
}

async function renderMermaid(root) {
  const codeBlocks = Array.from(root.querySelectorAll('pre > code.language-mermaid'));
  if (!codeBlocks.length) return;
  const version = ++mermaidRenderVersion;
  let mermaid;
  try {
    mermaid = await loadMermaid();
  } catch (error) {
    if (version !== mermaidRenderVersion) return;
    for (const code of codeBlocks) {
      const source = code.textContent;
      code.closest('pre').replaceWith(mermaidFallback(source, error));
    }
    return;
  }
  if (version !== mermaidRenderVersion) return;
  for (let index = 0; index < codeBlocks.length; index++) {
    if (version !== mermaidRenderVersion) return;
    const code = codeBlocks[index];
    if (!code.isConnected) continue;
    const source = code.textContent.trim();
    const pre = code.closest('pre');
    const renderId = `mpMermaid-${version}-${index}`;
    try {
      const { svg, bindFunctions } = await mermaid.render(renderId, source);
      if (version !== mermaidRenderVersion || !pre.isConnected) continue;
      const wrap = document.createElement('div');
      wrap.className = 'mermaid-block';
      wrap.dataset.mermaid = 'rendered';
      wrap.innerHTML = svg;
      pre.replaceWith(wrap);
      bindFunctions?.(wrap);
      await cacheMermaidImage(source, svg);
    } catch (error) {
      document.getElementById(renderId)?.remove();
      document.getElementById('d' + renderId)?.remove();
      if (version === mermaidRenderVersion && pre.isConnected) {
        pre.replaceWith(mermaidFallback(source, error));
      }
    }
  }
}

async function save() {
  clearTimeout(autoTimer);
  // 重新读取再写回，避免覆盖同步面板写入的 synced 等字段
  draft = { ...draft, ...(await chrome.storage.local.get(key))[key] };
  const edited = {
    title: $('#title').value.trim(),
    summary: $('#summary').value.trim(),
    markdown: md.value,
  };
  if (editedCover) edited.cover = editedCover;
  draft.edited = edited;
  const currentMermaid = new Set(listMermaidBlocks(md.value));
  for (const source of mermaidImageMap.keys()) {
    if (!currentMermaid.has(source)) mermaidImageMap.delete(source);
  }
  if (mermaidImageMap.size) {
    draft.mermaidImages = Array.from(mermaidImageMap, ([source, dataUrl]) => ({ source, dataUrl }));
  } else {
    delete draft.mermaidImages;
  }
  await chrome.storage.local.set({ [key]: draft, ...(key.startsWith('draft:local:') ? { lastLocalDraft: key } : {}) });
  $('#saved').textContent = '已保存 ' + new Date().toLocaleTimeString();
}

async function restoreOriginalCover() {
  editedCover = null;
  setCover(draft?.original?.cover || '');
  await save();
}

function canRestoreCover() {
  return !!editedCover && !!draft?.original?.cover && editedCover !== draft.original.cover;
}

// 工具栏：data-wrap 中 | 表示选中文本位置；无 | 时作为行首前缀
function apply(wrap) {
  const { selectionStart: s, selectionEnd: e, value } = md;
  const sel = value.slice(s, e);
  let text, cursor;
  if (wrap.includes('|')) {
    const [pre, post] = wrap.split('|');
    text = pre + sel + post;
    cursor = [s + pre.length, s + pre.length + sel.length];
  } else {
    const ls = value.lastIndexOf('\n', s - 1) + 1;
    md.setSelectionRange(ls, e);
    const lines = value.slice(ls, e).split('\n');
    text = lines.map((l, i) => (wrap === '1. ' ? `${i + 1}. ` : wrap) + l.replace(/^(#{1,6} |[-*] |\d+\. |> )/, '')).join('\n');
    cursor = [ls + text.length, ls + text.length];
  }
  md.focus();
  document.execCommand('insertText', false, text); // 保留撤销记录
  md.setSelectionRange(...cursor);
  preview();
}

$('.tools').addEventListener('click', (e) => {
  const b = e.target.closest('[data-wrap]');
  if (b) apply(b.dataset.wrap);
});

function togglePreview() {
  const on = $('#preview-toggle').checked;
  document.body.classList.toggle('no-preview', !on);
  try {
    on ? localStorage.removeItem('mpSyncNoPreview') : localStorage.setItem('mpSyncNoPreview', '1');
  } catch {}
}
$('#preview-toggle').addEventListener('change', togglePreview);

// 自动保存：停止输入 1 秒后保存
let autoTimer;
function changed() {
  $('#saved').textContent = '未保存';
  clearTimeout(autoTimer);
  autoTimer = setTimeout(save, 1000);
}

md.addEventListener('input', () => {
  preview();
  changed();
});
$('#title').addEventListener('input', changed);
$('#summary').addEventListener('input', changed);

// 编辑区滚动时预览按比例同步
md.addEventListener('scroll', () => {
  const p = $('#preview');
  const ratio = md.scrollTop / Math.max(1, md.scrollHeight - md.clientHeight);
  p.scrollTop = ratio * (p.scrollHeight - p.clientHeight);
});

md.addEventListener('keydown', (e) => {
  if (e.key === 'Tab') {
    e.preventDefault();
    document.execCommand('insertText', false, '  ');
  }
});

$('#save').addEventListener('click', save);

// 新建空白文章：当前内容先保存，再跳到新的本地文章
$('#new-doc').addEventListener('click', async () => {
  if ($('#saved').textContent === '未保存') await save();
  const url = 'local:' + Date.now();
  const k = 'draft:' + url;
  await chrome.storage.local.set({
    [k]: { original: { title: '', summary: '', html: '', author: '', cover: '' } },
    lastLocalDraft: k,
  });
  location.href = chrome.runtime.getURL('popup/editor.html') + '?url=' + encodeURIComponent(url);
});

// 从本地 Markdown 文件导入：开头的一级标题作为标题，紧随其后的引用作为摘要（与导出格式对应）
$('#import-md').addEventListener('click', () => $('#import-file').click());
$('#import-file').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  if (!confirm(`用「${file.name}」替换当前的标题和正文？`)) return;
  let text = (await file.text()).replace(/^﻿/, '').replace(/\r\n?/g, '\n');
  // 去掉 YAML front matter，取其中的 title
  let fmTitle = '';
  const fm = text.match(/^---\n([\s\S]*?)\n---\n/);
  if (fm) {
    fmTitle = fm[1].match(/^title:\s*["']?(.+?)["']?\s*$/m)?.[1] || '';
    text = text.slice(fm[0].length);
  }
  let title = fmTitle;
  const h1 = text.match(/^\s*#\s+(.+?)\s*#*\s*\n/);
  if (h1) {
    title ||= h1[1];
    text = text.slice(h1[0].length);
  }
  let summary = '';
  const quote = text.match(/^\s*((?:>.*\n?)+)/);
  if (h1 && quote) {
    summary = quote[1].split('\n').map((l) => l.replace(/^>\s?/, '')).join('\n').trim();
    text = text.slice(quote[0].length);
  }
  $('#title').value = title || file.name.replace(/\.(md|markdown|txt)$/i, '');
  if (summary) $('#summary').value = summary;
  md.value = text.trim() + '\n';
  preview();
  await save();
});

// 导出为本地 Markdown 文件：标题作一级标题，摘要作引用，文件名取标题
$('#export-md').addEventListener('click', () => {
  const title = $('#title').value.trim() || '未命名文章';
  const summary = $('#summary').value.trim();
  const text = `# ${title}\n\n${summary ? `> ${summary.replace(/\n/g, '\n> ')}\n\n` : ''}${md.value.trim()}\n`;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'text/markdown;charset=utf-8' }));
  a.download = title.replace(/[\\/:*?"<>|\r\n]+/g, '_').slice(0, 80) + '.md';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});

// 作者支持入口：展示作者的微信赞赏码
const supportModal = $('#support-modal');
const supportTrigger = $('#open-support');
function closeSupport() {
  if (supportModal.hidden) return;
  supportModal.hidden = true;
  supportTrigger.focus();
}
supportTrigger.addEventListener('click', () => {
  supportModal.hidden = false;
  $('#support-done').focus();
});
$('#support-close').addEventListener('click', closeSupport);
$('#support-done').addEventListener('click', closeSupport);
$('#support-later').addEventListener('click', closeSupport);
supportModal.addEventListener('click', (e) => {
  if (e.target === supportModal) closeSupport();
});

coverButton.addEventListener('click', openCover);
$('#cover-close').addEventListener('click', closeCover);
coverModal.addEventListener('click', (e) => {
  if (e.target === coverModal) closeCover();
});

const ai = initAi({ md, title: $('#title'), summary: $('#summary'), preview, changed });
const coverAi = initCoverAi({
  getContext: () => ({ title: $('#title').value, summary: $('#summary').value, text: md.value }),
  applyCover: async (dataUrl) => {
    editedCover = dataUrl;
    setCover(dataUrl);
    await save();
  },
  restoreCover: restoreOriginalCover,
  canRestore: canRestoreCover,
});

// 同步面板：先保存，再打开内嵌的同步页（popup.html?mode=sync）
$('#open-sync').addEventListener('click', async () => {
  if ($('#saved').textContent === '未保存') await save();
  ai.close();
  const frame = $('#sync-frame');
  if (!frame.src) {
    frame.src = chrome.runtime.getURL('popup/popup.html') + '?mode=sync&url=' +
      encodeURIComponent(new URLSearchParams(location.search).get('url'));
  }
  $('#sync-panel').hidden = false;
});
$('#close-sync').addEventListener('click', () => ($('#sync-panel').hidden = true));
window.addEventListener('message', (e) => {
  if (e.data?.mpSyncHeight && e.source === $('#sync-frame').contentWindow) {
    $('#sync-frame').style.height = Math.min(e.data.mpSyncHeight, innerHeight - 100) + 'px';
  }
});

$('#reset').addEventListener('click', async () => {
  if (!confirm('放弃所有修改，恢复为公众号原文？')) return;
  clearTimeout(autoTimer);
  draft = { ...draft, ...(await chrome.storage.local.get(key))[key] };
  delete draft.edited;
  await chrome.storage.local.set({ [key]: draft });
  render(null);
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if (!$('#cover-ai-modal').hidden) {
      e.preventDefault();
      coverAi.close();
      return;
    }
    if (!coverModal.hidden) {
      e.preventDefault();
      closeCover();
      return;
    }
    if (!supportModal.hidden) {
      e.preventDefault();
      closeSupport();
      return;
    }
    if (!$('#ai-panel').hidden) {
      e.preventDefault();
      ai.close();
      return;
    }
  }
  if (!(e.ctrlKey || e.metaKey)) return;
  const k = e.key.toLowerCase();
  if (k === 's') { e.preventDefault(); save(); }
  else if (k === 'b' && document.activeElement === md) { e.preventDefault(); apply('**|**'); }
  else if (k === 'i' && document.activeElement === md) { e.preventDefault(); apply('*|*'); }
});

// 关闭或切走页面时立即保存未保存的修改
window.addEventListener('beforeunload', () => {
  if ($('#saved').textContent === '未保存') save();
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden && $('#saved').textContent === '未保存') save();
});

load();
