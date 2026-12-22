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
/** Space kept to the canvas's edges and to anything the toolbar sits beside. */
const EDGE = 8;
const DOCK_TOP = 12;
/** How far a step's "+" buttons reach past its sides, at 100%. */
const HANDLE = 10;

const overlaps = (a: Box, b: Box) =>
  a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

/**
 * Where the toolbar for a selection goes: just above it, or else just below, wherever it hides
 * no other step, connector label or panel. With no such place, or with
 * the selection scrolled out of sight, it docks at the top of the
 * canvas, clear of the panels there.
 */
export function placeToolbar({
  target,
  size,
  view,
  zoom,
  steps,
  labels,
  panels,
}: {
  /** The selected steps' box. */
  target: Box;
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
}): Placement {
  const at = (x: number, y: number): Box => ({
    left: x,
    top: y,
    right: x + size.width,
    bottom: y + size.height,
  });
  const within = (x: number) => Math.max(EDGE, Math.min(x, view.width - size.width - EDGE));

  const canvas = { left: 0, top: 0, right: view.width, bottom: view.height };
  if (zoom >= DOCK_BELOW_ZOOM && overlaps(target, canvas)) {
    const x = within((target.left + target.right - size.width) / 2);
    const gap = HANDLE * zoom + EDGE;
    const above = target.top - gap - size.height;
    const below = target.bottom + gap;
    // A label in the way: go past it, on the same side of the step.
    const labelsAt = (y: number) => labels.filter((l) => overlaps(at(x, y), l));
    const pastAbove = Math.min(above, ...labelsAt(above).map((l) => l.top - EDGE - size.height));
    const pastBelow = Math.max(below, ...labelsAt(below).map((l) => l.bottom + EDGE));
    const blocked = [...steps, ...labels, ...panels];
    for (const y of [pastAbove, pastBelow]) {
      const box = at(x, y);
      if (box.top < EDGE || box.bottom > view.height - EDGE) continue;
      if (!blocked.some((b) => overlaps(box, b))) return { x, y, docked: false };
    }
  }

  const x = within((view.width - size.width) / 2);
  let y = DOCK_TOP;
  for (const panel of [...panels].sort((a, b) => a.top - b.top))
    if (overlaps(at(x, y), panel)) y = panel.bottom + EDGE;
  return { x, y, docked: true };
}
