import { GOAL_LABELS, TONES } from './chat.mjs';

const MAX_DRAFT_LENGTH = 6000;

export function httpError(status, code, message) {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
}

export function validateGenerateRequest(body) {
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
