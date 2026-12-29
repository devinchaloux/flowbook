import type { Arrows } from '../shared/edgeGeometry';
import type { lineNames, shapeNames } from './lineNames';

const dashes = { solid: undefined, dashed: '5 3.5', dotted: '1.5 3' } as const;
const paths = {
  orthogonal: 'M2 3H11Q14 3 14 6T17 9H26',
  straight: 'M2 10L26 2',
  curved: 'M2 10C14 10 14 2 26 2',
} as const;

/** A small drawing of a connector, beside its name in menus and on the toolbar. */
export function LinePreview({
  line = 'solid',
  arrows = 'none',
  shape,
}: {
  line?: keyof typeof lineNames;
  arrows?: Arrows;
  shape?: keyof typeof shapeNames;
}) {
  const from = arrows === 'both' ? 7 : 2;
  const to = arrows === 'none' ? 26 : 21;
  return (
    <svg className="line-preview" width={28} height={12} viewBox="0 0 28 12" aria-hidden>
      <path
        d={shape ? paths[shape] : `M${from} 6H${to}`}
        fill="none"
        stroke="currentColor"
        strokeWidth={1.75}
        strokeDasharray={dashes[line]}
      />
      {arrows !== 'none' && <path d="M27 6L20 2V10Z" fill="currentColor" />}
      {arrows === 'both' && <path d="M1 6L8 2V10Z" fill="currentColor" />}
    </svg>
  );
}
