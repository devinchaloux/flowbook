import { useLayoutEffect, useRef, useState } from 'react';
import type { SymbolName } from '../format';
import { symbolPath } from './symbolShapes';

/**
 * A symbol's outline behind its step's text, drawn at the step's real size: stretched to fit,
 * its slants and curves would change with every line of text.
 */
export function SymbolOutline({ symbol }: { symbol: SymbolName }) {
  const ref = useRef<SVGSVGElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  // Measured before the first paint, and in time for an export to read it back.
  useLayoutEffect(() => {
    const step = ref.current?.parentElement;
    if (!step) return;
    const measure = () => {
      const { offsetWidth: width, offsetHeight: height } = step;
      setSize((s) => (s.width === width && s.height === height ? s : { width, height }));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(step);
    return () => observer.disconnect();
  }, []);
  const { width, height } = size;
  return (
    <svg
      ref={ref}
      className="outline-bg"
      viewBox={width && height ? `0 0 ${width} ${height}` : undefined}
      preserveAspectRatio="none"
      aria-hidden
    >
      {width > 0 && height > 0 && <path d={symbolPath(symbol, width, height)} />}
    </svg>
  );
}
