import test from 'node:test';
import assert from 'node:assert/strict';

import { handleChat, onRequestPost } from '../functions/api/chat.js';
import { onRequestGet } from '../functions/api/status.js';

const sampleSources = [
  { title: 'RAG 实践笔记', text: '一个完整的 RAG 流程包括切分、建立索引、检索、重排、生成和引用。' },
];

function chatContext(body, headers = {}, env = {}) {
  return {
    request: new Request('https://example.test/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
    }),
    env,
  };
}

test('Cloudflare status function returns readiness and model', async () => {
  const response = onRequestGet({
    request: new Request('https://example.test/api/status'),
    env: {},
  });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    aiReady: false,
    provider: 'deepseek',
    model: 'deepseek-chat',
  });

  const configured = onRequestGet({
    request: new Request('https://example.test/api/status'),
    env: { LLM_API_KEY: 'server-key', LLM_MODEL: 'custom-model' },
  });
  assert.equal((await configured.json()).aiReady, true);
});

test('Cloudflare chat function validates input and requires a key', async () => {
  const missing = await onRequestPost(chatContext({ question: 'RAG 流程？', sources: sampleSources }));
  assert.equal(missing.status, 400);
  assert.equal((await missing.json()).error, 'missing_key');

  const invalid = await handleChat(chatContext({ question: '', sources: [] }, {}, { LLM_API_KEY: 'server-key' }));
  assert.equal(invalid.status, 400);
  assert.equal((await invalid.json()).error, 'invalid_question');
});

test('Cloudflare chat function accepts a browser key and returns the answer', async () => {
  let auth = '';
  const fakeFetch = async (url, options) => {
    auth = options.headers.Authorization;
    return {
      ok: true,
      status: 200,
      async json() {
        return { model: 'deepseek-chat', choices: [{ message: { content: '回答 [1]' } }] };
      },
    };
  };

  const response = await handleChat(
    chatContext({ question: 'RAG 流程？', sources: sampleSources }, { 'x-llm-key': 'browser-key' }),
    { fetchImpl: fakeFetch },
  );

  assert.equal(response.status, 200);
  assert.equal((await response.json()).answer, '回答 [1]');
  assert.equal(auth, 'Bearer browser-key');
});
