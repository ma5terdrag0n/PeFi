import { Fragment, useMemo } from 'react';
import {
  parseInlineMarkdown,
  parseMarkdownBlocks,
  type InlineToken,
  type MarkdownListItem,
  type TextAlign,
} from '../utils/chatMarkdown';
import { ChatChartBlock } from './ChatChartBlock';

interface ChatMarkdownProps {
  content: string;
}

function renderInlineTokens(tokens: InlineToken[], keyPrefix = 't'): React.ReactNode {
  return tokens.map((token, idx) => {
    const key = `${keyPrefix}-${idx}`;
    switch (token.type) {
      case 'text':
        return <Fragment key={key}>{token.value}</Fragment>;
      case 'bold':
        return (
          <strong key={key} className="font-semibold text-slate-900 dark:text-white">
            {renderInlineTokens(token.children, key)}
          </strong>
        );
      case 'italic':
        return (
          <em key={key} className="italic">
            {renderInlineTokens(token.children, key)}
          </em>
        );
      case 'strike':
        return (
          <del key={key} className="line-through opacity-75">
            {renderInlineTokens(token.children, key)}
          </del>
        );
      case 'code':
        return (
          <code
            key={key}
            className="rounded bg-slate-200/80 px-1 py-0.5 font-mono text-[11px] text-indigo-700 dark:bg-slate-800 dark:text-indigo-300"
          >
            {token.value}
          </code>
        );
      case 'link':
        return (
          <a
            key={key}
            href={token.href}
            target="_blank"
            rel="noopener noreferrer"
            className="font-medium text-indigo-600 underline decoration-indigo-500/40 underline-offset-2 hover:text-indigo-500 dark:text-indigo-400 dark:hover:text-indigo-300"
          >
            {token.text}
          </a>
        );
    }
  });
}

function InlineText({ text }: { text: string }) {
  const tokens = useMemo(() => parseInlineMarkdown(text), [text]);
  return <>{renderInlineTokens(tokens)}</>;
}

function MarkdownList({
  ordered,
  items,
  nested = false,
}: {
  ordered: boolean;
  items: MarkdownListItem[];
  nested?: boolean;
}) {
  const Tag = ordered ? 'ol' : 'ul';
  return (
    <Tag
      className={[
        'space-y-1 pl-4',
        ordered ? 'list-decimal' : 'list-disc',
        nested ? 'mt-1' : '',
        'marker:text-slate-400 dark:marker:text-slate-500',
      ].join(' ')}
    >
      {items.map((item, idx) => (
        <li key={idx} className="leading-relaxed">
          <InlineText text={item.text} />
          {item.children && (
            <MarkdownList
              ordered={item.children.ordered}
              items={item.children.items}
              nested
            />
          )}
        </li>
      ))}
    </Tag>
  );
}

function alignClass(align: TextAlign): string {
  if (align === 'right') return 'text-right';
  if (align === 'center') return 'text-center';
  return 'text-left';
}

export function ChatMarkdown({ content }: ChatMarkdownProps) {
  const blocks = useMemo(() => parseMarkdownBlocks(content), [content]);

  return (
    <div className="space-y-2 text-xs leading-relaxed text-slate-800 dark:text-slate-200">
      {blocks.map((block, idx) => {
        switch (block.type) {
          case 'heading': {
            const sizes: Record<1 | 2 | 3 | 4, string> = {
              1: 'text-sm font-bold text-slate-900 dark:text-white pt-1',
              2: 'text-[13px] font-semibold text-slate-900 dark:text-white pt-1',
              3: 'text-xs font-semibold text-slate-900 dark:text-white pt-0.5',
              4: 'text-xs font-medium text-slate-800 dark:text-slate-100',
            };
            const Tag = `h${block.level}` as 'h1' | 'h2' | 'h3' | 'h4';
            return (
              <Tag key={idx} className={sizes[block.level]}>
                <InlineText text={block.text} />
              </Tag>
            );
          }

          case 'paragraph':
            return (
              <p key={idx} className="leading-relaxed">
                <InlineText text={block.text} />
              </p>
            );

          case 'list':
            return <MarkdownList key={idx} ordered={block.ordered} items={block.items} />;

          case 'blockquote':
            return (
              <blockquote
                key={idx}
                className="border-l-2 border-indigo-400/70 bg-indigo-50/50 py-1 pl-2.5 pr-2 text-[11px] text-slate-600 dark:border-indigo-500/60 dark:bg-indigo-950/30 dark:text-slate-300"
              >
                {block.lines.map((line, lIdx) => (
                  <p key={lIdx}>
                    <InlineText text={line} />
                  </p>
                ))}
              </blockquote>
            );

          case 'table':
            return (
              <div
                key={idx}
                className="pefi-scroll overflow-x-auto rounded-lg border border-slate-300/90 bg-white dark:border-slate-700 dark:bg-slate-900"
              >
                <table className="w-full border-collapse text-[11px]">
                  <thead>
                    <tr className="border-b-2 border-slate-200 bg-slate-100 dark:border-slate-700 dark:bg-slate-800/80">
                      {block.headers.map((header, hIdx) => (
                        <th
                          key={hIdx}
                          className={[
                            'whitespace-nowrap px-2.5 py-1.5 font-semibold text-slate-700 dark:text-slate-200',
                            alignClass(block.alignments[hIdx] ?? 'left'),
                          ].join(' ')}
                        >
                          <InlineText text={header} />
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {block.rows.map((row, rIdx) => (
                      <tr
                        key={rIdx}
                        className="even:bg-slate-50/70 hover:bg-indigo-50/40 dark:even:bg-slate-800/25 dark:hover:bg-slate-800/50"
                      >
                        {row.map((cell, cIdx) => (
                          <td
                            key={cIdx}
                            className={[
                              'px-2.5 py-1.5 text-slate-700 dark:text-slate-300',
                              alignClass(block.alignments[cIdx] ?? 'left'),
                            ].join(' ')}
                          >
                            <InlineText text={cell} />
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );

          case 'code':
            return (
              <div
                key={idx}
                className="overflow-hidden rounded-lg border border-slate-300 bg-slate-900 text-slate-100 dark:border-slate-700"
              >
                {block.lang && block.lang !== 'text' && (
                  <div className="border-b border-slate-700/80 px-2.5 py-1 font-mono text-[10px] uppercase tracking-wider text-slate-400">
                    {block.lang}
                  </div>
                )}
                <pre className="pefi-scroll overflow-x-auto p-2.5 font-mono text-[11px] leading-relaxed">
                  <code>{block.code}</code>
                </pre>
              </div>
            );

          case 'chart':
            return <ChatChartBlock key={idx} chart={block.chart} />;

          case 'hr':
            return <hr key={idx} className="border-slate-300 dark:border-slate-700" />;
        }
      })}
    </div>
  );
}
