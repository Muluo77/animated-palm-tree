import test from 'node:test';
import assert from 'node:assert/strict';

import { handleGenerate } from '../api/generate.js';
import { handleStatus } from '../api/status.js';

const sampleOptions = {
  goal: 'tighten',
  tone: '专业',
  audience: '公司内部同事',
  instruction: '',
};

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

test('Vercel generate handler validates input and requires a key', async () => {
  const response = createResponse();
  await handleGenerate(
    createRequest({ body: { task: 'rewrite', draft: '初稿', options: sampleOptions } }),
    response,
    { env: {}, fetchImpl: async () => { throw new Error('should not fetch'); } },
  );
  assert.equal(response.statusCode, 400);
  assert.equal(JSON.parse(response.body).error, 'missing_key');

  const invalid = createResponse();
  await handleGenerate(
    createRequest({ body: { task: 'translate', draft: '初稿' } }),
    invalid,
    { env: { LLM_API_KEY: 'server-key' } },
  );
  assert.equal(invalid.statusCode, 400);
  assert.equal(JSON.parse(invalid.body).error, 'invalid_task');
});

test('Vercel generate handler accepts a browser key and returns the rewrite', async () => {
  let auth = '';
  let requestBody = null;
  const fakeFetch = async (url, options) => {
    auth = options.headers.Authorization;
    requestBody = JSON.parse(options.body);
    return {
      ok: true,
      status: 200,
      async json() {
        return { model: 'deepseek-chat', choices: [{ message: { content: '改写后的正文' } }] };
      },
    };
  };

  const response = createResponse();
  await handleGenerate(
    createRequest({
      body: { task: 'rewrite', draft: '初稿内容', options: sampleOptions },
      headers: { 'x-llm-key': 'browser-key' },
    }),
    response,
    { env: {}, fetchImpl: fakeFetch },
  );

  assert.equal(response.statusCode, 200);
  assert.equal(JSON.parse(response.body).result, '改写后的正文');
  assert.equal(auth, 'Bearer browser-key');
  assert.equal(requestBody.messages[0].role, 'system');
});
