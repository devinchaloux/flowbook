import { useEffect, useRef } from 'react';
import { driveAvailable } from '../files/driveConfig';
import { savesToDrive } from '../files/fileActions';
import { supportsSaveInPlace } from '../files/fileAccess';
import { hasHome, useEditor } from '../store/editorStore';
import { useUi, type LeaveChoice } from '../store/uiStore';

/**
 * Before another workbook takes the place of one with changes that couldn't be saved by
 * themselves: usually because it has never been saved.
 */
export function LeaveDialog({ answer }: { answer: (choice: LeaveChoice) => void }) {
  const doc = useEditor((s) => s.doc);
  const saveState = useEditor((s) => s.saveState);
  const error = useUi((s) => s.error);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
    // The browser would start on the first button, and Enter would throw the work away.
    dialog.current?.querySelector<HTMLElement>('.primary')?.focus();
  }, []);
  const title = doc?.file.workbook.title.trim() || 'Untitled workbook';

  const button = (choice: LeaveChoice, label: string, className?: string) => (
    <button key={choice} className={className} onClick={() => answer(choice)}>
      {label}
    </button>
  );
  const places: [LeaveChoice, string][] = [
    ['computer', supportsSaveInPlace ? 'Save to computer' : 'Download a copy'],
  ];
  if (driveAvailable) places.push(['drive', 'Save to Drive']);
  if (savesToDrive()) places.reverse();
  if (hasHome(doc)) {
    // Elsewhere is offered only once its own file has failed, such as one that was deleted.
    if (saveState !== 'error') places.length = 0;
    places.unshift(['save', saveState === 'signin' ? 'Reconnect and save' : 'Save']);
  }

  return (
    <dialog
      ref={dialog}
      className="leave"
      aria-labelledby="leave-title"
      aria-describedby="leave-about"
      // Esc closes it too. After a button, the question is already answered.
      onClose={() => answer('cancel')}
    >
      <h2 id="leave-title">Save changes to “{title}”?</h2>
      <p id="leave-about">
        {hasHome(doc)
          ? saveState === 'signin'
            ? 'Google Drive needs you to reconnect before your latest changes can be saved.'
            : 'Your latest changes aren’t saved yet.'
          : 'This workbook hasn’t been saved yet.'}{' '}
        If you don’t save, your work will be lost.
      </p>
      {error && <p className="problem">{error}</p>}
      <div className="actions">
        {button('discard', 'Don’t save', 'dont-save')}
        {button('cancel', 'Cancel')}
        {places.map(([choice, label], i) => button(choice, label, i === 0 ? 'primary' : undefined))}
      </div>
    </dialog>
  );
}
