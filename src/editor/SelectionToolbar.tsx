import { EdgeToolbar, NodeToolbar, Position } from '@xyflow/react';
import { ALargeSmall, Group, Link2, NotebookPen, Tag, Trash2, Ungroup } from 'lucide-react';
import { useLayoutEffect, useRef, type ReactNode } from 'react';
import type { FlowEdgeData, FlowNodeData, NodeType, PaletteColor } from '../format';
import { isContainer } from '../model/containers';
import { findNode } from '../model/graph';
import { defaultColor, nodeTypeInfo, paletteColors, paletteNames } from '../shared/theme';
import { modKey } from '../shared/useCanvasZoom';
import { useActiveSheet, useEditor } from '../store/editorStore';
import { useUi } from '../store/uiStore';
import { ActionPicker } from './ActionPicker';
import { Choice, ToolMenu } from './ToolMenu';
import {
  deleteSelection,
  groupSelection,
  linkTitleFor,
  linkToNewSheet,
  openDetails,
  openLinkedSheet,
  setColorOfSelection,
  setLineOfSelection,
  setLinkOf,
  setShapeOfSelection,
  setTextSizeOfSelection,
  setTypeOfSelection,
  startEditingEdge,
  ungroupSelection,
} from './commands';

const shapes: NodeType[] = ['process', 'decision', 'terminal', 'note'];
const hubspot: NodeType[] = [
  'hubspot.trigger',
  'hubspot.action',
  'hubspot.branch',
  'hubspot.delay',
  'hubspot.goal',
  'hubspot.end',
];

/** Toolbar icon size, in pixels. */
const ICON = 16;

const TOOLS = ':scope > [data-tool] > button, :scope > button';

/** Back to the canvas, e.g. after Escape in the toolbar. */
function focusCanvas() {
  document.querySelector<HTMLElement>('.react-flow')?.focus();
}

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
 * Floats just above the selected steps: everything about how they look, without a trip to
 * the side panel. Works for one step or many.
 */
export function StepToolbar() {
  const sheet = useActiveSheet();
  const selection = useEditor((s) => s.selection);
  const editing = useEditor((s) => s.editing !== null);
  const menuOpen = useUi((s) => s.contextMenu !== null || s.typeMenuOpen);
  const sheets = useEditor((s) => s.doc?.file.sheets ?? []);
  if (!sheet || editing || menuOpen || selection.nodes.length === 0) return null;
  const nodes = selection.nodes
    .map((id) => findNode(sheet, id))
    .filter((n): n is FlowNodeData => !!n);
  if (nodes.length === 0) return null;

  const steps = nodes.filter((n) => !isContainer(n));
  const one = nodes.length === 1 ? nodes[0]! : undefined;
  const hasContainer = steps.length < nodes.length;
  const type = steps.length ? shared(steps, (n) => n.type) : undefined;
  const color = shared(nodes, (n) => n.style?.color ?? defaultColor(n.type));
  const large = steps.length > 0 && steps.every((n) => n.style?.textSize === 'large');
  const groups = (sheet.kind === 'hubspotWorkflow' ? [hubspot, shapes] : [shapes, hubspot]).map(
    (types) => ({ name: nodeTypeInfo[types[0]!].group, types }),
  );

  return (
    <NodeToolbar
      nodeId={nodes.map((n) => n.id)}
      isVisible
      position={Position.Top}
      offset={30}
      className="toolbar-anchor"
    >
      <Toolbar label={one ? 'Step' : `${nodes.length} selected`}>
        {steps.length > 0 && (
          <ToolMenu
            name="Type"
            title={`Type: ${type ? nodeTypeInfo[type].label : 'Mixed'}`}
            label={type ? nodeTypeInfo[type].label : 'Mixed'}
          >
            {(close) =>
              groups.map((group) => (
                <div key={group.name} role="group" aria-label={group.name}>
                  <div className="menu-heading" aria-hidden>
                    {group.name}
                  </div>
                  {group.types.map((t) => (
                    <Choice
                      key={t}
                      checked={t === type}
                      label={nodeTypeInfo[t].label}
                      onSelect={() => {
                        setTypeOfSelection(t);
                        close();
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
                  }}
                />
              ))}
            </div>
          )}
        </ToolMenu>
        {steps.length > 0 && (
          <button
            aria-pressed={large}
            title="Large text"
            tabIndex={-1}
            onClick={() => setTextSizeOfSelection(!large)}
          >
            <ALargeSmall size={ICON} aria-hidden />
            <span className="sr-only">Large text</span>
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
            aria-label="Details"
            tabIndex={-1}
            className={one.details || one.hubspot ? 'on' : undefined}
            onClick={openDetails}
          >
            <NotebookPen size={ICON} aria-hidden />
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
    </NodeToolbar>
  );
}

/** Floats at the middle of the selected connector: its label, line and shape. */
export function ConnectorToolbar({ edge, x, y }: { edge: FlowEdgeData; x: number; y: number }) {
  const only = useEditor(
    (s) =>
      s.editing === null &&
      s.selection.nodes.length === 0 &&
      s.selection.edges.length === 1 &&
      s.selection.edges[0] === edge.id,
  );
  const menuOpen = useUi((s) => s.contextMenu !== null);
  const line = edge.style?.line ?? 'solid';
  const shape = edge.style?.shape ?? 'orthogonal';
  const lines = { solid: 'Solid', dashed: 'Dashed', dotted: 'Dotted' } as const;
  const shapeNames = {
    orthogonal: 'Right angles',
    straight: 'Straight',
    curved: 'Curved',
  } as const;
  if (!only || menuOpen) return null;
  return (
    <EdgeToolbar edgeId={edge.id} x={x} y={y - 26} isVisible alignY="bottom">
      <Toolbar label="Connector">
        <button title="Edit label (F2)" tabIndex={-1} onClick={() => startEditingEdge(edge.id)}>
          <Tag size={ICON} aria-hidden />
          {edge.label ? 'Edit label' : 'Add label'}
        </button>
        <ToolMenu name="Line" title={`Line: ${lines[line]}`} label={lines[line]}>
          {(close) =>
            (Object.keys(lines) as (keyof typeof lines)[]).map((l) => (
              <Choice
                key={l}
                checked={l === line}
                label={lines[l]}
                onSelect={() => {
                  setLineOfSelection(l);
                  close();
                }}
              />
            ))
          }
        </ToolMenu>
        <ToolMenu name="Shape" title={`Shape: ${shapeNames[shape]}`} label={shapeNames[shape]}>
          {(close) =>
            (Object.keys(shapeNames) as (keyof typeof shapeNames)[]).map((k) => (
              <Choice
                key={k}
                checked={k === shape}
                label={shapeNames[k]}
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
    </EdgeToolbar>
  );
}
