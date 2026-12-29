import type { FlowEdgeData, FlowNodeData, LayoutDirection } from '../format';
import type { Side } from '../model/place';

/**
 * Keeps connectors honest. A connector normally takes the plain route: out of its step, across
 * halfway, and into the next one. Where branches rejoin, skip ahead or loop back, that route can
 * run behind other steps or along another connector, and the diagram then says something untrue.
 * Those connectors, and only those, get a route of their own through the gaps between steps.
 *
 * Routes come from where the steps are, not from the layout engine, so they work the same on
 * Tidy and Freeform sheets, while dragging, in files saved before this existed, and in every
 * client copy. Nothing is stored, and no step moves.
 */

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** An open group as drawn. Only connectors to or from its steps belong inside it. */
export interface GroupBox {
  box: Box;
  steps: ReadonlySet<string>;
  /** About where its title is drawn, which labels keep off. */
  title?: Box;
}

/** Out of the step to `out`, across to `lane`, along it to `into`, then across to the target. */
export interface Bends {
  out: number;
  lane: number;
  into: number;
}

/**
 * Out of one side of a step and into a side of another: a facing one, turning halfway at `mid`,
 * or one round the corner.
 */
export interface Facing {
  from: Side;
  to: Side;
  mid: number;
}

export interface EdgeRoute {
  /** Where steps stay as put: the next step is beside or above this one, not further along. */
  facing?: Facing;
  /** Missing when the plain route is fine and only the label moves. */
  bends?: Bends;
  /** Where the label goes, when that isn't the middle of the whole connector. */
  label?: { x: number; y: number };
}

/** A label's middle stays this far from the step it leads to, clear of the arrowhead. */
const LABEL_BEFORE_DOWN = 26;
const LABEL_BEFORE_RIGHT = 44;
const ARROW = 16;

/** Room to keep between a rerouted connector and other steps; less if there is no other way. */
const CLEARANCES = [8, 3];
/** A plain connector this close to a step's edge seems to touch it. */
const GRAZE = 6;
/** Shortest first and last stretch, so the arrowhead has room. */
const STUB = 16;
/** Places to turn, measured from the step a connector leaves or enters. */
const TURNS = [20, 28, 36, 44, 52];
/** Places to pass a step, measured from its side. 20 is the middle of the usual gap. */
const PASSES = [20, 12, 28, 36];
/** Two connectors closer than this, side by side, look like one. */
const APART = 6;
/** Sharing a line for less than this is only a touch. */
const TOUCH = 8;
/** Centers this close count as lined up (see ALIGNED in edgeGeometry). */
const ALIGNED = 4;
/** Stop looking once this many more places to pass haven't bettered the best. */
const ENOUGH = 40;
/**
 * Either side is often as good. Steps measure a hair differently in the editor, a client copy and
 * a PDF, so without a preference the same loop could go left in one and right in another.
 */
const FIRST_SIDE_COST = 12;
/** A sidestep this small looks like a mistake; a wider one is worth a little extra length. */
const SMALL_STEP = 12;
const SMALL_STEP_COST = 40;
const OVERLAP_COST = 400;
const CROSSING_COST = 25;
const BEND_COST = 30;

/**
 * Everything below works in one frame, with the flow going down. A left-to-right sheet is
 * turned on its side first: `a` runs across the flow and `b` along it.
 */
interface Rect {
  a1: number;
  a2: number;
  b1: number;
  b2: number;
}

interface Drawn {
  edge: FlowEdgeData;
  parts: Rect[];
  bends?: Bends;
  facing?: Facing;
}

const toRect = (box: Box, down: boolean): Rect =>
  down
    ? { a1: box.x, a2: box.x + box.width, b1: box.y, b2: box.y + box.height }
    : { a1: box.y, a2: box.y + box.height, b1: box.x, b2: box.x + box.width };

const middle = (r: Rect) => (r.a1 + r.a2) / 2;

/** The straight stretches through these points, leaving out any of no length. */
function partsOf(points: [number, number][]): Rect[] {
  const parts: Rect[] = [];
  for (let i = 1; i < points.length; i++) {
    const [a, b] = points[i - 1]!;
    const [c, d] = points[i]!;
    if (a === c && b === d) continue;
    parts.push({ a1: Math.min(a, c), a2: Math.max(a, c), b1: Math.min(b, d), b2: Math.max(b, d) });
  }
  return parts;
}

const partsVia = (from: Rect, to: Rect, { out, lane, into }: Bends) =>
  partsOf([
    [middle(from), from.b2],
    [middle(from), out],
    [lane, out],
    [lane, into],
    [middle(to), into],
    [middle(to), to.b1],
  ]);

/** The route a connector takes by itself, or null where the target isn't further along. */
function plainParts(from: Rect, to: Rect): Rect[] | null {
  if (to.b1 - from.b2 < 2 * STUB) return null;
  const start = middle(from);
  const end = middle(to);
  if (Math.abs(start - end) <= ALIGNED) {
    return partsOf([
      [end, from.b2],
      [end, to.b1],
    ]);
  }
  const half = (from.b2 + to.b1) / 2;
  return partsVia(from, to, { out: half, lane: end, into: half });
}

/**
 * Short ways to a step that isn't further along but beside this one or above it, best first.
 * None when it is further along, or there is no room between the two.
 */
function facingWays(from: Rect, to: Rect, down: boolean): { parts: Rect[]; facing: Facing }[] {
  if (to.b1 - from.b2 >= 2 * STUB) return [];
  const ways: { parts: Rect[]; facing: Facing }[] = [];
  const between = (one: number, other: number) => Math.round((one + other) / 2);
  const level = (r: Rect) => (r.b1 + r.b2) / 2;
  // In a frame where the flow goes down: the sides left, right, above and below.
  const [left, right, above, below]: Side[] = down ? ['l', 'r', 't', 'b'] : ['t', 'b', 'l', 'r'];
  const beside = to.a1 - from.a2 >= 2 * STUB ? 1 : from.a1 - to.a2 >= 2 * STUB ? -1 : 0;
  const [leave, enter] = beside > 0 ? [from.a2, to.a1] : [from.a1, to.a2];
  const [out, into] = beside > 0 ? [right!, left!] : [left!, right!];
  if (beside) {
    // Side to side.
    const mid = between(leave, enter);
    const start = Math.abs(level(from) - level(to)) <= ALIGNED ? level(to) : level(from);
    ways.push({
      parts: partsOf([
        [leave, start],
        [mid, start],
        [mid, level(to)],
        [enter, level(to)],
      ]),
      facing: { from: out, to: into, mid },
    });
    // One corner: from the side up to below the other step, or up and into its side.
    if (level(from) - to.b2 >= 2 * STUB)
      ways.push({
        parts: partsOf([
          [leave, level(from)],
          [middle(to), level(from)],
          [middle(to), to.b2],
        ]),
        facing: { from: out, to: below!, mid: 0 },
      });
    if (from.b1 - level(to) >= 2 * STUB)
      ways.push({
        parts: partsOf([
          [middle(from), from.b1],
          [middle(from), level(to)],
          [enter, level(to)],
        ]),
        facing: { from: above!, to: into, mid: 0 },
      });
  } else if (from.b1 - to.b2 >= 2 * STUB) {
    const mid = between(from.b1, to.b2);
    const start = Math.abs(middle(from) - middle(to)) <= ALIGNED ? middle(to) : middle(from);
    ways.push({
      parts: partsOf([
        [start, from.b1],
        [start, mid],
        [middle(to), mid],
        [middle(to), to.b2],
      ]),
      facing: { from: above!, to: below!, mid },
    });
  }
  return ways;
}

const covers = (part: Rect, box: Rect, room: number) =>
  part.a1 < box.a2 + room &&
  part.a2 > box.a1 - room &&
  part.b1 < box.b2 + room &&
  part.b2 > box.b1 - room;

/** How far two stretches run along the same line. */
function shared(p: Rect, q: Rect): number {
  const pAcross = p.b1 === p.b2;
  if (pAcross !== (q.b1 === q.b2)) return 0;
  if (pAcross) {
    if (Math.abs(p.b1 - q.b1) >= APART) return 0;
    return Math.min(p.a2, q.a2) - Math.max(p.a1, q.a1);
  }
  if (Math.abs(p.a1 - q.a1) >= APART) return 0;
  return Math.min(p.b2, q.b2) - Math.max(p.b1, q.b1);
}

/** Connectors from one step, or into one step, may share a line: that reads correctly. */
const related = (e: FlowEdgeData, f: FlowEdgeData) =>
  e.source === f.source || e.target === f.target;

/** What a straight stretch at one place could run into. */
interface Track {
  /** Steps in the way, as stretches of the track. */
  blocks: [number, number][];
  /** Where other connectors cross it. */
  crossed: number[];
  /** Other connectors that run along it. */
  beside: [number, number][];
}

/**
 * What is where, filed by position both ways, so that looking along one line of a sheet of
 * hundreds of steps doesn't mean looking at all of them.
 */
class Places {
  private columns = new Map<number, Filed[]>();
  private rows = new Map<number, Filed[]>();

  add(rect: Rect, edge?: FlowEdgeData, members?: ReadonlySet<string>) {
    const item = { rect, edge, members };
    file(this.columns, rect.a1, rect.a2, item);
    file(this.rows, rect.b1, rect.b2, item);
  }
  /** Everything a line at `at` could meet or come close to. */
  near(at: number, along: boolean): Filed[] {
    return (along ? this.columns : this.rows).get(Math.floor(at / CELL)) ?? [];
  }
}

/** A step, a stretch of a connector, or a group with the steps in it. */
interface Filed {
  rect: Rect;
  edge: FlowEdgeData | undefined;
  members: ReadonlySet<string> | undefined;
}

/** A connector to or from a step in a group may cross that group. */
const mayCross = (members: ReadonlySet<string> | undefined, edge: FlowEdgeData) =>
  members !== undefined && (members.has(edge.source) || members.has(edge.target));

const CELL = 128;
function file(map: Map<number, Filed[]>, low: number, high: number, item: Filed) {
  const last = Math.floor((high + CLEARANCES[0]!) / CELL);
  for (let i = Math.floor((low - CLEARANCES[0]!) / CELL); i <= last; i++) {
    const cell = map.get(i);
    if (cell) cell.push(item);
    else map.set(i, [item]);
  }
}

interface Surroundings {
  places: Places;
  /** Places to pass between steps, in order. */
  lanes: number[];
  from: Rect;
  to: Rect;
  room: number;
  /** Go through other groups, when there is no way round them. */
  throughGroups: boolean;
}

/** Everything met by a line across the flow at `b`, or (`along`) one running with it at `a`. */
function trackAt(at: number, along: boolean, edge: FlowEdgeData, near: Surroundings): Track {
  const { places, from, to, room, throughGroups } = near;
  const track: Track = { blocks: [], crossed: [], beside: [] };
  for (const { rect, edge: other, members } of places.near(at, along)) {
    if (members && (throughGroups || mayCross(members, edge))) continue;
    const [low, high, start, end] = along
      ? [rect.a1, rect.a2, rect.b1, rect.b2]
      : [rect.b1, rect.b2, rect.a1, rect.a2];
    if (!other) {
      // The connector touches its own two steps, but may not run through them either.
      const space = rect === from || rect === to ? 0 : room;
      if (at > low - space && at < high + space) track.blocks.push([start - space, end + space]);
    } else if (related(other, edge)) continue;
    else if (start === end) {
      if (at > low && at < high) track.crossed.push(start);
    } else if (Math.abs(at - low) < APART) track.beside.push([start, end]);
  }
  return track;
}

/** What it costs to follow a track between two places. Infinity when a step is in the way. */
function costOf(track: Track, p: number, q: number): number {
  const low = Math.min(p, q);
  const high = Math.max(p, q);
  if (low === high) return 0;
  if (track.blocks.some(([start, end]) => low < end && high > start)) return Infinity;
  let cost = 0;
  for (const at of track.crossed) if (at > low && at < high) cost += CROSSING_COST;
  for (const [start, end] of track.beside)
    if (Math.min(high, end) - Math.max(low, start) > TOUCH) cost += OVERLAP_COST;
  return cost;
}

/** Every place to pass a step on either side, in order. */
function lanesBetween(boxes: Rect[]): number[] {
  const lanes = new Set<number>();
  for (const box of boxes) {
    for (const pass of PASSES) {
      lanes.add(Math.round(box.a1 - pass));
      lanes.add(Math.round(box.a2 + pass));
    }
  }
  return [...lanes].sort((a, b) => a - b);
}

/** Lanes by how far out of the way they are: the two ends, those between, then outward. */
function* nearestFirst(lanes: number[], start: number, end: number): Generator<number> {
  yield start;
  if (end !== start) yield end;
  const low = Math.min(start, end);
  const high = Math.max(start, end);
  let right = 0;
  for (let size = lanes.length; right < size;) {
    const mid = (right + size) >> 1;
    if (lanes[mid]! < low) right = mid + 1;
    else size = mid;
  }
  let left = right - 1;
  for (; right < lanes.length && lanes[right]! <= high; right++) yield lanes[right]!;
  while (left >= 0 || right < lanes.length) {
    const before = left >= 0 ? low - lanes[left]! : Infinity;
    const after = right < lanes.length ? lanes[right]! - high : Infinity;
    yield before <= after ? lanes[left--]! : lanes[right++]!;
  }
}

/** The cheapest clear way round: short, with few turns, not along or across others. */
function wayRound(edge: FlowEdgeData, near: Surroundings): Drawn | null {
  const { from, to } = near;
  const start = middle(from);
  const end = middle(to);
  const half = (from.b2 + to.b1) / 2;
  const roomy = to.b1 - from.b2 >= 2 * STUB;
  const first = trackAt(start, true, edge, near);
  const last = trackAt(end, true, edge, near);
  // Places to turn that can be reached at all, with what it costs to get there.
  const turns = (places: number[], stub: Track, edgeOfStep: number) =>
    [...(roomy ? [half] : []), ...places]
      .map((at) => ({
        at,
        cost: costOf(stub, edgeOfStep, at),
        track: trackAt(at, false, edge, near),
      }))
      .filter(({ cost }) => cost < Infinity);
  const outs = turns(
    TURNS.map((t) => from.b2 + t),
    first,
    from.b2,
  );
  const intos = turns(
    TURNS.map((t) => to.b1 - t),
    last,
    to.b1,
  );
  const reach = (lane: number) => Math.abs(lane - start) + Math.abs(lane - end);

  let best: Bends | null = null;
  let bestCost = Infinity;
  let since = 0;
  for (const lane of nearestFirst(near.lanes, start, end)) {
    if (reach(lane) >= bestCost || (best && ++since > ENOUGH)) break;
    const leave = outs
      .map((o) => ({ at: o.at, cost: o.cost + costOf(o.track, start, lane) }))
      .filter(({ cost }) => cost < Infinity);
    if (!leave.length) continue;
    const enter = intos
      .map((i) => ({ at: i.at, cost: i.cost + costOf(i.track, lane, end) }))
      .filter(({ cost }) => cost < Infinity);
    if (!enter.length) continue;
    // Not worth a closer look if even its cheapest turns cost more than what's been found.
    const least =
      reach(lane) + Math.min(...leave.map((o) => o.cost)) + Math.min(...enter.map((i) => i.cost));
    if (least >= bestCost) continue;
    const aside = Math.min(...[start, end].map((at) => Math.abs(lane - at) || Infinity));
    const side =
      (lane < Math.min(start, end) - ALIGNED ? FIRST_SIDE_COST : 0) +
      (aside < SMALL_STEP ? SMALL_STEP_COST : 0);
    const track = trackAt(lane, true, edge, near);
    const bends = (lane === start ? 0 : BEND_COST) + (lane === end ? 0 : BEND_COST);
    for (const out of leave) {
      for (const into of enter) {
        const cost =
          side +
          reach(lane) +
          Math.abs(into.at - out.at) +
          bends +
          (out.at === into.at ? 0 : BEND_COST) +
          (out.at - from.b2) / 8 +
          out.cost +
          into.cost;
        if (cost >= bestCost) continue;
        const total = cost + costOf(track, out.at, into.at);
        if (total >= bestCost) continue;
        bestCost = total;
        since = 0;
        best = { out: out.at, lane, into: into.at };
      }
    }
  }
  return best && { edge, parts: partsVia(from, to, best), bends: best };
}

const LABEL_HEIGHT = 20;
const labelWidth = (text: string) => Math.min(220, text.length * 7 + 16);
/** A group's title, at its top left (see .container-header). */
const TITLE_HEIGHT = 26;
const titleWidth = (text: string) => text.length * 7 + 28;

/** The other connectors that leave a line's step, and those that lead to the same one. */
interface Kin {
  leaving: Drawn[];
  arriving: Drawn[];
}

function byStep(drawn: Drawn[], end: 'source' | 'target'): Map<string, Drawn[]> {
  const lines = new Map<string, Drawn[]>();
  for (const line of drawn) {
    const found = lines.get(line.edge[end]);
    if (found) found.push(line);
    else lines.set(line.edge[end], [line]);
  }
  return lines;
}

/** Where a connector with no others beside it has its middle. The same as in edgeGeometry. */
const middleOf = (from: Rect, to: Rect, bends: Bends | undefined) =>
  bends
    ? { a: bends.lane, b: (bends.out + bends.into) / 2 }
    : { a: (middle(from) + middle(to)) / 2, b: (from.b2 + to.b1) / 2 };

/**
 * The middle of the part of a connector that is its own. Branches share the way out of their
 * step, so theirs is the middle of the stretch from where they part to the step they lead to.
 */
function usualPlace(
  line: Drawn,
  from: Rect,
  to: Rect,
  kin: Kin,
  down: boolean,
): { a: number; b: number } {
  const end = middle(to);
  const straight = !line.bends && Math.abs(middle(from) - end) <= ALIGNED;
  const wide = labelWidth(line.edge.label ?? '');
  const [along, across] = down ? [LABEL_HEIGHT, wide] : [wide, LABEL_HEIGHT];
  // A label as wide as a sidestep would hide it, and the line would seem broken.
  const hides = !line.bends && !straight && Math.abs(middle(from) - end) <= across;
  if (!kin.leaving.length && !hides && !(straight && kin.arriving.length))
    return middleOf(from, to, line.bends);
  const alongside = (others: Drawn[]) =>
    others.flatMap((d) => d.parts).filter((p) => p.a1 === p.a2 && Math.abs(p.a1 - end) < APART);
  let start = line.bends?.into ?? (from.b2 + to.b1) / 2;
  if (straight) {
    start = from.b2;
    for (const p of alongside(kin.leaving)) if (p.b1 === from.b2) start = Math.max(start, p.b2);
  }
  let stop = to.b1;
  for (const p of alongside(kin.arriving)) if (p.b2 === to.b1) stop = Math.min(stop, p.b1);
  const least = Math.min(along / 2 + ARROW, down ? LABEL_BEFORE_DOWN : LABEL_BEFORE_RIGHT);
  return { a: end, b: Math.min((start + stop) / 2, to.b1 - least) };
}

/**
 * Somewhere else on the connector's own line for its label, if the usual place is on a line that
 * another connector shares (there, "No" would seem to belong to the wrong one) or on the title of a
 * group, which it would hide.
 */
function labelPlace(
  line: Drawn,
  usual: { a: number; b: number },
  drawn: Drawn[],
  boxes: Rect[],
  titles: Rect[],
  taken: Rect[],
  down: boolean,
): { a: number; b: number } {
  const others = drawn.filter((d) => d !== line);
  const around = ({ a, b }: { a: number; b: number }, wide: number, tall: number): Rect => ({
    a1: a - wide / 2,
    a2: a + wide / 2,
    b1: b - tall / 2,
    b2: b + tall / 2,
  });
  const onOther = (area: Rect) => others.some((d) => d.parts.some((p) => covers(p, area, 0)));
  const width = labelWidth(line.edge.label ?? '');
  const [wide, tall] = down ? [width, LABEL_HEIGHT] : [LABEL_HEIGHT, width];
  const ownsUsual = !line.facing && line.parts.some((p) => covers(p, around(usual, 2, 2), 0));
  // Where another connector joins just here, the label would cover the join.
  const joins = others.some(
    (d) =>
      d.edge.target === line.edge.target &&
      d.parts.some((p) => covers(p, around(usual, 4, tall), 0)),
  );
  const onTitle = (area: Rect) => titles.some((t) => covers(area, t, 2));
  if (ownsUsual && !joins && !onOther(around(usual, 4, 4)) && !onTitle(around(usual, wide, tall))) {
    taken.push(around(usual, wide, tall));
    return usual;
  }
  // Longest stretches first, each tried in the middle and then nearer its ends.
  const size = (p: Rect) => p.a2 - p.a1 + p.b2 - p.b1;
  for (const part of [...line.parts].sort((p, q) => size(q) - size(p))) {
    for (const at of [0.5, 0.35, 0.65, 0.2, 0.8, 0.1, 0.9]) {
      const point = {
        a: part.a1 + (part.a2 - part.a1) * at,
        b: part.b1 + (part.b2 - part.b1) * at,
      };
      const area = around(point, wide, tall);
      if (onOther(area) || onTitle(area) || boxes.some((b) => covers(area, b, 2))) continue;
      if (taken.some((t) => covers(area, t, 2))) continue;
      taken.push(area);
      return point;
    }
  }
  if (line.facing) {
    // Its usual place is elsewhere, so better a crowded middle than off the line.
    const [part] = [...line.parts].sort((p, q) => size(q) - size(p));
    if (part) return { a: (part.a1 + part.a2) / 2, b: (part.b1 + part.b2) / 2 };
  }
  return usual;
}

/**
 * The groups among these nodes that are drawn open, at `rects`, for `routeEdges`. Swimlanes
 * aren't among them: a flow is meant to cross those.
 */
export function groupBoxes(
  nodes: readonly FlowNodeData[],
  rects: ReadonlyMap<string, Box>,
): GroupBox[] {
  const steps = new Map<string, Set<string>>();
  for (const { id, parentId } of nodes) {
    if (parentId) steps.set(parentId, (steps.get(parentId) ?? new Set()).add(id));
  }
  return nodes.flatMap((node) => {
    if (node.type !== 'container' || node.containerStyle === 'lane') return [];
    const box = rects.get(node.id);
    if (!box) return [];
    const title = {
      x: box.x,
      y: box.y,
      width: Math.min(box.width, titleWidth(node.label)),
      height: TITLE_HEIGHT,
    };
    return [{ box, title, steps: steps.get(node.id) ?? new Set<string>() }];
  });
}

/**
 * Routes for the connectors that need one. `boxes` holds the steps as drawn, by id, with closed
 * groups among them. Leave out lanes, which connectors may cross; open groups go in `groups`.
 */
export function routeEdges(
  edges: readonly FlowEdgeData[],
  boxes: ReadonlyMap<string, Box>,
  direction: LayoutDirection,
  groups: readonly GroupBox[] = [],
  /** On a Freeform sheet, a connector may use any side of a step. */
  anySide = false,
): Map<string, EdgeRoute> {
  const down = direction !== 'right';
  const rects = new Map([...boxes].map(([id, box]) => [id, toRect(box, down)]));
  const all = [...rects.values()];
  const places = new Places();
  for (const rect of all) places.add(rect);
  const groupRects = groups.map(({ box }) => toRect(box, down));
  groups.forEach(({ steps }, i) => places.add(groupRects[i]!, undefined, steps));
  const routes = new Map<string, EdgeRoute>();
  const drawn: Drawn[] = [];
  const draw = (line: Drawn) => {
    drawn.push(line);
    for (const part of line.parts) places.add(part, line.edge);
  };
  const blocked: { edge: FlowEdgeData; from: Rect; to: Rect }[] = [];
  /** Nothing in the way, and not along the line of another connector. */
  const clear = (parts: Rect[], { edge, from, to }: (typeof blocked)[number]) =>
    !parts.some((part) => {
      const along = part.a1 === part.a2;
      return places
        .near(along ? part.a1 : part.b1, along)
        .some(({ rect, edge: other, members }) => {
          if (other) return !related(other, edge) && shared(part, rect) > TOUCH;
          if (mayCross(members, edge)) return false;
          return rect !== from && rect !== to && covers(part, rect, GRAZE);
        });
    });

  for (const edge of edges) {
    const from = rects.get(edge.source);
    const to = rects.get(edge.target);
    if (!from || !to || from === to) continue;
    // Straight and curved connectors are the author's choice, and stay as they are.
    if ((edge.style?.shape ?? 'orthogonal') !== 'orthogonal') {
      const facing = anySide && facingWays(from, to, down)[0]?.facing;
      if (facing) routes.set(edge.id, { facing });
      continue;
    }
    const parts = plainParts(from, to);
    if (parts && clear(parts, { edge, from, to })) draw({ edge, parts });
    else blocked.push({ edge, from, to });
  }

  const lanes = blocked.length ? lanesBetween([...all, ...groupRects]) : [];
  // Short ones first: they have the fewest ways round.
  const span = ({ from, to }: { from: Rect; to: Rect }) =>
    Math.abs(middle(from) - middle(to)) + Math.abs(to.b1 - from.b2);
  for (const { edge, from, to } of blocked.sort((p, q) => span(p) - span(q))) {
    let found: Drawn | null = null;
    const short = anySide
      ? facingWays(from, to, down).find((way) => clear(way.parts, { edge, from, to }))
      : undefined;
    if (short) found = { edge, ...short };
    for (const throughGroups of groups.length ? [false, true] : [true]) {
      for (const room of CLEARANCES)
        found ??= wayRound(edge, { places, lanes, from, to, room, throughGroups });
    }
    if (found) draw(found);
    else {
      const parts = plainParts(from, to);
      if (parts) draw({ edge, parts });
    }
  }

  const leaving = byStep(drawn, 'source');
  const arriving = byStep(drawn, 'target');
  const titles = groups.flatMap(({ title }) => (title ? [toRect(title, down)] : []));
  const taken: Rect[] = [];
  for (const line of drawn) {
    const { source, target, label: text } = line.edge;
    const from = rects.get(source)!;
    const to = rects.get(target)!;
    const kin = {
      leaving: leaving.get(source)!.filter((d) => d !== line),
      arriving: arriving.get(target)!.filter((d) => d !== line),
    };
    const usual = usualPlace(line, from, to, kin, down);
    const place = text ? labelPlace(line, usual, drawn, all, titles, taken, down) : usual;
    const plain = middleOf(from, to, line.bends);
    // Without a label, a facing connector's toolbar goes by its middle, which edgeGeometry knows.
    const label =
      (line.facing && !text) || (!line.facing && place.a === plain.a && place.b === plain.b)
        ? null
        : place;
    if (!line.bends && !line.facing && !label) continue;
    routes.set(line.edge.id, {
      ...(line.bends ? { bends: line.bends } : {}),
      ...(line.facing ? { facing: line.facing } : {}),
      ...(label ? { label: down ? { x: label.a, y: label.b } : { x: label.b, y: label.a } } : {}),
    });
  }
  return routes;
}

/** Are these the same route? Lets a canvas keep the connectors that didn't change. */
export function sameRoute(a: EdgeRoute | undefined, b: EdgeRoute | undefined): boolean {
  return (
    a === b ||
    (!!a &&
      !!b &&
      a.bends?.out === b.bends?.out &&
      a.bends?.lane === b.bends?.lane &&
      a.bends?.into === b.bends?.into &&
      a.facing?.from === b.facing?.from &&
      a.facing?.to === b.facing?.to &&
      a.facing?.mid === b.facing?.mid &&
      a.label?.x === b.label?.x &&
      a.label?.y === b.label?.y)
  );
}
