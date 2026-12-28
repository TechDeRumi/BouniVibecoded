import mammoth from 'mammoth';
import { prepareGeminiFilePart } from './fileAnalyzer.ts';
import { ai, assertGeminiConfigured } from './gemini.ts';

export interface RagChunkCandidate {
  chunkId: string;
  documentId: string;
  fileName: string;
  chunkIndex: number;
  content: string;
  embedding: number[];
}

export interface RetrievedChunk {
  chunkId: string;
  documentId: string;
  fileName: string;
  chunkIndex: number;
  content: string;
  score: number;
}

export async function extractTextFromUpload(
  buffer: Buffer,
  fileName: string,
  mimeType: string
): Promise<string> {
  const lower = fileName.toLowerCase();

  if (
    lower.endsWith('.txt') ||
    lower.endsWith('.md') ||
    lower.endsWith('.csv') ||
    lower.endsWith('.json') ||
    lower.endsWith('.ts') ||
    lower.endsWith('.tsx') ||
    lower.endsWith('.js') ||
    lower.endsWith('.py') ||
    mimeType.startsWith('text/')
  ) {
    return cleanExtractedText(buffer.toString('utf-8'));
  }

  if (
    lower.endsWith('.docx') ||
    mimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ) {
    try {
      const result = await mammoth.extractRawText({ buffer });
      if (result.value?.trim()) {
        return cleanExtractedText(result.value);
      }
    } catch {
      // Fallback to Gemini multimodal extraction below
    }
    const prepared = await prepareGeminiFilePart(buffer, fileName, mimeType);
    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: {
        parts: [
          prepared.part,
          {
            text: 'Extract all readable text, headings, and tables from this Word document verbatim as clean text/markdown.',
          },
        ],
      },
    });
    return cleanExtractedText(response.text || '');
  }

  if (
    lower.endsWith('.pdf') ||
    lower.endsWith('.xlsx') ||
    lower.endsWith('.pptx') ||
    mimeType === 'application/pdf' ||
    mimeType === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' ||
    mimeType === 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
  ) {
    assertGeminiConfigured();
    const prepared = await prepareGeminiFilePart(buffer, fileName, mimeType);
    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: {
        parts: [
          prepared.part,
          {
            text: `Extract all readable text, numbers, sheet tables, slide titles, bullet lists, and speaker notes from "${fileName}" verbatim as clean structured text/markdown. Preserve table rows and column headers clearly. Do not summarize or omit sections.`,
          },
        ],
      },
    });
    return cleanExtractedText(response.text || '');
  }

  throw new Error(
    `Unsupported file format "${fileName}". Supported formats: PDF, DOCX, XLSX, PPTX, TXT, MD, CSV, JSON, and source code files.`
  );
}

export function cleanExtractedText(raw: string): string {
  return raw
    .replace(/\r\n/g, '\n')
    .replace(/\u0000/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function chunkText(text: string, maxChars = 1100, overlap = 180): string[] {
  if (!text.trim()) return [];
  const paragraphs = text.split(/\n\s*\n/);
  const chunks: string[] = [];
  let current = '';

  const pushChunk = (value: string) => {
    const trimmed = value.trim();
    if (trimmed.length > 0) {
      chunks.push(trimmed.slice(0, 7500));
    }
  };

  for (const para of paragraphs) {
    const p = para.trim();
    if (!p) continue;

    if (p.length > maxChars) {
      if (current) {
        pushChunk(current);
        current = '';
      }
      let start = 0;
      while (start < p.length) {
        const end = Math.min(start + maxChars, p.length);
        pushChunk(p.slice(start, end));
        if (end >= p.length) break;
        start = Math.max(0, end - overlap);
      }
      continue;
    }

    if (current.length + p.length + 2 <= maxChars) {
      current = current ? `${current}\n\n${p}` : p;
    } else {
      pushChunk(current);
      const tail = current.slice(-overlap);
      current = tail ? `${tail}\n\n${p}` : p;
      if (current.length > maxChars + overlap) {
        current = p;
      }
    }
  }

  if (current) {
    pushChunk(current);
  }

  return chunks.slice(0, 250);
}

export async function generateEmbeddings(texts: string[]): Promise<number[][]> {
  assertGeminiConfigured();
  if (texts.length === 0) return [];

  const vectors: number[][] = [];
  const batchSize = 10;

  for (let i = 0; i < texts.length; i += batchSize) {
    const batch = texts.slice(i, i + batchSize);
    const res = await ai.models.embedContent({
      model: 'gemini-embedding-2',
      contents: batch,
    });
    const list = res.embeddings || [];
    for (const emb of list) {
      vectors.push(emb.values || []);
    }
  }

  return vectors;
}

export async function summarizeDocument(fileName: string, text: string): Promise<string> {
  assertGeminiConfigured();
  const sample = text.slice(0, 12000);
  const res = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: `Write a crisp 2-sentence factual summary of the document "${fileName}" based only on this excerpt:\n\n${sample}`,
  });
  return (res.text || `Indexed document ${fileName}.`).trim().slice(0, 1800);
}

export function cosineSimilarity(a: number[], b: number[]): number {
  if (!a.length || !b.length || a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom === 0 ? 0 : dot / denom;
}

export async function semanticSearchChunks(
  query: string,
  chunks: RagChunkCandidate[],
  topK = 5,
  minScore = 0.42
): Promise<RetrievedChunk[]> {
  if (!query.trim() || chunks.length === 0) return [];

  let queryVector: number[] | undefined;
  try {
    const vectors = await generateEmbeddings([query]);
    queryVector = vectors[0];
  } catch {
    queryVector = undefined;
  }

  const normalizedQuery = query.toLowerCase().trim();
  const stopWords = new Set([
    'who', 'what', 'when', 'where', 'why', 'how', 'is', 'are', 'was', 'were',
    'the', 'for', 'and', 'with', 'from', 'that', 'this', 'about', 'current',
    'tell', 'give', 'find', 'check', 'can', 'you', 'please',
  ]);
  const keywords = normalizedQuery
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 2 && !stopWords.has(w));

  const scored = chunks.map((chunk) => {
    const vectorScore =
      queryVector && queryVector.length > 0 && chunk.embedding?.length === queryVector.length
        ? cosineSimilarity(queryVector, chunk.embedding)
        : 0;

    const lowerContent = chunk.content.toLowerCase();
    const lowerFileName = chunk.fileName.toLowerCase();
    let lexicalHits = 0;
    for (const kw of keywords) {
      if (lowerContent.includes(kw) || lowerFileName.includes(kw)) {
        lexicalHits += 1;
      }
    }
    const keywordRatio = keywords.length > 0 ? lexicalHits / keywords.length : 0;
    const lexicalBoost = keywordRatio * 0.25;
    const combinedScore = Number((vectorScore + lexicalBoost).toFixed(4));

    return {
      chunkId: chunk.chunkId,
      documentId: chunk.documentId,
      fileName: chunk.fileName,
      chunkIndex: chunk.chunkIndex,
      content: chunk.content,
      score: combinedScore,
      vectorScore,
      keywordRatio,
    };
  });

  const relevant = scored.filter((item) => {
    if (queryVector && queryVector.length > 0) {
      return item.score >= minScore || item.keywordRatio >= 0.75;
    }
    // Fallback if embeddings were unavailable: require strong keyword match
    return item.keywordRatio >= 0.6;
  });

  return relevant
    .sort((a, b) => b.score - a.score)
    .slice(0, topK)
    .map(({ chunkId, documentId, fileName, chunkIndex, content, score }) => ({
      chunkId,
      documentId,
      fileName,
      chunkIndex,
      content,
      score,
    }));
}
