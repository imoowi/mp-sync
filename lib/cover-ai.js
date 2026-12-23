// 封面 AI：根据文章信息生成封面图，兼容 OpenAI Images API 与常见兼容实现。
import { AiError, httpErrorMessage, normalizeAiConfig, normalizeBaseUrl, requestAi } from './ai.js';

export const COVER_IMAGE_SIZES = ['1024x1024', '1536x1024', '1024x1536'];

export function normalizeCoverImageConfig(stored = {}) {
  const baseUrl = normalizeBaseUrl(stored.imageBaseUrl || stored.baseUrl);
  const apiKey = String(stored.imageApiKey || stored.apiKey || '').trim();
  const model = String(stored.imageModel || stored.model || '').trim();
  if (!model) throw new AiError('请先在扩展设置页填写封面图片模型', 'image_config');
  if (!apiKey) throw new AiError('请先在扩展设置页填写封面图片 API Key，或填写上方通用 AI API Key', 'image_config');
  const size = COVER_IMAGE_SIZES.includes(stored.imageSize) ? stored.imageSize : '1024x1024';
  return { baseUrl, apiKey, model, size };
}

export function resolveCoverImageMode(stored = {}) {
  if (stored.imageMode === 'design' || stored.imageMode === 'images') return stored.imageMode;
  const hint = `${stored.imageModel || ''} ${stored.imageBaseUrl || ''} ${stored.baseUrl || ''}`;
  if (/deepseek/i.test(hint)) return 'design';
  return stored.imageModel ? 'images' : 'design';
}

export function normalizeCoverDesignConfig(stored = {}) {
  const source = {
    baseUrl: stored.baseUrl || stored.imageBaseUrl,
    apiStyle: stored.apiStyle,
    model: stored.model || stored.imageModel,
    temperature: stored.temperature,
  };
  const config = normalizeAiConfig(source);
  const apiKey = String(stored.apiKey || stored.imageApiKey || '').trim();
  if (!apiKey) throw new AiError('请先在扩展设置页填写文本 AI API Key', 'image_config');
  const size = COVER_IMAGE_SIZES.includes(stored.imageSize) ? stored.imageSize : '1024x1024';
  return { ...config, apiKey, size };
}

export function buildCoverImageEndpoint(baseUrl) {
  const url = new URL(normalizeBaseUrl(baseUrl));
  let path = url.pathname.replace(/\/+$/, '');
  if (/\/images\/generations$/i.test(path)) return url.toString();
  if (/\/images\/edits$/i.test(path)) path = path.replace(/\/images\/edits$/i, '');
  else if (/\/chat\/completions$/i.test(path)) path = path.replace(/\/chat\/completions$/i, '');
  else if (/\/responses$/i.test(path)) path = path.replace(/\/responses$/i, '');
  url.pathname = `${path}/images/generations`;
  return url.toString();
}

const DEFAULT_DESIGN = {
  headline: 'AI 工程实践',
  subheadline: '深入理解技术背后的原理与方法',
  badge: '技术文章',
  style: 'tech',
  backgroundStart: '#0f172a',
  backgroundEnd: '#1d4ed8',
  accent: '#22d3ee',
  textColor: '#ffffff',
};

function cleanLine(value, max, fallback) {
  const text = String(value || '').replace(/\s+/g, ' ').trim();
  return (text || fallback).slice(0, max);
}

function safeHex(value, fallback) {
  const text = String(value || '').trim();
  return /^#[0-9a-f]{6}$/i.test(text) ? text : fallback;
}

export function parseCoverDesign(text) {
  const raw = String(text || '').trim();
  if (!raw) throw new AiError('文本模型没有返回封面设计内容', 'design_response');
  let parsed = null;
  try {
    parsed = JSON.parse(raw.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim());
  } catch {
    const start = raw.indexOf('{');
    const end = raw.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        parsed = JSON.parse(raw.slice(start, end + 1));
      } catch {}
    }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new AiError('文本模型返回的封面设计不是有效 JSON，请重试或更换模型', 'design_response');
  }
  const style = ['tech', 'minimal', 'editorial', 'bold'].includes(parsed.style) ? parsed.style : 'tech';
  return {
    headline: cleanLine(parsed.headline || parsed.title, 26, DEFAULT_DESIGN.headline),
    subheadline: cleanLine(parsed.subheadline || parsed.subtitle, 52, DEFAULT_DESIGN.subheadline),
    badge: cleanLine(parsed.badge || parsed.tag, 12, DEFAULT_DESIGN.badge),
    style,
    backgroundStart: safeHex(parsed.backgroundStart, DEFAULT_DESIGN.backgroundStart),
    backgroundEnd: safeHex(parsed.backgroundEnd, DEFAULT_DESIGN.backgroundEnd),
    accent: safeHex(parsed.accent, DEFAULT_DESIGN.accent),
    textColor: safeHex(parsed.textColor, DEFAULT_DESIGN.textColor),
  };
}

export function buildCoverDesignPrompt(options = {}) {
  const title = cleanLine(options.title, 120, '');
  const summary = cleanLine(options.summary, 500, '');
  const text = cleanLine(options.text, 1800, '');
  const instruction = cleanLine(options.instruction, 500, '');
  if (!title && !summary && !text) throw new AiError('请先输入文章标题或正文，再生成封面', 'empty');
  const brief = [title && `标题：${title}`, summary && `摘要：${summary}`, text && `正文节选：${text}`]
    .filter(Boolean).join('\n');
  return {
    system: [
      '你是微信公众号封面设计师。请根据文章内容设计一张 1024 像素级别的现代封面版式。',
      '只返回一个 JSON 对象，不要 Markdown 代码围栏，不要解释。',
      'JSON 字段必须为：',
      '{"headline":"主标题，最多16个汉字","subheadline":"副标题，最多28个汉字","badge":"小标签，最多8个汉字","style":"tech|minimal|editorial|bold","backgroundStart":"#RRGGBB","backgroundEnd":"#RRGGBB","accent":"#RRGGBB","textColor":"#RRGGBB"}',
      '主标题要短、有信息量；副标题补充核心价值。确保文字与背景有足够对比度，配色协调。',
    ].join('\n'),
    user: `${brief}${instruction ? `\n\n用户视觉要求：${instruction}` : ''}`,
  };
}

export async function generateCoverDesign(config, options = {}, requestOptions = {}) {
  const cfg = normalizeCoverDesignConfig(config);
  const prompt = buildCoverDesignPrompt(options);
  const response = await requestAi(cfg, prompt, {
    ...requestOptions,
    maxTokens: 1000,
    timeoutMs: requestOptions.timeoutMs || 60000,
  });
  return {
    design: parseCoverDesign(response.text),
    model: response.model,
    size: cfg.size,
    usage: response.usage || null,
  };
}

export function buildCoverImagePrompt(options = {}) {
  const title = String(options.title || '').trim();
  const summary = String(options.summary || '').trim().slice(0, 600);
  const text = String(options.text || '').trim().slice(0, 2400);
  const instruction = String(options.instruction || '').trim().slice(0, 1200);
  if (!title && !summary && !text) throw new AiError('请先输入文章标题或正文，再生成封面', 'empty');
  const theme = [title && `标题：${title}`, summary && `摘要：${summary}`, text && `正文节选：${text}`]
    .filter(Boolean).join('\n');
  return [
    '请为下面的微信公众号文章生成一张专业、清晰、有吸引力的文章封面图。',
    `文章信息：\n${theme}`,
    instruction ? `额外视觉要求：${instruction}` : '',
    '要求：画面简洁、主体明确、适合作为文章缩略图；不要出现大段文字、水印、二维码或品牌商标。',
  ].filter(Boolean).join('\n\n');
}

function bytesToBase64(bytes) {
  if (typeof Buffer !== 'undefined') return Buffer.from(bytes).toString('base64');
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

function imageMime(value, fallback = 'image/png') {
  const raw = String(value || '').toLowerCase().replace(/^\./, '');
  if (!raw) return fallback;
  if (raw === 'jpg' || raw === 'jpeg' || raw === 'image/jpeg') return 'image/jpeg';
  if (raw === 'webp' || raw === 'image/webp') return 'image/webp';
  if (raw === 'png' || raw === 'image/png') return 'image/png';
  return fallback;
}

async function imageFromUrl(url, fetchImpl, signal) {
  try {
    const res = await fetchImpl(url, { signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const blob = await res.blob();
    const bytes = new Uint8Array(await blob.arrayBuffer());
    return `data:${blob.type || 'image/png'};base64,${bytesToBase64(bytes)}`;
  } catch (error) {
    throw new AiError(`图片已生成，但无法读取服务返回的图片地址：${error.message || '网络错误'}。请使用支持 b64_json 的模型或接口`, 'image_response');
  }
}

export async function requestCoverImage(config, prompt, options = {}) {
  const cfg = normalizeCoverImageConfig(config);
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  if (typeof fetchImpl !== 'function') throw new AiError('当前环境不支持网络请求', 'network');
  const endpoint = buildCoverImageEndpoint(cfg.baseUrl);
  const baseBody = { model: cfg.model, prompt, n: 1, size: cfg.size };
  const supportsBase64Flag = !/^gpt-image/i.test(cfg.model);
  if (supportsBase64Flag) baseBody.response_format = 'b64_json';

  const controller = new AbortController();
  let externalAbort = false;
  let timedOut = false;
  const parentSignal = options.signal;
  const onAbort = () => {
    externalAbort = true;
    controller.abort();
  };
  if (parentSignal) {
    if (parentSignal.aborted) onAbort();
    else parentSignal.addEventListener('abort', onAbort, { once: true });
  }
  const timeoutMs = options.timeoutMs || 120000;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  try {
    const post = (body) => fetchImpl(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cfg.apiKey}` },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    let res = await post(baseBody);
    let raw = await res.text();
    if (!res.ok && res.status === 400 && baseBody.response_format) {
      const retryBody = { ...baseBody };
      delete retryBody.response_format;
      res = await post(retryBody);
      raw = await res.text();
    }
    if (!res.ok) {
      throw new AiError(
        httpErrorMessage(res.status, raw, cfg.apiKey),
        res.status === 401 || res.status === 403 ? 'auth' : 'http',
      );
    }
    let data;
    try {
      data = JSON.parse(raw);
    } catch {
      throw new AiError('图片服务返回了无法解析的数据', 'image_response');
    }
    const item = Array.isArray(data?.data) ? data.data[0] : null;
    if (!item) throw new AiError('图片服务没有返回封面图', 'image_response');
    let imageDataUrl;
    if (typeof item.b64_json === 'string' && item.b64_json.trim()) {
      const mime = imageMime(data.output_format || data.format || 'png');
      imageDataUrl = `data:${mime};base64,${item.b64_json.trim()}`;
    } else if (typeof item.url === 'string' && item.url.trim()) {
      imageDataUrl = await imageFromUrl(item.url, fetchImpl, controller.signal);
    } else {
      throw new AiError('图片服务返回结果中没有图片数据', 'image_response');
    }
    return {
      imageDataUrl,
      model: data.model || cfg.model,
      size: cfg.size,
      revisedPrompt: item.revised_prompt || '',
      usage: data.usage || null,
    };
  } catch (error) {
    if (error instanceof AiError) throw error;
    if (externalAbort) throw new AiError('已取消生成封面', 'aborted');
    if (timedOut) throw new AiError(`封面生成超时（${Math.round(timeoutMs / 1000)} 秒），请稍后重试`, 'timeout');
    if (error?.name === 'AbortError') throw new AiError('封面生成已取消', 'aborted');
    throw new AiError(`无法连接图片生成服务：${error?.message || '网络错误'}`, 'network');
  } finally {
    clearTimeout(timer);
    if (parentSignal) parentSignal.removeEventListener('abort', onAbort);
  }
}
