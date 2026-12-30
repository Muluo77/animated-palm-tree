import {
  clampQuality,
  formatBytes,
  outputFilename,
  savingsPercent,
} from './format.js';
import { compressImage } from './compress.js';

const MAX_ITEMS = 50;
const MAX_FILE_BYTES = 50 * 1024 * 1024;
const SUPPORTED_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/avif',
  'image/gif',
  'image/bmp',
]);
const SUPPORTED_EXT = /\.(jpe?g|png|webp|avif|gif|bmp)$/i;

const FORMAT_HINTS = {
  webp: 'WebP 通常体积最小，现代浏览器均支持。',
  jpeg: 'JPEG 适合照片，不支持透明背景（透明处会填白）。',
  png: 'PNG 为无损格式，适合图标与需要透明的图，体积下降有限。',
};

const QUALITY_HINTS = {
  enabled: '质量越低体积越小，照片建议 75% 以上。',
  disabled: 'PNG 为无损格式，质量设置不生效。',
};

const $ = (selector) => document.querySelector(selector);

const elements = {
  dropzone: $('#dropzone'),
  fileInput: $('#fileInput'),
  formatButtons: [...document.querySelectorAll('[data-format]')],
  quality: $('#quality'),
  qualityValue: $('#qualityValue'),
  qualityGroup: $('#qualityGroup'),
  qualityHint: $('#qualityHint'),
  formatHint: $('#formatHint'),
  maxEdge: $('#maxEdge'),
  queueSection: $('#queueSection'),
  summary: $('#summary'),
  list: $('#queueList'),
  downloadAll: $('#downloadAll'),
  clearAll: $('#clearAll'),
  toast: $('#toast'),
};

const settings = { format: 'webp', quality: 0.8, maxEdge: 0 };
const items = new Map();
const queue = [];
let nextId = 1;
let draining = false;
let toastTimer;

const HTML_ESCAPES = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => HTML_ESCAPES[character]);
}

function isSupportedImage(file) {
  return SUPPORTED_TYPES.has(file.type) || SUPPORTED_EXT.test(file.name);
}

function flash(message) {
  elements.toast.textContent = message;
  elements.toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => elements.toast.classList.remove('show'), 2600);
}

function statusInfo(item, percent) {
  if (item.status === 'done') {
    return percent > 0
      ? { label: '已压缩', className: 'status--done' }
      : { label: '未减小', className: 'status--warn' };
  }
  if (item.status === 'error') return { label: '失败', className: 'status--error' };
  if (item.status === 'working') return { label: '压缩中', className: 'status--working' };
  return { label: '等待', className: 'status--pending' };
}

function compareHtml(item) {
  const position = item.comparePos;
  return `<div class="compare-wrap">
      <div class="compare" style="--pos:${position}%">
        <img class="compare-img" src="${item.originalUrl}" alt="原图预览" loading="lazy">
        <div class="compare-after">
          <img src="${item.result.url}" alt="压缩后预览" loading="lazy">
        </div>
        <span class="compare-tag compare-tag--left">原图</span>
        <span class="compare-tag compare-tag--right">压缩后</span>
      </div>
      <input class="compare-range" type="range" min="0" max="100" step="0.5" value="${position}" data-action="compare-range" aria-label="拖动对比原图与压缩后">
    </div>`;
}

function cardHtml(item) {
  const { file, result } = item;
  const done = item.status === 'done' && result;
  const percent = done ? savingsPercent(file.size, result.blob.size) : 0;
  const status = statusInfo(item, percent);

  let meta;
  if (done) {
    const savings = percent > 0
      ? `节省 ${percent}%`
      : percent === 0
        ? '体积持平'
        : `增大 ${Math.abs(percent)}%`;
    meta = `<span class="${percent > 0 ? 'gain' : 'loss'}">${formatBytes(file.size)} → ${formatBytes(result.blob.size)} · ${savings}</span> · ${result.width} × ${result.height}`;
  } else if (item.status === 'error') {
    meta = `<span class="error-text">${escapeHtml(item.error || '处理失败')}</span>`;
  } else {
    meta = `${formatBytes(file.size)} · ${item.status === 'working' ? '正在压缩…' : '等待处理'}`;
  }

  const actions = [];
  if (done) {
    actions.push('<button type="button" class="btn btn--small btn--primary" data-action="download">下载</button>');
    actions.push(`<button type="button" class="btn btn--small" data-action="compare" aria-expanded="${item.compare ? 'true' : 'false'}">${item.compare ? '收起对比' : '前后对比'}</button>`);
  }
  actions.push('<button type="button" class="btn btn--small btn--quiet" data-action="remove">移除</button>');

  return `<article class="card" data-id="${item.id}">
      <div class="thumb"><img src="${item.originalUrl}" alt="" loading="lazy"></div>
      <div class="card-main">
        <div class="filename-row">
          <h3 title="${escapeHtml(file.name)}">${escapeHtml(file.name)}</h3>
          <span class="status ${status.className}"><span class="status-dot"></span>${status.label}</span>
        </div>
        <p class="meta">${meta}</p>
        <div class="card-actions">${actions.join('')}</div>
      </div>
      ${item.compare && done ? compareHtml(item) : ''}
    </article>`;
}

function renderList() {
  elements.list.innerHTML = [...items.values()].map(cardHtml).join('');
}

function updateSummary() {
  const all = [...items.values()];
  const done = all.filter((item) => item.status === 'done' && item.result);
  elements.downloadAll.disabled = done.length === 0;

  if (!all.length) {
    elements.summary.textContent = '';
    return;
  }
  if (!done.length) {
    const working = all.some((item) => item.status === 'working');
    elements.summary.textContent = working
      ? `正在处理 ${all.length} 张图片…`
      : `${all.length} 张图片等待处理`;
    return;
  }

  const original = done.reduce((sum, item) => sum + item.file.size, 0);
  const compressed = done.reduce((sum, item) => sum + item.result.blob.size, 0);
  const percent = savingsPercent(original, compressed);
  const savedText = percent > 0
    ? `节省 ${percent}%`
    : percent === 0
      ? '体积持平'
      : `增大 ${Math.abs(percent)}%`;
  elements.summary.textContent = `已完成 ${done.length} / ${all.length} 张 · ${formatBytes(original)} → ${formatBytes(compressed)} · ${savedText}`;
}

function render() {
  elements.queueSection.hidden = items.size === 0;
  renderList();
  updateSummary();
}

async function processItem(item) {
  if (!items.has(item.id)) return;

  const revision = (item.rev = (item.rev || 0) + 1);
  if (item.result) {
    URL.revokeObjectURL(item.result.url);
    item.result = null;
  }
  item.status = 'working';
  item.error = null;
  renderList();
  updateSummary();

  try {
    const { blob, width, height, format } = await compressImage(item.file, settings);
    if (!items.has(item.id) || item.rev !== revision) return;
    item.result = { blob, url: URL.createObjectURL(blob), width, height, format };
    item.status = 'done';
  } catch (error) {
    if (!items.has(item.id) || item.rev !== revision) return;
    item.error = error instanceof Error ? error.message : '压缩失败';
    item.status = 'error';
  }

  renderList();
  updateSummary();
}

async function drain() {
  if (draining) return;
  draining = true;
  try {
    while (queue.length) {
      const id = queue.shift();
      const item = items.get(id);
      if (!item) continue;
      item.queued = false;
      await processItem(item);
    }
  } finally {
    draining = false;
  }
}

function reprocessAll() {
  if (!items.size) {
    render();
    return;
  }
  for (const item of items.values()) {
    // Invalidate any in-flight compression for this item.
    item.rev = (item.rev || 0) + 1;
    item.status = 'pending';
    item.error = null;
    if (!item.queued) {
      item.queued = true;
      queue.push(item.id);
    }
  }
  render();
  drain();
}

function addFiles(fileList) {
  const incoming = Array.from(fileList || []);
  if (!incoming.length) return;

  let unsupported = 0;
  let tooBig = 0;
  let tooMany = 0;
  let added = 0;

  for (const file of incoming) {
    if (!isSupportedImage(file)) {
      unsupported += 1;
      continue;
    }
    if (file.size > MAX_FILE_BYTES) {
      tooBig += 1;
      continue;
    }
    if (items.size >= MAX_ITEMS) {
      tooMany += 1;
      continue;
    }

    const item = {
      id: nextId++,
      file,
      originalUrl: URL.createObjectURL(file),
      status: 'pending',
      result: null,
      error: null,
      rev: 0,
      compare: false,
      comparePos: 50,
      queued: true,
    };
    items.set(item.id, item);
    queue.push(item.id);
    added += 1;
  }

  render();
  drain();

  const notices = [];
  if (unsupported) notices.push(`跳过 ${unsupported} 个不支持的格式`);
  if (tooBig) notices.push(`${tooBig} 张超过 50 MB`);
  if (tooMany) notices.push(`已达 ${MAX_ITEMS} 张上限`);
  if (notices.length) flash(notices.join('，'));
  else if (added) flash(`已加入 ${added} 张图片`);
}

function removeItem(item) {
  URL.revokeObjectURL(item.originalUrl);
  if (item.result) URL.revokeObjectURL(item.result.url);
  items.delete(item.id);
  render();
}

function clearAll() {
  for (const item of items.values()) {
    URL.revokeObjectURL(item.originalUrl);
    if (item.result) URL.revokeObjectURL(item.result.url);
  }
  items.clear();
  queue.length = 0;
  render();
  flash('已清空列表');
}

function downloadItem(item) {
  if (!item.result) return;
  const link = document.createElement('a');
  link.href = item.result.url;
  link.download = outputFilename(item.file.name, item.result.format);
  document.body.append(link);
  link.click();
  link.remove();
}

async function downloadAll() {
  const done = [...items.values()].filter((item) => item.status === 'done' && item.result);
  if (!done.length) return;
  elements.downloadAll.disabled = true;
  for (const item of done) {
    downloadItem(item);
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  elements.downloadAll.disabled = false;
  flash(`已开始下载 ${done.length} 个文件`);
}

function setFormat(format) {
  if (format === settings.format) return;
  settings.format = format;

  elements.formatButtons.forEach((button) => {
    button.setAttribute('aria-pressed', String(button.dataset.format === format));
  });

  const isPng = format === 'png';
  elements.quality.disabled = isPng;
  elements.qualityGroup.classList.toggle('is-disabled', isPng);
  elements.formatHint.textContent = FORMAT_HINTS[format];
  elements.qualityHint.textContent = isPng ? QUALITY_HINTS.disabled : QUALITY_HINTS.enabled;

  reprocessAll();
}

elements.formatButtons.forEach((button) => {
  button.addEventListener('click', () => setFormat(button.dataset.format));
});

elements.quality.addEventListener('input', () => {
  const percent = Number(elements.quality.value);
  elements.qualityValue.textContent = `${percent}%`;
  settings.quality = clampQuality(percent / 100);
});

elements.quality.addEventListener('change', () => {
  settings.quality = clampQuality(Number(elements.quality.value) / 100);
  reprocessAll();
});

elements.maxEdge.addEventListener('change', () => {
  settings.maxEdge = Number(elements.maxEdge.value) || 0;
  reprocessAll();
});

elements.dropzone.addEventListener('click', () => elements.fileInput.click());
elements.dropzone.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault();
    elements.fileInput.click();
  }
});
elements.fileInput.addEventListener('change', () => {
  addFiles(elements.fileInput.files);
  elements.fileInput.value = '';
});

let dragDepth = 0;
elements.dropzone.addEventListener('dragenter', (event) => {
  event.preventDefault();
  dragDepth += 1;
  elements.dropzone.classList.add('is-dragover');
});
elements.dropzone.addEventListener('dragover', (event) => {
  event.preventDefault();
});
elements.dropzone.addEventListener('dragleave', () => {
  dragDepth = Math.max(0, dragDepth - 1);
  if (dragDepth === 0) elements.dropzone.classList.remove('is-dragover');
});

window.addEventListener('dragover', (event) => event.preventDefault());
window.addEventListener('drop', (event) => {
  event.preventDefault();
  dragDepth = 0;
  elements.dropzone.classList.remove('is-dragover');
  addFiles(event.dataTransfer?.files);
});

window.addEventListener('paste', (event) => {
  const files = [...(event.clipboardData?.files || [])];
  if (files.length) {
    event.preventDefault();
    addFiles(files);
  }
});

elements.list.addEventListener('click', (event) => {
  const button = event.target.closest('[data-action]');
  if (!button) return;
  const card = button.closest('[data-id]');
  const item = card ? items.get(Number(card.dataset.id)) : null;
  if (!item) return;

  switch (button.dataset.action) {
    case 'download':
      downloadItem(item);
      break;
    case 'compare':
      item.compare = !item.compare;
      renderList();
      break;
    case 'remove':
      removeItem(item);
      break;
    default:
      break;
  }
});

elements.list.addEventListener('input', (event) => {
  const range = event.target.closest('[data-action="compare-range"]');
  if (!range) return;
  const card = range.closest('[data-id]');
  const item = card ? items.get(Number(card.dataset.id)) : null;
  if (!item) return;
  item.comparePos = Number(range.value);
  const compare = card.querySelector('.compare');
  if (compare) compare.style.setProperty('--pos', `${item.comparePos}%`);
});

elements.downloadAll.addEventListener('click', downloadAll);
elements.clearAll.addEventListener('click', clearAll);

render();
