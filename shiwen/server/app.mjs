import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  DEFAULT_BASE_URL,
  DEFAULT_MODEL,
  LlmError,
  generateAnswer,
} from './chat.mjs';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const MAX_BODY_BYTES = 1024 * 1024;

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

function validateChatRequest(body) {
  if (!body || typeof body !== 'object') {
    throw httpError(400, 'invalid_request', '请求格式不正确。');
  }

  const question = typeof body.question === 'string' ? body.question.trim() : '';
  if (!question) throw httpError(400, 'invalid_question', '问题不能为空。');
  if (question.length > 2000) throw httpError(400, 'question_too_long', '问题太长了，请控制在 2000 字以内。');

  if (!Array.isArray(body.sources) || body.sources.length === 0) {
    throw httpError(400, 'no_sources', '没有可用的检索片段。');
  }
  if (body.sources.length > 6) {
    throw httpError(400, 'too_many_sources', '一次最多发送 6 条资料。');
  }

  const sources = [];
  let totalLength = 0;
  for (const source of body.sources) {
    if (!source || typeof source.title !== 'string' || typeof source.text !== 'string') {
      throw httpError(400, 'invalid_source', '资料格式不正确。');
    }
    const title = source.title.trim().slice(0, 200);
    const text = source.text.trim().slice(0, 4000);
    if (!title || !text) throw httpError(400, 'invalid_source', '资料标题或内容为空。');
    totalLength += text.length;
    if (totalLength > 16000) {
      throw httpError(400, 'context_too_large', '检索片段总长度超出限制。');
    }
    sources.push({ title, text });
  }

  return { question, sources };
}

async function handleChat(request, response, { envKey, model, baseUrl, fetchImpl }) {
  let body;
  try {
    body = await readJsonBody(request);
  } catch (error) {
    sendJson(response, error.status || 400, { error: error.code || 'invalid_request', message: error.message });
    return;
  }

  let question;
  let sources;
  try {
    ({ question, sources } = validateChatRequest(body));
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
    const result = await generateAnswer({
      question,
      sources,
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

        if (url.pathname === '/api/chat') {
          if (request.method !== 'POST') {
            sendJson(response, 405, { error: 'method_not_allowed', message: 'Method Not Allowed' });
            return;
          }
          await handleChat(request, response, { envKey, model, baseUrl, fetchImpl });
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
