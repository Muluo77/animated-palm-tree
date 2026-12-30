import { BM25Index, chunkText, selectSources } from './rag.js';
import { escapeHtml, renderMarkdown } from './markdown.js';

const KEY_STORAGE = 'shiwen:api-key:v1';
const DOCS_STORAGE = 'shiwen:docs:v1';
const MAX_DOCS = 20;
const MAX_FILE_BYTES = 200 * 1024;
const MAX_TEXT_CHARS = 120_000;
const SAMPLE_SOURCE = 'sample';

const SUGGESTIONS = [
  'RAG 的完整流程是什么？',
  '如何评估一个 RAG 系统？',
  '我下周的产品评审要准备什么？',
  '卡片笔记写作法有哪些常见误区？',
];

const BRAND_ICON = `<svg viewBox="0 0 34 34" aria-hidden="true"><rect width="34" height="34" rx="10" fill="#0f766e"/><rect x="8" y="9" width="18" height="14" rx="4" fill="#fff"/><path d="M12 23l-2 4 5-4" fill="#fff"/><path d="M12 14h10M12 18h6.5" fill="none" stroke="#0f766e" stroke-width="1.8" stroke-linecap="round"/></svg>`;

const $ = (selector) => document.querySelector(selector);

function safeRead(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeWrite(key, value) {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

function safeRemove(key) {
  try {
    localStorage.removeItem(key);
  } catch {
    // Storage can be unavailable in strict privacy modes; memory state still works.
  }
}

const elements = {
  addZone: $('#addZone'),
  fileInput: $('#fileInput'),
  docList: $('#docList'),
  docCount: $('#docCount'),
  resetSamples: $('#resetSamples'),
  suggestionsSection: $('#suggestionsSection'),
  suggestionList: $('#suggestionList'),
  messages: $('#messages'),
  composer: $('#composer'),
  question: $('#question'),
  sendBtn: $('#sendBtn'),
  newChat: $('#newChat'),
  modeChip: $('#modeChip'),
  modeLabel: $('#modeLabel'),
  modeHint: $('#modeHint'),
  openSettings: $('#openSettings'),
  settingsDialog: $('#settingsDialog'),
  closeSettings: $('#closeSettings'),
  cancelSettings: $('#cancelSettings'),
  saveKey: $('#saveKey'),
  clearKey: $('#clearKey'),
  apiKeyInput: $('#apiKeyInput'),
  keyError: $('#keyError'),
  serverKeyNote: $('#serverKeyNote'),
  providerLabel: $('#providerLabel'),
  toast: $('#toast'),
};

const state = {
  docs: [],
  chunksByDoc: new Map(),
  index: new BM25Index([]),
  messages: [],
  apiKey: (safeRead(KEY_STORAGE) || '').trim(),
  serverKey: false,
  provider: 'deepseek',
  model: 'deepseek-chat',
  busy: false,
};

let nextMessageId = 1;
let toastTimer;
let dragDepth = 0;
let storageWarned = false;

function flash(message) {
  elements.toast.textContent = message;
  elements.toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => elements.toast.classList.remove('show'), 2800);
}

function isSupportedFile(file) {
  return /\.(md|markdown|txt)$/i.test(file.name);
}

function formatChars(count) {
  return count >= 10000 ? `${(count / 10000).toFixed(1)} 万字` : `${count} 字`;
}

function plainExcerpt(text) {
  return String(text)
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/\*\*([^*\n]+)\*\*/g, '$1')
    .replace(/__([^_\n]+)__/g, '$1')
    .replace(/`([^`\n]+)`/g, '$1')
    .replace(/^\s*[-*+]\s+/gm, '· ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function aiReady() {
  return Boolean(state.apiKey || state.serverKey);
}

function isValidDoc(doc) {
  return Boolean(
    doc
    && typeof doc.id === 'string'
    && typeof doc.title === 'string'
    && typeof doc.text === 'string'
    && doc.text.trim(),
  );
}

function normalizeDoc(doc) {
  return {
    id: doc.id,
    title: doc.title.trim().slice(0, 120) || '未命名笔记',
    text: doc.text,
    kind: doc.kind === 'txt' ? 'txt' : 'md',
    source: doc.source === SAMPLE_SOURCE ? SAMPLE_SOURCE : 'upload',
  };
}

function totalChunks() {
  return [...state.chunksByDoc.values()].reduce((sum, count) => sum + count, 0);
}

function detectTitle(fileName, text) {
  const heading = text.match(/^\s*#\s+(.+?)\s*$/m);
  if (heading && heading[1]) return heading[1].replace(/[*_`]/g, '').slice(0, 80);
  return fileName.replace(/\.[^.]+$/, '').slice(0, 80) || '未命名笔记';
}

function readStoredDocs() {
  const stored = safeRead(DOCS_STORAGE);
  if (stored === null) return null;
  try {
    const parsed = JSON.parse(stored);
    if (!Array.isArray(parsed)) return null;
    return parsed.filter(isValidDoc).map(normalizeDoc);
  } catch {
    return null;
  }
}

function persistDocs() {
  const payload = state.docs.map(({ id, title, text, kind, source }) => ({ id, title, text, kind, source }));
  const stored = safeWrite(DOCS_STORAGE, JSON.stringify(payload));
  if (!stored && !storageWarned) {
    storageWarned = true;
    flash('浏览器存储不可用，新笔记刷新后会丢失');
  }
}

async function fetchSamples() {
  const manifestResponse = await fetch('/content/manifest.json', { cache: 'no-store' });
  if (!manifestResponse.ok) throw new Error('无法加载示例清单');
  const manifest = await manifestResponse.json();
  if (!Array.isArray(manifest.samples)) throw new Error('示例清单格式错误');

  return Promise.all(manifest.samples.map(async (sample) => {
    const response = await fetch(`/content/${encodeURIComponent(sample.file)}`, { cache: 'no-store' });
    if (!response.ok) throw new Error(`无法加载 ${sample.file}`);
    const text = (await response.text()).trim();
    const idPart = sample.file.replace(/[^a-z0-9]+/gi, '-').replace(/^-+|-+$/g, '');
    return normalizeDoc({
      id: `sample-${idPart}`,
      title: sample.title || sample.file,
      text,
      kind: sample.kind || 'md',
      source: SAMPLE_SOURCE,
    });
  }));
}

async function loadDocs() {
  const stored = readStoredDocs();
  if (stored !== null) {
    state.docs = stored;
    return;
  }
  try {
    state.docs = await fetchSamples();
  } catch (error) {
    console.error(error);
    flash('示例笔记加载失败，可以先手动添加笔记');
  }
}

async function loadServerStatus() {
  try {
    const response = await fetch('/api/status', { cache: 'no-store' });
    if (!response.ok) return;
    const data = await response.json();
    state.serverKey = Boolean(data.aiReady);
    if (typeof data.model === 'string' && data.model) state.model = data.model;
    if (typeof data.provider === 'string' && data.provider) state.provider = data.provider;
  } catch {
    // Static hosting without the local API still supports retrieval mode.
  }
}

function rebuildIndex() {
  const chunks = [];
  state.chunksByDoc = new Map();
  for (const doc of state.docs) {
    const parts = chunkText(doc.text);
    state.chunksByDoc.set(doc.id, parts.length);
    parts.forEach((text, index) => {
      chunks.push({
        id: `${doc.id}:${index}`,
        docId: doc.id,
        title: doc.title,
        text,
        index,
      });
    });
  }
  state.index = new BM25Index(chunks);
}

function retrieve(question, limit = 4) {
  if (!state.docs.length) return [];
  return selectSources(state.index.search(question, 12), { limit }).map((hit) => ({
    chunkId: hit.id,
    title: hit.title,
    text: hit.text,
    index: hit.index,
  }));
}

function renderDocs() {
  elements.docCount.textContent = `${state.docs.length} 篇`;

  if (!state.docs.length) {
    elements.docList.innerHTML = '<div class="doc-empty">知识库还是空的。<br>添加 Markdown 或文本笔记，或恢复示例。</div>';
    return;
  }

  elements.docList.innerHTML = state.docs.map((doc) => {
    const fragments = state.chunksByDoc.get(doc.id) || 0;
    const isTxt = doc.kind === 'txt';
    return `<div class="doc" data-doc-id="${escapeHtml(doc.id)}">
        <span class="doc-icon doc-icon--${isTxt ? 'txt' : 'md'}" aria-hidden="true">${isTxt ? 'TXT' : 'MD'}</span>
        <div class="doc-info">
          <div class="doc-title" title="${escapeHtml(doc.title)}">${escapeHtml(doc.title)}</div>
          <div class="doc-meta">${fragments} 个片段 · ${formatChars(doc.text.length)}</div>
        </div>
        <button type="button" class="doc-remove" data-action="remove-doc" data-doc-id="${escapeHtml(doc.id)}" aria-label="移除《${escapeHtml(doc.title)}》" title="移除">×</button>
      </div>`;
  }).join('');
}

function renderSuggestions() {
  const hasSample = state.docs.some((doc) => doc.source === SAMPLE_SOURCE);
  elements.suggestionsSection.hidden = !hasSample;
  if (!hasSample) return;
  elements.suggestionList.innerHTML = SUGGESTIONS.map((question) => (
    `<button type="button" class="suggestion" data-question="${escapeHtml(question)}">
      <span class="suggestion-arrow" aria-hidden="true">↗</span>
      <span>${escapeHtml(question)}</span>
    </button>`
  )).join('');
}

function welcomeHtml() {
  const total = totalChunks();
  const docLine = state.docs.length
    ? `我已经读完了知识库里的 ${state.docs.length} 篇笔记（${total} 个片段）。`
    : '知识库还是空的。先在左侧添加笔记，然后开始提问。';
  const modeLine = aiReady()
    ? '直接提问，我会先检索相关片段，再请模型基于这些片段回答，并标注 [1] 这样的出处。'
    : '当前是本地检索模式。直接提问，我会找出笔记里最相关的原文段落；在右上角设置里填入 API Key 后，可以升级为 AI 回答。';

  return `<div class="welcome">
      <div class="welcome-mark" aria-hidden="true">${BRAND_ICON}</div>
      <p class="eyebrow">Retrieval-augmented notebook</p>
      <h1>问你的笔记，<br><span class="grad">答案带出处。</span></h1>
      <p class="welcome-text">${docLine}${modeLine}</p>
      <div class="welcome-stats">
        <span>${state.docs.length} 篇笔记</span>
        <span>${total} 个片段</span>
        <span>${aiReady() ? 'AI 增强' : '本地检索'}</span>
      </div>
    </div>`;
}

function sourcesHtml(message) {
  const sources = message.sources || [];
  if (!sources.length || message.status !== 'done') return '';
  const label = message.mode === 'retrieval' ? '找到的相关段落' : '引用来源';
  const cards = sources.map((source, index) => {
    const meta = Number.isInteger(source.index)
      ? `<span class="source-meta">第 ${source.index + 1} 段</span>`
      : '';
    return `<article class="source-card" data-index="${index + 1}">
        <div class="source-head">
          <span class="source-num">${index + 1}</span>
          <span class="source-title">${escapeHtml(source.title)}</span>
          ${meta}
        </div>
        <p class="source-text">${escapeHtml(plainExcerpt(source.text))}</p>
      </article>`;
  }).join('');

  return `<details class="sources" open>
      <summary>${label}<span class="source-count">${sources.length}</span></summary>
      <div class="source-list">${cards}</div>
    </details>`;
}

function messageHtml(message) {
  if (message.role === 'user') {
    return `<div class="message message--user" data-message-id="${message.id}">
        <div class="bubble bubble--user">${escapeHtml(message.text).replace(/\n/g, '<br>')}</div>
      </div>`;
  }

  if (message.status === 'pending') {
    return `<div class="message message--assistant" data-message-id="${message.id}">
        <div class="message-avatar" aria-hidden="true">${BRAND_ICON}</div>
        <div class="message-stack">
          <div class="bubble bubble--assistant bubble--pending">
            <div class="typing" aria-label="正在翻笔记"><span></span><span></span><span></span><em>正在翻笔记…</em></div>
          </div>
        </div>
      </div>`;
  }

  if (message.status === 'error') {
    return `<div class="message message--assistant" data-message-id="${message.id}">
        <div class="message-avatar" aria-hidden="true">${BRAND_ICON}</div>
        <div class="message-stack">
          <div class="bubble bubble--assistant bubble--error">
            <p class="error-title">这次没能回答</p>
            <p>${escapeHtml(message.error || '回答失败，请稍后重试。')}</p>
          </div>
        </div>
      </div>`;
  }

  return `<div class="message message--assistant" data-message-id="${message.id}">
      <div class="message-avatar" aria-hidden="true">${BRAND_ICON}</div>
      <div class="message-stack">
        <div class="bubble bubble--assistant">${renderMarkdown(message.text)}</div>
        ${sourcesHtml(message)}
      </div>
    </div>`;
}

function enhanceCitations(root, sourceCount) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const textNodes = [];
  while (walker.nextNode()) textNodes.push(walker.currentNode);

  for (const node of textNodes) {
    if (node.parentElement?.closest('code, pre, button')) continue;
    const value = node.nodeValue || '';
    if (!/\[\d+\]/.test(value)) continue;

    const fragment = document.createDocumentFragment();
    let cursor = 0;
    for (const match of value.matchAll(/\[(\d+)\]/g)) {
      const index = Number(match[1]);
      if (index < 1 || index > sourceCount) continue;
      fragment.append(value.slice(cursor, match.index));
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'citation';
      button.dataset.cite = String(index);
      button.setAttribute('aria-label', `查看来源 ${index}`);
      button.textContent = String(index);
      fragment.append(button);
      cursor = match.index + match[0].length;
    }
    if (cursor === 0) continue;
    fragment.append(value.slice(cursor));
    node.replaceWith(fragment);
  }
}

function renderMessages() {
  if (!state.messages.length) {
    elements.messages.classList.add('is-welcome');
    elements.messages.innerHTML = welcomeHtml();
    elements.messages.scrollTop = 0;
    return;
  }

  elements.messages.classList.remove('is-welcome');
  elements.messages.innerHTML = state.messages.map(messageHtml).join('');
  for (const message of state.messages) {
    if (message.role === 'assistant' && message.status === 'done' && message.sources?.length) {
      const bubble = elements.messages.querySelector(`[data-message-id="${message.id}"] .bubble--assistant`);
      if (bubble) enhanceCitations(bubble, message.sources.length);
    }
  }

  requestAnimationFrame(() => {
    elements.messages.scrollTop = elements.messages.scrollHeight;
  });
}

function updateModeUI() {
  const ai = aiReady();
  elements.modeChip.classList.toggle('is-ai', ai);
  elements.modeLabel.textContent = ai ? 'AI 已接入' : '本地检索';
  elements.modeHint.textContent = ai
    ? (state.apiKey ? 'AI 模式 · 浏览器 Key' : 'AI 模式 · 服务器 Key')
    : '本地检索模式';
  elements.modeChip.setAttribute('aria-label', ai ? 'AI 已接入，点击打开设置' : '本地检索模式，点击打开设置');
}

function updateComposer() {
  const hasDocs = state.docs.length > 0;
  elements.question.disabled = !hasDocs;
  elements.question.placeholder = hasDocs
    ? '问点什么，比如：RAG 的完整流程是什么？'
    : '先添加笔记，再开始提问';
  elements.sendBtn.disabled = state.busy || !hasDocs || !elements.question.value.trim();
  elements.newChat.disabled = state.busy || state.messages.length === 0;
}

function renderAll() {
  renderDocs();
  renderSuggestions();
  renderMessages();
  updateModeUI();
  updateComposer();
}

function refreshAfterDocsChange() {
  rebuildIndex();
  renderDocs();
  renderSuggestions();
  if (!state.messages.length) renderMessages();
  updateComposer();
}

function appendPushedDocs(docs) {
  state.docs.push(...docs);
}

async function handleFiles(fileList) {
  const files = Array.from(fileList || []);
  if (!files.length) return;

  let added = 0;
  let unsupported = 0;
  let tooLarge = 0;
  let empty = 0;
  let tooMany = 0;

  for (const file of files) {
    if (!isSupportedFile(file)) {
      unsupported += 1;
      continue;
    }
    if (file.size > MAX_FILE_BYTES) {
      tooLarge += 1;
      continue;
    }
    if (state.docs.length >= MAX_DOCS) {
      tooMany += 1;
      continue;
    }
    try {
      const text = (await file.text()).replace(/\r\n?/g, '\n').trim();
      if (!text) {
        empty += 1;
        continue;
      }
      if (text.length > MAX_TEXT_CHARS) {
        tooLarge += 1;
        continue;
      }
      appendPushedDocs([{
        id: `doc-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        title: detectTitle(file.name, text),
        text,
        kind: /\.txt$/i.test(file.name) ? 'txt' : 'md',
        source: 'upload',
      }]);
      added += 1;
    } catch {
      unsupported += 1;
    }
  }

  if (added) {
    persistDocs();
    refreshAfterDocsChange();
  }

  const notices = [];
  if (added) notices.push(`已加入 ${added} 篇笔记`);
  if (unsupported) notices.push(`${unsupported} 个文件格式不支持`);
  if (tooLarge) notices.push(`${tooLarge} 个文件过大或内容过长`);
  if (empty) notices.push(`${empty} 个文件是空的`);
  if (tooMany) notices.push(`已达 ${MAX_DOCS} 篇上限`);
  if (notices.length) flash(notices.join('；'));
}

function removeDoc(docId) {
  const index = state.docs.findIndex((doc) => doc.id === docId);
  if (index === -1) return;
  const [removed] = state.docs.splice(index, 1);
  persistDocs();
  refreshAfterDocsChange();
  flash(`已移除《${removed.title}》`);
}

async function restoreSamples() {
  try {
    const samples = await fetchSamples();
    const existing = new Set(state.docs.map((doc) => doc.id));
    const additions = samples.filter((sample) => !existing.has(sample.id));
    if (!additions.length) {
      flash('示例笔记已经在知识库里了');
      return;
    }
    appendPushedDocs(additions);
    persistDocs();
    refreshAfterDocsChange();
    flash(additions.length === samples.length ? '已恢复示例笔记' : `已补回 ${additions.length} 篇示例笔记`);
  } catch (error) {
    console.error(error);
    flash('示例笔记加载失败，请确认服务正在运行');
  }
}

async function requestAnswer(question, sources) {
  const headers = { 'Content-Type': 'application/json' };
  if (state.apiKey) headers['x-llm-key'] = state.apiKey;

  let response;
  try {
    response = await fetch('/api/chat', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        question,
        sources: sources.map(({ title, text }) => ({ title, text })),
      }),
    });
  } catch {
    throw new Error('无法连接到本地服务，请确认服务还在运行。');
  }

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.message || `请求失败（${response.status}）。`);
  }
  if (!data.answer) {
    throw new Error('模型没有返回内容，请换个问法再试。');
  }
  return data;
}

async function ask(question) {
  if (state.busy) return;
  if (!state.docs.length) {
    flash('知识库是空的，先添加笔记再提问。');
    return;
  }

  state.busy = true;
  const userMessage = { id: nextMessageId++, role: 'user', text: question };
  const assistantMessage = {
    id: nextMessageId++,
    role: 'assistant',
    status: 'pending',
    mode: 'retrieval',
    text: '',
    sources: [],
    error: '',
  };
  state.messages.push(userMessage, assistantMessage);
  renderMessages();
  updateComposer();

  const sources = retrieve(question, 4);
  try {
    if (!sources.length) {
      assistantMessage.status = 'done';
      assistantMessage.mode = 'retrieval';
      assistantMessage.text = '我在笔记里没有找到和这个问题直接相关的内容。可以换个说法，或者先补充一篇相关的笔记。';
    } else if (aiReady()) {
      assistantMessage.mode = 'ai';
      const data = await requestAnswer(question, sources);
      assistantMessage.status = 'done';
      assistantMessage.text = data.answer;
      assistantMessage.sources = sources;
    } else {
      assistantMessage.status = 'done';
      assistantMessage.mode = 'retrieval';
      assistantMessage.text = '还没有配置模型 API Key，我先以**本地检索模式**工作：下面是从笔记里找到的最相关段落。在右上角设置里填入 DeepSeek API Key 后，我会把这些片段组织成带引用的回答。';
      assistantMessage.sources = sources;
    }
  } catch (error) {
    assistantMessage.status = 'error';
    assistantMessage.error = error instanceof Error ? error.message : '回答失败，请稍后重试。';
    assistantMessage.mode = aiReady() ? 'ai' : 'retrieval';
    assistantMessage.sources = [];
  } finally {
    state.busy = false;
    renderMessages();
    updateComposer();
  }
}

function autoResize() {
  elements.question.style.height = 'auto';
  elements.question.style.height = `${Math.min(elements.question.scrollHeight, 160)}px`;
}

function clearKeyError() {
  elements.keyError.hidden = true;
  elements.keyError.textContent = '';
  elements.apiKeyInput.removeAttribute('aria-invalid');
}

function showKeyError(message) {
  elements.keyError.textContent = message;
  elements.keyError.hidden = false;
  elements.apiKeyInput.setAttribute('aria-invalid', 'true');
}

function updateSettingsDialog() {
  const hasBrowserKey = Boolean(state.apiKey);
  elements.apiKeyInput.placeholder = hasBrowserKey ? '已保存，输入新的 Key 可替换' : 'sk-...';
  elements.clearKey.hidden = !hasBrowserKey;
  elements.providerLabel.textContent = `${state.provider === 'deepseek' ? 'DeepSeek' : state.provider} · ${state.model}`;

  if (state.serverKey) {
    elements.serverKeyNote.textContent = hasBrowserKey
      ? '服务器和浏览器都配置了 Key；当前优先使用浏览器里的 Key。'
      : '服务器已经配置好模型 Key，不需要在浏览器里填写，AI 回答已可用。';
  } else if (hasBrowserKey) {
    elements.serverKeyNote.textContent = '已保存浏览器 Key，AI 增强已开启。';
  } else {
    elements.serverKeyNote.textContent = '还没有配置 Key，当前是本地检索模式。保存 Key 后会立即开启 AI 回答。';
  }
}

function openSettings() {
  clearKeyError();
  elements.apiKeyInput.value = '';
  updateSettingsDialog();
  if (typeof elements.settingsDialog.showModal === 'function') {
    if (!elements.settingsDialog.open) elements.settingsDialog.showModal();
  } else {
    elements.settingsDialog.setAttribute('open', '');
  }
  setTimeout(() => elements.apiKeyInput.focus(), 30);
}

function closeSettings() {
  if (typeof elements.settingsDialog.close === 'function') elements.settingsDialog.close();
  else elements.settingsDialog.removeAttribute('open');
}

function saveKey() {
  const value = elements.apiKeyInput.value.trim();
  if (!value) {
    if (state.apiKey) {
      closeSettings();
      return;
    }
    showKeyError('先粘贴一个 DeepSeek API Key。');
    elements.apiKeyInput.focus();
    return;
  }

  state.apiKey = value;
  const stored = safeWrite(KEY_STORAGE, value);
  elements.apiKeyInput.value = '';
  clearKeyError();
  closeSettings();
  updateModeUI();
  updateComposer();
  if (!state.messages.length) renderMessages();
  flash(stored ? '已保存 Key，AI 增强已开启' : 'Key 只在本次会话有效（浏览器存储不可用）');
}

function clearBrowserKey() {
  state.apiKey = '';
  safeRemove(KEY_STORAGE);
  elements.apiKeyInput.value = '';
  clearKeyError();
  updateModeUI();
  updateSettingsDialog();
  if (!state.messages.length) renderMessages();
  flash(state.serverKey ? '已清除浏览器 Key，仍使用服务器配置' : '已清除 Key，回到本地检索模式');
}

function bindEvents() {
  elements.openSettings.addEventListener('click', openSettings);
  elements.modeChip.addEventListener('click', openSettings);
  elements.closeSettings.addEventListener('click', closeSettings);
  elements.cancelSettings.addEventListener('click', closeSettings);
  elements.saveKey.addEventListener('click', saveKey);
  elements.clearKey.addEventListener('click', clearBrowserKey);
  elements.apiKeyInput.addEventListener('input', clearKeyError);
  elements.apiKeyInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      saveKey();
    }
  });
  elements.settingsDialog.addEventListener('click', (event) => {
    if (event.target === elements.settingsDialog) closeSettings();
  });

  elements.addZone.addEventListener('click', () => elements.fileInput.click());
  elements.fileInput.addEventListener('change', () => {
    handleFiles(elements.fileInput.files);
    elements.fileInput.value = '';
  });

  window.addEventListener('dragenter', (event) => {
    if (!Array.from(event.dataTransfer?.types || []).includes('Files')) return;
    event.preventDefault();
    dragDepth += 1;
    elements.addZone.classList.add('is-dragover');
  });
  window.addEventListener('dragover', (event) => {
    if (!Array.from(event.dataTransfer?.types || []).includes('Files')) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
  });
  window.addEventListener('dragleave', (event) => {
    if (!Array.from(event.dataTransfer?.types || []).includes('Files')) return;
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) elements.addZone.classList.remove('is-dragover');
  });
  window.addEventListener('drop', (event) => {
    if (!Array.from(event.dataTransfer?.types || []).includes('Files')) return;
    event.preventDefault();
    dragDepth = 0;
    elements.addZone.classList.remove('is-dragover');
    handleFiles(event.dataTransfer.files);
  });

  elements.docList.addEventListener('click', (event) => {
    const button = event.target.closest('[data-action="remove-doc"]');
    if (!button) return;
    removeDoc(button.dataset.docId);
  });
  elements.resetSamples.addEventListener('click', restoreSamples);

  elements.suggestionList.addEventListener('click', (event) => {
    const button = event.target.closest('[data-question]');
    if (!button || state.busy) return;
    elements.question.value = button.dataset.question;
    autoResize();
    elements.composer.requestSubmit();
  });

  elements.newChat.addEventListener('click', () => {
    if (state.busy) return;
    state.messages = [];
    renderMessages();
    updateComposer();
    elements.question.focus();
  });

  elements.composer.addEventListener('submit', (event) => {
    event.preventDefault();
    if (state.busy) return;
    const question = elements.question.value.trim();
    if (!question) return;
    if (!state.docs.length) {
      flash('知识库是空的，先添加笔记再提问。');
      return;
    }
    elements.question.value = '';
    autoResize();
    ask(question);
  });

  elements.question.addEventListener('input', () => {
    autoResize();
    updateComposer();
  });
  elements.question.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      elements.composer.requestSubmit();
    }
  });

  elements.messages.addEventListener('click', (event) => {
    const button = event.target.closest('.citation');
    if (!button) return;
    const messageElement = button.closest('[data-message-id]');
    const details = messageElement?.querySelector('details.sources');
    if (!details) return;
    details.open = true;
    const card = details.querySelector(`.source-card[data-index="${button.dataset.cite}"]`);
    if (!card) return;
    card.classList.remove('flash');
    void card.offsetWidth;
    card.classList.add('flash');
    card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    setTimeout(() => card.classList.remove('flash'), 1400);
  });
}

async function init() {
  bindEvents();
  await Promise.all([loadServerStatus(), loadDocs()]);
  rebuildIndex();
  renderAll();
  updateSettingsDialog();
}

init().catch((error) => {
  console.error(error);
  flash('页面初始化失败，请刷新重试');
});
