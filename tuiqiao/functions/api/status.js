import { DEFAULT_MODEL } from '../../server/chat.mjs';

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

export function handleStatus(context) {
  const env = context.env || {};
  return jsonResponse(200, {
    aiReady: Boolean((env.LLM_API_KEY || '').trim()),
    provider: 'deepseek',
    model: env.LLM_MODEL || DEFAULT_MODEL,
  });
}

export function onRequestGet(context) {
  return handleStatus(context);
}
