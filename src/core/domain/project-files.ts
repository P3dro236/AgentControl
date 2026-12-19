export interface ProjectTreeEntry {
  readonly name: string;
  readonly relativePath: string;
  readonly kind: 'directory' | 'file';
  readonly sizeBytes?: number;
  readonly children?: readonly ProjectTreeEntry[];
}

export interface ProjectFileTree {
  readonly projectId: string;
  readonly rootPath: string;
  readonly entries: readonly ProjectTreeEntry[];
  readonly totalFiles: number;
  readonly totalDirectories: number;
  readonly truncated: boolean;
}

export type DiffLineKind = 'context' | 'add' | 'remove';

export interface DiffLine {
  readonly kind: DiffLineKind;
  readonly oldLineNumber?: number;
  readonly newLineNumber?: number;
  readonly content: string;
}

export interface DiffHunk {
  readonly header: string;
  readonly oldStart: number;
  readonly oldLines: number;
  readonly newStart: number;
  readonly newLines: number;
  readonly lines: readonly DiffLine[];
}

export type ProjectFileDiffStatus =
  'available' | 'unchanged' | 'unavailable' | 'binary' | 'too-large';

export type ProjectFileDiffReason =
  | 'NOT_GIT_REPOSITORY'
  | 'NO_PREVIOUS_VERSION'
  | 'INVALID_PATH'
  | 'SYMLINK_BLOCKED'
  | 'BINARY_FILE'
  | 'FILE_TOO_LARGE'
  | 'DIFF_TOO_COMPLEX';

export interface ProjectFileDiff {
  readonly relativePath: string;
  readonly status: ProjectFileDiffStatus;
  readonly reason?: ProjectFileDiffReason;
  readonly message?: string;
  readonly baseLabel?: string;
  readonly targetLabel?: string;
  readonly isDeleted?: boolean;
  readonly maxBytes?: number;
  readonly actualBytes?: number;
  readonly addedLines: number;
  readonly removedLines: number;
  readonly hunks: readonly DiffHunk[];
}

export interface ComputeUnifiedTextDiffOptions {
  readonly contextLines?: number;
  readonly maxChangedMatrixCells?: number;
}

export interface ComputeUnifiedTextDiffResult {
  readonly status: 'available' | 'unchanged' | 'too-large';
  readonly addedLines: number;
  readonly removedLines: number;
  readonly hunks: readonly DiffHunk[];
}

const DEFAULT_CONTEXT_LINES = 3;
const DEFAULT_MAX_MATRIX_CELLS = 600_000;

function splitNormalizedLines(text: string): string[] {
  if (text.length === 0) {
    return [];
  }
  const normalized = text.replace(/\r\n/g, '\n');
  const lines = normalized.split('\n');
  // Remove trailing empty slot when the file ends with a newline.
  if (lines.length > 0 && lines[lines.length - 1] === '') {
    lines.pop();
  }
  return lines;
}

function buildHunks(
  allLines: readonly DiffLine[],
  contextLines: number,
): DiffHunk[] {
  const changeIndices: number[] = [];
  for (let i = 0; i < allLines.length; i += 1) {
    if (allLines[i]?.kind !== 'context') {
      changeIndices.push(i);
    }
  }
  if (changeIndices.length === 0) {
    return [];
  }

  const hunks: DiffHunk[] = [];
  let rangeStart = Math.max(0, (changeIndices[0] ?? 0) - contextLines);
  let rangeEnd = Math.min(
    allLines.length - 1,
    (changeIndices[0] ?? 0) + contextLines,
  );

  const flushHunk = (start: number, end: number) => {
    const slice = allLines.slice(start, end + 1);
    let oldStart = 0;
    let newStart = 0;
    let oldCount = 0;
    let newCount = 0;
    for (const line of slice) {
      if (line.kind !== 'add') {
        if (oldStart === 0 && line.oldLineNumber !== undefined) {
          oldStart = line.oldLineNumber;
        }
        oldCount += 1;
      }
      if (line.kind !== 'remove') {
        if (newStart === 0 && line.newLineNumber !== undefined) {
          newStart = line.newLineNumber;
        }
        newCount += 1;
      }
    }
    const header = `@@ -${oldStart},${oldCount} +${newStart},${newCount} @@`;
    hunks.push({
      header,
      oldStart,
      oldLines: oldCount,
      newStart,
      newLines: newCount,
      lines: slice,
    });
  };

  for (let idx = 1; idx < changeIndices.length; idx += 1) {
    const changeAt = changeIndices[idx] ?? 0;
    const nextStart = Math.max(0, changeAt - contextLines);
    const nextEnd = Math.min(allLines.length - 1, changeAt + contextLines);
    if (nextStart <= rangeEnd + 1) {
      rangeEnd = Math.max(rangeEnd, nextEnd);
    } else {
      flushHunk(rangeStart, rangeEnd);
      rangeStart = nextStart;
      rangeEnd = nextEnd;
    }
  }
  flushHunk(rangeStart, rangeEnd);
  return hunks;
}

export function computeUnifiedTextDiff(
  beforeText: string,
  afterText: string,
  options: ComputeUnifiedTextDiffOptions = {},
): ComputeUnifiedTextDiffResult {
  const beforeLines = splitNormalizedLines(beforeText);
  const afterLines = splitNormalizedLines(afterText);
  const contextLines = Math.max(
    0,
    Math.trunc(options.contextLines ?? DEFAULT_CONTEXT_LINES),
  );
  const maxCells = Math.max(
    1,
    Math.trunc(options.maxChangedMatrixCells ?? DEFAULT_MAX_MATRIX_CELLS),
  );

  let prefixLen = 0;
  const minLen = Math.min(beforeLines.length, afterLines.length);
  while (
    prefixLen < minLen &&
    beforeLines[prefixLen] === afterLines[prefixLen]
  ) {
    prefixLen += 1;
  }

  let suffixLen = 0;
  while (
    suffixLen < minLen - prefixLen &&
    beforeLines[beforeLines.length - 1 - suffixLen] ===
      afterLines[afterLines.length - 1 - suffixLen]
  ) {
    suffixLen += 1;
  }

  const midBefore = beforeLines.slice(
    prefixLen,
    beforeLines.length - suffixLen,
  );
  const midAfter = afterLines.slice(prefixLen, afterLines.length - suffixLen);

  if (midBefore.length === 0 && midAfter.length === 0) {
    return { status: 'unchanged', addedLines: 0, removedLines: 0, hunks: [] };
  }

  const rows = midBefore.length + 1;
  const cols = midAfter.length + 1;
  if (rows * cols > maxCells) {
    return { status: 'too-large', addedLines: 0, removedLines: 0, hunks: [] };
  }

  const dp = new Int32Array(rows * cols);
  for (let i = midBefore.length - 1; i >= 0; i -= 1) {
    for (let j = midAfter.length - 1; j >= 0; j -= 1) {
      if (midBefore[i] === midAfter[j]) {
        dp[i * cols + j] = (dp[(i + 1) * cols + (j + 1)] ?? 0) + 1;
      } else {
        const down = dp[(i + 1) * cols + j] ?? 0;
        const right = dp[i * cols + (j + 1)] ?? 0;
        dp[i * cols + j] = Math.max(down, right);
      }
    }
  }

  const allLines: DiffLine[] = [];
  for (let p = 0; p < prefixLen; p += 1) {
    allLines.push({
      kind: 'context',
      oldLineNumber: p + 1,
      newLineNumber: p + 1,
      content: beforeLines[p] ?? '',
    });
  }

  let i = 0;
  let j = 0;
  let oldNum = prefixLen + 1;
  let newNum = prefixLen + 1;
  let addedLines = 0;
  let removedLines = 0;

  while (i < midBefore.length && j < midAfter.length) {
    if (midBefore[i] === midAfter[j]) {
      allLines.push({
        kind: 'context',
        oldLineNumber: oldNum,
        newLineNumber: newNum,
        content: midBefore[i] ?? '',
      });
      i += 1;
      j += 1;
      oldNum += 1;
      newNum += 1;
    } else if ((dp[(i + 1) * cols + j] ?? 0) >= (dp[i * cols + (j + 1)] ?? 0)) {
      allLines.push({
        kind: 'remove',
        oldLineNumber: oldNum,
        content: midBefore[i] ?? '',
      });
      i += 1;
      oldNum += 1;
      removedLines += 1;
    } else {
      allLines.push({
        kind: 'add',
        newLineNumber: newNum,
        content: midAfter[j] ?? '',
      });
      j += 1;
      newNum += 1;
      addedLines += 1;
    }
  }

  while (i < midBefore.length) {
    allLines.push({
      kind: 'remove',
      oldLineNumber: oldNum,
      content: midBefore[i] ?? '',
    });
    i += 1;
    oldNum += 1;
    removedLines += 1;
  }

  while (j < midAfter.length) {
    allLines.push({
      kind: 'add',
      newLineNumber: newNum,
      content: midAfter[j] ?? '',
    });
    j += 1;
    newNum += 1;
    addedLines += 1;
  }

  for (let s = 0; s < suffixLen; s += 1) {
    const lineIdx = beforeLines.length - suffixLen + s;
    allLines.push({
      kind: 'context',
      oldLineNumber: oldNum,
      newLineNumber: newNum,
      content: beforeLines[lineIdx] ?? '',
    });
    oldNum += 1;
    newNum += 1;
  }

  return {
    status: 'available',
    addedLines,
    removedLines,
    hunks: buildHunks(allLines, contextLines),
  };
}

const UNIFIED_HUNK_HEADER_REGEX = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;

export function parseUnifiedGitDiff(
  patchText: string,
): ComputeUnifiedTextDiffResult {
  if (patchText.length === 0) {
    return { status: 'unchanged', addedLines: 0, removedLines: 0, hunks: [] };
  }

  const rawLines = patchText.replace(/\r\n/g, '\n').split('\n');
  const hunks: DiffHunk[] = [];
  let addedLines = 0;
  let removedLines = 0;

  let currentHunk: {
    readonly header: string;
    readonly oldStart: number;
    readonly oldLines: number;
    readonly newStart: number;
    readonly newLines: number;
    readonly lines: DiffLine[];
    oldNum: number;
    newNum: number;
    remOld: number;
    remNew: number;
  } | null = null;

  const flushCurrent = () => {
    if (!currentHunk) {
      return;
    }
    hunks.push({
      header: currentHunk.header,
      oldStart: currentHunk.oldStart,
      oldLines: currentHunk.oldLines,
      newStart: currentHunk.newStart,
      newLines: currentHunk.newLines,
      lines: currentHunk.lines,
    });
    currentHunk = null;
  };

  const buildHunkFromMatch = (match: RegExpExecArray) => {
    const oldStart = Number.parseInt(match[1] ?? '0', 10);
    const oldLines = match[2] !== undefined ? Number.parseInt(match[2], 10) : 1;
    const newStart = Number.parseInt(match[3] ?? '0', 10);
    const newLines = match[4] !== undefined ? Number.parseInt(match[4], 10) : 1;
    return {
      header: `@@ -${oldStart},${oldLines} +${newStart},${newLines} @@`,
      oldStart,
      oldLines,
      newStart,
      newLines,
      lines: [] as DiffLine[],
      oldNum: oldStart,
      newNum: newStart,
      remOld: oldLines,
      remNew: newLines,
    };
  };

  for (const rawLine of rawLines) {
    if (
      !currentHunk ||
      (currentHunk.remOld === 0 && currentHunk.remNew === 0)
    ) {
      const match = UNIFIED_HUNK_HEADER_REGEX.exec(rawLine);
      if (match) {
        flushCurrent();
        currentHunk = buildHunkFromMatch(match);
        continue;
      }
      if (rawLine.startsWith('\\')) {
        continue;
      }
      if (currentHunk && currentHunk.remOld === 0 && currentHunk.remNew === 0) {
        flushCurrent();
      }
      continue;
    }

    if (rawLine.startsWith('+')) {
      if (currentHunk.remNew > 0) {
        currentHunk.lines.push({
          kind: 'add',
          newLineNumber: currentHunk.newNum,
          content: rawLine.slice(1),
        });
        currentHunk.newNum += 1;
        currentHunk.remNew -= 1;
        addedLines += 1;
      }
    } else if (rawLine.startsWith('-')) {
      if (currentHunk.remOld > 0) {
        currentHunk.lines.push({
          kind: 'remove',
          oldLineNumber: currentHunk.oldNum,
          content: rawLine.slice(1),
        });
        currentHunk.oldNum += 1;
        currentHunk.remOld -= 1;
        removedLines += 1;
      }
    } else if (rawLine.startsWith(' ')) {
      if (currentHunk.remOld > 0 && currentHunk.remNew > 0) {
        currentHunk.lines.push({
          kind: 'context',
          oldLineNumber: currentHunk.oldNum,
          newLineNumber: currentHunk.newNum,
          content: rawLine.slice(1),
        });
        currentHunk.oldNum += 1;
        currentHunk.newNum += 1;
        currentHunk.remOld -= 1;
        currentHunk.remNew -= 1;
      }
    } else if (
      rawLine === '' &&
      currentHunk.remOld > 0 &&
      currentHunk.remNew > 0
    ) {
      currentHunk.lines.push({
        kind: 'context',
        oldLineNumber: currentHunk.oldNum,
        newLineNumber: currentHunk.newNum,
        content: '',
      });
      currentHunk.oldNum += 1;
      currentHunk.newNum += 1;
      currentHunk.remOld -= 1;
      currentHunk.remNew -= 1;
    } else if (rawLine.startsWith('\\')) {
      // Ignora marcador "\ No newline at end of file".
    } else {
      flushCurrent();
      const nextHeader = UNIFIED_HUNK_HEADER_REGEX.exec(rawLine);
      if (nextHeader) {
        currentHunk = buildHunkFromMatch(nextHeader);
      }
    }
  }

  flushCurrent();

  if (hunks.length === 0 || (addedLines === 0 && removedLines === 0)) {
    return { status: 'unchanged', addedLines: 0, removedLines: 0, hunks: [] };
  }

  return {
    status: 'available',
    addedLines,
    removedLines,
    hunks,
  };
}
