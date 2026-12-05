import type { ReactNode } from 'react';

/**
 * Plain, line-numbered code rendering. Content is rendered as React text
 * (auto-escaped), never as HTML, so submitted code cannot execute in the browser.
 */
export function CodeLines({
  content,
  onLineClick,
  lineClassName,
  renderAfterLine,
}: {
  content: string;
  onLineClick?: (line: number) => void;
  lineClassName?: (line: number) => string;
  renderAfterLine?: (line: number) => ReactNode;
}) {
  const lines = content.split('\n');
  return (
    <div className="code-view">
      {lines.map((text, i) => {
        const n = i + 1;
        return (
          <div key={n} className={`code-line ${lineClassName?.(n) ?? ''}`}>
            <span className="ln" onClick={() => onLineClick?.(n)} title={onLineClick ? 'Comment on this line' : undefined}>
              {n}
            </span>
            <pre>{text || ' '}</pre>
            {renderAfterLine?.(n)}
          </div>
        );
      })}
    </div>
  );
}
