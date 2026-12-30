import test from 'node:test';
import assert from 'node:assert/strict';

import { createApp } from '../server/app.mjs';
import {
  SYSTEM_REVIEW,
  SYSTEM_REWRITE,
  buildMessages,
  generateText,
} from '../server/chat.mjs';

const sampleOptions = {
  goal: 'tighten',
  tone: '友好',
  audience: '公司内部同事',
  instruction: '保留周五内测这个时间点',
};

test('buildMessages describes rewrite options and includes the draft', () => {
  const messages = buildMessages({ task: 'rewrite', draft: '原稿内容', options: sampleOptions });
  assert.equal(messages.length, 2);
  assert.equal(messages[0].content, SYSTEM_REWRITE);
  assert.match(messages[1].content, /【改写目标】精简/);
  assert.match(messages[1].content, /【语气】友好/);
  assert.match(messages[1].content, /【目标读者】公司内部同事/);
  assert.match(messages[1].content, /【补充要求】保留周五内测这个时间点/);
  assert.match(messages[1].content, /【初稿】\n原稿内容/);
});

test('review messages use the review prompt and omit the rewrite goal', () => {
  const messages = buildMessages({ task: 'review', draft: '原稿内容', options: sampleOptions });
  assert.equal(messages[0].content, SYSTEM_REVIEW);
  assert.ok(!messages[1].content.includes('改写目标'));
  assert.match(messages[1].content, /【目标读者】公司内部同事/);
  assert.match(messages[1].content, /【初稿】\n原稿内容/);
});

test('generateText calls the compatible endpoint and strips an outer code fence', async () => {
  const calls = [];
  const fakeFetch = async (url, options) => {
    calls.push({ url, options });
    return {
      ok: true,
      status: 200,
      async json() {
        return {
          model: 'deepseek-chat',
          choices: [{ message: { content: '```\n改写后的正文\n```' } }],
          usage: { total_tokens: 88 },
        };
      },
    };
  };

  const result = await generateText({
    task: 'rewrite',
    draft: '原稿',
    options: sampleOptions,
    apiKey: 'test-key',
    baseUrl: 'https://example.test/',
    fetchImpl: fakeFetch,
  });

  assert.equal(result.result, '改写后的正文');
  assert.equal(result.task, 'rewrite');
  assert.equal(result.usage.total_tokens, 88);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://example.test/chat/completions');
  assert.equal(calls[0].options.headers.Authorization, 'Bearer test-key');
  const body = JSON.parse(calls[0].options.body);
  assert.equal(body.stream, false);
  assert.equal(body.max_tokens, 1800);
  assert.equal(body.messages[0].role, 'system');
});

test('generateText maps upstream errors to friendly codes', async () => {
  const unauthorized = async () => ({ ok: false, status: 401, async json() { return {}; } });
  await assert.rejects(
    () => generateText({ task: 'rewrite', draft: 'x', apiKey: 'bad', fetchImpl: unauthorized }),
    (error) => error.code === 'invalid_key' && error.status === 401,
  );

  const limited = async () => ({ ok: false, status: 429, async json() { return {}; } });
  await assert.rejects(
    () => generateText({ task: 'review', draft: 'x', apiKey: 'k', fetchImpl: limited }),
    (error) => error.code === 'rate_limited' && error.status === 429,
  );
});

async function listen(app) {
  await new Promise((resolve) => app.listen(0, '127.0.0.1', resolve));
  return `http://127.0.0.1:${app.address().port}`;
}

test('generate proxy accepts a browser key and validates its input', async () => {
  let receivedAuth = '';
  const fakeFetch = async (url, options) => {
    receivedAuth = options.headers.Authorization;
    return {
      ok: true,
      status: 200,
      async json() {
        return { model: 'deepseek-chat', choices: [{ message: { content: '改好了。' } }] };
      },
    };
  };
  const app = createApp({ env: {}, fetchImpl: fakeFetch });
  const base = await listen(app);

  try {
    const status = await (await fetch(`${base}/api/status`)).json();
    assert.deepEqual(status, { aiReady: false, provider: 'deepseek', model: 'deepseek-chat' });

    const missing = await fetch(`${base}/api/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ task: 'rewrite', draft: '原稿', options: sampleOptions }),
    });
    assert.equal(missing.status, 400);
    assert.equal((await missing.json()).error, 'missing_key');

    const invalidTask = await fetch(`${base}/api/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ task: 'translate', draft: '原稿' }),
    });
    assert.equal(invalidTask.status, 400);
    assert.equal((await invalidTask.json()).error, 'invalid_task');

    const emptyDraft = await fetch(`${base}/api/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ task: 'rewrite', draft: '   ' }),
    });
    assert.equal(emptyDraft.status, 400);
    assert.equal((await emptyDraft.json()).error, 'empty_draft');

    const response = await fetch(`${base}/api/generate`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-llm-key': 'browser-key',
      },
      body: JSON.stringify({ task: 'rewrite', draft: '原稿', options: sampleOptions }),
    });
    assert.equal(response.status, 200);
    const payload = await response.json();
    assert.equal(payload.task, 'rewrite');
    assert.equal(payload.result, '改好了。');
    assert.equal(receivedAuth, 'Bearer browser-key');
  } finally {
    await new Promise((resolve) => app.close(resolve));
  }
});

test('server key enables AI status and review requests work without a browser key', async () => {
  const fakeFetch = async () => ({
    ok: true,
    status: 200,
    async json() {
      return { choices: [{ message: { content: '## 总体判断\n\n不错。' } }] };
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

    const response = await fetch(`${base}/api/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ task: 'review', draft: '这是一段原稿。', options: { tone: '专业' } }),
    });
    assert.equal(response.status, 200);
    const payload = await response.json();
    assert.equal(payload.task, 'review');
    assert.match(payload.result, /总体判断/);
  } finally {
    await new Promise((resolve) => app.close(resolve));
  }
});
