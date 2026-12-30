import test from 'node:test';
import assert from 'node:assert/strict';

import {
  analyzeText,
  diffTokens,
  findIssues,
  renderDiff,
  splitParagraphs,
  splitSentences,
} from '../src/writing.js';

test('splitParagraphs and splitSentences handle Chinese and English punctuation', () => {
  assert.deepEqual(splitParagraphs('第一段\n\n第二段'), ['第一段', '第二段']);
  assert.deepEqual(splitSentences('第一句。第二句！还有一句'), ['第一句。', '第二句！', '还有一句']);
  assert.deepEqual(splitSentences('Hello world. This is a test.'), ['Hello world.', 'This is a test.']);
  assert.deepEqual(splitSentences('他说：“你好。”然后走了。'), ['他说：“你好。”', '然后走了。']);
});

test('analyzeText counts characters, sentences and style markers', () => {
  const analysis = analyzeText('其实，非常非常重要。可能需要三天。我们要赋能团队，形成闭环。');
  assert.equal(analysis.sentenceCount, 3);
  assert.equal(analysis.paragraphCount, 1);
  assert.ok(analysis.characters > 20);
  assert.deepEqual(analysis.fillers, [
    { term: '其实', count: 1 },
    { term: '非常', count: 2 },
  ]);
  assert.deepEqual(analysis.hedges, [{ term: '可能', count: 1 }]);
  assert.deepEqual(analysis.buzzwords, [
    { term: '赋能', count: 1 },
    { term: '闭环', count: 1 },
  ]);
});

test('analyzeText finds long sentences and long paragraphs', () => {
  const analysis = analyzeText(`${'这是'.repeat(30)}。\n\n${'内容很好。'.repeat(40)}`);
  assert.equal(analysis.longSentences.length, 1);
  assert.ok(analysis.longSentences[0].length > 45);
  assert.equal(analysis.longParagraphs.length, 1);
});

test('findIssues reports heuristic problems and stays quiet on clean text', () => {
  const dirty = findIssues(analyzeText('其实，非常非常重要。可能需要三天。我们要赋能团队，形成闭环。'));
  assert.deepEqual(dirty.map((issue) => issue.kind).sort(), ['buzzword', 'filler', 'hedge']);
  assert.ok(dirty.some((issue) => issue.detail.includes('非常 ×2')));

  const long = findIssues(analyzeText(`${'这是'.repeat(30)}。`));
  assert.ok(long.some((issue) => issue.kind === 'long-sentence'));
  assert.ok(long.some((issue) => issue.detail.includes('超过 45 字符')));

  assert.deepEqual(findIssues(analyzeText('今天天气很好。我们去散步吧。')), []);
});

test('renderDiff marks deleted and inserted words', () => {
  const deleted = renderDiff('我们非常重视这个问题。', '我们重视这个问题。');
  assert.ok(deleted.includes('<del>非常</del>'));
  assert.ok(!deleted.includes('<ins>'));

  const inserted = renderDiff('我们重视这个问题。', '我们非常重视这个问题。');
  assert.ok(inserted.includes('<ins>非常</ins>'));
  assert.ok(!inserted.includes('<del>'));
});

test('renderDiff escapes HTML, handles identical text and falls back for huge inputs', () => {
  const html = renderDiff('a', '<script>b</script>');
  assert.ok(!html.includes('<script>'));
  assert.ok(html.includes('&lt;script'));

  assert.equal(renderDiff('abc', 'abc'), 'abc');
  assert.equal(renderDiff('a', 'a'), 'a');
  assert.equal(diffTokens('一'.repeat(2001), '二'.repeat(2001)), null);
  assert.equal(renderDiff('一'.repeat(2001), '二'.repeat(2001)), null);
});
