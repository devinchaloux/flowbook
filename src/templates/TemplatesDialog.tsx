import { useEffect, useRef } from 'react';
import { useUi } from '../store/uiStore';
import { TeamTemplateButton, TemplateGallery } from './TemplateGallery';

/** Start from a built-in template or one from the team's shared Templates folder. */
export function TemplatesDialog() {
  const mode = useUi((s) => s.templatesOpen);
  const dialog = useRef<HTMLDialogElement>(null);
  const close = () => useUi.getState().set({ templatesOpen: false });
  useEffect(() => dialog.current?.showModal(), []);
  if (!mode) return null;
  const forSheet = mode === 'sheet';
  const title = forSheet ? 'Add a sheet from a template' : 'New workbook from a template';

  return (
    <dialog ref={dialog} className="settings templates" onClose={close} aria-label={title}>
      <h2>{title}</h2>
      <TemplateGallery forSheet={forSheet} />
      <h3>Team templates</h3>
      <p className="muted">
        Any workbook in your team’s Box <strong>Templates</strong> folder works as a template. It
        opens as a new copy, so the template itself never changes.
      </p>
      <div className="actions">
        <TeamTemplateButton forSheet={forSheet} />
      </div>
      <div className="actions end">
        <button onClick={() => dialog.current?.close()}>Cancel</button>
      </div>
    </dialog>
  );
}
