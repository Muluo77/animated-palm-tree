import test from 'node:test';
import assert from 'node:assert/strict';

import {
  MIME,
  EXT,
  clampQuality,
  formatBytes,
  outputFilename,
  savingsPercent,
  targetDimensions,
} from '../src/format.js';

test('formatBytes renders readable sizes', () => {
  assert.equal(formatBytes(0), '0 B');
  assert.equal(formatBytes(512), '512 B');
  assert.equal(formatBytes(1024), '1.0 KB');
  assert.equal(formatBytes(1536), '1.5 KB');
  assert.equal(formatBytes(10 * 1024), '10 KB');
  assert.equal(formatBytes(1024 * 1024), '1.0 MB');
  assert.equal(formatBytes(12.5 * 1024 * 1024), '12.5 MB');
  assert.equal(formatBytes(Number.NaN), '—');
  assert.equal(formatBytes(-1), '—');
});

test('savingsPercent reports growth as a negative number', () => {
  assert.equal(savingsPercent(1000, 250), 75);
  assert.equal(savingsPercent(1000, 1000), 0);
  assert.equal(savingsPercent(1000, 1200), -20);
  assert.equal(savingsPercent(0, 10), 0);
});

test('targetDimensions scales down and never upscales', () => {
  assert.deepEqual(targetDimensions(4000, 3000, 1920), { width: 1920, height: 1440 });
  assert.deepEqual(targetDimensions(800, 600, 1920), { width: 800, height: 600 });
  assert.deepEqual(targetDimensions(4000, 3000, 0), { width: 4000, height: 3000 });
  assert.deepEqual(targetDimensions(4000, 3000, -5), { width: 4000, height: 3000 });
  assert.deepEqual(targetDimensions(400, 200, 100), { width: 100, height: 50 });
  assert.deepEqual(targetDimensions(3000, 4000, 1000), { width: 750, height: 1000 });
});

test('targetDimensions rejects invalid input', () => {
  assert.throws(() => targetDimensions(0, 100, 100), RangeError);
  assert.throws(() => targetDimensions(100, Number.NaN, 100), RangeError);
});

test('outputFilename keeps the base name and avoids clobbering the original', () => {
  assert.equal(outputFilename('photo.jpg', 'webp'), 'photo.webp');
  assert.equal(outputFilename('photo.png', 'png'), 'photo-squeezed.png');
  assert.equal(outputFilename('photo.JPG', 'jpeg'), 'photo-squeezed.jpg');
  assert.equal(outputFilename('my.photo.jpeg', 'webp'), 'my.photo.webp');
  assert.equal(outputFilename('noext', 'webp'), 'noext.webp');
  assert.throws(() => outputFilename('photo.png', 'gif'), RangeError);
});

test('clampQuality keeps values in a safe range', () => {
  assert.equal(clampQuality(0), 0.3);
  assert.equal(clampQuality(1), 0.95);
  assert.equal(clampQuality('0.8'), 0.8);
  assert.equal(clampQuality('nope'), 0.8);
  assert.equal(clampQuality(Number.NaN), 0.8);
});

test('format tables stay in sync', () => {
  assert.deepEqual(Object.keys(MIME), ['webp', 'jpeg', 'png']);
  assert.deepEqual(Object.values(EXT), ['webp', 'jpg', 'png']);
});
