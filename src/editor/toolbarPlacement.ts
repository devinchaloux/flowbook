/** A box on screen, in pixels from the canvas's top-left corner. */
export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

interface Placement {
  x: number;
  y: number;
  /** At the top of the canvas instead of beside the selection. */
  docked: boolean;
}

/** Below this zoom the toolbar is bigger than the steps, so it always docks. */
const DOCK_BELOW_ZOOM = 0.6;
/** Space kept to a connector's label, or its middle. */
const BESIDE = 14;
/** Space kept to the canvas's edges and to anything the toolbar sits beside. */
const EDGE = 8;
const DOCK_TOP = 12;
/** How far a step's "+" buttons reach past its sides, at 100%. */
const HANDLE = 24;

const overlaps = (a: Box, b: Box) =>
  a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

/**
 * Where the toolbar for a selection goes: just above it, or else just below or beside it (for a
 * connector, beside it first), wherever it hides no other step, connector label or panel. With
 * no such place it docks at the top of the canvas, clear of the panels there. Null while the
 * selection is out of sight: a toolbar for something unseen would only puzzle people.
 */
export function placeToolbar({
  target,
  connector = false,
  size,
  view,
  zoom,
  steps,
  labels,
  panels,
}: {
  /** The selected steps' box, or a connector's label (its middle, without one). */
  target: Box;
  connector?: boolean;
  /** The toolbar's own size. */
  size: { width: number; height: number };
  view: { width: number; height: number };
  zoom: number;
  /** The other steps. */
  steps: Box[];
  /** The connectors' labels. */
  labels: Box[];
  /** What else floats over the canvas: zoom, find, the legend. */
  panels: Box[];
}): Placement | null {
  const at = (x: number, y: number): Box => ({
    left: x,
    top: y,
    right: x + size.width,
    bottom: y + size.height,
  });
  const within = (x: number) => Math.max(EDGE, Math.min(x, view.width - size.width - EDGE));

  const canvas = { left: 0, top: 0, right: view.width, bottom: view.height };
  if (!overlaps(target, canvas)) return null;
  if (zoom >= DOCK_BELOW_ZOOM) {
    const x = within((target.left + target.right - size.width) / 2);
    const gap = connector ? EDGE : HANDLE * zoom + 1;
    const above = target.top - gap - size.height;
    const below = target.bottom + gap;
    // A label in the way: go past it, on the same side of the step.
    const labelsAt = (y: number) => labels.filter((l) => overlaps(at(x, y), l));
    const pastAbove = Math.min(above, ...labelsAt(above).map((l) => l.top - EDGE - size.height));
    const pastBelow = Math.max(below, ...labelsAt(below).map((l) => l.bottom + EDGE));
    const blocked = [...steps, ...labels, ...panels];
    const middle = (target.top + target.bottom - size.height) / 2;
    const spots = [
      // A connector mostly runs up and down between two steps, with open space on each side.
      ...(connector
        ? [
            { x: target.right + BESIDE, y: middle },
            { x: target.left - BESIDE - size.width, y: middle },
          ]
        : []),
      { x, y: pastAbove },
      { x, y: pastBelow },
      // No room above or below: beside the step, past its "+".
      ...(connector
        ? []
        : [
            { x: target.right + gap, y: middle },
            { x: target.left - gap - size.width, y: middle },
          ]),
    ];
    for (const spot of spots) {
      const box = at(spot.x, spot.y);
      if (box.top < EDGE || box.bottom > view.height - EDGE) continue;
      if (box.left < EDGE || box.right > view.width - EDGE) continue;
      if (!blocked.some((b) => overlaps(box, b))) return { ...spot, docked: false };
    }
  }

  const x = within((view.width - size.width) / 2);
  let y = DOCK_TOP;
  for (const panel of [...panels].sort((a, b) => a.top - b.top))
    if (overlaps(at(x, y), panel)) y = panel.bottom + EDGE;
  return { x, y, docked: true };
}
