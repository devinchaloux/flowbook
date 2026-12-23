import { useEffect, useRef, useState } from 'react';
import { openFromInput, pickTemplateFile, supportsSaveInPlace } from '../files/fileAccess';
import { describeError, userMessage } from '../files/fileActions';
import type { OpenedFile } from '../files/fileAccess';
import { useEditor } from '../store/editorStore';
import { useUi } from '../store/uiStore';
import { builtInTemplates, type Template } from './builtIn';
import {
  addSheetFromTemplate,
  addSheetsFromTeamTemplate,
  newWorkbookFromTeamTemplate,
  newWorkbookFromTemplate,
} from './templateActions';
import { templatePicture } from './thumbnails';

const kindNames = {
  flowchart: 'Flowchart',
  decisionTree: 'Decision tree',
  hubspotWorkflow: 'HubSpot workflow',
} as const;

/** The built-in templates as pictures, for a new workbook or a new sheet in this one. */
export function TemplateGallery({ forSheet = false }: { forSheet?: boolean }) {
  return (
    <ul className="template-list">
      {builtInTemplates.map((t) => (
        <li key={t.id}>
          <button
            className="template-card"
            onClick={() => (forSheet ? addSheetFromTemplate(t) : void newWorkbookFromTemplate(t))}
          >
            <TemplatePicture template={t} />
            <span className="template-text">
              <strong>{t.title}</strong>
              <span className="kind">{kindNames[t.kind]}</span>
              <span className="muted">{t.description}</span>
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

/** What the template looks like. The card's text says the rest, so it's hidden from readers. */
function TemplatePicture({ template }: { template: Template }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let gone = false;
    templatePicture(template)
      .then((url) => !gone && setSrc(url))
      .catch((e: unknown) =>
        useEditor.getState().note(`Template picture failed: ${describeError(e)}`, 'warn'),
      );
    return () => {
      gone = true;
    };
  }, [template]);
  return (
    <span className="template-picture" aria-hidden>
      {src && <img src={src} alt="" />}
    </span>
  );
}

/** Start from a workbook in the team's shared Templates folder. */
export function TeamTemplateButton({ forSheet = false }: { forSheet?: boolean }) {
  const input = useRef<HTMLInputElement>(null);

  function start(opened: OpenedFile) {
    if (forSheet) addSheetsFromTeamTemplate(opened);
    else void newWorkbookFromTeamTemplate(opened);
  }

  async function pick() {
    if (!supportsSaveInPlace) {
      input.current?.click();
      return;
    }
    try {
      const opened = await pickTemplateFile();
      if (opened) start(opened);
    } catch (e) {
      useUi.getState().set({ error: userMessage(e) });
      useEditor.getState().note(`Could not open the template: ${describeError(e)}`, 'error');
    }
  }

  return (
    <>
      <button onClick={() => void pick()}>Open a team template…</button>
      <input
        ref={input}
        type="file"
        accept=".flowbook,application/json"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) void openFromInput(file).then(start);
        }}
      />
    </>
  );
}
