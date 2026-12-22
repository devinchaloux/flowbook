import { Panel } from '@xyflow/react';
import { X } from 'lucide-react';
import { useEditor } from '../store/editorStore';
import { useUi } from '../store/uiStore';
import { focusCanvas } from './canvasHandle';
import { deleteUnconnected } from './commands';

/**
 * Shown after a delete that left branches with nothing leading to them. It stays until it is
 * dismissed or the next change to the workbook, when its buttons would no longer fit. Short
 * messages about something just done (uiStore's notify) show in the same place.
 */
export function DeletionNotice() {
  const deletion = useUi((s) => s.deletion);
  const notice = useUi((s) => s.notice);
  const past = useEditor((s) => s.past);
  const sheetId = useEditor((s) => s.activeSheetId);
  const shown = deletion?.after === past && deletion.sheetId === sheetId ? deletion : null;

  function finish(action?: () => void) {
    useUi.getState().set({ deletion: null });
    action?.();
    focusCanvas();
  }

  // The live region is always there, so screen readers announce what appears in it.
  return (
    <Panel position="bottom-center" className="deletion-notice" role="status">
      {notice && (
        <div>
          <p>{notice}</p>
        </div>
      )}
      {shown && (
        <div>
          <p>
            Deleted {shown.what}.{' '}
            {shown.unconnected === 1
              ? 'The branch after it is now unconnected.'
              : `${shown.unconnected} branches are now unconnected.`}
          </p>
          <button onClick={() => finish(() => useEditor.getState().undo())}>Undo</button>
          <button onClick={() => finish(() => deleteUnconnected(shown.branches))}>
            {shown.unconnected === 1 ? 'Delete it too' : 'Delete them too'}
          </button>
          <button
            className="icon-button"
            onClick={() => finish()}
            title="Dismiss"
            aria-label="Dismiss"
          >
            <X size={16} aria-hidden />
          </button>
        </div>
      )}
    </Panel>
  );
}
