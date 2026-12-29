import { Ellipsis, Plus } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { createSheet, LIMITS, newId, type SheetData } from '../format';
import { useEditor } from '../store/editorStore';
import { useUi } from '../store/uiStore';
import { canvasHandle, focusCanvas } from './canvasHandle';
import { addOutlineText } from './commands';

/** Excel-style sheet tabs: click to switch, double-click to rename, drag to reorder, ⋯ for more. */
export function SheetTabs() {
  const sheets = useEditor((s) => s.doc?.file.sheets ?? []);
  const barsHidden = useUi((s) => s.barsHidden);
  const activeId = useEditor((s) => s.activeSheetId ?? s.doc?.file.sheets[0]?.id);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const store = useEditor.getState;
  const menu = useRef<HTMLUListElement>(null);

  // Start on the menu's first item, and close it on a click anywhere else.
  useEffect(() => {
    if (!menuFor) return;
    menu.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    const outside = (e: Event) => {
      const el = e.target as HTMLElement;
      if (!menu.current?.contains(el) && !el.closest?.('.tab-more')) setMenuFor(null);
    };
    document.addEventListener('pointerdown', outside, true);
    return () => document.removeEventListener('pointerdown', outside, true);
  }, [menuFor]);

  // With more sheets than fit, the one on screen keeps its tab in sight.
  const bar = useRef<HTMLElement>(null);
  useEffect(() => {
    bar.current
      ?.querySelector('.tab.active')
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [activeId]);

  function onMenuKey(e: React.KeyboardEvent) {
    const items = [
      ...(menu.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:not(:disabled)') ?? []),
    ];
    const at = items.indexOf(document.activeElement as HTMLElement);
    const focus = (to: number) => items[(to + items.length) % items.length]?.focus();
    if (e.key === 'ArrowDown') focus(at + 1);
    else if (e.key === 'ArrowUp') focus(at - 1);
    else if (e.key === 'Home') focus(0);
    else if (e.key === 'End') focus(-1);
    else if (e.key === 'Escape' || e.key === 'Tab') {
      const more = menu.current?.closest('.tab')?.querySelector<HTMLElement>('.tab-more');
      setMenuFor(null);
      more?.focus();
    } else return;
    e.preventDefault();
    e.stopPropagation();
  }

  function addSheet() {
    const sheet = createSheet(`Sheet ${sheets.length + 1}`);
    store().edit((f) => void f.sheets.push(sheet));
    store().setActiveSheet(sheet.id);
    setRenaming(sheet.id);
  }

  function duplicate(sheet: SheetData) {
    const copy: SheetData = {
      ...structuredClone(sheet),
      id: newId(),
      title: `${sheet.title.slice(0, LIMITS.sheetTitle - 7)} (copy)`,
    };
    store().edit((f) => {
      const index = f.sheets.findIndex((s) => s.id === sheet.id);
      f.sheets.splice(index + 1, 0, copy);
    });
    store().setActiveSheet(copy.id);
  }

  function remove(sheet: SheetData) {
    if (sheets.length <= 1) return;
    if (!window.confirm(`Delete the sheet "${sheet.title}"? You can undo this.`)) return;
    const index = sheets.findIndex((s) => s.id === sheet.id);
    const next = sheets[index + 1] ?? sheets[index - 1];
    store().edit((f) => {
      f.sheets = f.sheets.filter((s) => s.id !== sheet.id);
      // Links to the deleted sheet would make the file invalid.
      for (const s of f.sheets)
        for (const n of s.nodes) if (n.linkToSheetId === sheet.id) delete n.linkToSheetId;
    });
    if (next) store().setActiveSheet(next.id);
  }

  function move(fromId: string, toIndex: number) {
    store().edit((f) => {
      const from = f.sheets.findIndex((s) => s.id === fromId);
      if (from < 0 || from === toIndex) return;
      const [sheet] = f.sheets.splice(from, 1);
      f.sheets.splice(toIndex, 0, sheet!);
    });
  }

  return (
    <nav ref={bar} className="sheet-tabs" aria-label="Sheets">
      {sheets.map((sheet, index) => {
        const active = sheet.id === activeId;
        return (
          <div
            key={sheet.id}
            className={`tab${active ? ' active' : ''}${dragging === sheet.id ? ' dragging' : ''}`}
            onContextMenu={(e) => {
              if (renaming) return;
              e.preventDefault();
              store().setActiveSheet(sheet.id);
              setMenuFor(sheet.id);
            }}
            draggable={renaming !== sheet.id}
            onDragStart={(e) => {
              setDragging(sheet.id);
              e.dataTransfer.effectAllowed = 'move';
            }}
            onDragEnd={() => setDragging(null)}
            onDragOver={(e) => dragging && e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              if (dragging) move(dragging, index);
              setDragging(null);
            }}
          >
            {renaming === sheet.id ? (
              <input
                className="tab-rename"
                aria-label="Sheet name"
                autoFocus
                defaultValue={sheet.title}
                maxLength={LIMITS.sheetTitle}
                onFocus={(e) => e.target.select()}
                onPaste={(e) => {
                  // A new sheet opens on its name, but a list is meant for the sheet.
                  const text = e.clipboardData.getData('text/plain').trim();
                  if (!text.includes('\n') || sheet.nodes.length > 0) return;
                  e.preventDefault();
                  e.currentTarget.blur();
                  addOutlineText(text, canvasHandle()?.center() ?? { x: 0, y: 0 });
                  focusCanvas();
                }}
                onBlur={(e) => {
                  const title = e.target.value.trim();
                  if (title && title !== sheet.title)
                    store().edit((f) => void (f.sheets[index]!.title = title));
                  setRenaming(null);
                }}
                onKeyDown={(e) => {
                  e.stopPropagation();
                  if (e.key === 'Enter') e.currentTarget.blur();
                  if (e.key === 'Escape') {
                    e.currentTarget.value = sheet.title;
                    e.currentTarget.blur();
                  }
                }}
              />
            ) : (
              <button
                className="tab-name"
                aria-current={active ? 'page' : undefined}
                onClick={() => store().setActiveSheet(sheet.id)}
                onDoubleClick={() => setRenaming(sheet.id)}
                title="Double-click to rename, drag to reorder"
              >
                {sheet.title}
              </button>
            )}
            {active && !barsHidden && renaming !== sheet.id && (
              <button
                className="tab-more"
                aria-haspopup="menu"
                aria-expanded={menuFor === sheet.id}
                aria-label={`More actions for ${sheet.title}`}
                onClick={() => setMenuFor(menuFor ? null : sheet.id)}
              >
                <Ellipsis size={14} aria-hidden />
              </button>
            )}
            {menuFor === sheet.id && (
              <ul
                className="tab-menu"
                role="menu"
                aria-label={`Actions for ${sheet.title}`}
                ref={menu}
                onKeyDown={onMenuKey}
              >
                {[
                  ['Rename', () => setRenaming(sheet.id)],
                  ['Sheet settings…', () => useUi.getState().set({ settingsOpen: 'sheet' })],
                  ['Duplicate', () => duplicate(sheet)],
                  ['Move left', () => move(sheet.id, Math.max(0, index - 1))],
                  ['Move right', () => move(sheet.id, Math.min(sheets.length - 1, index + 1))],
                  ['Delete', () => remove(sheet)],
                ].map(([label, action]) => (
                  <li key={label as string} role="none">
                    <button
                      role="menuitem"
                      tabIndex={-1}
                      disabled={label === 'Delete' && sheets.length <= 1}
                      onClick={() => {
                        setMenuFor(null);
                        (action as () => void)();
                      }}
                    >
                      {label as string}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        );
      })}
      {!barsHidden && (
        <>
          <button
            className="tab add"
            aria-label="Add sheet"
            title="Add a blank sheet"
            onClick={addSheet}
          >
            <Plus size={15} aria-hidden />
          </button>
          <button
            className="tab from-template"
            onClick={() => useUi.getState().set({ templatesOpen: 'sheet' })}
          >
            New from template…
          </button>
        </>
      )}
    </nav>
  );
}
