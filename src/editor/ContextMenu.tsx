import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';
import type { PaletteColor } from '../format';
import { collapsibleSteps } from '../model/branches';
import { isContainer } from '../model/containers';
import { findNode } from '../model/graph';
import { arrowsOf } from '../shared/edgeGeometry';
import { typeIcon, type IconName } from '../shared/iconPaths';
import { Icon } from '../shared/icons';
import { stepTypeGroups } from '../shared/stepTypes';
import { defaultColor, nodeTypeInfo, paletteColors, paletteNames } from '../shared/theme';
import { modKey, type CanvasZoom } from '../shared/useCanvasZoom';
import { getCollapsed, useActiveSheet, useEditor } from '../store/editorStore';
import { useUi, type ContextMenuState } from '../store/uiStore';
import {
  addConnectedAt,
  addBranchOfSelection,
  addChildOfSelection,
  addFreeNode,
  separateFlowLabel,
  startSeparateFlow,
  branchAction,
  canFlip,
  canSelectWorkflow,
  collapseAll,
  copySelectionToClipboard,
  deleteSelection,
  duplicateSelection,
  expandAll,
  boxFlow,
  flipConnector,
  flowToBox,
  groupSelection,
  insertOnConnector,
  linkToNewSheet,
  openDetails,
  openLinkedSheet,
  pasteFromClipboard,
  selectAll,
  selectWorkflow,
  setArrowsOfSelection,
  setColorOfSelection,
  setLineOfSelection,
  startEditingEdge,
  startEditingNode,
  tidyUp,
  toggleBranches,
  ungroupSelection,
} from './commands';
import { LinePreview } from './LinePreview';
import { arrowNames, keysOf, lineNames } from './lineNames';
import { Choice } from './ToolMenu';
import { copyPicture } from './copyPicture';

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
  icon,
}: {
  label: string;
  keys?: string;
  onSelect: () => unknown;
  danger?: boolean;
  icon?: IconName | null;
}) {
  return (
    <button
      role="menuitem"
      className={danger ? 'danger' : undefined}
      onClick={run(onSelect)}
      aria-keyshortcuts={keys}
      tabIndex={-1}
    >
      {icon && <Icon name={icon} />}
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
  const branch = menu.kind === 'node' ? branchAction(nodes) : null;
  const hasContainer = nodes.some((id) => isContainer(findNode(sheet, id)));
  const collapsed = getCollapsed();
  const canCollapse = collapsibleSteps(sheet).size > collapsed.size;
  let content: ReactNode;

  if (menu.kind === 'add') {
    const from = menu.from;
    content = (
      <>
        {stepTypeGroups(sheet.kind).map((group) => (
          <div key={group.name} role="group" aria-label={group.name} data-group={group.name}>
            <div className="menu-heading" aria-hidden>
              {group.name}
            </div>
            {group.types.map((type) => (
              <Item
                key={type}
                icon={typeIcon(type)}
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
        {sheet.nodes.length > 0 && (
          <Item label={separateFlowLabel(sheet.kind)} onSelect={() => startSeparateFlow(menu.at)} />
        )}
        <Item label="Paste" keys={`${modKey}+V`} onSelect={() => pasteFromClipboard(menu.at)} />
        {sheet.nodes.length > 0 && (
          <Item label="Copy sheet as picture" keys={`${modKey}+Shift+C`} onSelect={copyPicture} />
        )}
        <Separator />
        <Item label="Select all" keys={`${modKey}+A`} onSelect={selectAll} />
        <Item label="Tidy up the whole sheet" onSelect={tidyUp} />
        <Item label="Fit the whole sheet" keys="Shift+1" onSelect={() => zoom.fitAll()} />
        {(canCollapse || collapsed.size > 0) && <Separator />}
        {canCollapse && <Item label="Collapse all branches" onSelect={collapseAll} />}
        {collapsed.size > 0 && <Item label="Expand all branches" onSelect={expandAll} />}
      </>
    );
  } else if (menu.kind === 'edge') {
    const edgeId = selection.edges[0];
    const edge = sheet.edges.find((e) => e.id === edgeId);
    const line = edge?.style?.line ?? 'solid';
    const arrows = arrowsOf(edge);
    const edgeCount = selection.edges.length;
    content = (
      <>
        {edgeId && selection.edges.length === 1 && (
          <>
            <Item label="Add step here" onSelect={() => insertOnConnector(edgeId)} />
            <Item label="Edit label" keys="F2" onSelect={() => startEditingEdge(edgeId)} />
          </>
        )}
        {edge && edgeCount === 1 && canFlip(sheet, edge) && (
          <Item label="Flip direction" onSelect={() => flipConnector(edge.id)} />
        )}
        <Separator />
        <div role="group" aria-label="Line style">
          {keysOf(lineNames).map((l) => (
            <Choice
              key={l}
              checked={line === l}
              label={`${lineNames[l]} line`}
              picture={<LinePreview line={l} />}
              onSelect={run(() => setLineOfSelection(l))}
            />
          ))}
        </div>
        <Separator />
        <div role="group" aria-label="Arrow">
          {keysOf(arrowNames).map((a) => (
            <Choice
              key={a}
              checked={arrows === a}
              label={arrowNames[a]}
              picture={<LinePreview arrows={a} />}
              onSelect={run(() => setArrowsOfSelection(a))}
            />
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
        {one && <Item label="Notes and details" keys="Alt+Enter" onSelect={openDetails} />}
        {one && !isContainer(one) && (
          <>
            <Item label="Add next step" keys="Enter" onSelect={() => addChildOfSelection()} />
            <Item label="Add decision after" onSelect={() => addChildOfSelection('decision')} />
            <Item label="Add a branch" keys="Tab" onSelect={addBranchOfSelection} />
          </>
        )}
        {branch && (
          <>
            <Separator />
            <Item
              label={branch === 'expand' ? 'Expand branch' : 'Collapse branch'}
              keys={`${modKey}+.`}
              onSelect={() => toggleBranches()}
            />
          </>
        )}
        <Separator />
        <Item
          label="Change step type…"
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
            {one && flowToBox(sheet, one.id) && (
              <Item label="Box the whole flow" onSelect={boxFlow} />
            )}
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
        {canSelectWorkflow() && <Item label="Select whole workflow" onSelect={selectWorkflow} />}
        <Item label="Copy" keys={`${modKey}+C`} onSelect={copySelectionToClipboard} />
        <Item label="Copy as picture" keys={`${modKey}+Shift+C`} onSelect={copyPicture} />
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
      className={`context-menu${menu.kind === 'add' ? ' step-types' : ''}`}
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
