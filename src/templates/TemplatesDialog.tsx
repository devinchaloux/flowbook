import { useEffect, useRef } from 'react';
import { openFromInput, pickTemplateFile, supportsSaveInPlace } from '../files/fileAccess';
import { describeError, userMessage } from '../files/fileActions';
import type { OpenedFile } from '../files/fileAccess';
import { useEditor } from '../store/editorStore';
import { useUi } from '../store/uiStore';
import { builtInTemplates } from './builtIn';
import {
  addSheetFromTemplate,
  addSheetsFromTeamTemplate,
  newWorkbookFromTeamTemplate,
  newWorkbookFromTemplate,
} from './templateActions';

const kindNames = {
  flowchart: 'Flowchart',
  decisionTree: 'Decision tree',
  hubspotWorkflow: 'HubSpot workflow',
} as const;

/** Start from a built-in template or one from the team's shared Templates folder. */
export function TemplatesDialog() {
  const mode = useUi((s) => s.templatesOpen);
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const close = () => useUi.getState().set({ templatesOpen: false });
  useEffect(() => dialog.current?.showModal(), []);
  if (!mode) return null;
  const forSheet = mode === 'sheet';

  function startFromTeamTemplate(opened: OpenedFile) {
    if (forSheet) addSheetsFromTeamTemplate(opened);
    else newWorkbookFromTeamTemplate(opened);
  }

  async function pickTeamTemplate() {
    if (!supportsSaveInPlace) {
      input.current?.click();
      return;
    }
    try {
      const opened = await pickTemplateFile();
      if (opened) startFromTeamTemplate(opened);
    } catch (e) {
      useUi.getState().set({ error: userMessage(e) });
      useEditor.getState().note(`Could not open the template: ${describeError(e)}`, 'error');
    }
  }

  return (
    <dialog
      ref={dialog}
      className="settings templates"
      onClose={close}
      aria-label={forSheet ? 'Add a sheet from a template' : 'New workbook from a template'}
    >
      <h2>{forSheet ? 'Add a sheet from a template' : 'New workbook from a template'}</h2>
      <ul className="template-list">
        {builtInTemplates.map((t) => (
          <li key={t.id}>
            <button
              className="template-card"
              onClick={() => (forSheet ? addSheetFromTemplate(t) : newWorkbookFromTemplate(t))}
            >
              <strong>{t.title}</strong>
              <span className="kind">{kindNames[t.kind]}</span>
              <span className="muted">{t.description}</span>
            </button>
          </li>
        ))}
      </ul>
      <h3>Team templates</h3>
      <p className="muted">
        Any workbook in your team’s Box <strong>Templates</strong> folder works as a template. It
        opens as a new copy, so the template itself never changes.
      </p>
      <div className="actions">
        <button onClick={() => void pickTeamTemplate()}>Open a team template…</button>
      </div>
      <div className="actions end">
        <button onClick={() => dialog.current?.close()}>Cancel</button>
      </div>
      <input
        ref={input}
        type="file"
        accept=".flowbook,application/json"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) void openFromInput(file).then(startFromTeamTemplate);
        }}
      />
    </dialog>
  );
}
