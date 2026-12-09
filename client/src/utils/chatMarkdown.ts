import { parseChatChartSpec, type NormalizedChatChart } from './chatChart';

export type TextAlign = 'left' | 'center' | 'right';

export interface MarkdownListItem {
  text: string;
  children?: {
    ordered: boolean;
    items: MarkdownListItem[];
  };
}

export type MarkdownBlock =
  | { type: 'heading'; level: 1 | 2 | 3 | 4; text: string }
  | { type: 'paragraph'; text: string }
  | { type: 'list'; ordered: boolean; items: MarkdownListItem[] }
  | { type: 'blockquote'; lines: string[] }
  | { type: 'table'; headers: string[]; alignments: TextAlign[]; rows: string[][] }
  | { type: 'code'; lang: string; code: string }
  | { type: 'chart'; chart: NormalizedChatChart; raw: string }
  | { type: 'hr' };

export type InlineToken =
  | { type: 'text'; value: string }
  | { type: 'bold'; children: InlineToken[] }
  | { type: 'italic'; children: InlineToken[] }
  | { type: 'strike'; children: InlineToken[] }
  | { type: 'code'; value: string }
  | { type: 'link'; text: string; href: string };

const CHART_FENCE_LANGS = new Set(['chart', 'pefi-chart']);

function isHorizontalRule(line: string): boolean {
  return /^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/.test(line);
}

function parseHeading(line: string): { level: 1 | 2 | 3 | 4; text: string } | null {
  const match = line.match(/^\s{0,3}(#{1,4})\s+(.+?)\s*#*$/);
  if (!match) return null;
  return {
    level: match[1].length as 1 | 2 | 3 | 4,
    text: match[2].trim(),
  };
}

function splitTableRow(line: string): string[] {
  let trimmed = line.trim();
  if (trimmed.startsWith('|')) trimmed = trimmed.slice(1);
  if (trimmed.endsWith('|') && !trimmed.endsWith('\\|')) trimmed = trimmed.slice(0, -1);

  const cells: string[] = [];
  let current = '';
  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i];
    if (ch === '\\' && trimmed[i + 1] === '|') {
      current += '|';
      i += 1;
    } else if (ch === '|') {
      cells.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells;
}

function parseTableSeparator(line: string): TextAlign[] | null {
  if (!line.includes('|')) return null;
  const cells = splitTableRow(line);
  if (cells.length === 0) return null;

  const alignments: TextAlign[] = [];
  for (const cell of cells) {
    if (!/^:?-{2,}:?$/.test(cell)) return null;
    if (cell.startsWith(':') && cell.endsWith(':')) {
      alignments.push('center');
    } else if (cell.endsWith(':')) {
      alignments.push('right');
    } else {
      alignments.push('left');
    }
  }
  return alignments;
}

function parseListLine(
  line: string
): { indent: number; ordered: boolean; text: string } | null {
  const ulMatch = line.match(/^(\s*)[-*+]\s+(.+)$/);
  if (ulMatch) {
    return {
      indent: ulMatch[1].length,
      ordered: false,
      text: ulMatch[2].trim(),
    };
  }
  const olMatch = line.match(/^(\s*)\d+[.)]\s+(.+)$/);
  if (olMatch) {
    return {
      indent: olMatch[1].length,
      ordered: true,
      text: olMatch[2].trim(),
    };
  }
  return null;
}

function parseListBlock(
  lines: string[],
  startIndex: number,
  baseIndent: number,
  ordered: boolean
): { items: MarkdownListItem[]; nextIndex: number } {
  const items: MarkdownListItem[] = [];
  let i = startIndex;

  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      // Stop if blank line followed by non-list content
      const nextLine = lines[i + 1];
      if (!nextLine || !parseListLine(nextLine)) {
        break;
      }
      i += 1;
      continue;
    }

    const parsed = parseListLine(line);
    if (!parsed) break;

    if (parsed.indent < baseIndent) {
      break;
    }

    if (parsed.indent > baseIndent) {
      if (items.length === 0) {
        items.push({ text: parsed.text });
        i += 1;
        continue;
      }
      const nested = parseListBlock(lines, i, parsed.indent, parsed.ordered);
      const lastItem = items[items.length - 1];
      lastItem.children = {
        ordered: parsed.ordered,
        items: nested.items,
      };
      i = nested.nextIndex;
      continue;
    }

    if (parsed.ordered !== ordered) {
      break;
    }

    items.push({ text: parsed.text });
    i += 1;
  }

  return { items, nextIndex: i };
}

function isBlockStarter(lines: string[], idx: number): boolean {
  const line = lines[idx];
  if (!line.trim()) return true;
  if (/^\s*```/.test(line)) return true;
  if (parseHeading(line)) return true;
  if (isHorizontalRule(line)) return true;
  if (/^\s*>/.test(line)) return true;
  if (parseListLine(line)) return true;
  if (
    line.includes('|') &&
    idx + 1 < lines.length &&
    parseTableSeparator(lines[idx + 1]) !== null
  ) {
    return true;
  }
  return false;
}

export function parseMarkdownBlocks(markdown: string): MarkdownBlock[] {
  const normalized = markdown.replace(/\r\n/g, '\n');
  const lines = normalized.split('\n');
  const blocks: MarkdownBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    if (!line.trim()) {
      i += 1;
      continue;
    }

    // Fenced code / chart block
    const fenceMatch = line.match(/^\s*```([a-zA-Z0-9_-]*)\s*$/);
    if (fenceMatch) {
      const lang = fenceMatch[1].toLowerCase();
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !/^\s*```\s*$/.test(lines[i])) {
        codeLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length && /^\s*```\s*$/.test(lines[i])) {
        i += 1;
      }

      const code = codeLines.join('\n').trim();
      if (CHART_FENCE_LANGS.has(lang) || lang === 'json' || lang === '') {
        const chartSpec = parseChatChartSpec(code);
        if (chartSpec) {
          blocks.push({ type: 'chart', chart: chartSpec, raw: code });
          continue;
        }
      }

      blocks.push({ type: 'code', lang: lang || 'text', code });
      continue;
    }

    // Heading
    const heading = parseHeading(line);
    if (heading) {
      blocks.push({ type: 'heading', level: heading.level, text: heading.text });
      i += 1;
      continue;
    }

    // Horizontal rule
    if (isHorizontalRule(line)) {
      blocks.push({ type: 'hr' });
      i += 1;
      continue;
    }

    // GFM Table
    if (
      line.includes('|') &&
      i + 1 < lines.length &&
      parseTableSeparator(lines[i + 1]) !== null
    ) {
      const headers = splitTableRow(line);
      const rawAlignments = parseTableSeparator(lines[i + 1])!;
      const alignments: TextAlign[] = headers.map(
        (_, colIdx) => rawAlignments[colIdx] ?? 'left'
      );
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim() && lines[i].includes('|')) {
        const row = splitTableRow(lines[i]);
        rows.push(headers.map((_, colIdx) => row[colIdx] ?? ''));
        i += 1;
      }
      blocks.push({ type: 'table', headers, alignments, rows });
      continue;
    }

    // Blockquote
    if (/^\s*>/.test(line)) {
      const quoteLines: string[] = [];
      while (i < lines.length && /^\s*>/.test(lines[i])) {
        quoteLines.push(lines[i].replace(/^\s*>\s?/, ''));
        i += 1;
      }
      blocks.push({ type: 'blockquote', lines: quoteLines });
      continue;
    }

    // List
    const listStart = parseListLine(line);
    if (listStart) {
      const { items, nextIndex } = parseListBlock(
        lines,
        i,
        listStart.indent,
        listStart.ordered
      );
      blocks.push({ type: 'list', ordered: listStart.ordered, items });
      i = nextIndex;
      continue;
    }

    // Paragraph (collect contiguous non-block lines)
    const paraLines: string[] = [line.trim()];
    i += 1;
    while (i < lines.length && !isBlockStarter(lines, i)) {
      paraLines.push(lines[i].trim());
      i += 1;
    }
    blocks.push({ type: 'paragraph', text: paraLines.join(' ') });
  }

  return blocks;
}

function isSafeHttpUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function pushText(tokens: InlineToken[], value: string) {
  if (!value) return;
  const last = tokens[tokens.length - 1];
  if (last && last.type === 'text') {
    last.value += value;
  } else {
    tokens.push({ type: 'text', value });
  }
}

export function parseInlineMarkdown(text: string): InlineToken[] {
  const tokens: InlineToken[] = [];
  let i = 0;

  while (i < text.length) {
    // Escaped character
    if (text[i] === '\\' && i + 1 < text.length) {
      pushText(tokens, text[i + 1]);
      i += 2;
      continue;
    }

    // Inline code `...`
    if (text[i] === '`') {
      const end = text.indexOf('`', i + 1);
      if (end !== -1) {
        tokens.push({ type: 'code', value: text.slice(i + 1, end) });
        i = end + 1;
        continue;
      }
    }

    // Markdown link [label](url)
    if (text[i] === '[') {
      const closeBracket = text.indexOf(']', i + 1);
      if (closeBracket !== -1 && text[closeBracket + 1] === '(') {
        const closeParen = text.indexOf(')', closeBracket + 2);
        if (closeParen !== -1) {
          const label = text.slice(i + 1, closeBracket);
          const href = text.slice(closeBracket + 2, closeParen).trim();
          if (isSafeHttpUrl(href)) {
            tokens.push({ type: 'link', text: label, href });
            i = closeParen + 1;
            continue;
          }
        }
      }
    }

    // Bold **...** or __...__
    if (text.startsWith('**', i) || text.startsWith('__', i)) {
      const marker = text.slice(i, i + 2);
      const end = text.indexOf(marker, i + 2);
      if (end !== -1 && end > i + 2) {
        tokens.push({
          type: 'bold',
          children: parseInlineMarkdown(text.slice(i + 2, end)),
        });
        i = end + 2;
        continue;
      }
    }

    // Strikethrough ~~...~~
    if (text.startsWith('~~', i)) {
      const end = text.indexOf('~~', i + 2);
      if (end !== -1 && end > i + 2) {
        tokens.push({
          type: 'strike',
          children: parseInlineMarkdown(text.slice(i + 2, end)),
        });
        i = end + 2;
        continue;
      }
    }

    // Italic *...* (or _..._ only on word boundaries so MUTUAL_FUND is untouched)
    if (text[i] === '*') {
      const end = text.indexOf('*', i + 1);
      if (end !== -1 && end > i + 1 && text[i + 1] !== ' ') {
        tokens.push({
          type: 'italic',
          children: parseInlineMarkdown(text.slice(i + 1, end)),
        });
        i = end + 1;
        continue;
      }
    }

    if (text[i] === '_') {
      const prev = i > 0 ? text[i - 1] : ' ';
      const isStartBoundary = !/[a-zA-Z0-9]/.test(prev);
      if (isStartBoundary) {
        const end = text.indexOf('_', i + 1);
        const afterEnd = end !== -1 && end + 1 < text.length ? text[end + 1] : ' ';
        const isEndBoundary = !/[a-zA-Z0-9]/.test(afterEnd);
        if (end !== -1 && end > i + 1 && text[i + 1] !== ' ' && isEndBoundary) {
          tokens.push({
            type: 'italic',
            children: parseInlineMarkdown(text.slice(i + 1, end)),
          });
          i = end + 1;
          continue;
        }
      }
    }

    pushText(tokens, text[i]);
    i += 1;
  }

  return tokens;
}
