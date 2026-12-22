import { ViewportPortal } from '@xyflow/react';
import type { Guide } from '../model/guides';

/** Lines over the canvas showing what a dragged step is in line with, and equal gaps. */
export function AlignmentGuides({ guides }: { guides: Guide[] }) {
  if (!guides.length) return null;
  return (
    <ViewportPortal>
      <svg className="alignment-guides" data-testid="guides" width={1} height={1} aria-hidden>
        {guides.map((g, i) => (
          <path key={i} className={g.kind} d={g.kind === 'line' ? line(g) : gaps(g)} />
        ))}
      </svg>
    </ViewportPortal>
  );
}

const line = (g: Extract<Guide, { kind: 'line' }>) =>
  g.axis === 'x' ? `M${g.at},${g.from}V${g.to}` : `M${g.from},${g.at}H${g.to}`;

/** Each gap as a bar with a short tick at both ends. */
const gaps = (g: Extract<Guide, { kind: 'gaps' }>) =>
  g.gaps
    .map(({ from, to, at }) =>
      g.axis === 'x'
        ? `M${from},${at}H${to}M${from},${at - 5}v10M${to},${at - 5}v10`
        : `M${at},${from}V${to}M${at - 5},${from}h10M${at - 5},${to}h10`,
    )
    .join('');
