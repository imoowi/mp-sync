// 编辑页 AI 助手：范围识别、请求、结果预览、应用与原位撤销。
import { AI_ACTIONS, AI_MAX_INPUT_CHARS } from '../lib/ai.js';

const $ = (selector) => document.querySelector(selector);

export function initAi({ md, title, summary, preview, changed }) {
  const panel = $('#ai-panel');
  const statusText = $('#ai-model-status');
  const missing = $('#ai-config-missing');
  const missingText = $('#ai-missing-text');
  const work = $('#ai-work');
  const scopeText = $('#ai-scope');
  const instruction = $('#ai-instruction');
  const progress = $('#ai-progress');
  const progressText = $('#ai-progress-text');
  const errorBox = $('#ai-error');
  const resultWrap = $('#ai-result-wrap');
  const resultTitle = $('#ai-result-title');
  const resultMeta = $('#ai-result-meta');
  const resultBox = $('#ai-result');
  const applyButton = $('#ai-apply');
  const copyButton = $('#ai-copy');
  const retryButton = $('#ai-retry');
  const deleteButton = $('#ai-discard');
  const actionButtons = Array.from(document.querySelectorAll('[data-ai-action]'));
  const customButton = $('#ai-custom-run');

  let status = null;
  let busy = false;
  let pendingId = null;
  let generation = 0;
  let lastResult = null;

  function showError(message = '') {
    errorBox.textContent = message;
    errorBox.hidden = !message;
  }

  function setBusy(value, message = '') {
    busy = value;
    progress.hidden = !value;
    if (value) progressText.textContent = message;
    for (const button of actionButtons) button.disabled = value || !status?.configured;
    customButton.disabled = value || !status?.configured;
    for (const button of [copyButton, retryButton, applyButton, deleteButton]) {
      if (button === applyButton && lastResult?.applied) button.disabled = true;
      else button.disabled = value;
    }
  }

  function close() {
    if (!panel.hidden && pendingId) cancel();
    panel.hidden = true;
  }

  function cancel() {
    const requestId = pendingId;
    pendingId = null;
    generation += 1;
    if (requestId) Promise.resolve(chrome.runtime.sendMessage({ type: 'aiCancel', requestId })).catch(() => {});
    setBusy(false);
    showError('已取消生成');
  }

  async function refreshStatus() {
    try {
      status = await chrome.runtime.sendMessage({ type: 'aiStatus' });
    } catch {
      status = { configured: false, message: '无法连接扩展后台，请重新加载扩展' };
    }
    if (status?.configured) {
      statusText.textContent = `${status.host} · ${status.model}`;
      statusText.title = `${status.apiStyle === 'responses' ? 'Responses API' : 'Chat Completions'} · ${status.baseUrl}`;
      missing.hidden = true;
      work.hidden = false;
      setBusy(busy);
      updateScope();
    } else {
      statusText.textContent = '未配置';
      statusText.title = '';
      missingText.textContent = status?.message || '请先在设置页配置 AI 服务';
      missing.hidden = false;
      work.hidden = true;
      resultWrap.hidden = true;
    }
  }

  async function open() {
    const syncPanel = $('#sync-panel');
    if (syncPanel) syncPanel.hidden = true;
    panel.hidden = false;
    showError('');
    await refreshStatus();
  }

  function actionScope(action) {
    const def = AI_ACTIONS[action];
    const start = md.selectionStart;
    const end = md.selectionEnd;
    const selected = md.value.slice(start, end);
    if (!def?.wholeOnly && selected.trim()) {
      return { mode: 'selection', start, end, text: selected };
    }
    return { mode: 'whole', start: 0, end: md.value.length, text: md.value };
  }

  function updateScope() {
    if (panel.hidden || !status?.configured) return;
    const start = md.selectionStart;
    const end = md.selectionEnd;
    const selected = md.value.slice(start, end);
    if (selected.trim()) {
      scopeText.textContent = `处理范围：选中内容（${selected.length} 字）。摘要和标题建议仍使用全文。`;
    } else {
      scopeText.textContent = `处理范围：当前正文（${md.value.length} 字）。没有选中文字时处理全文。`;
    }
  }

  function applyButtonLabel(action, scope) {
    if (action === 'summary') return '填入摘要';
    if (action === 'titles') return '采用第一条标题';
    return scope.mode === 'selection' ? '替换选中内容' : '替换正文';
  }

  function showResult(response, action, customInstruction, scope) {
    lastResult = {
      action,
      instruction: customInstruction,
      scope,
      text: response.text,
      applied: false,
    };
    resultTitle.textContent = `${AI_ACTIONS[action]?.label || 'AI'}结果`;
    resultMeta.textContent = `${response.text.length} 字${response.model ? ' · ' + response.model : ''}`;
    resultBox.value = response.text;
    applyButton.textContent = applyButtonLabel(action, scope);
    applyButton.disabled = false;
    resultWrap.hidden = false;
  }

  async function run(action, customInstruction = '') {
    if (busy || !status?.configured) return;
    if (action === 'custom' && !customInstruction.trim()) {
      showError('请输入自定义处理要求');
      instruction.focus();
      return;
    }
    let scope = actionScope(action);
    if (action === 'titles' && !scope.text.trim() && title.value.trim()) {
      scope = { mode: 'title', start: 0, end: 0, text: title.value.trim() };
    }
    if (!scope.text.trim()) {
      showError('没有可供 AI 处理的内容，请先输入标题或正文');
      return;
    }
    if (scope.text.length > AI_MAX_INPUT_CHARS) {
      showError(`内容共 ${scope.text.length} 字，超过单次 ${AI_MAX_INPUT_CHARS} 字上限，请只选中需要处理的片段`);
      return;
    }
    showError('');
    resultWrap.hidden = true;
    lastResult = null;
    const requestId = crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
    const current = ++generation;
    pendingId = requestId;
    setBusy(true, `正在${AI_ACTIONS[action]?.label || '处理'}…`);
    try {
      const response = await chrome.runtime.sendMessage({
        type: 'aiGenerate',
        requestId,
        action,
        text: scope.text,
        instruction: customInstruction.trim(),
        title: title.value.trim(),
      });
      if (current !== generation) return;
      if (!response?.ok) {
        if (response?.code === 'config' || response?.code === 'permission') await refreshStatus();
        throw new Error(response?.error || 'AI 请求失败');
      }
      showResult(response, action, customInstruction.trim(), scope);
    } catch (error) {
      if (current === generation) showError(error.message || 'AI 请求失败');
    } finally {
      if (current === generation) {
        pendingId = null;
        setBusy(false);
      }
    }
  }

  function markApplied(message) {
    if (!lastResult) return;
    lastResult.applied = true;
    applyButton.disabled = true;
    applyButton.textContent = '已应用';
    resultMeta.textContent = message;
  }

  function applyResult() {
    if (!lastResult || lastResult.applied) return;
    const { action, scope, text } = lastResult;
    if (action === 'summary') {
      summary.value = text;
      summary.dispatchEvent(new Event('input', { bubbles: true }));
      summary.focus();
      markApplied('已填入摘要');
      return;
    }
    if (action === 'titles') {
      const first = text.split(/\r?\n/)
        .map((line) => line.trim().replace(/^(?:\d+[.、)]|[-*])\s*/, ''))
        .find(Boolean);
      if (!first) {
        showError('没有识别到可用标题');
        return;
      }
      title.value = first;
      title.dispatchEvent(new Event('input', { bubbles: true }));
      title.focus();
      markApplied('已采用第一条标题');
      return;
    }
    if (scope.mode === 'title') {
      md.value = `${text}\n`;
      md.dispatchEvent(new Event('input', { bubbles: true }));
      markApplied('已写入正文');
      return;
    }
    if (md.value.slice(scope.start, scope.end) !== scope.text) {
      showError('正文在生成期间发生了变化，请重新生成或手动复制结果');
      return;
    }
    md.focus();
    md.setSelectionRange(scope.start, scope.end);
    document.execCommand('insertText', false, text);
    preview();
    changed();
    markApplied(scope.mode === 'selection' ? '已替换选中内容' : '已替换正文');
  }

  $('#open-ai').addEventListener('click', open);
  $('#ai-close').addEventListener('click', close);
  $('#ai-settings').addEventListener('click', () => chrome.runtime.openOptionsPage());
  $('#ai-cancel').addEventListener('click', cancel);
  $('#ai-open-settings').addEventListener('click', () => chrome.runtime.openOptionsPage());
  for (const button of actionButtons) {
    button.addEventListener('click', () => run(button.dataset.aiAction));
  }
  customButton.addEventListener('click', () => run('custom', instruction.value));
  copyButton.addEventListener('click', async () => {
    if (!lastResult) return;
    try {
      await navigator.clipboard.writeText(lastResult.text);
      copyButton.textContent = '已复制';
      setTimeout(() => (copyButton.textContent = '复制'), 1200);
    } catch {
      showError('复制失败，请手动选中结果复制');
    }
  });
  retryButton.addEventListener('click', () => {
    if (lastResult) run(lastResult.action, lastResult.instruction);
  });
  applyButton.addEventListener('click', applyResult);
  deleteButton.addEventListener('click', () => {
    lastResult = null;
    resultWrap.hidden = true;
    showError('');
  });
  for (const eventName of ['select', 'keyup', 'mouseup', 'input']) {
    md.addEventListener(eventName, updateScope);
  }
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.aiConfig && !panel.hidden) refreshStatus();
  });
  window.addEventListener('focus', () => {
    if (!panel.hidden) refreshStatus();
  });

  return { open, close, refreshStatus };
}
