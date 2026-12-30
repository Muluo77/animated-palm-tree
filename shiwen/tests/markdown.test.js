import test from 'node:test';
import assert from 'node:assert/strict';

import { escapeHtml, renderMarkdown } from '../src/markdown.js';

test('escapeHtml escapes all special characters', () => {
  assert.equal(escapeHtml(`<img src=x onerror="alert('x')">`), '&lt;img src=x onerror=&quot;alert(&#39;x&#39;)&quot;&gt;');
});

test('renderMarkdown escapes raw HTML and still renders markdown', () => {
  const html = renderMarkdown('<script>alert(1)</script>\n\n**粗体** 和 `code`');
  assert.ok(!html.includes('<script>'));
  assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
  assert.ok(html.includes('<strong>粗体</strong>'));
  assert.ok(html.includes('<code>code</code>'));
});

test('renderMarkdown handles headings, lists and line breaks', () => {
  const html = renderMarkdown('## 步骤\n\n- 第一项\n- 第二项\n\n1. 第一步\n2. 第二步\n\n第一行\n第二行');
  assert.ok(html.includes('<h4>步骤</h4>'));
  assert.ok(html.includes('<ul><li>第一项</li><li>第二项</li></ul>'));
  assert.ok(html.includes('<ol><li>第一步</li><li>第二步</li></ol>'));
  assert.ok(html.includes('<p>第一行<br>第二行</p>'));
});

test('renderMarkdown renders fenced code without interpreting its content', () => {
  const html = renderMarkdown('```js\nconst x = 1 < 2;\n**not bold**\n```');
  assert.ok(html.includes('<pre class="code-block"><code>'));
  assert.ok(html.includes('const x = 1 &lt; 2;'));
  assert.ok(!html.includes('<strong>not bold</strong>'));
  assert.ok(!html.includes('<script>'));
});
