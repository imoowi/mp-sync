import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  AI_MAX_INPUT_CHARS, aiOriginPattern, buildEndpoint, buildPrompt, extractAiText,
  normalizeAiConfig, normalizeBaseUrl, requestAi,
} from '../lib/ai.js';

const config = {
  baseUrl: 'https://api.example.com/v1',
  apiStyle: 'chat',
  model: 'demo-model',
  temperature: 0.2,
  apiKey: 'secret-key',
};

test('AI 配置：只允许 HTTPS 或本机 HTTP，并校验模型和温度', () => {
  assert.equal(normalizeBaseUrl('https://api.example.com/v1/?x=1#y'), 'https://api.example.com/v1');
  assert.equal(normalizeBaseUrl('http://localhost:11434/v1/'), 'http://localhost:11434/v1');
  assert.equal(normalizeBaseUrl('http://127.0.0.1:8080/'), 'http://127.0.0.1:8080');
  assert.throws(() => normalizeBaseUrl('http://api.example.com/v1'), /HTTPS/);
  assert.throws(() => normalizeBaseUrl('https://user:pass@example.com/v1'), /账号或密码/);
  assert.throws(() => normalizeAiConfig({ baseUrl: 'https://api.example.com/v1', model: '' }), /模型/);
  assert.throws(() => normalizeAiConfig({ ...config, temperature: 3 }), /温度/);
  assert.deepEqual(normalizeAiConfig({ ...config, apiStyle: 'responses', temperature: '0.75' }), {
    baseUrl: 'https://api.example.com/v1', apiStyle: 'responses', model: 'demo-model', temperature: 0.75,
  });
  assert.equal(normalizeAiConfig({
    baseUrl: 'https://api.deepseek.com', apiStyle: 'responses', model: 'deepseek-flash',
  }).apiStyle, 'chat');
  assert.equal(aiOriginPattern('http://127.0.0.1:11434/v1'), 'http://127.0.0.1/*');
});

test('AI 地址：Chat Completions 与 Responses 自动拼接并兼容完整地址', () => {
  assert.equal(buildEndpoint('https://api.deepseek.com', 'chat'), 'https://api.deepseek.com/chat/completions');
  assert.equal(buildEndpoint('https://api.openai.com/v1', 'responses'), 'https://api.openai.com/v1/responses');
  assert.equal(buildEndpoint('https://api.example.com/v1/chat/completions', 'chat'), 'https://api.example.com/v1/chat/completions');
  assert.equal(buildEndpoint('https://api.example.com/v1/chat/completions', 'responses'), 'https://api.example.com/v1/responses');
});

test('AI 提示词：内置动作、自定义要求和长度上限', () => {
  const summary = buildPrompt('summary', '# 标题\n\n正文内容', { title: '原文标题' });
  assert.match(summary.system, /不超过 120 个汉字/);
  assert.match(summary.user, /文章标题：原文标题/);
  assert.match(summary.user, /<<<ARTICLE/);
  const custom = buildPrompt('custom', '原文', { instruction: '改成更口语化的表达' });
  assert.match(custom.system, /改成更口语化的表达/);
  assert.throws(() => buildPrompt('custom', '原文', { instruction: '' }), /自定义处理要求/);
  assert.throws(() => buildPrompt('polish', ''), /没有可供/);
  assert.throws(() => buildPrompt('polish', 'a'.repeat(AI_MAX_INPUT_CHARS + 1)), /超过单次/);
});

test('Chat Completions：请求格式、鉴权和返回解析', async () => {
  const calls = [];
  const fetchImpl = async (url, options) => {
    calls.push({ url, options, body: JSON.parse(options.body) });
    return {
      ok: true, status: 200,
      text: async () => JSON.stringify({
        model: 'demo-model-2026',
        choices: [{ message: { content: '润色后的正文' } }],
        usage: { total_tokens: 42 },
      }),
    };
  };
  const result = await requestAi(config, { system: '系统', user: '用户' }, { fetchImpl, maxTokens: 64 });
  assert.equal(calls[0].url, 'https://api.example.com/v1/chat/completions');
  assert.equal(calls[0].options.headers.Authorization, 'Bearer secret-key');
  assert.equal(calls[0].body.model, 'demo-model');
  assert.equal(calls[0].body.temperature, 0.2);
  assert.equal(calls[0].body.max_tokens, 64);
  assert.deepEqual(calls[0].body.messages, [
    { role: 'system', content: '系统' },
    { role: 'user', content: '用户' },
  ]);
  assert.equal(result.text, '润色后的正文');
  assert.equal(result.model, 'demo-model-2026');
  assert.equal(result.usage.total_tokens, 42);
});

test('Responses API：instructions/input 请求格式并跳过非正文输出项', async () => {
  let captured;
  const fetchImpl = async (url, options) => {
    captured = { url, body: JSON.parse(options.body) };
    return {
      ok: true, status: 200,
      text: async () => JSON.stringify({
        model: 'gpt-test',
        output: [
          { type: 'reasoning', content: [{ type: 'reasoning_text', text: '内部推理' }] },
          { type: 'message', content: [
            { type: 'output_text', text: '第一段' },
            { type: 'output_text', text: '第二段' },
          ] },
        ],
      }),
    };
  };
  const result = await requestAi({ ...config, apiStyle: 'responses', model: 'gpt-test' },
    { system: '系统指令', user: '用户输入' }, { fetchImpl, maxTokens: 16 });
  assert.equal(captured.url, 'https://api.example.com/v1/responses');
  assert.equal(captured.body.instructions, '系统指令');
  assert.equal(captured.body.input, '用户输入');
  assert.equal(captured.body.max_output_tokens, 16);
  assert.equal(result.text, '第一段第二段');
  assert.equal(extractAiText('responses', { output_text: '便捷字段' }), '便捷字段');
});

test('AI 错误：HTTP 错误映射且不泄露 API Key', async () => {
  const fetchImpl = async () => ({
    ok: false, status: 401,
    text: async () => JSON.stringify({ error: { message: 'invalid key secret-key' } }),
  });
  await assert.rejects(
    requestAi(config, { system: 's', user: 'u' }, { fetchImpl }),
    (error) => error.code === 'auth' && /API Key 无效/.test(error.message) && !error.message.includes('secret-key'),
  );
  await assert.rejects(requestAi({ ...config, apiKey: '' }, { system: 's', user: 'u' }, { fetchImpl }), /API Key/);
});

test('AI 取消、超时和网络错误有明确分类', async () => {
  const controller = new AbortController();
  const abortFetch = async (_url, options) => new Promise((_resolve, reject) => {
    options.signal.addEventListener('abort', () => {
      const error = new Error('aborted');
      error.name = 'AbortError';
      reject(error);
    });
  });
  const aborted = requestAi(config, { system: 's', user: 'u' }, { fetchImpl: abortFetch, signal: controller.signal });
  controller.abort();
  await assert.rejects(aborted, (error) => error.code === 'aborted' && error.message === '已取消生成');

  await assert.rejects(
    requestAi(config, { system: 's', user: 'u' }, { fetchImpl: abortFetch, timeoutMs: 10 }),
    (error) => error.code === 'timeout',
  );
  await assert.rejects(
    requestAi(config, { system: 's', user: 'u' }, { fetchImpl: async () => { throw new Error('offline'); } }),
    (error) => error.code === 'network' && /无法连接 AI 服务/.test(error.message),
  );
});
