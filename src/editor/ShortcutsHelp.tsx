import { X } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { replaceKeys } from '../shared/useCanvasZoom';
import { useUi } from '../store/uiStore';

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
const mod = isMac ? '⌘' : 'Ctrl';

const groups: { name: string; shortcuts: [string, string][] }[] = [
  {
    name: 'Build',
    shortcuts: [
      ['Enter', 'Add the next step (or the first one). After a decision: Yes and No'],
      ['Tab', 'Add a branch from the selected step; again for one more'],
      [`${mod}+arrow`, 'Add a connected step in that direction'],
      ['Enter (on a group)', 'Add a step inside it'],
      ['A label ending in ?', 'Makes the step a decision with Yes and No'],
      ['Paste a list', 'Each line becomes the next step; lines under a question are its branches'],
    ],
  },
  {
    name: 'Label',
    shortcuts: [
      ['F2 or double-click', 'Edit the label'],
      ['Type any letter', 'Replace the selected step’s label'],
      ['Enter', 'Finish editing'],
      ['Shift+Enter', 'New line'],
      ['Tab', 'Next ___ blank, or finish and add the next step'],
      ['Esc', 'Cancel'],
    ],
  },
  {
    name: 'Change',
    shortcuts: [
      ['/', 'Change the type of the selected steps'],
      ['Alt+Enter', 'Write the selected step’s notes; again to close the panel'],
      ['Arrow keys', 'Move the selected steps, with Auto-arrange off'],
      ['Delete', 'Delete the selection'],
      [`${mod}+D, or ${isMac ? '⌥' : 'Alt'}+drag`, 'Duplicate'],
      [`${mod}+C / ${mod}+X / ${mod}+V`, 'Copy / cut / paste (works between files)'],
      [`${mod}+Shift+C`, 'Copy the selected steps, or the sheet, as a picture'],
      ['Paste a web link', 'Puts it on the selected step'],
      [`${mod}+G / ${mod}+Shift+G`, 'Group / ungroup'],
      [`${mod}+Z / ${mod}+Shift+Z`, 'Undo / redo'],
    ],
  },
  {
    name: 'Select',
    shortcuts: [
      ['Arrow keys', 'Go from step to step (Shift+arrows with Auto-arrange off)'],
      ['Shift+Tab', 'Select the step before'],
      [`Shift+click or ${mod}+click`, 'Add a step to the selection'],
      ['Shift+drag on empty space', 'Select an area (a plain drag does while “Select” is on)'],
      [`${mod}+A`, 'Select everything'],
      ['Right-click a step', 'Select its whole workflow, to copy or rename it'],
      ['Esc', 'Go from the notes back to the canvas, then clear the selection'],
    ],
  },
  {
    name: 'Move around',
    shortcuts: [
      ['Scroll, or drag on empty space', 'Move around (Space+drag works anywhere)'],
      [`${mod}+scroll or pinch`, 'Zoom'],
      [`${mod}+= / ${mod}+−`, 'Zoom in / out'],
      [`${mod}+0`, 'Zoom to 100%'],
      ['Shift+1 / Shift+2', 'Fit the whole sheet / the selection'],
      [`${isMac ? '⌥' : 'Alt'}+↓ / ${isMac ? '⌥' : 'Alt'}+↑`, 'Next / previous sheet'],
      [`${mod}+K`, 'Go to a sheet by name'],
      [`${mod}+.`, 'Collapse or expand the branch after the selected step'],
      [`${mod}+F`, 'Find steps on every sheet'],
      [replaceKeys, 'Find and replace in the selected steps, or on every sheet'],
    ],
  },
  {
    name: 'Workbook and menus',
    shortcuts: [
      [`${mod}+S / ${mod}+Shift+S`, 'Save / save as'],
      [`${mod}+O`, 'Open a workbook (or drop its file on the window)'],
      ['Right-click', 'Actions for a step, connector or the canvas'],
      [`${mod}+\\`, 'Hide the menus and bars while sharing your screen, or show them'],
      ['F10', 'Go to the menu bar (File, Edit, View…)'],
      ['Esc (in a menu)', 'Back to the canvas'],
      ['?', 'Show or hide this list'],
    ],
  },
];

export function ShortcutsHelp() {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
    dialog.current?.querySelector('h2')?.focus();
  }, []);
  return (
    <dialog
      ref={dialog}
      className="shortcuts"
      onClose={() => useUi.getState().set({ shortcutsOpen: false })}
      aria-label="Keyboard shortcuts"
    >
      <div className="shortcuts-head">
        {/* Focus starts here, so the list opens at its top. */}
        <h2 tabIndex={-1}>Keyboard shortcuts</h2>
        <button className="icon-button" aria-label="Close" onClick={() => dialog.current?.close()}>
          <X size={18} aria-hidden />
        </button>
      </div>
      <div className="shortcuts-groups">
        {groups.map((group) => (
          <section key={group.name}>
            <h3 id={`shortcuts-${group.name.replaceAll(' ', '-')}`}>{group.name}</h3>
            <table aria-labelledby={`shortcuts-${group.name.replaceAll(' ', '-')}`}>
              <tbody>
                {group.shortcuts.map(([keys, what]) => (
                  <tr key={keys}>
                    <th>
                      <kbd>{keys}</kbd>
                    </th>
                    <td>{what}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        ))}
      </div>
    </dialog>
  );
}
