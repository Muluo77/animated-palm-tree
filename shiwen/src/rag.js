const CJK_STOP_CHARS = new Set(
  [...'的了吗呢吧啊呀哦嗯和与及或是这那就都也很把被让给我你他她它们如何什么怎哪个些是否可以为以之其而且但要哪多少一'].filter(Boolean),
);

const EN_STOP_WORDS = new Set([
  'a', 'an', 'and', 'are', 'as', 'at', 'be', 'by', 'can', 'do', 'does', 'for',
  'from', 'how', 'i', 'in', 'is', 'it', 'my', 'of', 'on', 'or', 'our', 'that',
  'the', 'this', 'to', 'was', 'we', 'were', 'what', 'when', 'where', 'which',
  'who', 'why', 'with', 'you', 'your',
]);

const SENTENCE_END = new Set(['。', '！', '？', '；', '.', '!', '?', ';']);

/**
 * CJK text becomes character bigrams after common function characters are
 * removed, so Chinese queries still work without an external tokenizer.
 * Latin words and numbers are kept as-is.
 */
export function tokenize(text) {
  if (!text) return [];
  const normalized = String(text).toLowerCase();
  const tokens = [];

  for (const match of normalized.matchAll(/[a-z0-9]+/g)) {
    if (!EN_STOP_WORDS.has(match[0])) tokens.push(match[0]);
  }

  for (const match of normalized.matchAll(/[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]+/g)) {
    const cleaned = [...match[0]].filter((character) => !CJK_STOP_CHARS.has(character)).join('');
    if (cleaned.length === 1) {
      tokens.push(cleaned);
      continue;
    }
    for (let index = 0; index < cleaned.length - 1; index += 1) {
      tokens.push(cleaned.slice(index, index + 2));
    }
  }

  return tokens;
}

function findBreak(source, start, end) {
  const floor = start + Math.floor((end - start) * 0.5);

  for (let index = end; index > floor; index -= 1) {
    if (source[index - 1] === '\n' && source[index - 2] === '\n') return index;
  }
  for (let index = end; index > floor; index -= 1) {
    const character = source[index - 1];
    if (character === '\n' || SENTENCE_END.has(character)) return index;
  }
  for (let index = end; index > floor; index -= 1) {
    if (/\s/.test(source[index - 1])) return index;
  }
  return end;
}

/**
 * Split text into overlapping chunks, preferring paragraph and sentence
 * boundaries so a note keeps its meaning across the cut.
 */
export function chunkText(text, { chunkSize = 700, overlap = 120, minChunk = 80 } = {}) {
  const source = String(text ?? '').replace(/\r\n?/g, '\n').replace(/[ \t]+\n/g, '\n').trim();
  if (!source) return [];
  if (source.length <= chunkSize) return [source];

  const chunks = [];
  let start = 0;

  while (start < source.length) {
    let end = Math.min(source.length, start + chunkSize);
    if (end < source.length) {
      end = findBreak(source, start, end);
      // Avoid leaving a tiny tail behind when the remainder is almost nothing.
      if (source.length - end <= minChunk) end = source.length;
    }

    const slice = source.slice(start, end).trim();
    if (slice) chunks.push(slice);
    if (end >= source.length) break;

    let nextStart = Math.max(start + 1, end - overlap);
    while (nextStart < end && /\s/.test(source[nextStart])) nextStart += 1;
    start = nextStart;
  }

  return chunks;
}

/** A small BM25 implementation over tokens produced by tokenize(). */
export class BM25Index {
  constructor(documents = [], { k1 = 1.5, b = 0.75 } = {}) {
    this.k1 = k1;
    this.b = b;
    this.entries = documents.map((document, position) => {
      const tokens = tokenize(`${document.title || ''}\n${document.text || ''}`);
      const frequencies = new Map();
      for (const token of tokens) {
        frequencies.set(token, (frequencies.get(token) || 0) + 1);
      }
      return { document, position, length: tokens.length, frequencies };
    });
    this.documentCount = this.entries.length;
    this.averageLength = this.documentCount
      ? this.entries.reduce((sum, entry) => sum + entry.length, 0) / this.documentCount
      : 0;
    this.documentFrequency = new Map();
    for (const entry of this.entries) {
      for (const token of entry.frequencies.keys()) {
        this.documentFrequency.set(token, (this.documentFrequency.get(token) || 0) + 1);
      }
    }
  }

  search(query, limit = 4) {
    if (!this.documentCount) return [];
    const queryTokens = [...new Set(tokenize(query))];
    if (!queryTokens.length) return [];

    const results = [];
    for (const entry of this.entries) {
      let score = 0;
      for (const token of queryTokens) {
        const termFrequency = entry.frequencies.get(token) || 0;
        if (!termFrequency) continue;
        const documentFrequency = this.documentFrequency.get(token) || 0;
        const idf = Math.log(1 + (this.documentCount - documentFrequency + 0.5) / (documentFrequency + 0.5));
        const denominator = termFrequency
          + this.k1 * (1 - this.b + (this.b * entry.length) / (this.averageLength || 1));
        score += (idf * termFrequency * (this.k1 + 1)) / denominator;
      }
      if (score > 0) results.push({ ...entry.document, score });
    }

    results.sort((left, right) => right.score - left.score);
    return results.slice(0, limit);
  }
}

/**
 * Keep the strongest document(s) and drop chunks from documents that score far
 * below the best match. Generic bigrams such as "流程" or "完整" otherwise pull
 * unrelated notes into the context window.
 */
export function selectSources(hits, { limit = 4, docThreshold = 0.75 } = {}) {
  if (!hits.length) return [];

  const topScore = hits[0].score;
  const bestByDocument = new Map();
  for (const hit of hits) {
    const key = hit.docId || hit.title || hit.id || '';
    if (!bestByDocument.has(key)) bestByDocument.set(key, hit.score);
  }

  const threshold = topScore * docThreshold;
  return hits
    .filter((hit) => (bestByDocument.get(hit.docId || hit.title || hit.id || '') || 0) >= threshold)
    .slice(0, limit);
}
