import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';
import type { NodeType, PaletteColor, SheetKind } from '../format';
import { isContainer } from '../model/containers';
import { findNode } from '../model/graph';
import { defaultColor, nodeTypeInfo, paletteColors, paletteNames } from '../shared/theme';
import { modKey, type CanvasZoom } from '../shared/useCanvasZoom';
import { useActiveSheet, useEditor } from '../store/editorStore';
import { useUi, type ContextMenuState } from '../store/uiStore';
import {
  addConnectedAt,
  addChildOfSelection,
  addFreeNode,
  addSiblingOfSelection,
  copySelectionToClipboard,
  deleteSelection,
  duplicateSelection,
  groupSelection,
  linkToNewSheet,
  openDetails,
  openLinkedSheet,
  pasteFromClipboard,
  selectAll,
  setColorOfSelection,
  setLineOfSelection,
  startEditingEdge,
  startEditingNode,
  tidyUp,
  ungroupSelection,
} from './commands';

const close = () => useUi.getState().set({ contextMenu: null });

/** Close the menu, then act, so focus and new label editors aren't fighting the menu. */
function run(action: () => unknown) {
  return () => {
    close();
    void action();
  };
}

function Item({
  label,
  keys,
  onSelect,
  danger,
}: {
  label: string;
  keys?: string;
  onSelect: () => unknown;
  danger?: boolean;
}) {
  return (
    <button
      role="menuitem"
      className={danger ? 'danger' : undefined}
      onClick={run(onSelect)}
      aria-keyshortcuts={keys}
      tabIndex={-1}
    >
      <span>{label}</span>
      {keys && (
        <kbd className="menu-key" aria-hidden>
          {keys}
        </kbd>
      )}
    </button>
  );
}

const Separator = () => <div role="separator" className="menu-separator" />;

const shapes: NodeType[] = ['process', 'decision', 'terminal', 'note'];
const hubspot: NodeType[] = [
  'hubspot.action',
  'hubspot.branch',
  'hubspot.delay',
  'hubspot.goal',
  'hubspot.end',
];

/** The picker's choices, the sheet's own kit first. */
function pickerGroups(kind: SheetKind): { name: string; types: NodeType[] }[] {
  const general = { name: 'Shapes', types: shapes };
  const kit = { name: 'HubSpot', types: hubspot };
  return kind === 'hubspotWorkflow' ? [kit, general] : [general, kit];
}

/** The right-click menu for steps, connectors and empty canvas. */
export function CanvasContextMenu({ menu, zoom }: { menu: ContextMenuState; zoom: CanvasZoom }) {
  const ref = useRef<HTMLDivElement>(null);
  const sheet = useActiveSheet();
  const selection = useEditor((s) => s.selection);

  // Keep the menu on screen, and start keyboard use on its first item.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const { width, height } = el.getBoundingClientRect();
    el.style.left = `${Math.max(4, Math.min(menu.x, window.innerWidth - width - 4))}px`;
    el.style.top = `${Math.max(4, Math.min(menu.y, window.innerHeight - height - 4))}px`;
    el.querySelector<HTMLElement>('[role^="menuitem"]')?.focus();
  }, [menu]);

  // A click or scroll anywhere else closes it.
  useEffect(() => {
    const outside = (e: Event) => {
      if (!ref.current?.contains(e.target as Node)) close();
    };
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('wheel', outside, true);
    window.addEventListener('blur', close);
    window.addEventListener('resize', close);
    return () => {
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('wheel', outside, true);
      window.removeEventListener('blur', close);
      window.removeEventListener('resize', close);
    };
  }, []);

  function onKeyDown(e: React.KeyboardEvent) {
    e.stopPropagation();
    const items = [...(ref.current?.querySelectorAll<HTMLElement>('[role^="menuitem"]') ?? [])];
    const at = items.indexOf(document.activeElement as HTMLElement);
    const move = (to: number) => items[(to + items.length) % items.length]?.focus();
    if (e.key === 'ArrowDown') move(at + 1);
    else if (e.key === 'ArrowUp') move(at - 1);
    else if (e.key === 'Home') move(0);
    else if (e.key === 'End') move(items.length - 1);
    else if (e.key === 'Escape' || e.key === 'Tab') close();
    else return;
    e.preventDefault();
  }

  if (!sheet) return null;
  const nodes = selection.nodes;
  const one = nodes.length === 1 ? findNode(sheet, nodes[0]!) : undefined;
  const hasContainer = nodes.some((id) => isContainer(findNode(sheet, id)));
  let content: ReactNode;

  if (menu.kind === 'add') {
    const from = menu.from;
    content = (
      <>
        {pickerGroups(sheet.kind).map((group, i) => (
          <div key={group.name} role="group" aria-label={group.name}>
            {i > 0 && <Separator />}
            <div className="menu-heading" aria-hidden>
              {group.name}
            </div>
            {group.types.map((type) => (
              <Item
                key={type}
                label={nodeTypeInfo[type].label}
                onSelect={() => from && addConnectedAt(from, type, menu.at)}
              />
            ))}
          </div>
        ))}
      </>
    );
  } else if (menu.kind === 'pane') {
    content = (
      <>
        <Item label="Add step here" onSelect={() => addFreeNode(menu.at)} />
        <Item label="Add decision here" onSelect={() => addFreeNode(menu.at, 'decision')} />
        <Item label="Paste" keys={`${modKey}+V`} onSelect={() => pasteFromClipboard(menu.at)} />
        <Separator />
        <Item label="Select all" keys={`${modKey}+A`} onSelect={selectAll} />
        <Item label="Tidy up" onSelect={tidyUp} />
        <Item label="Fit to screen" keys="Shift+1" onSelect={() => zoom.fitAll()} />
      </>
    );
  } else if (menu.kind === 'edge') {
    const edgeId = selection.edges[0];
    const edge = sheet.edges.find((e) => e.id === edgeId);
    const line = edge?.style?.line ?? 'solid';
    content = (
      <>
        {edgeId && selection.edges.length === 1 && (
          <Item label="Edit label" keys="F2" onSelect={() => startEditingEdge(edgeId)} />
        )}
        <div role="group" aria-label="Line style">
          {(['solid', 'dashed', 'dotted'] as const).map((style) => (
            <button
              key={style}
              role="menuitemradio"
              aria-checked={line === style}
              tabIndex={-1}
              onClick={run(() => setLineOfSelection(style))}
            >
              <span>
                <span className="menu-check" aria-hidden>
                  {line === style ? '✓' : ''}
                </span>
                {style[0]!.toUpperCase() + style.slice(1)} line
              </span>
            </button>
          ))}
        </div>
        <Separator />
        <Item label="Delete" keys="Delete" onSelect={deleteSelection} danger />
      </>
    );
  } else {
    const color: PaletteColor | undefined = one
      ? (one.style?.color ?? defaultColor(one.type))
      : undefined;
    content = (
      <>
        {one && (
          <Item
            label={isContainer(one) ? 'Rename' : 'Edit label'}
            keys="F2"
            onSelect={() => startEditingNode(one.id)}
          />
        )}
        {one && <Item label="Details…" keys="Alt+Enter" onSelect={openDetails} />}
        {one && !isContainer(one) && (
          <>
            <Item label="Add next step" keys="Enter" onSelect={() => addChildOfSelection()} />
            <Item label="Add decision after" onSelect={() => addChildOfSelection('decision')} />
            <Item label="Add a branch beside" keys="Tab" onSelect={addSiblingOfSelection} />
          </>
        )}
        <Separator />
        <Item
          label="Change type…"
          keys="/"
          onSelect={() => useUi.getState().set({ typeMenuOpen: true })}
        />
        <div role="group" aria-label="Color" className="menu-swatches">
          {paletteColors.map((c) => (
            <button
              key={c}
              role="menuitemradio"
              aria-checked={c === color}
              aria-label={paletteNames[c]}
              title={paletteNames[c]}
              tabIndex={-1}
              className={`swatch color-${c}${c === color ? ' active' : ''}`}
              onClick={run(() => setColorOfSelection(c))}
            />
          ))}
        </div>
        <Separator />
        {hasContainer ? (
          <Item label="Ungroup" keys={`${modKey}+Shift+G`} onSelect={ungroupSelection} />
        ) : (
          <>
            <Item label="Group" keys={`${modKey}+G`} onSelect={() => groupSelection()} />
            <Item label="Put in a swimlane" onSelect={() => groupSelection('lane')} />
          </>
        )}
        {one &&
          !isContainer(one) &&
          (one.linkToSheetId ? (
            <Item label="Open linked sheet" onSelect={() => openLinkedSheet(one.id)} />
          ) : (
            <Item label="Link to a new sheet" onSelect={() => linkToNewSheet(one.id)} />
          ))}
        <Separator />
        <Item label="Copy" keys={`${modKey}+C`} onSelect={copySelectionToClipboard} />
        <Item label="Duplicate" keys={`${modKey}+D`} onSelect={duplicateSelection} />
        <Item label="Delete" keys="Delete" onSelect={deleteSelection} danger />
      </>
    );
  }

  const name =
    menu.kind === 'add'
      ? 'Add a step'
      : menu.kind === 'pane'
        ? 'Canvas'
        : menu.kind === 'edge'
          ? 'Connector'
          : nodes.length > 1
            ? `${nodes.length} steps`
            : 'Step';
  return (
    <div
      ref={ref}
      className="context-menu"
      role="menu"
      aria-label={menu.kind === 'add' ? name : `${name} actions`}
      style={{ left: menu.x, top: menu.y }}
      onKeyDown={onKeyDown}
      onContextMenu={(e) => e.preventDefault()}
    >
      {content}
    </div>
  );
}
