import { MIME, targetDimensions } from './format.js';

const MAX_PIXELS = 100_000_000;

async function decodeImage(file) {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
      return {
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        release: () => bitmap.close?.(),
      };
    } catch {
      // Some browsers reject the imageOrientation option or the file; try <img>.
    }
  }

  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.decoding = 'async';
    image.src = url;
    await image.decode();
    return {
      source: image,
      width: image.naturalWidth,
      height: image.naturalHeight,
      release: () => URL.revokeObjectURL(url),
    };
  } catch {
    URL.revokeObjectURL(url);
    throw new Error('无法读取这张图片，可能文件已损坏或格式不受支持。');
  }
}

function canvasToBlob(canvas, type, quality) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error('图片编码失败，请换一种输出格式再试。'));
      },
      type,
      quality,
    );
  });
}

/**
 * Decode an image, draw it into a canvas and re-encode it locally.
 * Nothing here touches the network.
 */
export async function compressImage(file, { format = 'webp', quality = 0.8, maxEdge = 0 } = {}) {
  const type = MIME[format];
  if (!type) throw new Error(`不支持的输出格式：${format}`);

  const decoded = await decodeImage(file);
  try {
    if (!decoded.width || !decoded.height) {
      throw new Error('无法读取图片尺寸。');
    }
    if (decoded.width * decoded.height > MAX_PIXELS) {
      throw new Error('图片像素过高（超过 1 亿像素），请先缩小后再试。');
    }

    const { width, height } = targetDimensions(decoded.width, decoded.height, maxEdge);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;

    const context = canvas.getContext('2d', { alpha: format !== 'jpeg' });
    if (!context) throw new Error('当前浏览器无法创建画布。');

    if (format === 'jpeg') {
      // JPEG has no alpha channel, so transparent pixels become white instead of black.
      context.fillStyle = '#ffffff';
      context.fillRect(0, 0, width, height);
    }

    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = 'high';
    context.drawImage(decoded.source, 0, 0, width, height);

    const blob = await canvasToBlob(canvas, type, format === 'png' ? undefined : quality);
    return { blob, width, height, format };
  } finally {
    decoded.release();
  }
}
