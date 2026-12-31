import test from 'node:test';
import assert from 'node:assert/strict';

import { handleChat } from '../api/chat.js';
import { handleStatus } from '../api/status.js';

const sampleSources = [
  { title: 'RAG 实践笔记', text: '一个完整的 RAG 流程包括切分、建立索引、检索、重排、生成和引用。' },
];

function createResponse() {
  return {
    statusCode: 0,
    headers: {},
    body: '',
    setHeader(name, value) {
      this.headers[name.toLowerCase()] = value;
    },
    end(chunk) {
      this.body = chunk == null ? '' : String(chunk);
    },
  };
}

function createRequest({ method = 'POST', body, headers = {} } = {}) {
  return { method, body, headers };
}

test('Vercel status handler reports key availability and model', () => {
  const response = createResponse();
  handleStatus(createRequest({ method: 'GET' }), response, { env: {} });
  assert.equal(response.statusCode, 200);
  assert.deepEqual(JSON.parse(response.body), {
    aiReady: false,
    provider: 'deepseek',
    model: 'deepseek-chat',
  });

  const configured = createResponse();
  handleStatus(createRequest({ method: 'GET' }), configured, {
    env: { LLM_API_KEY: 'server-key', LLM_MODEL: 'custom-model' },
  });
  assert.equal(JSON.parse(configured.body).aiReady, true);
  assert.equal(JSON.parse(configured.body).model, 'custom-model');
});

test('Vercel chat handler validates input and requires a key', async () => {
  const response = createResponse();
  await handleChat(
    createRequest({ body: { question: 'RAG 流程？', sources: sampleSources } }),
    response,
    { env: {}, fetchImpl: async () => { throw new Error('should not fetch'); } },
  );
  assert.equal(response.statusCode, 400);
  assert.equal(JSON.parse(response.body).error, 'missing_key');

  const invalid = createResponse();
  await handleChat(
    createRequest({ body: { question: '', sources: [] } }),
    invalid,
    { env: { LLM_API_KEY: 'server-key' } },
  );
  assert.equal(invalid.statusCode, 400);
  assert.equal(JSON.parse(invalid.body).error, 'invalid_question');
});

test('Vercel chat handler accepts a browser key and returns the answer', async () => {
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

  const response = createResponse();
  await handleChat(
    createRequest({
      body: JSON.stringify({ question: 'RAG 流程？', sources: sampleSources }),
      headers: { 'x-llm-key': 'browser-key' },
    }),
    response,
    { env: {}, fetchImpl: fakeFetch },
  );

  assert.equal(response.statusCode, 200);
  assert.equal(JSON.parse(response.body).answer, '回答 [1]');
  assert.equal(auth, 'Bearer browser-key');
});
