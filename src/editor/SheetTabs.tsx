import { Ellipsis, Plus } from 'lucide-react';
import { useState } from 'react';
import { createSheet, newId, type SheetData } from '../format';
import { useEditor } from '../store/editorStore';
import { useUi } from '../store/uiStore';

/** Excel-style sheet tabs: click to switch, double-click to rename, drag to reorder, ⋯ for more. */
export function SheetTabs() {
  const sheets = useEditor((s) => s.doc?.file.sheets ?? []);
  const activeId = useEditor((s) => s.activeSheetId ?? s.doc?.file.sheets[0]?.id);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const store = useEditor.getState;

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
      title: `${sheet.title} (copy)`,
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
    <nav className="sheet-tabs" aria-label="Sheets">
      {sheets.map((sheet, index) => {
        const active = sheet.id === activeId;
        return (
          <div
            key={sheet.id}
            className={`tab${active ? ' active' : ''}${dragging === sheet.id ? ' dragging' : ''}`}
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
                onFocus={(e) => e.target.select()}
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
            {active && renaming !== sheet.id && (
              <button
                className="tab-more"
                aria-label={`More actions for ${sheet.title}`}
                onClick={() => setMenuFor(menuFor ? null : sheet.id)}
              >
                <Ellipsis size={14} aria-hidden />
              </button>
            )}
            {menuFor === sheet.id && (
              <ul className="tab-menu" role="menu" onMouseLeave={() => setMenuFor(null)}>
                {[
                  ['Rename', () => setRenaming(sheet.id)],
                  ['Sheet settings…', () => useUi.getState().set({ settingsOpen: 'sheet' })],
                  ['Duplicate', () => duplicate(sheet)],
                  ['Move left', () => move(sheet.id, Math.max(0, index - 1))],
                  ['Move right', () => move(sheet.id, Math.min(sheets.length - 1, index + 1))],
                  ['Delete', () => remove(sheet)],
                ].map(([label, action]) => (
                  <li key={label as string}>
                    <button
                      role="menuitem"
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
        From template…
      </button>
    </nav>
  );
}
