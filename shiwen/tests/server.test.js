import test from 'node:test';
import assert from 'node:assert/strict';

import { createApp } from '../server/app.mjs';
import { SYSTEM_PROMPT, buildMessages, generateAnswer } from '../server/chat.mjs';

const sampleSources = [
  { title: 'RAG 实践笔记', text: '一个完整的 RAG 流程包括解析与切分、建立索引、检索、重排、生成和引用。' },
  { title: '产品评审准备', text: '会前检查清单：提前一天发送 PRD 和 Demo 录屏。' },
];

test('buildMessages numbers every source and includes the question', () => {
  const messages = buildMessages('RAG 的流程是什么？', sampleSources);
  assert.equal(messages.length, 2);
  assert.equal(messages[0].role, 'system');
  assert.equal(messages[0].content, SYSTEM_PROMPT);
  assert.match(messages[1].content, /【资料 1】/);
  assert.match(messages[1].content, /【资料 2】/);
  assert.match(messages[1].content, /产品评审准备/);
  assert.match(messages[1].content, /问题：RAG 的流程是什么？/);
  assert.match(messages[0].content, /不可信文本/);
});

test('generateAnswer calls the OpenAI-compatible endpoint and returns the answer', async () => {
  const calls = [];
  const fakeFetch = async (url, options) => {
    calls.push({ url, options });
    return {
      ok: true,
      status: 200,
      async json() {
        return {
          model: 'deepseek-chat',
          choices: [{ message: { content: '根据资料 [1]，流程包括切分、检索和生成。' } }],
          usage: { total_tokens: 42 },
        };
      },
    };
  };

  const result = await generateAnswer({
    question: 'RAG 的流程是什么？',
    sources: sampleSources,
    apiKey: 'test-key',
    baseUrl: 'https://example.test/',
    fetchImpl: fakeFetch,
  });

  assert.equal(result.answer, '根据资料 [1]，流程包括切分、检索和生成。');
  assert.equal(result.usage.total_tokens, 42);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://example.test/chat/completions');
  assert.equal(calls[0].options.method, 'POST');
  assert.equal(calls[0].options.headers.Authorization, 'Bearer test-key');
  const body = JSON.parse(calls[0].options.body);
  assert.equal(body.stream, false);
  assert.equal(body.messages[0].role, 'system');
});

test('generateAnswer maps upstream errors to friendly codes', async () => {
  const unauthorized = async () => ({ ok: false, status: 401, async json() { return {}; } });
  await assert.rejects(
    () => generateAnswer({ question: 'q', sources: sampleSources, apiKey: 'bad', fetchImpl: unauthorized }),
    (error) => error.code === 'invalid_key' && error.status === 401,
  );

  const limited = async () => ({ ok: false, status: 429, async json() { return {}; } });
  await assert.rejects(
    () => generateAnswer({ question: 'q', sources: sampleSources, apiKey: 'k', fetchImpl: limited }),
    (error) => error.code === 'rate_limited' && error.status === 429,
  );
});

async function listen(app) {
  await new Promise((resolve) => app.listen(0, '127.0.0.1', resolve));
  return `http://127.0.0.1:${app.address().port}`;
}

test('chat proxy accepts a browser key when the server has none', async () => {
  let receivedAuth = '';
  const fakeFetch = async (url, options) => {
    receivedAuth = options.headers.Authorization;
    return {
      ok: true,
      status: 200,
      async json() {
        return { model: 'deepseek-chat', choices: [{ message: { content: '回答 [1]' } }] };
      },
    };
  };
  const app = createApp({ env: {}, fetchImpl: fakeFetch });
  const base = await listen(app);

  try {
    const status = await (await fetch(`${base}/api/status`)).json();
    assert.deepEqual(status, { aiReady: false, provider: 'deepseek', model: 'deepseek-chat' });

    const missing = await fetch(`${base}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question: 'RAG 的流程？', sources: sampleSources }),
    });
    assert.equal(missing.status, 400);
    assert.equal((await missing.json()).error, 'missing_key');

    const response = await fetch(`${base}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-llm-key': 'browser-key' },
      body: JSON.stringify({ question: 'RAG 的流程？', sources: sampleSources }),
    });
    assert.equal(response.status, 200);
    assert.equal((await response.json()).answer, '回答 [1]');
    assert.equal(receivedAuth, 'Bearer browser-key');
  } finally {
    await new Promise((resolve) => app.close(resolve));
  }
});

test('server key enables AI status and malformed requests are rejected', async () => {
  const fakeFetch = async () => ({
    ok: true,
    status: 200,
    async json() {
      return { choices: [{ message: { content: 'ok' } }] };
    },
  });
  const app = createApp({
    env: { LLM_API_KEY: 'server-key', LLM_MODEL: 'test-model' },
    fetchImpl: fakeFetch,
  });
  const base = await listen(app);

  try {
    const status = await (await fetch(`${base}/api/status`)).json();
    assert.equal(status.aiReady, true);
    assert.equal(status.model, 'test-model');

    const invalid = await fetch(`${base}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question: '', sources: [] }),
    });
    assert.equal(invalid.status, 400);
    assert.equal((await invalid.json()).error, 'invalid_question');

    const response = await fetch(`${base}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question: '问题', sources: sampleSources }),
    });
    assert.equal(response.status, 200);
    assert.equal((await response.json()).answer, 'ok');
  } finally {
    await new Promise((resolve) => app.close(resolve));
  }
});
