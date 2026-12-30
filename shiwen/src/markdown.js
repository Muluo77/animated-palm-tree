export function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[character]);
}

function inlineFormat(text) {
  const codeSpans = [];
  let output = text.replace(/`([^`\n]+)`/g, (_, code) => {
    const token = `\u0000IC${codeSpans.length}\u0000`;
    codeSpans.push(`<code>${code}</code>`);
    return token;
  });
  output = output.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
  output = output.replace(/__([^_\n]+)__/g, '<strong>$1</strong>');
  output = output.replace(/\u0000IC(\d+)\u0000/g, (_, index) => codeSpans[Number(index)]);
  return output;
}

/**
 * A deliberately small Markdown renderer for model answers. Every character
 * is HTML-escaped first, so raw HTML in a response cannot become live markup.
 */
export function renderMarkdown(source) {
  let text = String(source ?? '').replace(/\r\n?/g, '\n');
  const codeBlocks = [];

  text = text.replace(/```([^\n`]*)\n([\s\S]*?)```/g, (_, _language, code) => {
    const html = `<pre class="code-block"><code>${escapeHtml(code.replace(/\n$/, ''))}</code></pre>`;
    codeBlocks.push(html);
    return `\u0000CB${codeBlocks.length - 1}\u0000`;
  });

  text = escapeHtml(text);
  const lines = text.split('\n');
  const output = [];
  let paragraph = [];
  let list = null;

  const flushParagraph = () => {
    if (!paragraph.length) return;
    output.push(`<p>${paragraph.map(inlineFormat).join('<br>')}</p>`);
    paragraph = [];
  };

  const flushList = () => {
    if (!list) return;
    output.push(`<${list.type}>${list.items.map((item) => `<li>${inlineFormat(item)}</li>`).join('')}</${list.type}>`);
    list = null;
  };

  const flush = () => {
    flushParagraph();
    flushList();
  };

  for (const line of lines) {
    const trimmed = line.trim();
    const blockMatch = trimmed.match(/^\u0000CB(\d+)\u0000$/);
    if (blockMatch) {
      flush();
      output.push(codeBlocks[Number(blockMatch[1])]);
      continue;
    }
    if (!trimmed) {
      flush();
      continue;
    }

    const headingMatch = trimmed.match(/^#{1,4}\s+(.*)$/);
    if (headingMatch) {
      flush();
      output.push(`<h4>${inlineFormat(headingMatch[1])}</h4>`);
      continue;
    }

    const unorderedMatch = line.match(/^\s*[-*+]\s+(.*)$/);
    if (unorderedMatch) {
      flushParagraph();
      if (!list || list.type !== 'ul') {
        flushList();
        list = { type: 'ul', items: [] };
      }
      list.items.push(unorderedMatch[1]);
      continue;
    }

    const orderedMatch = line.match(/^\s*\d+[.)]\s+(.*)$/);
    if (orderedMatch) {
      flushParagraph();
      if (!list || list.type !== 'ol') {
        flushList();
        list = { type: 'ol', items: [] };
      }
      list.items.push(orderedMatch[1]);
      continue;
    }

    flushList();
    paragraph.push(line);
  }

  flush();
  return output.join('');
}
