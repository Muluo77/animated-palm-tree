export const DEFAULT_BASE_URL = 'https://api.deepseek.com';
export const DEFAULT_MODEL = 'deepseek-chat';

export const GOAL_LABELS = Object.freeze({
  polish: '润色',
  tighten: '精简',
  expand: '扩写',
});

export const TONES = Object.freeze(['专业', '友好', '坚定', '克制']);

export const SYSTEM_REWRITE = `你是「推敲」的资深中文写作编辑。请根据改写要求重写用户提供的初稿。

必须遵守：
1. 保留原意、关键事实、日期、数字、人名和专有名词，不要编造初稿中没有的事实、数据或经历。
2. 满足改写目标、语气、目标读者和补充要求。
3. 只输出改写后的正文。不要解释改了什么，不要加标题、前言、结语，不要用引号或代码块包裹整篇结果。
4. 尽量保持原文的段落结构，除非目标要求拆分或合并。`;

export const SYSTEM_REVIEW = `你是严格的写作编辑。请审阅用户提供的初稿，输出 Markdown 格式的审阅意见，必须包含四个部分：

## 总体判断
用 1-2 句话说明稿子现在最大的优点和最大的问题。

## 具体问题
用 3-5 条列出，引用原文中的词句，并说明为什么影响表达。

## 修改建议
用 3-5 条给出可以直接执行的改法，必要时给出替换示例。

## 最大亮点
用 1-2 句话指出最值得保留的地方。

只基于提供的初稿，不要编造事实；不要输出完整改写稿；不要用代码块包裹整份回答。`;

export class LlmError extends Error {
  constructor(code, message, status) {
    super(message);
    this.name = 'LlmError';
    this.code = code;
    this.status = status;
  }
}

function describeOptions(task, options = {}) {
  const lines = [];
  if (task === 'rewrite') {
    lines.push(`【改写目标】${GOAL_LABELS[options.goal] || '润色'}`);
  }
  if (options.tone) lines.push(`【语气】${options.tone}`);
  if (options.audience) lines.push(`【目标读者】${options.audience}`);
  if (options.instruction) lines.push(`【补充要求】${options.instruction}`);
  return lines.join('\n');
}

export function buildMessages({ task, draft, options = {} }) {
  if (task !== 'rewrite' && task !== 'review') {
    throw new RangeError(`未知任务：${task}`);
  }
  const header = describeOptions(task, options);
  const user = `${header ? `${header}\n\n` : ''}【初稿】\n${draft}`;
  return [
    { role: 'system', content: task === 'review' ? SYSTEM_REVIEW : SYSTEM_REWRITE },
    { role: 'user', content: user },
  ];
}

function stripOuterCodeFence(text) {
  const match = text.match(/^```[^\n]*\n([\s\S]*?)\n```$/);
  return (match ? match[1] : text).trim();
}

export async function generateText({
  task,
  draft,
  options,
  apiKey,
  baseUrl = DEFAULT_BASE_URL,
  model = DEFAULT_MODEL,
  fetchImpl = fetch,
}) {
  const messages = buildMessages({ task, draft, options });
  const isReview = task === 'review';
  let response;

  try {
    response = await fetchImpl(`${String(baseUrl).replace(/\/+$/, '')}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        messages,
        temperature: isReview ? 0.2 : 0.5,
        max_tokens: isReview ? 1400 : 1800,
        stream: false,
      }),
      signal: AbortSignal.timeout(60_000),
    });
  } catch {
    throw new LlmError('network_error', '无法连接到模型服务，请稍后重试。', 502);
  }

  const data = await response.json().catch(() => null);
  if (!response.ok) {
    if (response.status === 401 || response.status === 403) {
      throw new LlmError('invalid_key', 'API Key 无效或没有权限，请检查后重试。', 401);
    }
    if (response.status === 429) {
      throw new LlmError('rate_limited', '模型服务请求过于频繁，请稍后再试。', 429);
    }
    const detail = data?.error?.message ? `（${String(data.error.message).slice(0, 160)}）` : '';
    throw new LlmError('upstream_error', `模型服务暂时不可用，请稍后重试。${detail}`, 502);
  }

  const raw = data?.choices?.[0]?.message?.content?.trim();
  if (!raw) {
    throw new LlmError('empty_answer', '模型没有返回内容，请稍后再试。', 502);
  }

  return {
    task,
    result: stripOuterCodeFence(raw),
    model: data?.model || model,
    usage: data?.usage || null,
  };
}
