import { createWorkbook, type FlowbookFile, type FlowNodeData } from '../format';
import { builtInTemplates, sheetFromTemplate } from './builtIn';

/**
 * The example people open to learn Flowbook: a sheet whose steps say what to try on them,
 * linked to a finished workflow with everything a real one has. Everything in it is made up.
 */

const TRY = 'Click this step and press Enter';
const DETAILS = 'Press Alt+Enter to open its details';
const SHARE = 'Click Share, then Preview, to see what a client gets';
const FINISHED = 'Open the finished workflow';

const tryIt = `
[Start] ${TRY}
  > Enter adds a step after the one you picked. Type its name, then press Tab to add another.
  > With the mouse: point at a step and click a +.
  Double-click a step to rename it
    > End the name with a question mark, and it becomes a decision with Yes and No.
    ? Is there more to say about a step?
      Yes: ${DETAILS}
        > Clients see these notes, and the open question above them. They never see internal notes.
      No: ${SHARE}
        [End] ${FINISHED}
`;

export function exampleWorkbook(): FlowbookFile {
  const file = createWorkbook('Example workbook');
  const start = sheetFromTemplate({
    id: 'try-it',
    title: 'Try it here',
    description: '',
    kind: 'flowchart',
    summary: 'Change anything you like. This copy is yours, and it is only saved if you save it.',
    outline: tryIt,
  });
  delete start.metadata.status;
  const finished = sheetFromTemplate(builtInTemplates.find((t) => t.id === 'lead-routing')!);
  finished.metadata = { ...finished.metadata, status: 'proposed', owner: 'RevOps' };

  const on = (sheet: typeof start, label: string): FlowNodeData =>
    sheet.nodes.find((n) => n.label.startsWith(label))!;

  const details = on(start, DETAILS);
  details.openQuestion = 'What does the client still need to tell us?';
  details.internalNotes = 'Only your team sees this.';
  on(start, FINISHED).linkToSheetId = finished.id;

  on(finished, 'Contact submits').details =
    'The form on the pricing page. Contacts can enroll again if they ask for a second demo.';
  const enterprise = on(finished, 'Rotate owner among Enterprise');
  enterprise.openQuestion = 'Should existing customers go to their account manager instead?';
  enterprise.internalNotes = 'Ask about this on the next call.';

  file.sheets = [start, finished];
  return file;
}
