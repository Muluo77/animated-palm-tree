import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  DEFAULT_BASE_URL,
  DEFAULT_MODEL,
  GOAL_LABELS,
  LlmError,
  TONES,
  generateText,
} from './chat.mjs';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const MAX_BODY_BYTES = 1024 * 1024;
const MAX_DRAFT_LENGTH = 6000;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

const STATIC_HEADERS = {
  'Content-Security-Policy': [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self'",
    "connect-src 'self'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; '),
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
};

function httpError(status, code, message) {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
}

function sendJson(response, status, payload) {
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  response.end(JSON.stringify(payload));
}

function sendText(response, status, body) {
  response.writeHead(status, {
    'Content-Type': 'text/plain; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  response.end(body);
}

function readJsonBody(request) {
  return new Promise((resolveBody, reject) => {
    const chunks = [];
    let size = 0;

    request.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(httpError(413, 'payload_too_large', '请求内容过大。'));
        request.resume();
        return;
      }
      chunks.push(chunk);
    });
    request.on('end', () => {
      if (size > MAX_BODY_BYTES) return;
      try {
        resolveBody(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'));
      } catch {
        reject(httpError(400, 'invalid_json', '请求体不是有效的 JSON。'));
      }
    });
    request.on('error', () => reject(httpError(400, 'invalid_request', '读取请求失败。')));
  });
}

function validateGenerateRequest(body) {
  if (!body || typeof body !== 'object') {
    throw httpError(400, 'invalid_request', '请求格式不正确。');
  }

  const task = body.task;
  if (task !== 'rewrite' && task !== 'review') {
    throw httpError(400, 'invalid_task', '未知的任务类型。');
  }

  const draft = typeof body.draft === 'string' ? body.draft.trim() : '';
  if (!draft) throw httpError(400, 'empty_draft', '初稿不能为空。');
  if (draft.length > MAX_DRAFT_LENGTH) {
    throw httpError(400, 'draft_too_long', `初稿太长了，请控制在 ${MAX_DRAFT_LENGTH} 字以内。`);
  }

  const input = body.options && typeof body.options === 'object' ? body.options : {};
  const goal = Object.hasOwn(GOAL_LABELS, input.goal) ? input.goal : 'polish';
  const tone = TONES.includes(input.tone) ? input.tone : '专业';
  const audience = typeof input.audience === 'string' ? input.audience.trim().slice(0, 120) : '';
  const instruction = typeof input.instruction === 'string' ? input.instruction.trim().slice(0, 400) : '';

  return {
    task,
    draft,
    options: { goal, tone, audience, instruction },
  };
}

async function handleGenerate(request, response, { envKey, model, baseUrl, fetchImpl }) {
  let body;
  try {
    body = await readJsonBody(request);
  } catch (error) {
    sendJson(response, error.status || 400, { error: error.code || 'invalid_request', message: error.message });
    return;
  }

  let payload;
  try {
    payload = validateGenerateRequest(body);
  } catch (error) {
    sendJson(response, error.status || 400, { error: error.code || 'invalid_request', message: error.message });
    return;
  }

  const headerKey = request.headers['x-llm-key'];
  const clientKey = Array.isArray(headerKey) ? headerKey[0] : headerKey;
  const apiKey = (typeof clientKey === 'string' ? clientKey.trim() : '') || envKey;

  if (!apiKey) {
    sendJson(response, 400, {
      error: 'missing_key',
      message: '还没有配置 API Key。请在页面设置中填写，或在服务端设置 LLM_API_KEY。',
    });
    return;
  }

  try {
    const result = await generateText({
      task: payload.task,
      draft: payload.draft,
      options: payload.options,
      apiKey,
      model,
      baseUrl,
      fetchImpl,
    });
    sendJson(response, 200, result);
  } catch (error) {
    if (error instanceof LlmError) {
      sendJson(response, error.status || 502, { error: error.code, message: error.message });
      return;
    }
    sendJson(response, 502, { error: 'upstream_error', message: '模型服务暂时不可用，请稍后重试。' });
  }
}

export function createApp({ env = process.env, fetchImpl = fetch } = {}) {
  const envKey = (env.LLM_API_KEY || '').trim();
  const model = env.LLM_MODEL || DEFAULT_MODEL;
  const baseUrl = env.LLM_BASE_URL || DEFAULT_BASE_URL;
  const status = {
    aiReady: Boolean(envKey),
    provider: 'deepseek',
    model,
  };

  return createServer(async (request, response) => {
    try {
      const url = new URL(request.url, `http://${request.headers.host || 'localhost'}`);

      if (url.pathname.startsWith('/api/')) {
        if (url.pathname === '/api/status') {
          if (request.method !== 'GET' && request.method !== 'HEAD') {
            sendJson(response, 405, { error: 'method_not_allowed', message: 'Method Not Allowed' });
            return;
          }
          sendJson(response, 200, status);
          return;
        }

        if (url.pathname === '/api/generate') {
          if (request.method !== 'POST') {
            sendJson(response, 405, { error: 'method_not_allowed', message: 'Method Not Allowed' });
            return;
          }
          await handleGenerate(request, response, { envKey, model, baseUrl, fetchImpl });
          return;
        }

        sendJson(response, 404, { error: 'not_found', message: 'API Not Found' });
        return;
      }

      if (request.method !== 'GET' && request.method !== 'HEAD') {
        sendText(response, 405, 'Method Not Allowed');
        return;
      }

      let pathname;
      try {
        pathname = decodeURIComponent(url.pathname);
      } catch {
        sendText(response, 400, 'Bad Request');
        return;
      }
      if (pathname.endsWith('/')) pathname += 'index.html';

      const target = resolve(ROOT, `.${normalize(pathname)}`);
      if (target !== ROOT && !target.startsWith(ROOT + sep)) {
        sendText(response, 403, 'Forbidden');
        return;
      }

      let filePath = target;
      try {
        const info = await stat(target);
        if (info.isDirectory()) filePath = join(target, 'index.html');
      } catch {
        // readFile below reports the missing file.
      }

      const data = await readFile(filePath);
      response.writeHead(200, {
        ...STATIC_HEADERS,
        'Content-Type': MIME_TYPES[extname(filePath).toLowerCase()] || 'application/octet-stream',
        'Cache-Control': 'no-store',
      });
      response.end(request.method === 'HEAD' ? undefined : data);
    } catch (error) {
      if (error.code === 'ENOENT' || error.code === 'ENOTDIR') {
        sendText(response, 404, 'Not Found');
        return;
      }
      sendText(response, 500, 'Internal Server Error');
    }
  });
}
