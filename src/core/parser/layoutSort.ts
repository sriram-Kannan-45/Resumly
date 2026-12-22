export interface TextSpan {
  text: string;
  x: number;
  y: number; // Top-down coordinate (0 at top of page)
  width: number;
  height: number;
  fontSize?: number;
}

export interface LayoutSortResult {
  lines: string[];
  text: string;
  multiColumnDetected: boolean;
}

function groupIntoLines(spans: TextSpan[]): { y: number; text: string }[] {
  if (spans.length === 0) return [];
  const sorted = [...spans].sort((a, b) => a.y - b.y || a.x - b.x);
  const lines: { y: number; height: number; items: TextSpan[] }[] = [];

  for (const span of sorted) {
    if (!span.text.trim()) continue;
    const tol = Math.max(3, (span.height || span.fontSize || 10) * 0.55);
    const existing = lines.find((line) => Math.abs(line.y - span.y) <= tol);
    if (existing) {
      existing.items.push(span);
    } else {
      lines.push({ y: span.y, height: span.height || 10, items: [span] });
    }
  }

  return lines
    .sort((a, b) => a.y - b.y)
    .map((line) => {
      const items = [...line.items].sort((a, b) => a.x - b.x);
      let joined = '';
      let prevEnd = -Infinity;
      for (const item of items) {
        const gap = item.x - prevEnd;
        if (joined.length > 0 && gap > 1.5 && !joined.endsWith(' ') && !item.text.startsWith(' ')) {
          joined += ' ';
        }
        joined += item.text;
        prevEnd = Math.max(prevEnd, item.x + Math.max(0, item.width));
      }
      return { y: line.y, text: joined.replace(/\s+/g, ' ').trim() };
    })
    .filter((l) => l.text.length > 0);
}

/**
 * Finds a vertical whitespace gutter separating multi-column text spans.
 * Returns the X split point if a clear 2+ column layout exists.
 */
function findColumnSplitX(spans: TextSpan[]): number | null {
  if (spans.length < 8) return null;
  const minX = Math.min(...spans.map((s) => s.x));
  const maxX = Math.max(...spans.map((s) => s.x + s.width));
  const totalWidth = maxX - minX;
  if (totalWidth < 220) return null;

  const bins = 60;
  const binWidth = totalWidth / bins;
  const occupied = new Array<number>(bins).fill(0);

  for (const span of spans) {
    const startBin = Math.max(0, Math.floor((span.x - minX) / binWidth));
    const endBin = Math.min(bins - 1, Math.floor((span.x + Math.max(1, span.width) - minX) / binWidth));
    for (let b = startBin; b <= endBin; b++) occupied[b]++;
  }

  // Only inspect interior region (20% to 80% of page width)
  const searchStart = Math.floor(bins * 0.2);
  const searchEnd = Math.ceil(bins * 0.8);
  let bestStart = -1;
  let bestLen = 0;
  let curStart = -1;
  let curLen = 0;

  for (let b = searchStart; b <= searchEnd; b++) {
    if (occupied[b] === 0) {
      if (curStart === -1) curStart = b;
      curLen++;
      if (curLen > bestLen) {
        bestStart = curStart;
        bestLen = curLen;
      }
    } else {
      curStart = -1;
      curLen = 0;
    }
  }

  const gutterPx = bestLen * binWidth;
  if (bestStart === -1 || gutterPx < 14) return null;

  const splitX = minX + (bestStart + bestLen / 2) * binWidth;
  const leftCount = spans.filter((s) => s.x + s.width <= splitX).length;
  const rightCount = spans.filter((s) => s.x >= splitX).length;
  if (leftCount < 3 || rightCount < 3) return null;

  return splitX;
}

/**
 * Reconstructs natural top-to-bottom, column-by-column reading order from PDF bounding boxes.
 * Preserves full-width top banners (e.g., candidate name/header) above multi-column bodies.
 */
export function sortSpansForReadingOrder(rawSpans: TextSpan[]): LayoutSortResult {
  const spans = rawSpans.filter((s) => s.text.trim().length > 0);
  if (spans.length === 0) return { lines: [], text: '', multiColumnDetected: false };

  const minX = Math.min(...spans.map((s) => s.x));
  const maxX = Math.max(...spans.map((s) => s.x + s.width));
  const pageWidth = maxX - minX;

  // Separate full-width top header lines (wider than 65% of page width) from column body
  const wideTopThreshold = pageWidth * 0.65;
  const candidateHeaders = spans.filter((s) => s.width >= wideTopThreshold);
  const topCutoffY =
    candidateHeaders.length > 0
      ? Math.max(...candidateHeaders.filter((s) => s.y <= Math.min(...spans.map((p) => p.y)) + 140).map((s) => s.y + (s.height || 10)), -Infinity)
      : -Infinity;

  const headerSpans = Number.isFinite(topCutoffY) ? spans.filter((s) => s.y <= topCutoffY) : [];
  const bodySpans = Number.isFinite(topCutoffY) ? spans.filter((s) => s.y > topCutoffY) : spans;

  const splitX = findColumnSplitX(bodySpans);
  if (splitX === null) {
    const lines = groupIntoLines(spans).map((l) => l.text);
    return { lines, text: lines.join('\n'), multiColumnDetected: false };
  }

  const headerLines = groupIntoLines(headerSpans).map((l) => l.text);
  const leftSpans = bodySpans.filter((s) => s.x + s.width / 2 < splitX);
  const rightSpans = bodySpans.filter((s) => s.x + s.width / 2 >= splitX);
  const leftLines = groupIntoLines(leftSpans).map((l) => l.text);
  const rightLines = groupIntoLines(rightSpans).map((l) => l.text);

  const lines = [...headerLines, ...leftLines, ...rightLines];
  return {
    lines,
    text: lines.join('\n'),
    multiColumnDetected: true,
  };
}
