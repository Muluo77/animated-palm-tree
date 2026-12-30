export const MIME = Object.freeze({
  webp: 'image/webp',
  jpeg: 'image/jpeg',
  png: 'image/png',
});

export const EXT = Object.freeze({
  webp: 'webp',
  jpeg: 'jpg',
  png: 'png',
});

export const SUPPORTED_FORMATS = Object.freeze(Object.keys(MIME));

export function isSupportedFormat(format) {
  return SUPPORTED_FORMATS.includes(format);
}

/** Keep the quality slider within a range that never produces a useless file. */
export function clampQuality(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return 0.8;
  return Math.min(0.95, Math.max(0.3, number));
}

export function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes < 0) return '—';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb < 10 ? kb.toFixed(1) : Math.round(kb)} KB`;
  return `${(kb / 1024).toFixed(1)} MB`;
}

/** Positive means smaller, negative means the output grew. */
export function savingsPercent(originalBytes, compressedBytes) {
  if (!Number.isFinite(originalBytes) || originalBytes <= 0) return 0;
  if (!Number.isFinite(compressedBytes) || compressedBytes < 0) return 0;
  return Math.round((1 - compressedBytes / originalBytes) * 100);
}

/** Fit inside maxEdge without ever upscaling or changing aspect ratio. */
export function targetDimensions(width, height, maxEdge) {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    throw new RangeError('图片尺寸无效');
  }
  const limit = Number(maxEdge);
  if (!Number.isFinite(limit) || limit <= 0) {
    return { width: Math.round(width), height: Math.round(height) };
  }
  const longest = Math.max(width, height);
  if (limit >= longest) {
    return { width: Math.round(width), height: Math.round(height) };
  }
  const scale = limit / longest;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

export function outputFilename(originalName, format) {
  if (!isSupportedFormat(format)) {
    throw new RangeError(`不支持的输出格式：${format}`);
  }
  const name = String(originalName || 'image');
  const dot = name.lastIndexOf('.');
  const base = dot > 0 ? name.slice(0, dot) : name;
  const rawExt = dot > 0 ? name.slice(dot + 1).toLowerCase() : '';
  const currentFormat = rawExt === 'jpg' ? 'jpeg' : rawExt;
  const suffix = currentFormat === format ? '-squeezed' : '';
  return `${base}${suffix}.${EXT[format]}`;
}
