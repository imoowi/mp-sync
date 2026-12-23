import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCoverImageEndpoint, buildCoverImagePrompt, buildCoverDesignPrompt, generateCoverDesign,
  normalizeCoverDesignConfig, normalizeCoverImageConfig, parseCoverDesign, requestCoverImage,
  resolveCoverImageMode,
} from '../lib/cover-ai.js';
import { rehostImages } from '../lib/images.js';

const stored = {
  baseUrl: 'https://text.example.com/v1',
  apiKey: 'text-key',
  imageModel: 'image-model',
  imageSize: '1536x1024',
};

test('封面 AI 配置：可复用主配置，也可独立覆盖地址与密钥', () => {
  assert.deepEqual(normalizeCoverImageConfig(stored), {
    baseUrl: 'https://text.example.com/v1', apiKey: 'text-key', model: 'image-model', size: '1536x1024',
  });
  assert.deepEqual(normalizeCoverImageConfig({
    ...stored,
    imageBaseUrl: 'https://image.example.com/v1/',
    imageApiKey: 'image-key',
    imageSize: 'bad',
  }), {
    baseUrl: 'https://image.example.com/v1', apiKey: 'image-key', model: 'image-model', size: '1024x1024',
  });
  assert.equal(normalizeCoverImageConfig({
    baseUrl: 'https://image.example.com/v1', apiKey: 'image-key', model: 'normalized-model', size: '1024x1024',
  }).model, 'normalized-model');
  assert.throws(() => normalizeCoverImageConfig({ ...stored, imageModel: '' }), /封面图片模型/);
  assert.throws(() => normalizeCoverImageConfig({ ...stored, apiKey: '', imageApiKey: '' }), /API Key/);
});

test('封面生成方式：DeepSeek 自动使用文本设计排版模式', () => {
  assert.equal(resolveCoverImageMode({ ...stored, imageModel: 'deepseek-flash' }), 'design');
  assert.equal(resolveCoverImageMode({ ...stored, imageModel: 'deepseek-flash', imageMode: 'images' }), 'images');
  assert.equal(resolveCoverImageMode(stored), 'images');
  assert.equal(resolveCoverImageMode({ baseUrl: stored.baseUrl, imageModel: '' }), 'design');
  assert.deepEqual(normalizeCoverDesignConfig({
    baseUrl: 'https://api.deepseek.com', apiStyle: 'chat', model: 'deepseek-flash',
    temperature: 0.7, apiKey: 'secret', imageSize: '1536x1024',
  }), {
    baseUrl: 'https://api.deepseek.com', apiStyle: 'chat', model: 'deepseek-flash',
    temperature: 0.7, apiKey: 'secret', size: '1536x1024',
  });
});

test('封面设计：解析代码围栏 JSON 并校验配色和长度', () => {
  const design = parseCoverDesign('```json\n{"headline":"GPU 推理为什么离不开显卡","subheadline":"从矩阵乘法到显存带宽的完整理解","badge":"AI 工程之路","style":"tech","backgroundStart":"#001122","backgroundEnd":"bad","accent":"#22d3ee","textColor":"#ffffff"}\n```');
  assert.equal(design.headline, 'GPU 推理为什么离不开显卡');
  assert.equal(design.backgroundStart, '#001122');
  assert.equal(design.backgroundEnd, '#1d4ed8');
  assert.equal(design.style, 'tech');
  assert.throws(() => parseCoverDesign('不是 JSON'), /不是有效 JSON/);
  const prompt = buildCoverDesignPrompt({ title: '测试标题', text: '正文', instruction: '简洁科技风' });
  assert.match(prompt.system, /只返回一个 JSON 对象/);
  assert.match(prompt.user, /用户视觉要求：简洁科技风/);
});

test('DeepSeek 封面设计：走文本 Chat Completions 并返回结构化版式', async () => {
  let captured;
  const fetchImpl = async (url, options) => {
    captured = { url, body: JSON.parse(options.body) };
    return {
      ok: true, status: 200,
      text: async () => JSON.stringify({
        model: 'deepseek-flash',
        choices: [{ message: { content: JSON.stringify({
          headline: '把复杂技术讲清楚',
          subheadline: '从原理到实践，构建完整知识体系',
          badge: 'AI 工程之路',
          style: 'editorial',
          backgroundStart: '#111827',
          backgroundEnd: '#1e40af',
          accent: '#fbbf24',
          textColor: '#ffffff',
        }) } }],
      }),
    };
  };
  const result = await generateCoverDesign({
    baseUrl: 'https://api.deepseek.com', apiStyle: 'chat', model: 'deepseek-flash',
    temperature: 0.7, apiKey: 'secret', size: '1024x1024',
  }, { title: '测试标题', summary: '摘要', text: '正文', instruction: '简洁' }, { fetchImpl });
  assert.equal(captured.url, 'https://api.deepseek.com/chat/completions');
  assert.equal(captured.body.model, 'deepseek-flash');
  assert.equal(result.design.headline, '把复杂技术讲清楚');
  assert.equal(result.design.style, 'editorial');
  assert.equal(result.model, 'deepseek-flash');
});

test('封面 AI 地址与提示词', () => {
  assert.equal(buildCoverImageEndpoint('https://api.example.com/v1'), 'https://api.example.com/v1/images/generations');
  assert.equal(buildCoverImageEndpoint('https://api.example.com/v1/images/generations'), 'https://api.example.com/v1/images/generations');
  assert.equal(buildCoverImageEndpoint('https://api.example.com/v1/chat/completions'), 'https://api.example.com/v1/images/generations');
  const prompt = buildCoverImagePrompt({
    title: 'GPU 推理为什么需要显卡',
    summary: '解释 GPU 的并行计算优势',
    text: '正文第一段',
    instruction: '蓝绿色科技感，不要文字',
  });
  assert.match(prompt, /GPU 推理为什么需要显卡/);
  assert.match(prompt, /蓝绿色科技感/);
  assert.match(prompt, /不要出现大段文字/);
  assert.throws(() => buildCoverImagePrompt({}), /请先输入/);
});

test('封面 AI：非 GPT Image 模型请求 b64_json 并返回 data URL', async () => {
  let captured;
  const fetchImpl = async (url, options) => {
    captured = { url, body: JSON.parse(options.body), auth: options.headers.Authorization };
    return {
      ok: true, status: 200,
      text: async () => JSON.stringify({
        model: 'image-model',
        data: [{ b64_json: 'aGVsbG8=', revised_prompt: 'revised' }],
        usage: { total_tokens: 10 },
      }),
    };
  };
  const result = await requestCoverImage(stored, '测试提示词', { fetchImpl });
  assert.equal(captured.url, 'https://text.example.com/v1/images/generations');
  assert.equal(captured.auth, 'Bearer text-key');
  assert.equal(captured.body.model, 'image-model');
  assert.equal(captured.body.size, '1536x1024');
  assert.equal(captured.body.n, 1);
  assert.equal(captured.body.response_format, 'b64_json');
  assert.equal(result.imageDataUrl, 'data:image/png;base64,aGVsbG8=');
  assert.equal(result.revisedPrompt, 'revised');
});

test('封面 AI：GPT Image 模型不带已废弃的 response_format', async () => {
  let body;
  const fetchImpl = async (_url, options) => {
    body = JSON.parse(options.body);
    return {
      ok: true, status: 200,
      text: async () => JSON.stringify({ data: [{ b64_json: 'aW1hZ2U=' }], output_format: 'webp' }),
    };
  };
  const result = await requestCoverImage({ ...stored, imageModel: 'gpt-image-test' }, 'prompt', { fetchImpl });
  assert.equal('response_format' in body, false);
  assert.equal(result.imageDataUrl, 'data:image/webp;base64,aW1hZ2U=');
});

test('封面 AI：400 时自动去掉 response_format 重试', async () => {
  const bodies = [];
  const fetchImpl = async (_url, options) => {
    const body = JSON.parse(options.body);
    bodies.push(body);
    if ('response_format' in body) {
      return { ok: false, status: 400, text: async () => JSON.stringify({ error: { message: 'response_format unsupported' } }) };
    }
    return { ok: true, status: 200, text: async () => JSON.stringify({ data: [{ b64_json: 'b2s=' }] }) };
  };
  const result = await requestCoverImage(stored, 'prompt', { fetchImpl });
  assert.equal(bodies.length, 2);
  assert.equal('response_format' in bodies[0], true);
  assert.equal('response_format' in bodies[1], false);
  assert.match(result.imageDataUrl, /^data:image\/png;base64,/);
});

test('封面 AI：兼容返回图片 URL 并转为 data URL', async () => {
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(url);
    if (calls.length === 1) {
      return { ok: true, status: 200, text: async () => JSON.stringify({ data: [{ url: 'https://cdn.example.com/cover.png' }] }) };
    }
    return {
      ok: true, status: 200,
      blob: async () => new Blob([new Uint8Array([1, 2, 3])], { type: 'image/png' }),
    };
  };
  const result = await requestCoverImage({ ...stored, imageModel: 'gpt-image-test' }, 'prompt', { fetchImpl });
  assert.deepEqual(calls, ['https://text.example.com/v1/images/generations', 'https://cdn.example.com/cover.png']);
  assert.equal(result.imageDataUrl, 'data:image/png;base64,AQID');
});

test('封面 AI：鉴权失败不泄露密钥，取消和超时分类明确', async () => {
  const unauthorized = async () => ({
    ok: false, status: 401, text: async () => JSON.stringify({ error: { message: 'bad text-key' } }),
  });
  await assert.rejects(
    requestCoverImage(stored, 'prompt', { fetchImpl: unauthorized }),
    (error) => error.code === 'auth' && !error.message.includes('text-key'),
  );
  const pendingFetch = async (_url, options) => new Promise((_resolve, reject) => {
    options.signal.addEventListener('abort', () => {
      const error = new Error('aborted');
      error.name = 'AbortError';
      reject(error);
    });
  });
  const controller = new AbortController();
  const aborted = requestCoverImage(stored, 'prompt', { fetchImpl: pendingFetch, signal: controller.signal });
  controller.abort();
  await assert.rejects(aborted, (error) => error.code === 'aborted');
  await assert.rejects(
    requestCoverImage(stored, 'prompt', { fetchImpl: pendingFetch, timeoutMs: 10 }),
    (error) => error.code === 'timeout',
  );
});

test('同步适配器：AI 生成的 data URL 封面会走封面转存', async () => {
  const uploaded = [];
  const result = await rehostImages({
    images: [], markdown: '# 正文', html: '<h1>正文</h1>', cover: 'data:image/jpeg;base64,Y292ZXI=',
  }, async (src) => {
    uploaded.push(src);
    return 'https://platform.example.com/cover.jpg';
  });
  assert.deepEqual(uploaded, ['data:image/jpeg;base64,Y292ZXI=']);
  assert.equal(result.article.cover, 'https://platform.example.com/cover.jpg');
  assert.equal(result.total, 1);
  assert.equal(result.failed, 0);
});
