import {
  DEFAULT_BASE_URL,
  DEFAULT_MODEL,
  LlmError,
  generateText,
} from '../server/chat.mjs';
import { validateGenerateRequest } from '../server/validation.mjs';

function sendJson(response, status, payload) {
  response.statusCode = status;
  response.setHeader('Content-Type', 'application/json; charset=utf-8');
  response.setHeader('Cache-Control', 'no-store');
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.end(JSON.stringify(payload));
}

function getHeader(request, name) {
  const headers = request.headers;
  if (!headers) return undefined;
  if (typeof headers.get === 'function') return headers.get(name) ?? undefined;
  return headers[name] ?? headers[name.toLowerCase()];
}

function parseBody(request) {
  try {
    const body = request.body;
    if (typeof body === 'string') return JSON.parse(body || '{}');
    if (Buffer.isBuffer(body)) return JSON.parse(body.toString('utf8') || '{}');
    return body;
  } catch {
    const error = new Error('请求体不是有效的 JSON。');
    error.status = 400;
    error.code = 'invalid_json';
    throw error;
  }
}

export async function handleGenerate(request, response, { env = process.env, fetchImpl = fetch } = {}) {
  if (request.method !== 'POST') {
    sendJson(response, 405, { error: 'method_not_allowed', message: 'Method Not Allowed' });
    return;
  }

  let payload;
  try {
    payload = validateGenerateRequest(parseBody(request));
  } catch (error) {
    sendJson(response, error.status || 400, {
      error: error.code || 'invalid_request',
      message: error.message,
    });
    return;
  }

  const headerKey = getHeader(request, 'x-llm-key');
  const clientKey = Array.isArray(headerKey) ? headerKey[0] : headerKey;
  const apiKey = (typeof clientKey === 'string' ? clientKey.trim() : '') || (env.LLM_API_KEY || '').trim();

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
      model: env.LLM_MODEL || DEFAULT_MODEL,
      baseUrl: env.LLM_BASE_URL || DEFAULT_BASE_URL,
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

export default function handler(request, response) {
  return handleGenerate(request, response);
}
