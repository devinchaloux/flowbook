import { CircleQuestionMark, LockKeyhole, NotebookPen } from 'lucide-react';
import type { FlowNodeData, SheetData } from '../format';
import { stepNumbers } from '../model/stepNumbers';
import { goTo, hasNotes, openDetails } from './commands';

/** With no step selected, the panel lists the steps on the sheet that have something written. */
export function NotesList({ sheet, forTeam }: { sheet: SheetData; forTeam: boolean }) {
  const numbers = stepNumbers(sheet);
  const last = Infinity;
  const steps = sheet.nodes
    .filter((n) => (forTeam ? hasNotes(n) : n.details.trim() || n.openQuestion))
    .sort((a, b) => (numbers.get(a.id) ?? last) - (numbers.get(b.id) ?? last) || 0);
  if (!steps.length) return null;
  return (
    <section className="notes-list" aria-labelledby="notes-list-title">
      <h3 id="notes-list-title">Steps with notes</h3>
      <ul>
        {steps.map((node) => (
          <li key={node.id}>
            <button
              onClick={() => {
                goTo(sheet.id, node.id);
                openDetails();
              }}
            >
              <strong>
                {numbers.has(node.id) && `${numbers.get(node.id)}. `}
                {node.label || 'Untitled'}
              </strong>
              {lines(node, forTeam).map(({ Icon, name, text }) => (
                <span key={name} title={name}>
                  <Icon size={13} role="img" aria-label={name} />
                  <span>{text}</span>
                </span>
              ))}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function lines(node: FlowNodeData, forTeam: boolean) {
  return [
    { Icon: NotebookPen, name: 'Notes', text: node.details.trim() },
    { Icon: CircleQuestionMark, name: 'Open question', text: node.openQuestion },
    { Icon: LockKeyhole, name: 'Internal notes', text: forTeam ? node.internalNotes : undefined },
  ].filter((line) => line.text);
}
