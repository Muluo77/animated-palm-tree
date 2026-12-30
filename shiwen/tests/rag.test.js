import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { BM25Index, chunkText, selectSources, tokenize } from '../src/rag.js';

function readContent(name) {
  return readFileSync(new URL(`../content/${name}`, import.meta.url), 'utf8');
}

function buildSampleIndex() {
  const docs = [
    { title: 'RAG 实践笔记', text: readContent('rag-notes.md') },
    { title: '产品评审准备', text: readContent('product-review.md') },
    { title: '卡片笔记写作法', text: readContent('reading-notes.md') },
  ];
  const chunks = docs.flatMap((doc, docIndex) => (
    chunkText(doc.text).map((text, index) => ({
      id: `${docIndex}-${index}`,
      title: doc.title,
      text,
      index,
    }))
  ));
  return new BM25Index(chunks);
}

test('tokenize handles mixed Chinese and English text', () => {
  assert.deepEqual(tokenize('RAG 的检索步骤'), ['rag', '检索', '索步', '步骤']);
  assert.deepEqual(tokenize('如何评估一个 RAG 系统'), ['rag', '评估', '系统']);
  assert.deepEqual(tokenize('The quick brown fox'), ['quick', 'brown', 'fox']);
  assert.deepEqual(tokenize('   '), []);
});

test('chunkText returns one chunk for short text and nothing for empty text', () => {
  assert.deepEqual(chunkText(''), []);
  assert.deepEqual(chunkText('   \n\n  '), []);
  assert.deepEqual(chunkText('短笔记'), ['短笔记']);
});

test('chunkText splits long text into bounded, overlapping chunks', () => {
  const longText = Array.from(
    { length: 40 },
    (_, index) => `第${index + 1}段：RAG 的检索与切分需要在准确性和上下文完整之间权衡。`,
  ).join('\n\n');
  const chunks = chunkText(longText, { chunkSize: 160, overlap: 30 });
  assert.ok(chunks.length > 3);
  assert.ok(chunks.every((chunk) => chunk.length <= 160 + 80));
  assert.ok(chunks.join('\n').includes('第40段'));
  assert.ok(chunks.every((chunk) => chunk.trim().length > 0));
});

test('BM25 finds the right note for sample questions', () => {
  const index = buildSampleIndex();

  const flow = index.search('RAG 的完整流程是什么？');
  assert.equal(flow[0].title, 'RAG 实践笔记');
  assert.ok(flow.some((hit) => /解析与切分|建立索引|重排|引用/.test(hit.text)));

  const evaluation = index.search('如何评估一个 RAG 系统？');
  assert.equal(evaluation[0].title, 'RAG 实践笔记');
  assert.ok(evaluation.some((hit) => /hit rate|faithfulness|citation precision/.test(hit.text)));

  const review = index.search('产品评审要准备什么？');
  assert.equal(review[0].title, '产品评审准备');
  assert.ok(review.some((hit) => /会前检查|PRD|离线版本/.test(hit.text)));

  const cards = index.search('卡片笔记有哪些常见误区？');
  assert.equal(cards[0].title, '卡片笔记写作法');
  assert.ok(cards.some((hit) => hit.text.includes('只收藏不加工')));
});

test('BM25 returns nothing for an unrelated question', () => {
  const index = buildSampleIndex();
  assert.deepEqual(index.search('如何修理汽车发动机'), []);
  assert.deepEqual(index.search('   '), []);
  assert.deepEqual(new BM25Index([]).search('RAG'), []);
});

test('selectSources removes weak documents that only share generic words', () => {
  const index = buildSampleIndex();

  const flow = selectSources(index.search('RAG 的完整流程是什么？', 12));
  assert.ok(flow.length >= 2);
  assert.ok(flow.every((hit) => hit.title === 'RAG 实践笔记'));

  const evaluation = selectSources(index.search('如何评估一个 RAG 系统？', 12));
  assert.ok(evaluation.every((hit) => hit.title === 'RAG 实践笔记'));

  const review = selectSources(index.search('产品评审要准备什么？', 12));
  assert.ok(review.every((hit) => hit.title === '产品评审准备'));

  const cards = selectSources(index.search('卡片笔记有哪些常见误区？', 12));
  assert.ok(cards.every((hit) => hit.title === '卡片笔记写作法'));
});
