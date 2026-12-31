import { DEFAULT_MODEL } from '../server/chat.mjs';

function sendJson(response, status, payload) {
  response.statusCode = status;
  response.setHeader('Content-Type', 'application/json; charset=utf-8');
  response.setHeader('Cache-Control', 'no-store');
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.end(JSON.stringify(payload));
}

export function handleStatus(request, response, { env = process.env } = {}) {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    sendJson(response, 405, { error: 'method_not_allowed', message: 'Method Not Allowed' });
    return;
  }
  sendJson(response, 200, {
    aiReady: Boolean((env.LLM_API_KEY || '').trim()),
    provider: 'deepseek',
    model: env.LLM_MODEL || DEFAULT_MODEL,
  });
}

export default function handler(request, response) {
  handleStatus(request, response);
}
