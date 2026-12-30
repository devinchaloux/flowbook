import { useViewportStore } from '@xyflow/react';
import {
  ALargeSmall,
  ArrowLeftRight,
  Group,
  Link2,
  NotebookPen,
  Plus,
  Tag,
  Trash2,
  Ungroup,
} from 'lucide-react';
import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import {
  stepKind,
  type FlowEdgeData,
  type FlowNodeData,
  type PaletteColor,
  type SheetData,
} from '../format';
import { containerRects, isContainer } from '../model/containers';
import { findNode } from '../model/graph';
import { typeIcon } from '../shared/iconPaths';
import { stepTypeGroups } from '../shared/stepTypes';
import { defaultColor, nodeTypeInfo, paletteColors, paletteNames } from '../shared/theme';
import { arrowsOf } from '../shared/edgeGeometry';
import { modKey } from '../shared/useCanvasZoom';
import { useActiveSheet, useEditor, useShownSheet } from '../store/editorStore';
import { useUi } from '../store/uiStore';
import { placeToolbar, type Box } from './toolbarPlacement';
import { ActionPicker } from './ActionPicker';
import { byPointer, focusCanvas } from './canvasHandle';
import { LinePreview } from './LinePreview';
import { arrowNames, keysOf, lineNames, shapeNames } from './lineNames';
import { Choice, ToolMenu } from './ToolMenu';
import {
  canFlip,
  commitEditing,
  deleteSelection,
  flipConnector,
  groupSelection,
  hasNotes,
  insertOnConnector,
  linkTitleFor,
  linkToNewSheet,
  openDetails,
  openLinkedSheet,
  resumeNaming,
  setArrowsOfSelection,
  setColorOfSelection,
  setLineOfSelection,
  setLinkOf,
  setShapeOfSelection,
  setTextSizeOfSelection,
  setTypeOfSelection,
  startEditingEdge,
  ungroupSelection,
} from './commands';

/** Toolbar icon size, in pixels. */
const ICON = 16;

const TOOLS = ':scope > [data-tool] > button, :scope > button';

/**
 * A toolbar: Left and Right move between its buttons (one Tab stop), Escape goes back to the
 * canvas.
 */
function Toolbar({ label, children }: { label: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  // One Tab stop: the first tool, unless another one already has the keyboard.
  useLayoutEffect(() => {
    const tools = ref.current?.querySelectorAll<HTMLElement>(TOOLS) ?? [];
    if (![...tools].some((t) => t.tabIndex === 0)) tools[0]?.setAttribute('tabindex', '0');
  });
  return (
    <div
      ref={ref}
      className="selection-toolbar"
      role="toolbar"
      aria-label={label}
      // While a label is being typed, a click finishes it. Not on the way down: the step
      // changes size then, and the toolbar moves from under the pointer.
      onMouseDownCapture={(e) => {
        if (useEditor.getState().editing) e.preventDefault();
      }}
      onClickCapture={() => void commitEditing()}
      onKeyDown={(e) => {
        const target = e.target as HTMLElement;
        if (target.closest('[role="menu"], [role="dialog"]')) return;
        const tools = [...e.currentTarget.querySelectorAll<HTMLElement>(TOOLS)];
        const at = tools.indexOf(target);
        const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
        if (step && at >= 0) {
          e.preventDefault();
          const next = tools[(at + step + tools.length) % tools.length]!;
          for (const t of tools) t.setAttribute('tabindex', t === next ? '0' : '-1');
          next.focus();
        } else if (e.key === 'Escape') {
          e.preventDefault();
          focusCanvas();
        }
      }}
    >
      {children}
    </div>
  );
}

/** One value shared by every step, or undefined when they differ. */
function shared<T>(nodes: FlowNodeData[], get: (n: FlowNodeData) => T): T | undefined {
  const first = get(nodes[0]!);
  return nodes.every((n) => get(n) === first) ? first : undefined;
}

/**
 * Keeps the toolbar beside the selected steps, where it covers nothing people are reading (see
 * placeToolbar), as they move, the view pans and zooms, or the canvas changes size.
 */
function SelectionAnchor({
  sheet,
  ids,
  middle,
  children,
}: {
  sheet: SheetData;
  /** The selected steps. */
  ids?: string[];
  /** Or the selected connector's middle, in the sheet's coordinates. */
  middle?: { x: number; y: number };
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const sizes = useEditor((s) => s.sizes);
  const transform = useViewportStore((s) => s.transform);
  const width = useViewportStore((s) => s.width);
  const height = useViewportStore((s) => s.height);

  useLayoutEffect(() => {
    const place = () => {
      const el = ref.current;
      const canvas = el?.closest('.canvas');
      if (!el || !canvas) return;
      const [x, y, zoom] = transform;
      const rects = containerRects(sheet, sizes);
      const selected = new Set(ids);
      const origin = canvas.getBoundingClientRect();
      const boxesOf = (selector: string) =>
        [...canvas.querySelectorAll(selector)]
          .map((e) => e.getBoundingClientRect())
          .filter((r) => r.width > 0 && r.height > 0)
          .map((r) => ({
            left: r.left - origin.left,
            top: r.top - origin.top,
            right: r.right - origin.left,
            bottom: r.bottom - origin.top,
          }));
      const targets: Box[] = [];
      const steps: Box[] = [];
      for (const node of sheet.nodes) {
        const chosen = selected.has(node.id);
        const rect = rects.get(node.id);
        const size = rect ?? sizes[node.id];
        // A group's box is mostly empty space: only its steps count as in the way.
        if (!size || (rect && !chosen)) continue;
        const at = rect ?? node.position;
        const left = at.x * zoom + x;
        const top = at.y * zoom + y;
        (chosen ? targets : steps).push({
          left,
          top,
          right: left + size.width * zoom,
          bottom: top + size.height * zoom,
        });
      }
      if (middle) {
        // Its label, or the point where one would go.
        const at = { x: middle.x * zoom + x, y: middle.y * zoom + y };
        const [label] = boxesOf('.edge-label.selected');
        targets.push(label ?? { left: at.x, top: at.y, right: at.x, bottom: at.y });
      }
      // Not measured yet: a new step takes a frame.
      el.style.visibility = targets.length ? 'visible' : 'hidden';
      if (!targets.length) return;
      const target = {
        left: Math.min(...targets.map((t) => t.left)),
        top: Math.min(...targets.map((t) => t.top)),
        right: Math.max(...targets.map((t) => t.right)),
        bottom: Math.max(...targets.map((t) => t.bottom)),
      };
      const spot = placeToolbar({
        target,
        connector: !!middle,
        size: { width: el.offsetWidth, height: el.offsetHeight },
        view: { width, height },
        zoom,
        steps,
        // A group's name is as much in the way as a connector's.
        labels: [...boxesOf('.edge-label'), ...boxesOf('.container-header')],
        panels: boxesOf('.react-flow__panel'),
      });
      el.style.visibility = spot ? 'visible' : 'hidden';
      if (spot) el.style.transform = `translate(${Math.round(spot.x)}px, ${Math.round(spot.y)}px)`;
    };
    place();
    // Again a frame later: connector labels follow their steps a moment after.
    const frame = requestAnimationFrame(place);
    return () => cancelAnimationFrame(frame);
  });

  return (
    <div ref={ref} className="step-toolbar">
      {children}
    </div>
  );
}

/**
 * Floats beside the selected steps: everything about how they look, without a trip to
 * the side panel. Works for one step or many.
 */
export function StepToolbar() {
  const sheet = useActiveSheet();
  const selection = useEditor((s) => s.selection);
  const menuOpen = useUi((s) => s.contextMenu !== null || s.typeMenuOpen);
  const sheets = useEditor((s) => s.doc?.file.sheets ?? []);
  // Drawn places: with branches collapsed, steps aren't where the sheet has them.
  const shown = useShownSheet(sheet);
  if (!sheet || !shown || menuOpen || selection.nodes.length === 0) return null;
  const nodes = selection.nodes
    .map((id) => findNode(sheet, id))
    .filter((n): n is FlowNodeData => !!n);
  if (nodes.length === 0) return null;

  const steps = nodes.filter((n) => !isContainer(n));
  const one = nodes.length === 1 ? nodes[0]! : undefined;
  const hasContainer = steps.length < nodes.length;
  const type = steps.length ? shared(steps, stepKind) : undefined;
  const color = shared(nodes, (n) => n.style?.color ?? defaultColor(n.type));
  const large = steps.length > 0 && steps.every((n) => n.style?.textSize === 'large');
  const groups = stepTypeGroups(sheet.kind);

  return (
    <SelectionAnchor sheet={shown.sheet} ids={nodes.map((n) => n.id)}>
      <Toolbar label={one ? 'Step' : `${nodes.length} selected`}>
        {steps.length > 0 && (
          <ToolMenu
            name="Type"
            title={`Type: ${type ? nodeTypeInfo[type].label : 'Mixed'}`}
            label={type ? nodeTypeInfo[type].label : 'Mixed'}
            menuClass="step-types"
          >
            {(close) =>
              groups.map((group) => (
                <div key={group.name} role="group" data-group={group.name} aria-label={group.name}>
                  <div className="menu-heading" aria-hidden>
                    {group.name}
                  </div>
                  {group.types.map((t) => (
                    <Choice
                      key={t}
                      checked={t === type}
                      label={nodeTypeInfo[t].label}
                      icon={typeIcon(t)}
                      onSelect={() => {
                        setTypeOfSelection(t);
                        close();
                        resumeNaming();
                      }}
                    />
                  ))}
                </div>
              ))
            }
          </ToolMenu>
        )}
        {one?.type === 'hubspot.action' && <ActionPicker node={one} />}
        <ToolMenu
          name="Color"
          title={`Color: ${color ? paletteNames[color] : 'Mixed'}`}
          label={<span className={`swatch-dot color-${color ?? 'neutral'}`} aria-hidden />}
        >
          {(close) => (
            <div className="menu-swatches">
              {paletteColors.map((c: PaletteColor) => (
                <button
                  key={c}
                  role="menuitemradio"
                  aria-checked={c === color}
                  aria-label={paletteNames[c]}
                  title={paletteNames[c]}
                  tabIndex={-1}
                  className={`swatch color-${c}${c === color ? ' active' : ''}`}
                  onClick={() => {
                    setColorOfSelection(c);
                    close();
                    resumeNaming();
                  }}
                />
              ))}
            </div>
          )}
        </ToolMenu>
        {steps.length > 0 && (
          <button
            aria-pressed={large}
            title={large ? 'Back to normal text' : 'Make the text larger'}
            aria-label="Large text"
            tabIndex={-1}
            onClick={(e) => {
              setTextSizeOfSelection(!large);
              if (byPointer(e)) focusCanvas();
              resumeNaming();
            }}
          >
            <ALargeSmall size={ICON} aria-hidden />
            Large
          </button>
        )}
        {one && !isContainer(one) && (
          <ToolMenu
            name="Link to sheet"
            title={
              one.linkToSheetId
                ? `Links to ${sheets.find((s) => s.id === one.linkToSheetId)?.title ?? 'a sheet'}`
                : 'Link to a sheet'
            }
            label={<Link2 size={ICON} aria-hidden />}
            className={one.linkToSheetId ? 'on' : undefined}
          >
            {(close) => (
              <>
                {one.linkToSheetId && (
                  <button
                    role="menuitem"
                    tabIndex={-1}
                    onClick={() => {
                      close();
                      openLinkedSheet(one.id);
                    }}
                  >
                    Open the linked sheet
                  </button>
                )}
                <Choice
                  checked={!one.linkToSheetId}
                  label="No link"
                  onSelect={() => {
                    setLinkOf(one.id, null);
                    close();
                  }}
                />
                {sheets
                  .filter((s) => s.id !== sheet.id)
                  .map((s) => (
                    <Choice
                      key={s.id}
                      checked={one.linkToSheetId === s.id}
                      label={s.title || 'Untitled sheet'}
                      onSelect={() => {
                        setLinkOf(one.id, s.id);
                        close();
                      }}
                    />
                  ))}
                <button
                  role="menuitem"
                  tabIndex={-1}
                  onClick={() => {
                    close();
                    linkToNewSheet(one.id);
                  }}
                >
                  New sheet “{linkTitleFor(one.label)}”
                </button>
              </>
            )}
          </ToolMenu>
        )}
        {one && (
          <button
            title="Notes and details (Alt+Enter)"
            aria-label="Notes and details"
            tabIndex={-1}
            className={hasNotes(one) ? 'on' : undefined}
            onClick={openDetails}
          >
            <NotebookPen size={ICON} aria-hidden />
            Notes
          </button>
        )}
        {hasContainer ? (
          <button
            title={`Ungroup (${modKey}+Shift+G)`}
            aria-label="Ungroup"
            tabIndex={-1}
            onClick={ungroupSelection}
          >
            <Ungroup size={ICON} aria-hidden />
          </button>
        ) : (
          <button
            title={`Group (${modKey}+G)`}
            aria-label="Group"
            tabIndex={-1}
            onClick={() => groupSelection()}
          >
            <Group size={ICON} aria-hidden />
          </button>
        )}
        <button
          title="Delete (Delete)"
          aria-label="Delete"
          tabIndex={-1}
          className="danger"
          onClick={deleteSelection}
        >
          <Trash2 size={ICON} aria-hidden />
        </button>
      </Toolbar>
    </SelectionAnchor>
  );
}

/** Floats beside the selected connector: its label, line, arrowheads and shape. */
export function ConnectorToolbar({ edge, x, y }: { edge: FlowEdgeData; x: number; y: number }) {
  const only = useEditor(
    (s) =>
      s.editing === null &&
      s.selection.nodes.length === 0 &&
      s.selection.edges.length === 1 &&
      s.selection.edges[0] === edge.id,
  );
  const sheet = useActiveSheet();
  const menuOpen = useUi((s) => s.contextMenu !== null);
  const line = edge.style?.line ?? 'solid';
  const shape = edge.style?.shape ?? 'orthogonal';
  const arrows = arrowsOf(edge);
  // Edges are drawn inside the panned and zoomed layer; the toolbar floats over the canvas.
  const canvas = only && !menuOpen ? document.querySelector('.canvas > .react-flow') : null;
  if (!canvas || !sheet) return null;
  return createPortal(
    <SelectionAnchor sheet={sheet} middle={{ x, y }}>
      <Toolbar label="Connector">
        <button
          title="Add a step on this connector"
          tabIndex={-1}
          onClick={() => insertOnConnector(edge.id)}
        >
          <Plus size={ICON} aria-hidden />
          Add step
        </button>
        <button title="Edit label (F2)" tabIndex={-1} onClick={() => startEditingEdge(edge.id)}>
          <Tag size={ICON} aria-hidden />
          {edge.label ? 'Edit label' : 'Add label'}
        </button>
        <ToolMenu
          name="Line"
          title={`Line: ${lineNames[line]}`}
          label={
            <>
              Line
              <LinePreview line={line} />
            </>
          }
        >
          {(close) =>
            keysOf(lineNames).map((l) => (
              <Choice
                key={l}
                checked={l === line}
                label={lineNames[l]}
                picture={<LinePreview line={l} />}
                onSelect={() => {
                  setLineOfSelection(l);
                  close();
                }}
              />
            ))
          }
        </ToolMenu>
        <ToolMenu
          name="Arrow"
          title={`Arrow: ${arrowNames[arrows]}`}
          label={
            <>
              Arrow
              <LinePreview arrows={arrows} />
            </>
          }
        >
          {(close) => (
            <>
              {keysOf(arrowNames).map((a) => (
                <Choice
                  key={a}
                  checked={a === arrows}
                  label={arrowNames[a]}
                  picture={<LinePreview arrows={a} />}
                  onSelect={() => {
                    setArrowsOfSelection(a);
                    close();
                  }}
                />
              ))}
              {canFlip(sheet, edge) && (
                <>
                  <div role="separator" className="menu-separator" />
                  <button
                    role="menuitem"
                    tabIndex={-1}
                    onClick={() => {
                      close();
                      flipConnector(edge.id);
                    }}
                  >
                    <span className="menu-check" aria-hidden />
                    <ArrowLeftRight size={ICON} className="flip" aria-hidden />
                    Flip direction
                  </button>
                </>
              )}
            </>
          )}
        </ToolMenu>
        <ToolMenu
          name="Shape"
          title={`Shape: ${shapeNames[shape]}`}
          label={
            <>
              Shape
              <LinePreview shape={shape} />
            </>
          }
        >
          {(close) =>
            keysOf(shapeNames).map((k) => (
              <Choice
                key={k}
                checked={k === shape}
                label={shapeNames[k]}
                picture={<LinePreview shape={k} />}
                onSelect={() => {
                  setShapeOfSelection(k);
                  close();
                }}
              />
            ))
          }
        </ToolMenu>
        <button
          title="Delete (Delete)"
          aria-label="Delete"
          tabIndex={-1}
          className="danger"
          onClick={deleteSelection}
        >
          <Trash2 size={ICON} aria-hidden />
        </button>
      </Toolbar>
    </SelectionAnchor>,
    canvas,
  );
}
