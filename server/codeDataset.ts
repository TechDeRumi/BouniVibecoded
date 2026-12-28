import fs from 'node:fs';
import path from 'node:path';

export interface CodeDatasetEntry {
  id: number;
  instruction: string;
  input: string;
  output: string;
  language: string;
}

export interface CodeDatasetSearchResult extends CodeDatasetEntry {
  score: number;
}

export interface CodeDatasetStats {
  datasetId: string;
  sourceUrl: string;
  loaded: boolean;
  totalEntries: number;
  fileSizeBytes: number;
  lastUpdated: string | null;
  languages: Array<{ language: string; count: number }>;
}

const DATASET_ID = 'sahil2801/CodeAlpaca-20k';
const DATASET_SOURCE_URL =
  'https://huggingface.co/datasets/sahil2801/CodeAlpaca-20k/resolve/main/code_alpaca_20k.json';
const DATASET_PAGE_URL = 'https://huggingface.co/datasets/sahil2801/CodeAlpaca-20k';
const MAX_DOWNLOAD_BYTES = 25 * 1024 * 1024;
const DATA_DIR = path.resolve(process.cwd(), 'data');
const DATA_FILE_PATH = path.resolve(DATA_DIR, 'code_alpaca_20k.json');

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'into', 'your', 'you',
  'write', 'create', 'make', 'build', 'give', 'show', 'code', 'function',
  'program', 'script', 'using', 'how', 'can', 'will', 'what', 'which', 'are',
  'was', 'were', 'has', 'have', 'had', 'not', 'but', 'all', 'any', 'use',
  'should', 'would', 'could', 'example', 'please', 'given', 'two', 'one',
  'three', 'output', 'input', 'value', 'values', 'return', 'returns',
]);

let entries: CodeDatasetEntry[] = [];
let invertedIndex = new Map<string, Array<{ docIdx: number; weight: number }>>();
let languageCounts = new Map<string, number>();
let lastUpdatedIso: string | null = null;
let cachedFileSize = 0;
let loadingPromise: Promise<void> | null = null;

function ensureSafeDataPath(targetPath: string): string {
  const resolved = path.resolve(targetPath);
  if (!resolved.startsWith(DATA_DIR + path.sep)) {
    throw new Error('Invalid dataset storage path.');
  }
  return resolved;
}

function detectCodeLanguage(instruction: string, input: string, output: string): string {
  const combinedText = `${instruction} ${input}`.toLowerCase();
  const code = output.toLowerCase();

  if (/\b(typescript|\.ts\b|interface\s+\w+|:\s*(string|number|boolean)\b)/.test(combinedText + ' ' + code)) {
    return 'typescript';
  }
  if (/\b(python|pandas|numpy|flask|django)\b/.test(combinedText) || /\bdef\s+\w+\(|import\s+\w+|print\(|elif\s/.test(code)) {
    return 'python';
  }
  if (/\b(sql|mysql|postgres|sqlite|database query)\b/.test(combinedText) || /\b(select\s+.+\s+from|insert\s+into|update\s+\w+\s+set|create\s+table|group\s+by|inner\s+join)\b/.test(code)) {
    return 'sql';
  }
  if (/\b(javascript|node\.js|nodejs|react|jquery|es6)\b/.test(combinedText) || /\b(const\s+|let\s+|console\.log|document\.|=>|function\s+\w*\()/.test(code)) {
    return 'javascript';
  }
  if (/\b(html|webpage|markup)\b/.test(combinedText) || /<(html|div|span|table|form|button|head|body|p|h[1-6])[\s>]/i.test(output)) {
    return 'html';
  }
  if (/\b(css|stylesheet|flexbox|grid layout)\b/.test(combinedText) || /\{[\s\S]*?(color|background|display|margin|padding|font-size)\s*:/.test(code)) {
    return 'css';
  }
  if (/\b(java\b|spring boot)\b/.test(combinedText) || /\b(public\s+class|public\s+static\s+void\s+main|system\.out\.println)\b/.test(code)) {
    return 'java';
  }
  if (/\b(c\+\+|cpp)\b/.test(combinedText) || /#include\s*<iostream>|std::|cout\s*<</.test(code)) {
    return 'cpp';
  }
  if (/\b(in c\b|c program|c language)\b/.test(combinedText) || /#include\s*<stdio\.h>|printf\(|scanf\(/.test(code)) {
    return 'c';
  }
  if (/\b(bash|shell script|linux command|terminal|awk|sed|grep)\b/.test(combinedText) || /^#!\/bin\/(ba)?sh/.test(output.trim())) {
    return 'bash';
  }
  if (/\b(php)\b/.test(combinedText) || /<\?php|\$\w+\s*=/.test(code)) {
    return 'php';
  }
  if (/\b(ruby|rails)\b/.test(combinedText) || /\bputs\s+|\.each\s+do\b/.test(code)) {
    return 'ruby';
  }
  if (/\b(go\b|golang)\b/.test(combinedText) || /\bfunc\s+main\(|fmt\.print/.test(code)) {
    return 'go';
  }
  if (/\b(rust|cargo)\b/.test(combinedText) || /\bfn\s+main\(|println!\(/.test(code)) {
    return 'rust';
  }
  return 'general';
}

function tokenize(text: string): string[] {
  const raw = text
    .toLowerCase()
    .split(/[^a-z0-9_+#]+/)
    .filter((tok) => tok.length >= 2 && tok.length <= 40);
  const filtered: string[] = [];
  for (const t of raw) {
    if (!STOP_WORDS.has(t)) {
      filtered.push(t);
    }
  }
  return filtered;
}

function buildIndex(rawRows: unknown[]): void {
  const nextEntries: CodeDatasetEntry[] = [];
  const nextIndex = new Map<string, Array<{ docIdx: number; weight: number }>>();
  const nextLangCounts = new Map<string, number>();

  for (let i = 0; i < rawRows.length; i++) {
    const row = rawRows[i] as Record<string, unknown> | null;
    if (!row || typeof row !== 'object') continue;
    const instruction = typeof row.instruction === 'string' ? row.instruction.trim() : '';
    const input = typeof row.input === 'string' ? row.input.trim() : '';
    const output = typeof row.output === 'string' ? row.output.trim() : '';
    if (!instruction && !output) continue;

    const language = detectCodeLanguage(instruction, input, output);
    const docIdx = nextEntries.length;

    nextEntries.push({
      id: docIdx,
      instruction,
      input,
      output,
      language,
    });

    nextLangCounts.set(language, (nextLangCounts.get(language) || 0) + 1);

    const tokenWeights = new Map<string, number>();
    const addTokens = (tokens: string[], w: number) => {
      for (const t of tokens) {
        tokenWeights.set(t, Math.min(8, (tokenWeights.get(t) || 0) + w));
      }
    };

    addTokens(tokenize(instruction), 2.4);
    if (input) addTokens(tokenize(input), 1.3);
    addTokens(tokenize(output.slice(0, 600)), 0.7);
    if (language !== 'general') {
      tokenWeights.set(language, Math.max(tokenWeights.get(language) || 0, 2.0));
    }

    for (const [token, weight] of tokenWeights.entries()) {
      let postings = nextIndex.get(token);
      if (!postings) {
        postings = [];
        nextIndex.set(token, postings);
      }
      postings.push({ docIdx, weight });
    }
  }

  entries = nextEntries;
  invertedIndex = nextIndex;
  languageCounts = nextLangCounts;
}

function loadFromLocalDisk(): boolean {
  const safePath = ensureSafeDataPath(DATA_FILE_PATH);
  if (!fs.existsSync(safePath)) return false;
  const stat = fs.statSync(safePath);
  const rawContent = fs.readFileSync(safePath, 'utf-8');
  const parsed = JSON.parse(rawContent) as unknown;
  if (!Array.isArray(parsed)) return false;
  buildIndex(parsed);
  cachedFileSize = stat.size;
  lastUpdatedIso = stat.mtime.toISOString();
  return entries.length > 0;
}

export async function syncCodeDatasetFromHuggingFace(): Promise<CodeDatasetStats> {
  const safePath = ensureSafeDataPath(DATA_FILE_PATH);
  const res = await fetch(DATASET_SOURCE_URL, {
    redirect: 'follow',
    signal: AbortSignal.timeout(25000),
    headers: {
      'User-Agent': 'bouni-call/1.0',
      Accept: 'application/json',
    },
  });

  if (!res.ok) {
    throw new Error(`Failed to fetch CodeAlpaca-20k from Hugging Face (HTTP ${res.status}).`);
  }

  const contentLength = Number(res.headers.get('content-length') || '0');
  if (contentLength > MAX_DOWNLOAD_BYTES) {
    throw new Error('Dataset download exceeded maximum allowed size.');
  }

  const text = await res.text();
  if (Buffer.byteLength(text, 'utf-8') > MAX_DOWNLOAD_BYTES) {
    throw new Error('Dataset payload exceeded maximum allowed size.');
  }

  const parsed = JSON.parse(text) as unknown;
  if (!Array.isArray(parsed) || parsed.length === 0) {
    throw new Error('Downloaded CodeAlpaca-20k payload is invalid or empty.');
  }

  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmpPath = ensureSafeDataPath(path.resolve(DATA_DIR, 'code_alpaca_20k.json.tmp'));
  fs.writeFileSync(tmpPath, text, 'utf-8');
  fs.renameSync(tmpPath, safePath);

  buildIndex(parsed);
  cachedFileSize = Buffer.byteLength(text, 'utf-8');
  lastUpdatedIso = new Date().toISOString();
  return getCodeDatasetStats();
}

export async function ensureCodeDatasetLoaded(): Promise<void> {
  if (entries.length > 0) return;
  if (loadingPromise) return loadingPromise;

  loadingPromise = (async () => {
    try {
      const loadedLocal = loadFromLocalDisk();
      if (!loadedLocal) {
        await syncCodeDatasetFromHuggingFace();
      }
    } catch (err) {
      console.error('CodeAlpaca-20k load warning:', err instanceof Error ? err.message : err);
    } finally {
      loadingPromise = null;
    }
  })();

  return loadingPromise;
}

export function getCodeDatasetStats(): CodeDatasetStats {
  const languages = Array.from(languageCounts.entries())
    .map(([language, count]) => ({ language, count }))
    .sort((a, b) => b.count - a.count);

  return {
    datasetId: DATASET_ID,
    sourceUrl: DATASET_PAGE_URL,
    loaded: entries.length > 0,
    totalEntries: entries.length,
    fileSizeBytes: cachedFileSize,
    lastUpdated: lastUpdatedIso,
    languages,
  };
}

export function isCodingQuery(message: string): boolean {
  const text = message.toLowerCase();
  if (!text.trim()) return false;
  return /\b(code|coding|program|algorithm|function|class|method|script|bug|debug|refactor|regex|sql|query|python|javascript|typescript|java|c\+\+|golang|rust|bash|shell|html|css|php|ruby|api|endpoint|array|linked list|binary tree|sort|sorting|hash map|recursion|loop|json|csv parser|regex|fibonacci|palindrome|factorial|matrix|graph|dfs|bfs|dynamic programming|complexity|snippet)\b/i.test(
    text
  );
}

export function searchCodeDataset(
  query: string,
  options?: { limit?: number; language?: string }
): CodeDatasetSearchResult[] {
  if (entries.length === 0) return [];
  const limit = Math.min(30, Math.max(1, Number(options?.limit || 5)));
  const langFilter = (options?.language || '').trim().toLowerCase();
  const hasLangFilter = langFilter && langFilter !== 'all';

  const trimmed = query.trim().toLowerCase();
  if (!trimmed) {
    return browseCodeDataset({ limit, offset: 0, language: langFilter }).items.map((item) => ({
      ...item,
      score: 1,
    }));
  }

  const tokens = tokenize(trimmed);
  if (tokens.length === 0) {
    return browseCodeDataset({ limit, offset: 0, language: langFilter }).items.map((item) => ({
      ...item,
      score: 0.5,
    }));
  }

  const uniqueTokens = Array.from(new Set(tokens));
  const scores = new Map<number, number>();
  const matchedCounts = new Map<number, number>();
  const totalDocs = entries.length;

  for (const tok of uniqueTokens) {
    const postings = invertedIndex.get(tok);
    if (!postings || postings.length === 0) continue;
    const idf = Math.log(1 + (totalDocs - postings.length + 0.5) / (postings.length + 0.5));
    for (let i = 0; i < postings.length; i++) {
      const { docIdx, weight } = postings[i];
      if (hasLangFilter && entries[docIdx].language !== langFilter) continue;
      scores.set(docIdx, (scores.get(docIdx) || 0) + weight * idf);
      matchedCounts.set(docIdx, (matchedCounts.get(docIdx) || 0) + 1);
    }
  }

  const ranked: Array<{ docIdx: number; score: number }> = [];
  for (const [docIdx, baseScore] of scores.entries()) {
    const entry = entries[docIdx];
    const coverage = (matchedCounts.get(docIdx) || 0) / uniqueTokens.length;
    let totalScore = baseScore * (0.55 + coverage * 0.45);
    if (trimmed.length >= 6 && entry.instruction.toLowerCase().includes(trimmed)) {
      totalScore += 8;
    }
    ranked.push({ docIdx, score: Number(totalScore.toFixed(2)) });
  }

  ranked.sort((a, b) => b.score - a.score);

  return ranked.slice(0, limit).map(({ docIdx, score }) => ({
    ...entries[docIdx],
    score,
  }));
}

export function browseCodeDataset(options?: {
  limit?: number;
  offset?: number;
  language?: string;
}): { items: CodeDatasetEntry[]; total: number; offset: number; limit: number } {
  const limit = Math.min(50, Math.max(1, Number(options?.limit || 12)));
  const offset = Math.max(0, Number(options?.offset || 0));
  const langFilter = (options?.language || '').trim().toLowerCase();
  const hasLangFilter = langFilter && langFilter !== 'all';

  const pool = hasLangFilter
    ? entries.filter((e) => e.language === langFilter)
    : entries;

  return {
    items: pool.slice(offset, offset + limit),
    total: pool.length,
    offset,
    limit,
  };
}

export function formatCodeDatasetContext(results: CodeDatasetSearchResult[]): string {
  return results
    .map(
      (r, idx) =>
        `[CodeAlpaca-20k #${r.id} | ${r.language} | Match ${idx + 1}]
Instruction: ${r.instruction}${r.input ? `\nInput: ${r.input}` : ''}
Output:
${r.output}`
    )
    .join('\n\n');
}

export function getDatasetPageUrl(): string {
  return DATASET_PAGE_URL;
}
