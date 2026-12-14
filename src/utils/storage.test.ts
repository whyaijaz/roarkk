import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {
  MAX_DOCUMENT_BYTES,
  resolveConfinedStoragePath,
  sanitizeDocumentFileName,
  validateDocumentUpload,
} from './storage';

test('sanitizeDocumentFileName strips traversal and unsafe characters', () => {
  assert.equal(sanitizeDocumentFileName('../../etc/passwd'), 'passwd');
  assert.equal(sanitizeDocumentFileName('...hail photo (1).JPG'), 'hail_photo_1_.JPG');
});

test('validateDocumentUpload accepts valid PDF/images and rejects bad MIME or oversized files', () => {
  const valid = validateDocumentUpload({
    fileName: 'eagleview_report.pdf',
    mimeType: 'application/pdf',
    byteLength: 2048,
  });
  assert.equal(valid.ok, true);

  const badMime = validateDocumentUpload({
    fileName: 'payload.exe',
    mimeType: 'application/x-msdownload',
    byteLength: 1024,
  });
  assert.equal(badMime.ok, false);

  const tooBig = validateDocumentUpload({
    fileName: 'huge.png',
    mimeType: 'image/png',
    byteLength: MAX_DOCUMENT_BYTES + 1,
  });
  assert.equal(tooBig.ok, false);
});

test('resolveConfinedStoragePath blocks directory traversal outside base directory', () => {
  const base = path.resolve('/tmp/roark-storage-test');
  const okPath = resolveConfinedStoragePath(base, 'clients/cli-1/photo.png');
  assert.equal(okPath.startsWith(base + path.sep), true);

  assert.throws(() => {
    resolveConfinedStoragePath(base, '../../secret.txt');
  });
});
