import {
  DEFAULT_BASE_URL,
  DEFAULT_MODEL,
  LlmError,
  generateText,
} from '../../server/chat.mjs';
import { validateGenerateRequest } from '../../server/validation.mjs';

function jsonResponse(status, payload) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

export async function handleGenerate(context, { fetchImpl = fetch } = {}) {
  const { request } = context;
  const env = context.env || {};

  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse(400, { error: 'invalid_json', message: '请求体不是有效的 JSON。' });
  }

  let payload;
  try {
    payload = validateGenerateRequest(body);
  } catch (error) {
    return jsonResponse(error.status || 400, {
      error: error.code || 'invalid_request',
      message: error.message,
    });
  }

  const apiKey = (request.headers.get('x-llm-key') || '').trim() || (env.LLM_API_KEY || '').trim();
  if (!apiKey) {
    return jsonResponse(400, {
      error: 'missing_key',
      message: '还没有配置 API Key。请在页面设置中填写，或在服务端设置 LLM_API_KEY。',
    });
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
    return jsonResponse(200, result);
  } catch (error) {
    if (error instanceof LlmError) {
      return jsonResponse(error.status || 502, { error: error.code, message: error.message });
    }
    return jsonResponse(502, { error: 'upstream_error', message: '模型服务暂时不可用，请稍后重试。' });
  }
}

export async function onRequestPost(context) {
  return handleGenerate(context);
}
