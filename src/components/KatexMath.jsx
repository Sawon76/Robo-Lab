import { useMemo } from 'react';
import katex from 'katex';
import 'katex/dist/katex.min.css';

/**
 * Renders a LaTeX math expression cleanly using KaTeX.
 * Never passes untrusted user input; only deterministic math expressions from kinematics helpers.
 */
export default function KatexMath({ latex, displayMode = false, className = '' }) {
  const html = useMemo(() => {
    return katex.renderToString(latex, {
      displayMode,
      throwOnError: false,
      strict: false,
      trust: false,
    });
  }, [latex, displayMode]);

  return (
    <span
      className={`inline-block max-w-full overflow-x-auto align-middle ${className}`}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}
