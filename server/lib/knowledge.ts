import { extractText } from 'unpdf';

const MAX_DECODED_BYTES = 4.5 * 1024 * 1024;
const MAX_STORED_CHARS = 45_000;

export type KnowledgeDocType = 'pdf' | 'code' | 'markdown' | 'text';

const CODE_EXTENSIONS = new Set([
  'ts',
  'tsx',
  'js',
  'jsx',
  'mjs',
  'cjs',
  'py',
  'json',
  'sql',
  'html',
  'css',
  'scss',
  'sh',
  'bash',
  'yaml',
  'yml',
  'toml',
  'go',
  'rs',
  'java',
  'php',
  'rb',
  'c',
  'cpp',
  'h',
  'xml',
  'env',
]);

export function detectKnowledgeDocType(fileName: string, mimeType = ''): KnowledgeDocType {
  const ext = fileName.toLowerCase().split('.').pop() || '';
  if (ext === 'pdf' || mimeType.toLowerCase().includes('pdf')) return 'pdf';
  if (ext === 'md' || ext === 'mdx' || mimeType.toLowerCase().includes('markdown')) return 'markdown';
  if (CODE_EXTENSIONS.has(ext)) return 'code';
  return 'text';
}

export async function extractKnowledgeText(input: {
  fileName: string;
  mimeType?: string;
  base64Data?: string;
  rawText?: string;
}): Promise<{ docType: KnowledgeDocType; contentText: string; charCount: number }> {
  const fileName = input.fileName.trim() || 'notes.txt';
  const docType = detectKnowledgeDocType(fileName, input.mimeType);

  if (input.rawText !== undefined && !input.base64Data) {
    const cleaned = input.rawText.replace(/\0/g, '').trim().slice(0, MAX_STORED_CHARS);
    if (cleaned.length < 10) {
      throw new Error('Training text must contain at least 10 characters.');
    }
    return { docType, contentText: cleaned, charCount: cleaned.length };
  }

  if (!input.base64Data) {
    throw new Error('Please upload a file or paste training notes.');
  }

  const base64Clean = input.base64Data.includes(',')
    ? input.base64Data.split(',')[1] || ''
    : input.base64Data;
  const buffer = Buffer.from(base64Clean, 'base64');

  if (buffer.byteLength === 0) {
    throw new Error('Uploaded file appears to be empty.');
  }
  if (buffer.byteLength > MAX_DECODED_BYTES) {
    throw new Error('File size exceeds 4.5 MB limit. Split large files or upload trimmed notes.');
  }

  let extracted = '';
  if (docType === 'pdf') {
    const res = await extractText(new Uint8Array(buffer), { mergePages: true });
    extracted = String(res.text ?? '');
  } else {
    const ext = fileName.toLowerCase().split('.').pop() || '';
    const allowedTextExt =
      docType === 'code' ||
      docType === 'markdown' ||
      ext === 'txt' ||
      ext === 'csv' ||
      ext === 'log' ||
      (input.mimeType || '').startsWith('text/');
    if (!allowedTextExt) {
      throw new Error('Unsupported file format. Upload PDF, Markdown, TXT, CSV, or source code files.');
    }
    extracted = buffer.toString('utf8');
  }

  const cleaned = extracted
    .replace(/\0/g, '')
    .replace(/\r\n/g, '\n')
    .replace(/\n{4,}/g, '\n\n')
    .trim()
    .slice(0, MAX_STORED_CHARS);

  if (cleaned.length < 10) {
    throw new Error(
      docType === 'pdf'
        ? 'No selectable text found inside that PDF. Try a text-based PDF or paste the notes directly.'
        : 'Uploaded file has too little readable text.'
    );
  }

  return {
    docType,
    contentText: cleaned,
    charCount: cleaned.length,
  };
}

export function selectRelevantKnowledgeContext(
  docs: Array<{ title: string; docType: string; contentText: string }>,
  query: string,
  maxTotalChars = 7500
): string {
  if (!docs || docs.length === 0) return '';

  const terms = query
    .toLowerCase()
    .split(/[^a-z0-9_]+/)
    .filter((t) => t.length >= 3);

  const scored = docs.map((d, idx) => {
    const hay = `${d.title}\n${d.contentText}`.toLowerCase();
    let score = 0;
    for (const term of terms) {
      if (hay.includes(term)) score += 2;
    }
    return { doc: d, score, idx };
  });

  scored.sort((a, b) => b.score - a.score || a.idx - b.idx);

  const parts: string[] = [];
  let used = 0;
  for (const item of scored) {
    if (used >= maxTotalChars) break;
    const budget = Math.min(2800, maxTotalChars - used);
    let snippet = item.doc.contentText.slice(0, budget);

    // If a search keyword appears later in the doc, include a focused window around the first match
    if (terms.length > 0 && item.doc.contentText.length > budget) {
      const lowerText = item.doc.contentText.toLowerCase();
      for (const t of terms) {
        const pos = lowerText.indexOf(t);
        if (pos > budget * 0.6) {
          const start = Math.max(0, pos - 350);
          snippet = `${item.doc.contentText.slice(0, 700)}\n...\n${item.doc.contentText.slice(start, start + (budget - 750))}`;
          break;
        }
      }
    }

    const block = `### [${item.doc.docType.toUpperCase()}] ${item.doc.title}\n${snippet}`;
    parts.push(block);
    used += block.length;
  }

  return parts.join('\n\n');
}
