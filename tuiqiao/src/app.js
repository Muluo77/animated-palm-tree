import { analyzeText, findIssues, renderDiff } from './writing.js';
import { escapeHtml, renderMarkdown } from './markdown.js';

const KEY_STORAGE = 'tuiqiao:api-key:v1';
const DRAFT_STORAGE = 'tuiqiao:draft:v1';
const OPTIONS_STORAGE = 'tuiqiao:options:v1';

const GOAL_LABELS = Object.freeze({
  polish: '润色',
  tighten: '精简',
  expand: '扩写',
});

const TONES = ['专业', '友好', '坚定', '克制'];

const DEFAULT_OPTIONS = Object.freeze({
  goal: 'tighten',
  tone: '专业',
  audience: '公司内部同事',
  instruction: '',
});

const SAMPLE_DRAFT = `各位同事：

关于本周五的「笔记问答」内测发布，我想简单说几句。其实，我们这次做了非常非常多的准备工作，也进行了全方位的讨论和多次打磨，可以说是基本上把用户的核心痛点都抓住了一个大概。众所周知，一个好的知识库工具，能够赋能团队、形成闭环，成为我们未来业务增长的底层逻辑。

当然，由于时间比较紧张，可能在一些细节上还不是特别完善，我个人认为后续我们还会持续进行优化和迭代，不断提升用户体验。希望大家多多支持，谢谢大家！`;

const SEAL_ICON = `<svg viewBox="0 0 34 34" aria-hidden="true"><rect width="34" height="34" rx="9" fill="#b23a26"/><text x="17" y="24" text-anchor="middle" font-family="Georgia, 'Songti SC', SimSun, serif" font-size="19" font-weight="700" fill="#fff">推</text></svg>`;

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
    // Privacy modes may disable storage; the in-memory state still works.
  }
}

function loadOptions() {
  const stored = safeRead(OPTIONS_STORAGE);
  if (!stored) return { ...DEFAULT_OPTIONS };
  try {
    const parsed = JSON.parse(stored);
    return {
      goal: Object.hasOwn(GOAL_LABELS, parsed.goal) ? parsed.goal : DEFAULT_OPTIONS.goal,
      tone: TONES.includes(parsed.tone) ? parsed.tone : DEFAULT_OPTIONS.tone,
      audience: typeof parsed.audience === 'string' ? parsed.audience.slice(0, 120) : DEFAULT_OPTIONS.audience,
      instruction: typeof parsed.instruction === 'string' ? parsed.instruction.slice(0, 400) : DEFAULT_OPTIONS.instruction,
    };
  } catch {
    return { ...DEFAULT_OPTIONS };
  }
}

const elements = {
  modeChip: $('#modeChip'),
  modeLabel: $('#modeLabel'),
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
  goalButtons: [...document.querySelectorAll('[data-goal]')],
  tone: $('#tone'),
  audience: $('#audience'),
  instruction: $('#instruction'),
  reviewBtn: $('#reviewBtn'),
  rewriteBtn: $('#rewriteBtn'),
  reviewLabel: $('#reviewLabel'),
  rewriteLabel: $('#rewriteLabel'),
  draft: $('#draft'),
  loadSample: $('#loadSample'),
  clearDraft: $('#clearDraft'),
  statChars: $('#statChars'),
  statSentences: $('#statSentences'),
  statAvg: $('#statAvg'),
  statParagraphs: $('#statParagraphs'),
  checkCount: $('#checkCount'),
  checkList: $('#checkList'),
  tabButtons: [...document.querySelectorAll('.tab')],
  diffToggle: $('#diffToggle'),
  showDiff: $('#showDiff'),
  copyResult: $('#copyResult'),
  downloadResult: $('#downloadResult'),
  staleNote: $('#staleNote'),
  resultBody: $('#resultBody'),
  resultHint: $('#resultHint'),
  resultMeta: $('#resultMeta'),
};

const state = {
  draft: safeRead(DRAFT_STORAGE) ?? SAMPLE_DRAFT,
  options: loadOptions(),
  results: { rewrite: null, review: null },
  errors: { rewrite: null, review: null },
  loadingTask: null,
  activeTab: 'rewrite',
  showDiff: true,
  apiKey: (safeRead(KEY_STORAGE) || '').trim(),
  serverKey: false,
  provider: 'deepseek',
  model: 'deepseek-chat',
};

let toastTimer;
let saveTimer;

function flash(message) {
  elements.toast.textContent = message;
  elements.toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => elements.toast.classList.remove('show'), 2800);
}

function aiReady() {
  return Boolean(state.apiKey || state.serverKey);
}

function optionsKey(options = state.options) {
  return JSON.stringify({
    goal: options.goal,
    tone: options.tone,
    audience: options.audience,
    instruction: options.instruction,
  });
}

function persistOptions() {
  safeWrite(OPTIONS_STORAGE, JSON.stringify(state.options));
}

function scheduleSaveDraft() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => safeWrite(DRAFT_STORAGE, state.draft), 300);
}

function saveDraftNow() {
  clearTimeout(saveTimer);
  safeWrite(DRAFT_STORAGE, state.draft);
}

function updateModeUI() {
  const ai = aiReady();
  elements.modeChip.classList.toggle('is-ai', ai);
  elements.modeLabel.textContent = ai ? 'AI 已接入' : '本地体检';
  elements.modeChip.setAttribute('aria-label', ai ? 'AI 已接入，点击打开设置' : '本地体检模式，点击打开设置');
}

function issueHtml(issue) {
  return `<li class="check-item check-item--${issue.kind}">
      <span class="check-mark" aria-hidden="true"></span>
      <span class="check-text"><strong>${escapeHtml(issue.title)}</strong>${escapeHtml(issue.detail)}</span>
    </li>`;
}

function updateStaleNote() {
  const result = activeResult();
  const stale = Boolean(
    result
    && (result.sourceDraft !== state.draft || result.sourceOptionsKey !== optionsKey()),
  );
  elements.staleNote.hidden = !stale;
}

function updateDraftPanels() {
  const analysis = analyzeText(state.draft);
  elements.statChars.textContent = String(analysis.characters);
  elements.statSentences.textContent = String(analysis.sentenceCount);
  elements.statAvg.textContent = String(analysis.averageSentenceLength);
  elements.statParagraphs.textContent = String(analysis.paragraphCount);

  if (!state.draft.trim()) {
    elements.checkCount.textContent = '等待输入';
    elements.checkList.innerHTML = '<li class="check-item check-item--empty"><span class="check-mark" aria-hidden="true"></span><span class="check-text">写点内容，体检结果会出现在这里。</span></li>';
  } else {
    const issues = findIssues(analysis);
    if (!issues.length) {
      elements.checkCount.textContent = '没有发现问题';
      elements.checkList.innerHTML = '<li class="check-item check-item--ok"><span class="check-mark" aria-hidden="true"></span><span class="check-text">没有发现明显问题，可以开始推敲了。</span></li>';
    } else {
      elements.checkCount.textContent = `${issues.length} 项`;
      elements.checkList.innerHTML = issues.map(issueHtml).join('');
    }
  }

  updateStaleNote();
}

function emptyHtml(tab) {
  if (tab === 'review') {
    return `<div class="result-empty">
        <div class="empty-mark" aria-hidden="true">${SEAL_ICON}</div>
        <h2>还没有审阅意见</h2>
        <p>点击上方的「审阅意见」，我会从整体判断、具体问题和修改建议几个角度给出反馈。</p>
      </div>`;
  }

  return `<div class="result-empty">
      <div class="empty-mark" aria-hidden="true">${SEAL_ICON}</div>
      <h2>把草稿放左边，选好目标</h2>
      <p>「推敲」会保留事实和关键信息，只改表达。原稿和改稿会在同一屏对照，改了什么一眼能看到。</p>
      <ul class="empty-tips">
        <li><span class="tip-key">精简</span><span>删掉口头禅和空泛套话</span></li>
        <li><span class="tip-key">润色</span><span>调整句式与衔接，让表达更顺</span></li>
        <li><span class="tip-key">扩写</span><span>补充解释和过渡，不编造事实</span></li>
      </ul>
    </div>`;
}

function loadingHtml() {
  return `<div class="result-loading" role="status">
      <div class="loading-head">
        <span class="loading-dots" aria-hidden="true"><span></span><span></span><span></span></span>
        <span>正在推敲字句…</span>
      </div>
      <div class="skeleton-line"></div>
      <div class="skeleton-line"></div>
      <div class="skeleton-line"></div>
      <div class="skeleton-line"></div>
    </div>`;
}

function errorHtml(message) {
  return `<div class="result-error">
      <p class="error-title">这次没能完成</p>
      <p class="error-message">${escapeHtml(message || '处理失败，请稍后再试。')}</p>
      <button type="button" class="btn btn--small" data-action="retry">再试一次</button>
    </div>`;
}

function activeResult() {
  const tab = state.activeTab;
  if (state.loadingTask === tab || state.errors[tab]) return null;
  return state.results[tab] || null;
}

function updateResultMeta(result) {
  if (!result) {
    elements.resultMeta.textContent = '';
    return;
  }

  const sourceChars = analyzeText(result.sourceDraft).characters;
  if (result.task === 'review') {
    elements.resultMeta.textContent = `审阅意见 · 基于 ${sourceChars} 字符原稿`;
    return;
  }

  const output = analyzeText(result.text);
  const delta = sourceChars > 0 ? Math.round((1 - output.characters / sourceChars) * 100) : 0;
  const change = delta > 0
    ? `少 ${delta}%`
    : delta < 0
      ? `多 ${Math.abs(delta)}%`
      : '字数持平';
  const issues = findIssues(output).length;
  elements.resultMeta.textContent = `改后 ${output.characters} 字符 · 原稿 ${sourceChars} 字符 · ${change} · 体检 ${issues} 项`;
}

function updateActionButtons() {
  const loading = Boolean(state.loadingTask);
  elements.rewriteBtn.disabled = loading;
  elements.reviewBtn.disabled = loading;
  elements.rewriteLabel.textContent = state.loadingTask === 'rewrite' ? '正在改写…' : '开始推敲';
  elements.reviewLabel.textContent = state.loadingTask === 'review' ? '正在审阅…' : '审阅意见';
  elements.resultHint.textContent = state.loadingTask
    ? '正在调用模型，请稍候…'
    : 'Ctrl / ⌘ + Enter 开始推敲';
}

function renderResult() {
  const tab = state.activeTab;
  const loading = state.loadingTask === tab;
  const error = !loading ? state.errors[tab] : null;
  const result = !loading && !error ? state.results[tab] : null;

  for (const button of elements.tabButtons) {
    button.setAttribute('aria-selected', String(button.dataset.tab === tab));
    button.classList.toggle('has-result', Boolean(state.results[button.dataset.tab]));
  }

  let html = '';
  let diffAvailable = false;
  if (loading) {
    html = loadingHtml();
  } else if (error) {
    html = errorHtml(error);
  } else if (tab === 'rewrite' && result) {
    const diffHtml = renderDiff(result.sourceDraft, result.text);
    diffAvailable = diffHtml !== null;
    if (state.showDiff && diffAvailable) {
      html = `<div class="diff-legend" aria-hidden="true">
          <span><i class="swatch swatch--del"></i>删除</span>
          <span><i class="swatch swatch--ins"></i>新增</span>
        </div>
        <div class="rewrite-text">${diffHtml}</div>`;
    } else {
      html = `<div class="rewrite-text">${escapeHtml(result.text)}</div>`;
    }
  } else if (tab === 'review' && result) {
    html = `<div class="review-text">${renderMarkdown(result.text)}</div>`;
  } else {
    html = emptyHtml(tab);
  }

  elements.resultBody.innerHTML = html;
  elements.resultBody.scrollTop = 0;
  elements.diffToggle.hidden = !(tab === 'rewrite' && result && diffAvailable);
  elements.showDiff.checked = state.showDiff;
  elements.copyResult.hidden = !result;
  elements.downloadResult.hidden = !result;
  updateResultMeta(result);
  updateStaleNote();
  updateActionButtons();
}

function syncOptionsUI() {
  for (const button of elements.goalButtons) {
    button.setAttribute('aria-pressed', String(button.dataset.goal === state.options.goal));
  }
  elements.tone.value = state.options.tone;
  elements.audience.value = state.options.audience;
  elements.instruction.value = state.options.instruction;
}

function renderAll() {
  elements.draft.value = state.draft;
  syncOptionsUI();
  updateDraftPanels();
  updateModeUI();
  renderResult();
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
    // Static hosting without the API still supports the local check.
  }
}

async function runTask(task) {
  if (state.loadingTask) return;
  if (!state.draft.trim()) {
    flash('先写点内容，再开始推敲。');
    elements.draft.focus();
    return;
  }
  if (!aiReady()) {
    flash('先配置模型 API Key；本地体检已经可用。');
    openSettings();
    return;
  }

  const sourceDraft = state.draft;
  const sourceOptions = { ...state.options };
  const sourceOptionsKey = optionsKey(sourceOptions);

  state.loadingTask = task;
  state.errors[task] = null;
  state.results[task] = null;
  state.activeTab = task;
  renderResult();

  try {
    const headers = { 'Content-Type': 'application/json' };
    if (state.apiKey) headers['x-llm-key'] = state.apiKey;

    let response;
    try {
      response = await fetch('/api/generate', {
        method: 'POST',
        headers,
        body: JSON.stringify({ task, draft: sourceDraft, options: sourceOptions }),
      });
    } catch {
      throw new Error('无法连接到本地服务，请确认服务还在运行。');
    }

    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(data.message || `请求失败（${response.status}）。`);
    }
    if (typeof data.result !== 'string' || !data.result.trim()) {
      throw new Error('模型没有返回内容，请稍后再试。');
    }

    state.results[task] = {
      task,
      text: data.result.trim(),
      sourceDraft,
      sourceOptionsKey,
      model: data.model || state.model,
    };
    state.errors[task] = null;
  } catch (error) {
    state.errors[task] = error instanceof Error ? error.message : '处理失败，请稍后再试。';
  } finally {
    state.loadingTask = null;
    state.activeTab = task;
    renderResult();
  }
}

function loadSample() {
  state.draft = SAMPLE_DRAFT;
  elements.draft.value = SAMPLE_DRAFT;
  saveDraftNow();
  updateDraftPanels();
  flash('已载入示例草稿');
}

function clearDraft() {
  state.draft = '';
  elements.draft.value = '';
  saveDraftNow();
  updateDraftPanels();
  elements.draft.focus();
  flash('已清空原稿');
}

function setGoal(goal) {
  if (!Object.hasOwn(GOAL_LABELS, goal) || state.options.goal === goal) return;
  state.options.goal = goal;
  syncOptionsUI();
  persistOptions();
  updateStaleNote();
}

async function copyResult() {
  const result = activeResult();
  if (!result) return;
  try {
    await navigator.clipboard.writeText(result.text);
    flash(result.task === 'review' ? '已复制审阅意见（Markdown）' : '已复制改稿');
  } catch {
    flash('复制失败，请手动选择结果文字');
  }
}

function downloadResult() {
  const result = activeResult();
  if (!result) return;
  const isReview = result.task === 'review';
  const blob = new Blob([result.text], { type: isReview ? 'text/markdown;charset=utf-8' : 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = isReview ? 'tuiqiao-review.md' : 'tuiqiao-rewrite.txt';
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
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
    elements.serverKeyNote.textContent = '还没有配置 Key，当前只启用本地体检。保存 Key 后即可调用模型改写和审阅。';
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
  updateSettingsDialog();
  flash(stored ? 'Key 已保存，AI 增强已开启' : 'Key 只在本次会话有效（浏览器存储不可用）');
}

function clearBrowserKey() {
  state.apiKey = '';
  safeRemove(KEY_STORAGE);
  elements.apiKeyInput.value = '';
  clearKeyError();
  updateModeUI();
  updateSettingsDialog();
  flash(state.serverKey ? '已清除浏览器 Key，仍使用服务器配置' : '已清除 Key，回到本地体检模式');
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

  for (const button of elements.goalButtons) {
    button.addEventListener('click', () => setGoal(button.dataset.goal));
  }
  elements.tone.addEventListener('change', () => {
    if (TONES.includes(elements.tone.value)) {
      state.options.tone = elements.tone.value;
      persistOptions();
      updateStaleNote();
    }
  });
  elements.audience.addEventListener('input', () => {
    state.options.audience = elements.audience.value.slice(0, 120);
    persistOptions();
    updateStaleNote();
  });
  elements.instruction.addEventListener('input', () => {
    state.options.instruction = elements.instruction.value.slice(0, 400);
    persistOptions();
    updateStaleNote();
  });

  elements.rewriteBtn.addEventListener('click', () => runTask('rewrite'));
  elements.reviewBtn.addEventListener('click', () => runTask('review'));

  elements.draft.addEventListener('input', () => {
    state.draft = elements.draft.value;
    updateDraftPanels();
    scheduleSaveDraft();
  });
  elements.loadSample.addEventListener('click', loadSample);
  elements.clearDraft.addEventListener('click', clearDraft);

  for (const button of elements.tabButtons) {
    button.addEventListener('click', () => {
      state.activeTab = button.dataset.tab;
      renderResult();
    });
  }

  elements.showDiff.addEventListener('change', () => {
    state.showDiff = elements.showDiff.checked;
    renderResult();
  });
  elements.copyResult.addEventListener('click', copyResult);
  elements.downloadResult.addEventListener('click', downloadResult);

  elements.resultBody.addEventListener('click', (event) => {
    const retry = event.target.closest('[data-action="retry"]');
    if (!retry) return;
    runTask(state.activeTab);
  });

  document.addEventListener('keydown', (event) => {
    if (!(event.ctrlKey || event.metaKey) || event.key !== 'Enter' || event.isComposing) return;
    if (elements.settingsDialog.open) return;
    event.preventDefault();
    runTask(event.shiftKey ? 'review' : 'rewrite');
  });

  window.addEventListener('beforeunload', () => {
    clearTimeout(saveTimer);
    safeWrite(DRAFT_STORAGE, state.draft);
    safeWrite(OPTIONS_STORAGE, JSON.stringify(state.options));
  });
}

async function init() {
  bindEvents();
  await loadServerStatus();
  renderAll();
  updateSettingsDialog();
}

init().catch((error) => {
  console.error(error);
  flash('页面初始化失败，请刷新重试');
});
