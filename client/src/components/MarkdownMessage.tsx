import React, { useState } from 'react';
import { Check, Copy } from 'lucide-react';

interface MarkdownMessageProps {
  content: string;
  highlightMentions?: boolean;
}

const CodeBlock: React.FC<{ language: string; code: string }> = ({
  language,
  code,
}) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div className="my-2 rounded-xl overflow-hidden border border-[#E2E8F0] bg-[#1E293B] text-[#E2E8F0]">
      <div className="flex items-center justify-between px-3 py-1.5 bg-[#0F172A] text-[11px] text-[#94A3B8]">
        <span className="font-mono">{language || 'code'}</span>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            void handleCopy();
          }}
          className="inline-flex items-center gap-1 hover:text-white cursor-pointer"
        >
          {copied ? (
            <>
              <Check className="w-3 h-3 text-[#4ADE80]" />
              <span className="text-[#4ADE80]">已复制</span>
            </>
          ) : (
            <>
              <Copy className="w-3 h-3" />
              <span>复制</span>
            </>
          )}
        </button>
      </div>
      <pre className="p-3 text-[12px] leading-[1.55] font-mono overflow-x-auto select-text">
        <code>{code}</code>
      </pre>
    </div>
  );
};

function isSafeHttpUrl(url: string): boolean {
  return /^https?:\/\//i.test(url.trim());
}

function renderPlainWithMentions(
  segment: string,
  highlightMentions: boolean,
  keyPrefix: string,
): React.ReactNode {
  if (!highlightMentions || !segment.includes('@')) return segment;
  const mentionRe =
    /(^|[\s，。！？：:,.!?、([（【])(@(?:所有人|[^\s@，。！？：:,.!?、)\]）】]{1,24}))/g;
  const out: React.ReactNode[] = [];
  let lastIdx = 0;
  let m: RegExpExecArray | null;
  let idx = 0;

  while ((m = mentionRe.exec(segment)) !== null) {
    if (m.index > lastIdx) {
      out.push(segment.slice(lastIdx, m.index));
    }
    if (m[1]) {
      out.push(m[1]);
    }
    out.push(
      <span
        key={`${keyPrefix}_m_${idx++}`}
        className="font-semibold text-[var(--wf-accent)]"
      >
        {m[2]}
      </span>,
    );
    lastIdx = m.index + m[0].length;
  }

  if (lastIdx === 0) return segment;
  if (lastIdx < segment.length) {
    out.push(segment.slice(lastIdx));
  }
  return out;
}

function renderInline(text: string, highlightMentions = false): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  const tokenRe =
    /(`[^`]+`|\*\*[^*]+\*\*|~~[^~]+~~|\*[^*\n]+\*|\[[^\]]+\]\((https?:\/\/[^\s)]+)\)|https?:\/\/[^\s<]+[^\s<.,;:!?"')\]}])/g;
  let lastIdx = 0;
  let match: RegExpExecArray | null;
  let key = 0;

  while ((match = tokenRe.exec(text)) !== null) {
    if (match.index > lastIdx) {
      nodes.push(
        renderPlainWithMentions(
          text.slice(lastIdx, match.index),
          highlightMentions,
          `pre_${key++}`,
        ),
      );
    }
    const tok = match[0];
    if (tok.startsWith('`') && tok.endsWith('`') && tok.length >= 2) {
      nodes.push(
        <code
          key={key++}
          className="px-1.5 py-0.5 mx-0.5 rounded bg-black/[0.06] text-[#0F172A] font-mono text-[12px]"
        >
          {tok.slice(1, -1)}
        </code>,
      );
    } else if (tok.startsWith('**') && tok.endsWith('**') && tok.length >= 4) {
      nodes.push(
        <strong key={key++} className="font-semibold text-[var(--wf-text)]">
          {tok.slice(2, -2)}
        </strong>,
      );
    } else if (tok.startsWith('~~') && tok.endsWith('~~') && tok.length >= 4) {
      nodes.push(
        <del key={key++} className="opacity-70">
          {tok.slice(2, -2)}
        </del>,
      );
    } else if (tok.startsWith('*') && tok.endsWith('*') && tok.length >= 2) {
      nodes.push(
        <em key={key++} className="italic">
          {tok.slice(1, -1)}
        </em>,
      );
    } else if (tok.startsWith('[') && match[2]) {
      const labelEnd = tok.indexOf('](');
      const label = tok.slice(1, labelEnd);
      const href = match[2];
      if (isSafeHttpUrl(href)) {
        nodes.push(
          <a
            key={key++}
            href={href}
            target="_blank"
            rel="noreferrer"
            className="text-[var(--wf-accent)] underline underline-offset-2 hover:opacity-80 break-all"
          >
            {label}
          </a>,
        );
      } else {
        nodes.push(tok);
      }
    } else if (isSafeHttpUrl(tok)) {
      nodes.push(
        <a
          key={key++}
          href={tok}
          target="_blank"
          rel="noreferrer"
          className="text-[var(--wf-accent)] underline underline-offset-2 hover:opacity-80 break-all"
        >
          {tok}
        </a>,
      );
    } else {
      nodes.push(tok);
    }
    lastIdx = match.index + tok.length;
  }

  if (lastIdx < text.length) {
    nodes.push(
      renderPlainWithMentions(
        text.slice(lastIdx),
        highlightMentions,
        `tail_${key++}`,
      ),
    );
  }
  return nodes;
}

function isTableSeparator(line: string): boolean {
  const t = line.trim();
  return /^\|?(\s*:?-{3,}:?\s*\|)+\s*:?-{3,}:?\s*\|?$/.test(t);
}

function splitTableCells(line: string): string[] {
  let t = line.trim();
  if (t.startsWith('|')) t = t.slice(1);
  if (t.endsWith('|')) t = t.slice(0, -1);
  return t.split('|').map((c) => c.trim());
}

function renderMarkdownBlocks(
  segment: string,
  keyPrefix: string,
  highlightMentions: boolean,
): React.ReactNode[] {
  const lines = segment.replace(/\r\n/g, '\n').split('\n');
  const elements: React.ReactNode[] = [];
  let i = 0;
  let blockIdx = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    // Horizontal rule
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      elements.push(
        <hr
          key={`${keyPrefix}_hr_${blockIdx++}`}
          className="my-2.5 border-t border-[var(--wf-border)]"
        />,
      );
      i += 1;
      continue;
    }

    // Heading (# to ####)
    const headingMatch = /^(#{1,4})\s+(.+)$/.exec(trimmed);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const cls =
        level === 1
          ? 'text-[15px] font-bold mt-2 mb-1'
          : level === 2
          ? 'text-[14px] font-bold mt-2 mb-1'
          : 'text-[13.5px] font-semibold mt-1.5 mb-0.5';
      elements.push(
        <div key={`${keyPrefix}_h_${blockIdx++}`} className={cls}>
          {renderInline(headingMatch[2], highlightMentions)}
        </div>,
      );
      i += 1;
      continue;
    }

    // Markdown table
    if (
      trimmed.includes('|') &&
      i + 1 < lines.length &&
      isTableSeparator(lines[i + 1])
    ) {
      const headers = splitTableCells(line);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().includes('|') && lines[i].trim() !== '') {
        rows.push(splitTableCells(lines[i]));
        i += 1;
      }
      elements.push(
        <div
          key={`${keyPrefix}_tbl_${blockIdx++}`}
          className="my-2 overflow-x-auto rounded-xl border border-[var(--wf-border)] bg-white"
        >
          <table className="w-full text-[12px] border-collapse">
            <thead>
              <tr className="bg-[var(--wf-sidebar)] border-b border-[var(--wf-border)]">
                {headers.map((h, hi) => (
                  <th
                    key={hi}
                    className="px-2.5 py-1.5 text-left font-semibold text-[var(--wf-text)]"
                  >
                    {renderInline(h, highlightMentions)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, ri) => (
                <tr
                  key={ri}
                  className="border-b last:border-b-0 border-[var(--wf-border)]/70"
                >
                  {headers.map((_, ci) => (
                    <td key={ci} className="px-2.5 py-1.5 text-[var(--wf-text)]">
                      {renderInline(row[ci] ?? '', highlightMentions)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }

    // Blockquote
    if (trimmed.startsWith('>')) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i += 1;
      }
      elements.push(
        <blockquote
          key={`${keyPrefix}_q_${blockIdx++}`}
          className="my-1.5 pl-3 border-l-2 border-[var(--wf-accent)]/60 text-[var(--wf-text-muted)] space-y-0.5"
        >
          {quoteLines.map((ql, qi) => (
            <div key={qi}>{renderInline(ql, highlightMentions)}</div>
          ))}
        </blockquote>,
      );
      continue;
    }

    // Unordered list (- or * or •)
    if (/^[-*•]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*•]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*[-*•]\s+/, ''));
        i += 1;
      }
      elements.push(
        <ul
          key={`${keyPrefix}_ul_${blockIdx++}`}
          className="my-1.5 pl-4 space-y-1 list-disc marker:text-[var(--wf-accent)]"
        >
          {items.map((item, ii) => (
            <li key={ii} className="leading-[1.6]">
              {renderInline(item, highlightMentions)}
            </li>
          ))}
        </ul>,
      );
      continue;
    }

    // Ordered list (1. 2. ...)
    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*\d+\.\s+/, ''));
        i += 1;
      }
      elements.push(
        <ol
          key={`${keyPrefix}_ol_${blockIdx++}`}
          className="my-1.5 pl-4 space-y-1 list-decimal marker:text-[var(--wf-text-muted)] marker:font-medium"
        >
          {items.map((item, ii) => (
            <li key={ii} className="leading-[1.6]">
              {renderInline(item, highlightMentions)}
            </li>
          ))}
        </ol>,
      );
      continue;
    }

    // Paragraph (stop at blank line or structural line)
    const paraLines: string[] = [];
    while (i < lines.length) {
      const cur = lines[i];
      const curTrim = cur.trim();
      if (
        !curTrim ||
        /^(#{1,4})\s+/.test(curTrim) ||
        /^(-{3,}|\*{3,}|_{3,})$/.test(curTrim) ||
        curTrim.startsWith('>') ||
        /^[-*•]\s+/.test(curTrim) ||
        /^\d+\.\s+/.test(curTrim) ||
        (curTrim.includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1]))
      ) {
        break;
      }
      paraLines.push(cur);
      i += 1;
    }
    elements.push(
      <p key={`${keyPrefix}_p_${blockIdx++}`} className="my-1 leading-[1.6] first:mt-0 last:mb-0">
        {paraLines.map((pl, pi) => (
          <React.Fragment key={pi}>
            {pi > 0 && <br />}
            {renderInline(pl, highlightMentions)}
          </React.Fragment>
        ))}
      </p>,
    );
  }

  return elements;
}

export const MarkdownMessage: React.FC<MarkdownMessageProps> = ({
  content,
  highlightMentions = false,
}) => {
  const normalized = content.replace(/\r\n/g, '\n');
  const fenceRe = /```([a-zA-Z0-9_+-]*)\n([\s\S]*?)```/g;
  const parts: React.ReactNode[] = [];
  let lastIdx = 0;
  let match: RegExpExecArray | null;
  let segIdx = 0;

  while ((match = fenceRe.exec(normalized)) !== null) {
    if (match.index > lastIdx) {
      parts.push(
        ...renderMarkdownBlocks(
          normalized.slice(lastIdx, match.index),
          `seg_${segIdx++}`,
          highlightMentions,
        ),
      );
    }
    parts.push(
      <CodeBlock
        key={`code_${segIdx++}`}
        language={match[1]}
        code={match[2].replace(/\n$/, '')}
      />,
    );
    lastIdx = match.index + match[0].length;
  }

  if (lastIdx < normalized.length) {
    parts.push(
      ...renderMarkdownBlocks(
        normalized.slice(lastIdx),
        `seg_${segIdx++}`,
        highlightMentions,
      ),
    );
  }

  return <div className="text-[13.5px] break-words select-text">{parts}</div>;
};
