import path from 'node:path';

export const ALLOWED_DOCUMENT_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
  'text/plain',
]);

export const MAX_DOCUMENT_BYTES = 10 * 1024 * 1024; // 10 MB per file

export function sanitizeDocumentFileName(rawName: string): string {
  const base = path.basename(rawName || 'document')
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^\.+/, '');
  return (base || 'document.bin').slice(0, 120);
}

export function validateDocumentUpload(input: {
  fileName: string;
  mimeType: string;
  byteLength: number;
}): { ok: true; safeName: string } | { ok: false; error: string } {
  const mime = input.mimeType.trim().toLowerCase();
  if (!ALLOWED_DOCUMENT_MIME_TYPES.has(mime)) {
    return {
      ok: false,
      error: 'Unsupported file type. Upload JPEG, PNG, WEBP, PDF, or TXT documents.',
    };
  }
  if (!Number.isFinite(input.byteLength) || input.byteLength <= 0) {
    return { ok: false, error: 'File appears empty.' };
  }
  if (input.byteLength > MAX_DOCUMENT_BYTES) {
    return { ok: false, error: 'File exceeds the 10 MB maximum upload size.' };
  }
  return { ok: true, safeName: sanitizeDocumentFileName(input.fileName) };
}

export function resolveConfinedStoragePath(baseDir: string, storagePath: string): string {
  const normalizedBase = path.resolve(baseDir);
  const candidate = path.resolve(normalizedBase, storagePath);
  if (candidate !== normalizedBase && !candidate.startsWith(normalizedBase + path.sep)) {
    throw new Error('Invalid storage path boundary.');
  }
  return candidate;
}
