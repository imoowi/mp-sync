// 编辑页 AI 封面：调用图片模型生成封面，压缩后保存为草稿封面。
const $ = (selector) => document.querySelector(selector);

function parseSize(size) {
  const match = String(size || '').match(/^(\d+)x(\d+)$/);
  return match ? { width: +match[1], height: +match[2] } : { width: 1024, height: 1024 };
}

function luminance(hex) {
  const value = String(hex || '#000000').replace('#', '');
  const channels = [0, 2, 4].map((i) => parseInt(value.slice(i, i + 2), 16) / 255);
  return channels[0] * .2126 + channels[1] * .7152 + channels[2] * .0722;
}

function roundedRect(ctx, x, y, width, height, radius) {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + width - r, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + r);
  ctx.lineTo(x + width, y + height - r);
  ctx.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
  ctx.lineTo(x + r, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function wrapCanvasText(ctx, text, maxWidth, maxLines) {
  const lines = [];
  let current = '';
  for (const char of Array.from(String(text || ''))) {
    const next = current + char;
    if (current && ctx.measureText(next).width > maxWidth) {
      lines.push(current);
      current = char;
      if (lines.length === maxLines) break;
    } else {
      current = next;
    }
  }
  if (lines.length < maxLines && current) lines.push(current);
  return lines;
}

function renderDesignedCover(design, size) {
  const { width, height } = parseSize(size);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('浏览器无法创建封面画布');

  const gradient = ctx.createLinearGradient(0, 0, width, height);
  gradient.addColorStop(0, design.backgroundStart || '#0f172a');
  gradient.addColorStop(1, design.backgroundEnd || '#1d4ed8');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, width, height);

  const accent = design.accent || '#22d3ee';
  ctx.save();
  if (design.style === 'minimal') {
    ctx.globalAlpha = .16;
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.arc(width * .84, height * .28, Math.min(width, height) * .28, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = .55;
    ctx.strokeStyle = accent;
    ctx.lineWidth = 6;
    ctx.strokeRect(width * .045, height * .045, width * .91, height * .91);
  } else if (design.style === 'editorial') {
    ctx.globalAlpha = .22;
    ctx.fillStyle = accent;
    ctx.fillRect(width * .72, 0, width * .28, height);
    ctx.globalAlpha = .5;
    ctx.fillStyle = design.textColor || '#ffffff';
    ctx.fillRect(width * .075, height * .2, 90, 8);
  } else if (design.style === 'bold') {
    ctx.globalAlpha = .24;
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.moveTo(width * .58, 0);
    ctx.lineTo(width, 0);
    ctx.lineTo(width, height * .72);
    ctx.closePath();
    ctx.fill();
    ctx.globalAlpha = .18;
    ctx.beginPath();
    ctx.moveTo(0, height);
    ctx.lineTo(width * .52, height);
    ctx.lineTo(0, height * .48);
    ctx.closePath();
    ctx.fill();
  } else {
    ctx.globalAlpha = .16;
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.arc(width * .86, height * .18, Math.min(width, height) * .34, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(width * .08, height * .92, Math.min(width, height) * .24, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = .18;
    ctx.strokeStyle = accent;
    ctx.lineWidth = 2;
    const step = Math.max(48, Math.round(width / 18));
    for (let x = -height; x < width + height; x += step) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x + height, height);
      ctx.stroke();
    }
  }
  ctx.restore();

  ctx.textBaseline = 'top';
  const margin = Math.round(width * .075);
  const badgeFont = Math.max(22, Math.round(Math.min(width, height) * .032));
  ctx.font = `700 ${badgeFont}px "PingFang SC","Microsoft YaHei",sans-serif`;
  const badge = design.badge || '技术文章';
  const badgeWidth = Math.min(width * .65, ctx.measureText(badge).width + badgeFont * 1.2);
  const badgeHeight = badgeFont * 2;
  ctx.fillStyle = accent;
  roundedRect(ctx, margin, Math.round(height * .095), badgeWidth, badgeHeight, badgeHeight / 2);
  ctx.fill();
  ctx.fillStyle = luminance(accent) > .55 ? '#0f172a' : '#ffffff';
  ctx.fillText(badge, margin + badgeFont * .6, Math.round(height * .095) + badgeFont * .5);

  const headlineSize = Math.max(54, Math.round(Math.min(width, height) * .095));
  const headlineY = Math.round(height * .29);
  ctx.fillStyle = design.textColor || '#ffffff';
  ctx.font = `800 ${headlineSize}px "PingFang SC","Microsoft YaHei",sans-serif`;
  ctx.shadowColor = 'rgba(0,0,0,.24)';
  ctx.shadowBlur = 18;
  const headlineLines = wrapCanvasText(ctx, design.headline, width - margin * 2, 3);
  const headlineLineHeight = Math.round(headlineSize * 1.18);
  headlineLines.forEach((line, index) => {
    ctx.fillText(line, margin, headlineY + index * headlineLineHeight);
  });

  const subtitleY = headlineY + headlineLines.length * headlineLineHeight + Math.round(height * .055);
  const subtitleSize = Math.max(28, Math.round(Math.min(width, height) * .04));
  ctx.font = `500 ${subtitleSize}px "PingFang SC","Microsoft YaHei",sans-serif`;
  ctx.shadowBlur = 10;
  ctx.globalAlpha = .9;
  const subtitleLines = wrapCanvasText(ctx, design.subheadline, width - margin * 2, 2);
  subtitleLines.forEach((line, index) => {
    ctx.fillText(line, margin, subtitleY + index * Math.round(subtitleSize * 1.45));
  });
  ctx.globalAlpha = 1;
  ctx.shadowBlur = 0;

  ctx.fillStyle = accent;
  ctx.fillRect(margin, height - Math.round(height * .12), Math.round(width * .12), 8);
  return canvas.toDataURL('image/jpeg', .9);
}

function compressCover(dataUrl) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const maxWidth = 1280;
      const maxHeight = 960;
      const width = img.naturalWidth || 1024;
      const height = img.naturalHeight || 1024;
      const scale = Math.min(1, maxWidth / width, maxHeight / height);
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(width * scale));
      canvas.height = Math.max(1, Math.round(height * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('浏览器无法创建图片画布'));
        return;
      }
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      try {
        resolve(canvas.toDataURL('image/jpeg', 0.88));
      } catch {
        reject(new Error('无法保存生成的封面图片'));
      }
    };
    img.onerror = () => reject(new Error('生成的封面图片无法加载'));
    img.src = dataUrl;
  });
}

export function initCoverAi({ getContext, applyCover, restoreCover, canRestore }) {
  const modal = $('#cover-ai-modal');
  const statusText = $('#cover-ai-status');
  const missing = $('#cover-ai-missing');
  const missingText = $('#cover-ai-missing-text');
  const work = $('#cover-ai-work');
  const instruction = $('#cover-ai-instruction');
  const runButton = $('#cover-ai-run');
  const restoreButton = $('#cover-ai-restore');
  const progress = $('#cover-ai-progress');
  const progressText = $('#cover-ai-progress-text');
  const errorBox = $('#cover-ai-error');
  const resultWrap = $('#cover-ai-result-wrap');
  const resultImg = $('#cover-ai-result-img');
  const resultMeta = $('#cover-ai-result-meta');
  const applyButton = $('#cover-ai-apply');
  const retryButton = $('#cover-ai-retry');
  const discardButton = $('#cover-ai-discard');

  let status = null;
  let busy = false;
  let pendingId = null;
  let generation = 0;
  let lastImage = null;

  function showError(message = '') {
    errorBox.textContent = message;
    errorBox.hidden = !message;
  }

  function setBusy(value, message = '') {
    busy = value;
    progress.hidden = !value;
    if (value) progressText.textContent = message;
    runButton.disabled = value || !status?.imageConfigured;
    applyButton.disabled = value || !lastImage;
    retryButton.disabled = value || !lastImage;
    discardButton.disabled = value || !lastImage;
    restoreButton.disabled = value || !canRestore();
  }

  function close() {
    if (!modal.hidden && pendingId) cancel();
    modal.hidden = true;
    $('#open-cover-ai').focus();
  }

  function cancel() {
    const requestId = pendingId;
    pendingId = null;
    generation += 1;
    if (requestId) Promise.resolve(chrome.runtime.sendMessage({ type: 'aiCancel', requestId })).catch(() => {});
    setBusy(false);
    showError('已取消生成封面');
  }

  async function refreshStatus() {
    try {
      status = await chrome.runtime.sendMessage({ type: 'aiStatus' });
    } catch {
      status = { imageConfigured: false, imageMessage: '无法连接扩展后台，请重新加载扩展' };
    }
    const hasImageModel = !!status?.imageConfigured;
    restoreButton.hidden = !canRestore();
    if (hasImageModel) {
      statusText.textContent = status.imageMode === 'design'
        ? `文本模型设计：${status.imageModel} · 本地排版 ${status.imageSize || '1024x1024'}`
        : `图片模型：${status.imageModel} · ${status.imageSize || '1024x1024'}`;
      missing.hidden = true;
      work.hidden = false;
    } else {
      statusText.textContent = '封面 AI 未配置';
      missingText.textContent = status?.imageMessage || '请先在设置页配置文本模型、服务地址和 API Key，或配置图片生成方式';
      missing.hidden = false;
      work.hidden = true;
    }
    setBusy(busy);
  }

  async function open() {
    const syncPanel = $('#sync-panel');
    const aiPanel = $('#ai-panel');
    if (syncPanel) syncPanel.hidden = true;
    if (aiPanel) aiPanel.hidden = true;
    modal.hidden = false;
    showError('');
    resultWrap.hidden = !lastImage;
    await refreshStatus();
  }

  async function run() {
    if (busy || !status?.imageConfigured) return;
    const context = getContext();
    if (!context.title.trim() && !context.text.trim()) {
      showError('请先输入文章标题或正文，再生成封面');
      return;
    }
    showError('');
    resultWrap.hidden = true;
    lastImage = null;
    const requestId = crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
    const current = ++generation;
    pendingId = requestId;
    setBusy(true, '正在生成封面，通常需要 10～60 秒…');
    try {
      const response = await chrome.runtime.sendMessage({
        type: 'aiImageGenerate',
        requestId,
        title: context.title,
        summary: context.summary,
        text: context.text,
        instruction: instruction.value.trim(),
      });
      if (current !== generation) return;
      if (!response?.ok) {
        if (response?.code === 'image_config' || response?.code === 'config' || response?.code === 'permission') {
          await refreshStatus();
        }
        throw new Error(response?.error || '封面生成失败');
      }
      const imageDataUrl = response.mode === 'design'
        ? renderDesignedCover(response.design, response.size)
        : response.imageDataUrl;
      lastImage = { ...response, imageDataUrl };
      resultImg.src = imageDataUrl;
      resultMeta.textContent = response.mode === 'design'
        ? `${response.size || '封面'}${response.model ? ' · ' + response.model : ''} · 文本设计本地渲染`
        : `${response.size || '封面'}${response.model ? ' · ' + response.model : ''}`;
      resultWrap.hidden = false;
      applyButton.disabled = false;
      applyButton.textContent = '设为封面';
    } catch (error) {
      if (current === generation) showError(error.message || '封面生成失败');
    } finally {
      if (current === generation) {
        pendingId = null;
        setBusy(false);
      }
    }
  }

  async function apply() {
    if (!lastImage || busy) return;
    applyButton.disabled = true;
    applyButton.textContent = '保存中…';
    try {
      const dataUrl = await compressCover(lastImage.imageDataUrl);
      await applyCover(dataUrl);
      resultMeta.textContent = '已设为当前草稿封面并保存';
      applyButton.textContent = '已设为封面';
      restoreButton.hidden = !canRestore();
      restoreButton.disabled = !canRestore();
    } catch (error) {
      applyButton.disabled = false;
      applyButton.textContent = '设为封面';
      showError(error.message || '无法应用生成的封面');
    }
  }

  $('#open-cover-ai').addEventListener('click', open);
  $('#cover-ai-close').addEventListener('click', close);
  $('#cover-ai-settings').addEventListener('click', () => chrome.runtime.openOptionsPage());
  $('#cover-ai-open-settings').addEventListener('click', () => chrome.runtime.openOptionsPage());
  runButton.addEventListener('click', run);
  $('#cover-ai-cancel').addEventListener('click', cancel);
  applyButton.addEventListener('click', apply);
  retryButton.addEventListener('click', run);
  discardButton.addEventListener('click', () => {
    lastImage = null;
    resultWrap.hidden = true;
    showError('');
    setBusy(false);
  });
  restoreButton.addEventListener('click', async () => {
    if (!canRestore()) return;
    restoreButton.disabled = true;
    try {
      await restoreCover();
      lastImage = null;
      resultWrap.hidden = true;
      applyButton.textContent = '设为封面';
      applyButton.disabled = true;
      restoreButton.hidden = true;
      showError('');
      statusText.textContent = `${status.imageMode === 'design' ? '文本模型设计' : '图片模型'}：${status.imageModel} · 已恢复原封面`;
    } catch (error) {
      showError(error.message || '恢复原封面失败');
    } finally {
      restoreButton.disabled = false;
    }
  });
  modal.addEventListener('click', (event) => {
    if (event.target === modal) close();
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.aiConfig && !modal.hidden) refreshStatus();
  });
  window.addEventListener('focus', () => {
    if (!modal.hidden) refreshStatus();
  });

  return { open, close, refreshStatus };
}
