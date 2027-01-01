import React, { useMemo, useState } from 'react';
import { Check, Copy } from 'lucide-react';

interface TalkoMarkdownProps {
  content: string;
  isStreaming?: boolean;
  tone?: 'incoming' | 'outgoing';
}

function isSafeExternalUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

const TOKEN_KEYWORDS = new Set([
  'const', 'let', 'var', 'function', 'return', 'if', 'else', 'for', 'while',
  'import', 'export', 'from', 'type', 'interface', 'async', 'await', 'new',
  'class', 'extends', 'try', 'catch', 'finally', 'throw', 'true', 'false',
  'null', 'undefined', 'def', 'elif', 'except', 'with', 'as', 'pass', 'lambda',
  'SELECT', 'FROM', 'WHERE', 'INSERT', 'INTO', 'UPDATE', 'SET', 'DELETE',
  'CREATE', 'TABLE', 'ALTER', 'DROP', 'JOIN', 'ON', 'AND', 'OR', 'NOT', 'NULL',
  'select', 'from', 'where', 'insert', 'into', 'update', 'set', 'delete',
  'create', 'table', 'alter', 'drop', 'join', 'on', 'and', 'or', 'not', 'in',
]);

function highlightCodeLine(line: string, lineKey: string): React.ReactNode {
  const trimmed = line.trimStart();
  if (trimmed.startsWith('//') || trimmed.startsWith('#') || trimmed.startsWith('--')) {
    return (
      <span key={lineKey} className="text-slate-400 italic">
        {line}
      </span>
    );
  }

  const parts: React.ReactNode[] = [];
  const regex =
    /("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|\b\d+(?:\.\d+)?\b|\b[A-Za-z_][A-Za-z0-9_]*\b)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let idx = 0;

  while ((match = regex.exec(line)) !== null) {
    if (match.index > lastIndex) {
      parts.push(line.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith('"') || token.startsWith("'") || token.startsWith('`')) {
      parts.push(
        <span key={`${lineKey}-${idx}`} className="text-emerald-300">
          {token}
        </span>
      );
    } else if (/^\d/.test(token)) {
      parts.push(
        <span key={`${lineKey}-${idx}`} className="text-amber-300">
          {token}
        </span>
      );
    } else if (TOKEN_KEYWORDS.has(token)) {
      parts.push(
        <span key={`${lineKey}-${idx}`} className="text-sky-300 font-medium">
          {token}
        </span>
      );
    } else {
      parts.push(token);
    }
    lastIndex = match.index + token.length;
    idx += 1;
  }

  if (lastIndex < line.length) {
    parts.push(line.slice(lastIndex));
  }
  return parts;
}

const CodeBlock: React.FC<{ language: string; code: string }> = ({
  language,
  code,
}) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = async (e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // clipboard unavailable
    }
  };

  const lines = useMemo(() => code.split('\n'), [code]);

  return (
    <div className="my-2.5 w-full min-w-0 max-w-full rounded-xl overflow-hidden border border-slate-700/80 bg-slate-950 text-slate-100">
      <div className="flex items-center justify-between px-3 py-1.5 bg-slate-900 border-b border-slate-800 text-[11px] text-slate-300">
        <span className="font-mono lowercase truncate">{language || 'kod'}</span>
        <button
          type="button"
          onClick={(e) => void handleCopy(e)}
          aria-label="Kodu kopyala"
          className="inline-flex items-center gap-1 px-2 py-1 rounded-md hover:bg-slate-800 text-slate-200 transition-colors cursor-pointer shrink-0"
        >
          {copied ? (
            <>
              <Check className="w-3.5 h-3.5 text-emerald-400" />
              <span>Kopyalandı</span>
            </>
          ) : (
            <>
              <Copy className="w-3.5 h-3.5" />
              <span>Kopyala</span>
            </>
          )}
        </button>
      </div>
      <pre className="p-3 w-full max-w-full overflow-x-auto text-[12.5px] leading-relaxed font-mono talko-scroll">
        <code className="block w-max min-w-full">
          {lines.map((line, i) => (
            <div key={i} className="whitespace-pre">
              {line.length > 0 ? highlightCodeLine(line, `l-${i}`) : ' '}
            </div>
          ))}
        </code>
      </pre>
    </div>
  );
};

function renderInlineMarkdown(text: string, keyPrefix: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  const pattern =
    /(\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|`([^`]+)`|\*\*\*([^*]+)\*\*\*|\*\*([^*]+)\*\*|\*([^*\n]+)\*|~~([^~]+)~~|(https?:\/\/[^\s<)]+))/g;

  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let idx = 0;

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }

    const k = `${keyPrefix}-${idx++}`;
    if (match[2] && match[3] && isSafeExternalUrl(match[3])) {
      nodes.push(
        <a
          key={k}
          href={match[3]}
          target="_blank"
          rel="noopener noreferrer"
          className="underline decoration-current/50 hover:decoration-current text-[#0066FF] dark:text-sky-300 font-medium break-all"
        >
          {match[2]}
        </a>
      );
    } else if (match[4] !== undefined) {
      nodes.push(
        <code
          key={k}
          className="px-1.5 py-0.5 rounded-md bg-slate-200/80 dark:bg-slate-800/90 text-[13px] font-mono text-slate-900 dark:text-sky-200 break-words [overflow-wrap:anywhere]"
        >
          {match[4]}
        </code>
      );
    } else if (match[5] !== undefined) {
      nodes.push(
        <strong key={k} className="font-semibold italic">
          {renderInlineMarkdown(match[5], k)}
        </strong>
      );
    } else if (match[6] !== undefined) {
      nodes.push(
        <strong key={k} className="font-semibold">
          {renderInlineMarkdown(match[6], k)}
        </strong>
      );
    } else if (match[7] !== undefined) {
      nodes.push(
        <em key={k} className="italic">
          {renderInlineMarkdown(match[7], k)}
        </em>
      );
    } else if (match[8] !== undefined) {
      nodes.push(
        <del key={k} className="line-through opacity-75">
          {renderInlineMarkdown(match[8], k)}
        </del>
      );
    } else if (match[9] && isSafeExternalUrl(match[9])) {
      nodes.push(
        <a
          key={k}
          href={match[9]}
          target="_blank"
          rel="noopener noreferrer"
          className="underline decoration-current/50 hover:decoration-current text-[#0066FF] dark:text-sky-300 break-all"
        >
          {match[9]}
        </a>
      );
    } else {
      nodes.push(match[0]);
    }

    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }
  return nodes;
}

type TableAlign = 'left' | 'center' | 'right';

type Block =
  | { type: 'code'; language: string; content: string }
  | { type: 'table'; headers: string[]; alignments: TableAlign[]; rows: string[][] }
  | { type: 'heading'; level: number; text: string }
  | { type: 'blockquote'; lines: string[] }
  | { type: 'ul'; items: string[] }
  | { type: 'ol'; items: string[] }
  | { type: 'paragraph'; lines: string[] };

function splitTableRow(line: string): string[] {
  let raw = line.trim();
  if (raw.startsWith('|')) {
    raw = raw.slice(1);
  }
  if (raw.endsWith('|') && !raw.endsWith('\\|')) {
    raw = raw.slice(0, -1);
  }

  const cells: string[] = [];
  let current = '';
  let inBackticks = false;

  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    if (ch === '\\' && raw[i + 1] === '|') {
      current += '|';
      i += 1;
      continue;
    }
    if (ch === '`') {
      inBackticks = !inBackticks;
      current += ch;
      continue;
    }
    if (ch === '|' && !inBackticks) {
      cells.push(current.trim());
      current = '';
      continue;
    }
    current += ch;
  }

  cells.push(current.trim());
  return cells;
}

function parseTableSeparator(line: string): TableAlign[] | null {
  if (!line.includes('|')) return null;
  const cells = splitTableRow(line);
  if (cells.length === 0) return null;

  const alignments: TableAlign[] = [];
  for (const cell of cells) {
    const cleaned = cell.trim();
    if (!/^:?-{1,}:?$/.test(cleaned)) {
      return null;
    }
    if (cleaned.startsWith(':') && cleaned.endsWith(':')) {
      alignments.push('center');
    } else if (cleaned.endsWith(':')) {
      alignments.push('right');
    } else {
      alignments.push('left');
    }
  }
  return alignments;
}

function isTableStart(lines: string[], index: number): boolean {
  if (index + 1 >= lines.length) return false;
  const headerLine = lines[index];
  const separatorLine = lines[index + 1];
  if (!headerLine.includes('|')) return false;

  const alignments = parseTableSeparator(separatorLine);
  if (!alignments) return false;

  const headers = splitTableRow(headerLine);
  return headers.length > 0 && headers.length === alignments.length;
}

function tableAlignClass(align: TableAlign | undefined): string {
  if (align === 'center') return 'text-center';
  if (align === 'right') return 'text-right';
  return 'text-left';
}

function parseBlocks(raw: string): Block[] {
  const lines = raw.replace(/\r\n/g, '\n').split('\n');
  const blocks: Block[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    // Fenced code block (gracefully handles unclosed fence while streaming)
    const fenceMatch = line.match(/^```([A-Za-z0-9_+-]*)\s*$/);
    if (fenceMatch) {
      const language = fenceMatch[1] || '';
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !/^```\s*$/.test(lines[i])) {
        codeLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) i += 1;
      blocks.push({ type: 'code', language, content: codeLines.join('\n') });
      continue;
    }

    if (!line.trim()) {
      i += 1;
      continue;
    }

    // GFM Markdown table (header row + |---| separator + optional body rows)
    if (isTableStart(lines, i)) {
      const headers = splitTableRow(lines[i]);
      const alignments = parseTableSeparator(lines[i + 1]) ?? [];
      i += 2;
      const rows: string[][] = [];
      while (
        i < lines.length &&
        lines[i].trim() &&
        lines[i].includes('|') &&
        !/^```/.test(lines[i])
      ) {
        const parsedRow = splitTableRow(lines[i]);
        const normalized = headers.map((_, ci) => parsedRow[ci] ?? '');
        rows.push(normalized);
        i += 1;
      }
      blocks.push({ type: 'table', headers, alignments, rows });
      continue;
    }

    const headingMatch = line.match(/^(#{1,4})\s+(.+)$/);
    if (headingMatch) {
      blocks.push({
        type: 'heading',
        level: headingMatch[1].length,
        text: headingMatch[2],
      });
      i += 1;
      continue;
    }

    if (/^>\s?/.test(line)) {
      const quoteLines: string[] = [];
      while (i < lines.length && /^>\s?/.test(lines[i])) {
        quoteLines.push(lines[i].replace(/^>\s?/, ''));
        i += 1;
      }
      blocks.push({ type: 'blockquote', lines: quoteLines });
      continue;
    }

    if (/^[-*+]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*+]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^[-*+]\s+/, ''));
        i += 1;
      }
      blocks.push({ type: 'ul', items });
      continue;
    }

    if (/^\d+\.\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\d+\.\s+/, ''));
        i += 1;
      }
      blocks.push({ type: 'ol', items });
      continue;
    }

    const paraLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^```/.test(lines[i]) &&
      !isTableStart(lines, i) &&
      !/^#{1,4}\s+/.test(lines[i]) &&
      !/^>\s?/.test(lines[i]) &&
      !/^[-*+]\s+/.test(lines[i]) &&
      !/^\d+\.\s+/.test(lines[i])
    ) {
      paraLines.push(lines[i]);
      i += 1;
    }
    blocks.push({ type: 'paragraph', lines: paraLines });
  }

  return blocks;
}

/**
 * Safe, streaming-resilient React-node Markdown renderer with GFM tables (no dangerouslySetInnerHTML).
 */
export const TalkoMarkdown: React.FC<TalkoMarkdownProps> = ({
  content,
  isStreaming = false,
  tone = 'incoming',
}) => {
  const blocks = useMemo(() => parseBlocks(content), [content]);

  return (
    <div
      className={`w-full min-w-0 max-w-full overflow-x-hidden text-[14.5px] leading-[1.58] space-y-2 break-words [overflow-wrap:anywhere] ${
        tone === 'outgoing' ? 'text-white' : 'text-gray-900 dark:text-slate-100'
      }`}
    >
      {blocks.map((block, idx) => {
        if (block.type === 'code') {
          return (
            <CodeBlock
              key={idx}
              language={block.language}
              code={block.content}
            />
          );
        }
        if (block.type === 'table') {
          return (
            <div
              key={idx}
              className="my-2.5 w-full min-w-0 max-w-full overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-700/80 talko-scroll"
            >
              <table className="min-w-full border-collapse text-[13px] leading-snug">
                <thead className="bg-slate-100/90 dark:bg-slate-800/85">
                  <tr>
                    {block.headers.map((header, hi) => (
                      <th
                        key={hi}
                        className={`px-3 py-2 font-semibold text-gray-900 dark:text-white border-b border-slate-200 dark:border-slate-700 whitespace-nowrap ${tableAlignClass(
                          block.alignments[hi]
                        )}`}
                      >
                        {renderInlineMarkdown(header, `th-${idx}-${hi}`)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/80 dark:divide-slate-700/70">
                  {block.rows.map((row, ri) => (
                    <tr
                      key={ri}
                      className="odd:bg-white even:bg-slate-50/75 dark:odd:bg-slate-900/45 dark:even:bg-slate-800/35"
                    >
                      {block.headers.map((_, ci) => (
                        <td
                          key={ci}
                          className={`px-3 py-2 text-gray-800 dark:text-slate-200 align-top break-words [overflow-wrap:anywhere] ${tableAlignClass(
                            block.alignments[ci]
                          )}`}
                        >
                          {renderInlineMarkdown(
                            row[ci] ?? '',
                            `td-${idx}-${ri}-${ci}`
                          )}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        }
        if (block.type === 'heading') {
          const sizeCls =
            block.level === 1
              ? 'text-lg font-bold'
              : block.level === 2
                ? 'text-base font-bold'
                : 'text-[15px] font-semibold';
          return (
            <p key={idx} className={`${sizeCls} pt-1 leading-snug`}>
              {renderInlineMarkdown(block.text, `h-${idx}`)}
            </p>
          );
        }
        if (block.type === 'blockquote') {
          return (
            <blockquote
              key={idx}
              className="rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50/90 dark:bg-slate-800/50 px-3 py-2 text-[13.5px] text-slate-700 dark:text-slate-200 italic"
            >
              {block.lines.map((l, li) => (
                <p key={li}>{renderInlineMarkdown(l, `q-${idx}-${li}`)}</p>
              ))}
            </blockquote>
          );
        }
        if (block.type === 'ul') {
          return (
            <ul key={idx} className="list-disc pl-5 space-y-1">
              {block.items.map((item, ii) => (
                <li key={ii}>{renderInlineMarkdown(item, `ul-${idx}-${ii}`)}</li>
              ))}
            </ul>
          );
        }
        if (block.type === 'ol') {
          return (
            <ol key={idx} className="list-decimal pl-5 space-y-1">
              {block.items.map((item, ii) => (
                <li key={ii}>{renderInlineMarkdown(item, `ol-${idx}-${ii}`)}</li>
              ))}
            </ol>
          );
        }
        return (
          <p key={idx} className="whitespace-pre-wrap">
            {block.lines.map((l, li) => (
              <React.Fragment key={li}>
                {li > 0 && <br />}
                {renderInlineMarkdown(l, `p-${idx}-${li}`)}
              </React.Fragment>
            ))}
          </p>
        );
      })}
      {isStreaming && (
        <span
          aria-hidden="true"
          className="inline-block w-1.5 h-4 align-middle ml-0.5 rounded-xs bg-[#0066FF] dark:bg-sky-400 animate-pulse"
        />
      )}
    </div>
  );
};
