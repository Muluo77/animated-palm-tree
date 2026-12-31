export function httpError(status, code, message) {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
}

export function validateChatRequest(body) {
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
