import path from 'node:path';
import { Content, Part, ThinkingLevel, Type } from '@google/genai';
import { ai, assertGeminiConfigured } from './gemini.ts';

const INLINE_DATA_MAX_BYTES = 15 * 1024 * 1024;
const MAX_CACHED_FILES = 30;

export const STANDARD_DOCUMENT_MIME_TYPES: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  '.csv': 'text/csv',
  '.txt': 'text/plain',
  '.md': 'text/markdown',
  '.json': 'application/json',
};

export interface StructuredFileSection {
  sectionTitle: string;
  summary: string;
  fields: Array<{
    label: string;
    value: string;
  }>;
}

export interface StructuredFileAnalysis {
  documentTitle: string;
  documentType: string;
  executiveSummary: string;
  keyPoints: string[];
  structuredSections: StructuredFileSection[];
  actionItems: string[];
  notableEntities: string[];
}

interface AnalyzedFileEntry {
  analysisId: string;
  userId: string;
  fileName: string;
  mimeType: string;
  fileSize: number;
  transport: 'inlineData' | 'filesApi';
  inlineBase64?: string;
  fileUri?: string;
  geminiFileName?: string;
  createdAt: number;
}

const analyzedFilesStore = new Map<string, AnalyzedFileEntry>();

function pruneAnalyzedFilesStore() {
  if (analyzedFilesStore.size <= MAX_CACHED_FILES) return;
  const oldestKey = analyzedFilesStore.keys().next().value;
  if (oldestKey) {
    const oldEntry = analyzedFilesStore.get(oldestKey);
    analyzedFilesStore.delete(oldestKey);
    if (oldEntry?.geminiFileName) {
      void ai.files.delete({ name: oldEntry.geminiFileName }).catch(() => undefined);
    }
  }
}

export function resolveDocumentMimeType(fileName: string, providedMimeType?: string): string {
  const ext = path.extname(fileName || '').toLowerCase();
  if (STANDARD_DOCUMENT_MIME_TYPES[ext]) {
    return STANDARD_DOCUMENT_MIME_TYPES[ext];
  }
  const cleanProvided = (providedMimeType || '').split(';')[0].trim().toLowerCase();
  const allowedProvided = new Set(Object.values(STANDARD_DOCUMENT_MIME_TYPES));
  if (allowedProvided.has(cleanProvided)) {
    return cleanProvided;
  }
  throw new Error(
    `Unsupported file "${fileName}". Please upload a PDF (.pdf), Word (.docx), Excel (.xlsx), PowerPoint (.pptx), CSV, TXT, MD, or JSON file.`
  );
}

export async function prepareGeminiFilePart(
  buffer: Buffer,
  fileName: string,
  providedMimeType?: string
): Promise<{
  part: Part;
  mimeType: string;
  transport: 'inlineData' | 'filesApi';
  inlineBase64?: string;
  fileUri?: string;
  geminiFileName?: string;
}> {
  assertGeminiConfigured();
  const mimeType = resolveDocumentMimeType(fileName, providedMimeType);

  if (buffer.byteLength <= INLINE_DATA_MAX_BYTES) {
    const inlineBase64 = buffer.toString('base64');
    return {
      part: {
        inlineData: {
          mimeType,
          data: inlineBase64,
        },
      },
      mimeType,
      transport: 'inlineData',
      inlineBase64,
    };
  }

  // Use Gemini Files API for large documents (> 15 MB)
  const blob = new Blob([new Uint8Array(buffer)], { type: mimeType });
  let uploaded = await ai.files.upload({
    file: blob,
    config: {
      mimeType,
      displayName: fileName.slice(0, 120),
    },
  });

  let attempts = 0;
  while (uploaded.state === 'PROCESSING' && uploaded.name && attempts < 20) {
    await new Promise((resolve) => setTimeout(resolve, 1000));
    uploaded = await ai.files.get({ name: uploaded.name });
    attempts += 1;
  }

  if (uploaded.state === 'FAILED' || !uploaded.uri) {
    throw new Error(`Gemini Files API failed to process "${fileName}".`);
  }

  return {
    part: {
      fileData: {
        fileUri: uploaded.uri,
        mimeType: uploaded.mimeType || mimeType,
      },
    },
    mimeType: uploaded.mimeType || mimeType,
    transport: 'filesApi',
    fileUri: uploaded.uri,
    geminiFileName: uploaded.name,
  };
}

export async function analyzeUploadedFile(params: {
  userId: string;
  buffer: Buffer;
  fileName: string;
  mimeType?: string;
  focusPrompt?: string;
}): Promise<{
  analysisId: string;
  fileName: string;
  mimeType: string;
  fileSize: number;
  transport: 'inlineData' | 'filesApi';
  analysis: StructuredFileAnalysis;
}> {
  const prepared = await prepareGeminiFilePart(
    params.buffer,
    params.fileName,
    params.mimeType
  );

  const instructionText = `Analyze the attached file "${params.fileName}" (${prepared.mimeType}) thoroughly.
${params.focusPrompt?.trim() ? `User analysis focus: ${params.focusPrompt.trim()}\n` : ''}
Requirements:
1. Rely ONLY on content actually visible inside the attached file. Do not invent figures, dates, or names.
2. Summarize the executive takeaways and list crisp key points with page, slide, sheet, or section references when observable.
3. Extract structured data into grouped sections (such as financial tables, metrics, KPIs, slide outlines, dates, owners, or key terms) as label/value pairs.
4. List explicit action items or recommendations present in the document (or return an empty array if none appear).
5. Extract notable people, organizations, products, or locations mentioned.`;

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: {
      parts: [prepared.part, { text: instructionText }],
    },
    config: {
      thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          documentTitle: { type: Type.STRING },
          documentType: { type: Type.STRING },
          executiveSummary: { type: Type.STRING },
          keyPoints: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
          structuredSections: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                sectionTitle: { type: Type.STRING },
                summary: { type: Type.STRING },
                fields: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      label: { type: Type.STRING },
                      value: { type: Type.STRING },
                    },
                    required: ['label', 'value'],
                  },
                },
              },
              required: ['sectionTitle', 'summary', 'fields'],
            },
          },
          actionItems: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
          notableEntities: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
        },
        required: [
          'documentTitle',
          'documentType',
          'executiveSummary',
          'keyPoints',
          'structuredSections',
          'actionItems',
          'notableEntities',
        ],
      },
    },
  });

  const rawJson = (response.text || '{}').trim();
  const parsed = JSON.parse(rawJson) as Partial<StructuredFileAnalysis>;

  const analysis: StructuredFileAnalysis = {
    documentTitle: String(parsed.documentTitle || params.fileName),
    documentType: String(parsed.documentType || prepared.mimeType),
    executiveSummary: String(parsed.executiveSummary || 'Summary generated from uploaded file.'),
    keyPoints: Array.isArray(parsed.keyPoints) ? parsed.keyPoints.map(String) : [],
    structuredSections: Array.isArray(parsed.structuredSections)
      ? parsed.structuredSections.map((s) => ({
          sectionTitle: String(s?.sectionTitle || 'Extracted Data'),
          summary: String(s?.summary || ''),
          fields: Array.isArray(s?.fields)
            ? s.fields.map((f) => ({
                label: String(f?.label || ''),
                value: String(f?.value || ''),
              }))
            : [],
        }))
      : [],
    actionItems: Array.isArray(parsed.actionItems) ? parsed.actionItems.map(String) : [],
    notableEntities: Array.isArray(parsed.notableEntities)
      ? parsed.notableEntities.map(String)
      : [],
  };

  const analysisId = `fa_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  analyzedFilesStore.set(analysisId, {
    analysisId,
    userId: params.userId,
    fileName: params.fileName,
    mimeType: prepared.mimeType,
    fileSize: params.buffer.byteLength,
    transport: prepared.transport,
    inlineBase64: prepared.inlineBase64,
    fileUri: prepared.fileUri,
    geminiFileName: prepared.geminiFileName,
    createdAt: Date.now(),
  });
  pruneAnalyzedFilesStore();

  return {
    analysisId,
    fileName: params.fileName,
    mimeType: prepared.mimeType,
    fileSize: params.buffer.byteLength,
    transport: prepared.transport,
    analysis,
  };
}

export async function askUploadedFileQuestion(params: {
  userId: string;
  analysisId: string;
  question: string;
  history?: Array<{ role: 'user' | 'assistant'; content: string }>;
}): Promise<{
  answer: string;
  fileName: string;
  mimeType: string;
}> {
  assertGeminiConfigured();
  const entry = analyzedFilesStore.get(params.analysisId);
  if (!entry || entry.userId !== params.userId) {
    throw new Error('Uploaded file session not found or expired. Please upload the file again.');
  }

  const filePart: Part =
    entry.transport === 'filesApi' && entry.fileUri
      ? {
          fileData: {
            fileUri: entry.fileUri,
            mimeType: entry.mimeType,
          },
        }
      : {
          inlineData: {
            mimeType: entry.mimeType,
            data: entry.inlineBase64 || '',
          },
        };

  const contents: Content[] = [];
  for (const h of (params.history || []).slice(-10)) {
    contents.push({
      role: h.role === 'user' ? 'user' : 'model',
      parts: [{ text: h.content }],
    });
  }

  contents.push({
    role: 'user',
    parts: [
      filePart,
      {
        text: `Answer the following question strictly based on the attached file "${entry.fileName}".
Rules:
1. Use ONLY information directly found in "${entry.fileName}".
2. Cite the document name "${entry.fileName}" and any observable page, slide, sheet, or section reference.
3. If the answer is not in "${entry.fileName}", reply clearly: "I couldn't find this in ${entry.fileName}." instead of guessing.

Question: ${params.question}`,
      },
    ],
  });

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents,
    config: {
      thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
    },
  });

  return {
    answer: (response.text || `I couldn't find this in ${entry.fileName}.`).trim(),
    fileName: entry.fileName,
    mimeType: entry.mimeType,
  };
}
