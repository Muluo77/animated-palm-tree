import { escapeHtml } from './markdown.js';

const FILLERS = [
  '其实',
  '真的',
  '非常',
  '十分',
  '确实',
  '可以说',
  '我个人认为',
  '我觉得',
  '众所周知',
  '毋庸置疑',
  '毫无疑问',
  '在一定程度上',
];

const HEDGES = ['可能', '大概', '似乎', '也许', '或许', '基本上', '差不多'];

const BUZZWORDS = [
  '赋能',
  '抓手',
  '闭环',
  '打法',
  '底层逻辑',
  '颠覆性',
  '革命性',
  '生态化',
  '全方位',
  '组合拳',
  '颗粒度',
  '对齐',
  '沉淀',
];

const SENTENCE_END = new Set(['。', '！', '？', '!', '?', '…']);
const CLOSERS = new Set(['”', '’', '"', "'", '）', ')', '】', ']', '》', '」', '』']);

export function splitParagraphs(text) {
  return String(text ?? '')
    .replace(/\r\n?/g, '\n')
    .split(/\n+/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean);
}

export function splitSentences(text) {
  const sentences = [];

  for (const paragraph of splitParagraphs(text)) {
    let buffer = '';
    for (let index = 0; index < paragraph.length; index += 1) {
      const character = paragraph[index];
      buffer += character;
      const isTerminator = SENTENCE_END.has(character)
        || (character === '.' && (index + 1 === paragraph.length || /\s/.test(paragraph[index + 1])));
      if (!isTerminator) continue;

      while (
        index + 1 < paragraph.length
        && (SENTENCE_END.has(paragraph[index + 1]) || paragraph[index + 1] === '.' || CLOSERS.has(paragraph[index + 1]))
      ) {
        index += 1;
        buffer += paragraph[index];
      }
      if (buffer.trim()) sentences.push(buffer.trim());
      buffer = '';
    }
    if (buffer.trim()) sentences.push(buffer.trim());
  }

  return sentences;
}

function countTerms(text, terms) {
  const found = [];
  for (const term of terms) {
    let count = 0;
    let cursor = 0;
    while (cursor < text.length) {
      const index = text.indexOf(term, cursor);
      if (index === -1) break;
      count += 1;
      cursor = index + term.length;
    }
    if (count) found.push({ term, count });
  }
  return found;
}

function totalCount(entries) {
  return entries.reduce((sum, entry) => sum + entry.count, 0);
}

function summarizeTerms(entries) {
  return entries.map((entry) => (entry.count > 1 ? `${entry.term} ×${entry.count}` : entry.term)).join('、');
}

/**
 * Deterministic writing checks that need no model. They are heuristics, not
 * rules: the UI presents them as "本地体检" rather than absolute verdicts.
 */
export function analyzeText(text) {
  const source = String(text ?? '').replace(/\r\n?/g, '\n').trim();
  const paragraphs = splitParagraphs(source);
  const sentences = splitSentences(source);
  const characters = source.replace(/\s/g, '').length;
  const sentenceLengths = sentences.map((sentence) => sentence.replace(/\s/g, '').length);
  const averageSentenceLength = sentences.length
    ? Math.round(sentenceLengths.reduce((sum, length) => sum + length, 0) / sentences.length)
    : 0;

  return {
    characters,
    sentenceCount: sentences.length,
    paragraphCount: paragraphs.length,
    averageSentenceLength,
    sentenceLengths,
    longSentences: sentences
      .map((sentence, index) => ({ index, length: sentenceLengths[index], text: sentence }))
      .filter((sentence) => sentence.length > 45),
    longParagraphs: paragraphs
      .map((paragraph, index) => ({ index, length: paragraph.replace(/\s/g, '').length, text: paragraph }))
      .filter((paragraph) => paragraph.length > 160),
    fillers: countTerms(source, FILLERS),
    hedges: countTerms(source, HEDGES),
    buzzwords: countTerms(source, BUZZWORDS),
  };
}

export function findIssues(analysis) {
  const issues = [];

  if (analysis.longSentences.length) {
    const longest = Math.max(...analysis.longSentences.map((sentence) => sentence.length));
    const positions = analysis.longSentences
      .slice(0, 4)
      .map((sentence) => `第 ${sentence.index + 1} 句`)
      .join('、');
    issues.push({
      kind: 'long-sentence',
      title: `长句 ${analysis.longSentences.length} 处`,
      detail: `${positions}超过 45 字符（最长 ${longest} 个字符），建议拆成两句。`,
    });
  }

  if (analysis.longParagraphs.length) {
    const paragraph = analysis.longParagraphs[0];
    issues.push({
      kind: 'long-paragraph',
      title: '段落偏长',
      detail: `第 ${paragraph.index + 1} 段有 ${paragraph.length} 个字符，可以按意思拆成两段。`,
    });
  }

  const fillerTotal = totalCount(analysis.fillers);
  if (fillerTotal) {
    issues.push({
      kind: 'filler',
      title: `口头禅 ${fillerTotal} 处`,
      detail: `包括 ${summarizeTerms(analysis.fillers)}。删掉这些词通常不影响原意。`,
    });
  }

  const hedgeTotal = totalCount(analysis.hedges);
  if (hedgeTotal) {
    issues.push({
      kind: 'hedge',
      title: `模糊限定 ${hedgeTotal} 处`,
      detail: `包括 ${summarizeTerms(analysis.hedges)}。限定词太多会让结论显得没底气。`,
    });
  }

  const buzzwordTotal = totalCount(analysis.buzzwords);
  if (buzzwordTotal) {
    issues.push({
      kind: 'buzzword',
      title: `空泛套话 ${buzzwordTotal} 处`,
      detail: `包括 ${summarizeTerms(analysis.buzzwords)}。建议换成具体事实或具体承诺。`,
    });
  }

  return issues;
}

const DIFF_TOKEN = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]|[A-Za-z0-9]+(?:['’\-][A-Za-z0-9]+)*|\s+|[^\s]/g;
const MAX_DIFF_TOKENS = 2000;

function tokenizeForDiff(text) {
  return String(text ?? '').match(DIFF_TOKEN) || [];
}

/**
 * Token-level LCS diff. CJK text is compared character by character and Latin
 * text word by word. Returns null for very long inputs so the UI can fall back
 * to showing the plain rewrite without a diff.
 */
export function diffTokens(before, after) {
  const left = tokenizeForDiff(before);
  const right = tokenizeForDiff(after);
  if (left.length > MAX_DIFF_TOKENS || right.length > MAX_DIFF_TOKENS) return null;

  const rows = left.length + 1;
  const columns = right.length + 1;
  const matrix = new Uint16Array(rows * columns);

  for (let i = left.length - 1; i >= 0; i -= 1) {
    for (let j = right.length - 1; j >= 0; j -= 1) {
      if (left[i] === right[j]) {
        matrix[i * columns + j] = matrix[(i + 1) * columns + j + 1] + 1;
      } else {
        matrix[i * columns + j] = Math.max(
          matrix[(i + 1) * columns + j],
          matrix[i * columns + j + 1],
        );
      }
    }
  }

  const operations = [];
  const push = (type, text) => {
    if (!text) return;
    const last = operations[operations.length - 1];
    if (last && last.type === type) last.text += text;
    else operations.push({ type, text });
  };

  let i = 0;
  let j = 0;
  while (i < left.length && j < right.length) {
    if (left[i] === right[j]) {
      push('equal', left[i]);
      i += 1;
      j += 1;
    } else if (matrix[(i + 1) * columns + j] >= matrix[i * columns + j + 1]) {
      push('delete', left[i]);
      i += 1;
    } else {
      push('insert', right[j]);
      j += 1;
    }
  }
  while (i < left.length) push('delete', left[i++]);
  while (j < right.length) push('insert', right[j++]);

  return operations;
}

export function renderDiff(before, after) {
  const operations = diffTokens(before, after);
  if (!operations) return null;

  return operations.map((operation) => {
    const escaped = escapeHtml(operation.text);
    if (operation.type === 'equal') return escaped;
    const whitespace = /^\s+$/.test(operation.text);
    if (operation.type === 'delete') return whitespace ? '' : `<del>${escaped}</del>`;
    return whitespace ? escaped : `<ins>${escaped}</ins>`;
  }).join('');
}
