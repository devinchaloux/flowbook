import { useEffect, useRef } from 'react';
import { useUi } from '../store/uiStore';

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
const mod = isMac ? '⌘' : 'Ctrl';

const shortcuts: [string, string][] = [
  ['Enter', 'Add the next step (or the first one). After a decision: Yes and No'],
  ['Tab', 'Add a branch beside the selected step'],
  [`${mod}+arrow`, 'Add a connected step in that direction'],
  ['Shift+Tab', 'Select the step before'],
  ['Type any letter', 'Replace the selected step’s label'],
  ['F2 or double-click', 'Edit the label'],
  ['Enter (while editing)', 'Finish editing'],
  ['Tab (while editing)', 'Next ___ blank, or finish and add the next step'],
  ['Shift+Enter (while editing)', 'New line in the label'],
  ['Esc (while editing)', 'Cancel'],
  ['Arrow keys', 'Move between steps'],
  ['/', 'Change the type of the selected steps'],
  ['Delete', 'Delete the selection'],
  ['Alt+Enter', 'Notes and details of the selected step'],
  ['Esc', 'Close the details, then clear the selection'],
  [`${mod}+F`, 'Find steps on every sheet'],
  [`${mod}+Z / ${mod}+Shift+Z`, 'Undo / redo'],
  [`${mod}+C / ${mod}+X / ${mod}+V`, 'Copy / cut / paste (works between files)'],
  [`${mod}+D`, 'Duplicate'],
  [`${mod}+G`, 'Put the selected steps in a group'],
  [`${mod}+Shift+G`, 'Ungroup'],
  ['Enter (on a group)', 'Add a step inside it'],
  ['Paste a list', 'Each line becomes a step; indentation makes branches'],
  [`${mod}+A`, 'Select everything'],
  [`${mod}+S / ${mod}+Shift+S`, 'Save / save as'],
  [`${mod}+O`, 'Open a workbook'],
  ['F10', 'Go to the menu bar (File, Edit, View…)'],
  ['Drag on empty space', 'Select an area'],
  [`Shift+click or ${mod}+click`, 'Add a step to the selection'],
  ['Esc (in a menu or toolbar)', 'Back to the canvas'],
  ['Scroll, Space+drag or middle-drag', 'Move around'],
  [`${mod}+scroll or pinch`, 'Zoom'],
  [`${mod}+= / ${mod}+−`, 'Zoom in / out'],
  [`${mod}+0`, 'Zoom to 100%'],
  ['Shift+1 / Shift+2', 'Fit the whole sheet / the selection'],
  ['Right-click', 'Actions for a step, connector or the canvas'],
  ['A label ending in ?', 'Makes the step a decision with Yes and No'],
  ['?', 'Show or hide this list'],
];

export function ShortcutsHelp() {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => dialog.current?.showModal(), []);
  return (
    <dialog
      ref={dialog}
      className="shortcuts"
      onClose={() => useUi.getState().set({ shortcutsOpen: false })}
      aria-label="Keyboard shortcuts"
    >
      <h2>Keyboard shortcuts</h2>
      <table>
        <tbody>
          {shortcuts.map(([keys, what]) => (
            <tr key={keys}>
              <th>
                <kbd>{keys}</kbd>
              </th>
              <td>{what}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="actions end">
        <button className="primary" onClick={() => dialog.current?.close()}>
          Close
        </button>
      </div>
    </dialog>
  );
}
