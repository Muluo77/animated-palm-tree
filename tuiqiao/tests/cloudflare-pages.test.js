import test from 'node:test';
import assert from 'node:assert/strict';

import { handleGenerate, onRequestPost } from '../functions/api/generate.js';
import { onRequestGet } from '../functions/api/status.js';

const sampleOptions = {
  goal: 'tighten',
  tone: '专业',
  audience: '公司内部同事',
  instruction: '',
};

function generateContext(body, headers = {}, env = {}) {
  return {
    request: new Request('https://example.test/api/generate', {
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

test('Cloudflare generate function validates input and requires a key', async () => {
  const missing = await onRequestPost(
    generateContext({ task: 'rewrite', draft: '初稿', options: sampleOptions }),
  );
  assert.equal(missing.status, 400);
  assert.equal((await missing.json()).error, 'missing_key');

  const invalid = await handleGenerate(
    generateContext({ task: 'translate', draft: '初稿' }, {}, { LLM_API_KEY: 'server-key' }),
  );
  assert.equal(invalid.status, 400);
  assert.equal((await invalid.json()).error, 'invalid_task');
});

test('Cloudflare generate function accepts a browser key and returns the rewrite', async () => {
  let auth = '';
  const fakeFetch = async (url, options) => {
    auth = options.headers.Authorization;
    return {
      ok: true,
      status: 200,
      async json() {
        return { model: 'deepseek-chat', choices: [{ message: { content: '改写后的正文' } }] };
      },
    };
  };

  const response = await handleGenerate(
    generateContext({ task: 'rewrite', draft: '初稿内容', options: sampleOptions }, { 'x-llm-key': 'browser-key' }),
    { fetchImpl: fakeFetch },
  );

  assert.equal(response.status, 200);
  assert.equal((await response.json()).result, '改写后的正文');
  assert.equal(auth, 'Bearer browser-key');
});
