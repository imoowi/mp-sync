import { CONFIG_FIELDS } from '../lib/config.js';
import { AI_PRESETS, aiOriginPattern, normalizeBaseUrl } from '../lib/ai.js';

const $ = (selector) => document.querySelector(selector);
$('#version').textContent = 'v' + chrome.runtime.getManifest().version;

// 平台令牌设置
const form = $('#form');
const platformConfig = (await chrome.storage.local.get('platformConfig')).platformConfig || {};
for (const [id, { name, fields }] of Object.entries(CONFIG_FIELDS)) {
  const fs = document.createElement('fieldset');
  fs.innerHTML = `<legend>${name}</legend>`;
  if (id === 'devto' || id === 'hashnode') {
    const link = document.createElement('a');
    link.className = 'platform-link';
    link.href = id === 'devto' ? 'https://dev.to/settings/extensions' : 'https://hashnode.com/settings/developer';
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.textContent = id === 'devto' ? 'dev.to API Key' : 'Hashnode Personal Access Token';
    fs.append(link);
  }
  for (const [key, label, type] of fields) {
    const l = document.createElement('label');
    l.append(label);
    const input = Object.assign(document.createElement('input'), { type, value: platformConfig[id]?.[key] || '' });
    input.dataset.id = id;
    input.dataset.key = key;
    l.append(input);
    fs.append(l);
  }
  form.append(fs);
}

function setMessage(element, text, type = '') {
  element.textContent = text;
  element.className = 'msg' + (type ? ' ' + type : '');
}

$('#save').addEventListener('click', async () => {
  const cfg = {};
  for (const input of form.querySelectorAll('input')) {
    (cfg[input.dataset.id] ||= {})[input.dataset.key] = input.value.trim();
  }
  await chrome.storage.local.set({ platformConfig: cfg });
  setMessage($('#msg'), '平台配置已保存', 'ok');
});

// AI 设置
const aiPreset = $('#ai-preset');
const aiStyle = $('#ai-style');
const aiBase = $('#ai-base');
const aiModel = $('#ai-model');
const aiKey = $('#ai-key');
const aiTemp = $('#ai-temp');
const aiRemember = $('#ai-remember');
const aiImageMode = $('#ai-image-mode');
const aiImageModel = $('#ai-image-model');
const aiImageSize = $('#ai-image-size');
const aiImageBase = $('#ai-image-base');
const aiImageKey = $('#ai-image-key');
const aiImageApiFields = $('#ai-image-api-fields');
const aiImageDesignHint = $('#ai-image-design-hint');
const aiMsg = $('#ai-msg');

for (const [id, preset] of Object.entries(AI_PRESETS)) {
  aiPreset.append(new Option(preset.label, id));
}

function updatePresetHint(id, fill = false) {
  const preset = AI_PRESETS[id] || AI_PRESETS.custom;
  aiModel.placeholder = preset.modelHint;
  if (!fill) return;
  aiBase.value = preset.baseUrl;
  aiStyle.value = preset.apiStyle;
}

function detectImageMode(config) {
  if (config.imageMode === 'design' || config.imageMode === 'images') return config.imageMode;
  const hint = `${config.imageModel || ''} ${config.imageBaseUrl || ''} ${config.baseUrl || ''}`;
  if (/deepseek/i.test(hint)) return 'design';
  return config.imageModel ? 'images' : 'design';
}

function updateImageModeFields() {
  const design = aiImageMode.value !== 'images';
  aiImageApiFields.hidden = design;
  aiImageDesignHint.hidden = !design;
}

async function loadAiConfig() {
  const local = await chrome.storage.local.get(['aiConfig', 'aiApiKey', 'aiImageApiKey']);
  let sessionKeys = {};
  try {
    sessionKeys = await chrome.storage.session.get(['aiApiKey', 'aiImageApiKey']);
  } catch {}
  const config = local.aiConfig || {};
  aiPreset.value = config.preset && AI_PRESETS[config.preset] ? config.preset : 'custom';
  aiBase.value = config.baseUrl || '';
  aiStyle.value = (config.preset === 'deepseek' || /(^|\.)deepseek\.com/i.test(aiBase.value)) ? 'chat'
    : config.apiStyle === 'responses' ? 'responses' : 'chat';
  aiModel.value = config.model || '';
  aiTemp.value = config.temperature ?? 0.7;
  aiRemember.checked = !!config.rememberKey;
  aiKey.value = local.aiApiKey || sessionKeys.aiApiKey || '';
  aiImageMode.value = detectImageMode(config);
  aiImageModel.value = config.imageModel || '';
  aiImageSize.value = config.imageSize || '1024x1024';
  aiImageBase.value = config.imageBaseUrl || '';
  aiImageKey.value = local.aiImageApiKey || sessionKeys.aiImageApiKey || '';
  updatePresetHint(aiPreset.value);
  updateImageModeFields();
}

aiPreset.addEventListener('change', () => updatePresetHint(aiPreset.value, true));
aiImageMode.addEventListener('change', updateImageModeFields);
aiBase.addEventListener('change', () => {
  if (/(^|\/\/|\.)deepseek\.com/i.test(aiBase.value)) aiStyle.value = 'chat';
});

function readAiForm() {
  const baseRaw = aiBase.value.trim();
  const baseUrl = baseRaw ? normalizeBaseUrl(baseRaw) : '';
  const imageBaseRaw = aiImageBase.value.trim();
  const imageBaseUrl = imageBaseRaw ? normalizeBaseUrl(imageBaseRaw) : '';
  const model = aiModel.value.trim();
  const temperature = Number(aiTemp.value);
  if (!Number.isFinite(temperature) || temperature < 0 || temperature > 2) {
    throw new Error('温度必须是 0 到 2 之间的数字');
  }
  return {
    config: {
      preset: aiPreset.value || 'custom',
      baseUrl,
      apiStyle: aiStyle.value === 'responses' ? 'responses' : 'chat',
      model,
      temperature: Math.round(temperature * 100) / 100,
      rememberKey: aiRemember.checked,
      imageMode: aiImageMode.value,
      imageModel: aiImageModel.value.trim(),
      imageSize: aiImageSize.value,
      imageBaseUrl,
    },
    apiKey: aiKey.value.trim(),
    imageKey: aiImageKey.value.trim(),
  };
}

async function ensureOriginPermissions(config) {
  const bases = config.imageMode === 'images' ? [config.baseUrl, config.imageBaseUrl] : [config.baseUrl];
  const origins = [...new Set(bases.filter(Boolean).map(aiOriginPattern))];
  if (!origins.length) return;
  const granted = await chrome.permissions.contains({ origins });
  if (granted) return;
  const ok = await chrome.permissions.request({ origins });
  if (!ok) throw new Error(`未授权访问 ${origins.join('、')}，无法调用该 AI 服务`);
}

async function persistAiConfig(data) {
  await chrome.storage.local.set({ aiConfig: data.config });
  if (data.config.rememberKey) {
    if (data.apiKey) await chrome.storage.local.set({ aiApiKey: data.apiKey });
    else await chrome.storage.local.remove('aiApiKey');
    if (data.imageKey) await chrome.storage.local.set({ aiImageApiKey: data.imageKey });
    else await chrome.storage.local.remove('aiImageApiKey');
    await chrome.storage.session.remove(['aiApiKey', 'aiImageApiKey']).catch(() => {});
  } else {
    await chrome.storage.local.remove('aiApiKey');
    await chrome.storage.local.remove('aiImageApiKey');
    if (data.apiKey) await chrome.storage.session.set({ aiApiKey: data.apiKey });
    else await chrome.storage.session.remove('aiApiKey').catch(() => {});
    if (data.imageKey) await chrome.storage.session.set({ aiImageApiKey: data.imageKey });
    else await chrome.storage.session.remove('aiImageApiKey').catch(() => {});
  }
}

$('#ai-save').addEventListener('click', async () => {
  let data;
  try {
    data = readAiForm();
  } catch (error) {
    setMessage(aiMsg, error.message, 'error');
    return;
  }
  try {
    await ensureOriginPermissions(data.config);
    await persistAiConfig(data);
    setMessage(aiMsg, data.config.rememberKey ? 'AI 配置已保存，API Key 已记住' : 'AI 配置已保存，API Key 仅在本次会话有效', 'ok');
  } catch (error) {
    setMessage(aiMsg, '保存失败：' + error.message, 'error');
  }
});

$('#ai-test').addEventListener('click', async (event) => {
  let data;
  try {
    data = readAiForm();
    if (!data.config.baseUrl || !data.config.model || !data.apiKey) {
      throw new Error('请先填写服务地址、模型和 API Key');
    }
  } catch (error) {
    setMessage(aiMsg, error.message, 'error');
    return;
  }
  const button = event.currentTarget;
  button.disabled = true;
  try {
    await ensureOriginPermissions(data.config);
    await persistAiConfig(data);
    setMessage(aiMsg, '正在测试连接…');
    const result = await chrome.runtime.sendMessage({ type: 'aiTest' });
    if (!result?.ok) throw new Error(result?.error || '连接测试失败');
    setMessage(aiMsg, `连接成功${result.model ? '：' + result.model : ''}`, 'ok');
  } catch (error) {
    setMessage(aiMsg, '测试失败：' + error.message, 'error');
  } finally {
    button.disabled = false;
  }
});

await loadAiConfig();
