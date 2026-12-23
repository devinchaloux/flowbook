import { useEffect, useMemo, useRef, useState } from 'react';
import type { FlowbookFile } from '../format';
import { statusLabels } from './theme';
import {
  assetKindNames,
  assetsOf,
  gapsOf,
  openQuestionsOf,
  toTable,
  triggersOf,
  type AssetKind,
} from './workbookSummary';
import './summary.css';

/**
 * The whole workbook on one screen, in the editor and in client copies: open questions, every
 * sheet, and every property and asset with the steps that use it. Names go to the step or
 * sheet, and each table copies into a spreadsheet.
 */
export function SummaryDialog({
  file,
  forTeam = false,
  onOpen,
  onClose,
}: {
  file: FlowbookFile;
  /** Also list the steps the summary can't read in full. Clients can't fill those in. */
  forTeam?: boolean;
  /** Go to a sheet, or to a step on it. */
  onOpen: (sheetId: string, nodeId?: string) => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [status, setStatus] = useState('');
  useEffect(() => dialog.current?.showModal(), []);

  const questions = useMemo(() => openQuestionsOf(file), [file]);
  const assets = useMemo(() => assetsOf(file), [file]);
  const gaps = useMemo(() => (forTeam ? gapsOf(file, assets) : []), [file, forTeam, assets]);
  const kinds = (Object.keys(assetKindNames) as AssetKind[]).filter((k) =>
    assets.some((a) => a.kind === k),
  );

  // Columns nobody has filled in are left out.
  const owned = file.sheets.some((s) => s.metadata.owner);
  const reviewed = file.sheets.some((s) => s.metadata.lastReviewed);

  const open = (sheetId: string, nodeId?: string) => {
    dialog.current?.close();
    onOpen(sheetId, nodeId);
  };
  const copy = async (what: string, rows: string[][]) => {
    try {
      await navigator.clipboard.writeText(toTable(rows));
      setStatus(`Copied ${what}. Paste into a spreadsheet.`);
    } catch {
      setStatus('The browser didn’t allow copying.');
    }
  };

  return (
    <dialog ref={dialog} className="summary-dialog" onClose={onClose} aria-label="Workbook summary">
      <header className="summary-head">
        <h2>Workbook summary</h2>
        <p role="status">{status}</p>
        <button onClick={() => dialog.current?.close()}>Close</button>
      </header>
      {/* Focusable, so the keyboard can scroll it. */}
      <div className="summary-body" tabIndex={0} role="region" aria-label="Summary">
        {questions.length > 0 && (
          <section>
            <SectionHead
              title="Open questions"
              count={questions.length}
              onCopy={() =>
                copy('open questions', [
                  ['Question', 'Step', 'Sheet'],
                  ...questions.map((q) => [q.question, q.label, q.sheetTitle]),
                ])
              }
            />
            <table>
              <thead>
                <tr>
                  <th scope="col">Question</th>
                  <th scope="col">Step</th>
                </tr>
              </thead>
              <tbody>
                {questions.map((q) => (
                  <tr key={`${q.sheetId}:${q.nodeId}`}>
                    <td className="question">{q.question}</td>
                    <td>
                      <button className="link" onClick={() => open(q.sheetId, q.nodeId)}>
                        {q.label}
                      </button>
                      <span className="where">{q.sheetTitle}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )}

        <section>
          <SectionHead
            title="Sheets"
            count={file.sheets.length}
            onCopy={() =>
              copy('sheets', [
                ['Sheet', 'Status', 'Starts when', 'Owner', 'Last reviewed', 'Summary', 'Source'],
                ...file.sheets.map((s) => [
                  s.title,
                  s.metadata.status ? statusLabels[s.metadata.status] : '',
                  triggersOf(s),
                  s.metadata.owner ?? '',
                  s.metadata.lastReviewed ?? '',
                  s.metadata.summary ?? '',
                  s.metadata.sourceUrl ?? '',
                ]),
              ])
            }
          />
          <table className="summary-sheets">
            <thead>
              <tr>
                <th scope="col">Sheet</th>
                <th scope="col">Status</th>
                <th scope="col">Starts when</th>
                {owned && <th scope="col">Owner</th>}
                {reviewed && <th scope="col">Reviewed</th>}
              </tr>
            </thead>
            <tbody>
              {file.sheets.map((s) => (
                <tr key={s.id}>
                  <td>
                    <button className="link" onClick={() => open(s.id)}>
                      {s.title}
                    </button>
                    {s.metadata.summary && <span className="where">{s.metadata.summary}</span>}
                  </td>
                  <td>
                    {s.metadata.status && (
                      <span className={`status status-${s.metadata.status}`}>
                        {statusLabels[s.metadata.status]}
                      </span>
                    )}
                  </td>
                  <td>{triggersOf(s)}</td>
                  {owned && <td>{s.metadata.owner}</td>}
                  {reviewed && <td className="date">{s.metadata.lastReviewed}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        {assets.length > 0 && (
          <section>
            <SectionHead
              title="Properties and assets"
              count={assets.length}
              onCopy={() =>
                copy('properties and assets', [
                  ['Type', 'Name', 'How it’s used', 'Step', 'Sheet'],
                  ...assets.flatMap((a) =>
                    a.uses.map((u) => [
                      assetKindNames[a.kind],
                      a.name,
                      u.how,
                      u.label,
                      u.sheetTitle,
                    ]),
                  ),
                ])
              }
            />
            <p className="summary-note">
              Gathered from each step’s name and HubSpot fields. A property that appears only in
              criteria isn’t listed.
            </p>
            {kinds.map((kind) => (
              <table key={kind}>
                <thead>
                  <tr>
                    <th scope="col">{assetKindNames[kind]}</th>
                    <th scope="col">Used in</th>
                  </tr>
                </thead>
                <tbody>
                  {assets
                    .filter((a) => a.kind === kind)
                    .map((a) => (
                      <tr key={a.name}>
                        <td className="name">{a.name}</td>
                        <td>
                          <ul>
                            {a.uses.map((u, i) => (
                              <li key={i}>
                                <button className="link" onClick={() => open(u.sheetId, u.nodeId)}>
                                  {u.label}
                                </button>
                                <span className="where">
                                  {u.how}
                                  {file.sheets.length > 1 && ` · ${u.sheetTitle}`}
                                </span>
                              </li>
                            ))}
                          </ul>
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            ))}
          </section>
        )}

        {gaps.length > 0 && (
          <section>
            <SectionHead
              title="Steps to fill in"
              count={gaps.length}
              onCopy={() =>
                copy('steps to fill in', [
                  ['Step', 'What’s missing', 'Sheet'],
                  ...gaps.map((g) => [g.label, g.missing, g.sheetTitle]),
                ])
              }
            />
            <p className="summary-note">
              The lists above may leave out what these steps use. Only your team sees this.
            </p>
            <table>
              <thead>
                <tr>
                  <th scope="col">Step</th>
                  <th scope="col">What’s missing</th>
                </tr>
              </thead>
              <tbody>
                {gaps.map((g) => (
                  <tr key={`${g.sheetId}:${g.nodeId}`}>
                    <td>
                      <button className="link" onClick={() => open(g.sheetId, g.nodeId)}>
                        {g.label}
                      </button>
                      {file.sheets.length > 1 && <span className="where">{g.sheetTitle}</span>}
                    </td>
                    <td>{g.missing}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )}
      </div>
    </dialog>
  );
}

function SectionHead({
  title,
  count,
  onCopy,
}: {
  title: string;
  count: number;
  onCopy: () => void;
}) {
  return (
    <div className="summary-section-head">
      <h3>
        {title} <span className="count">{count}</span>
      </h3>
      <button onClick={onCopy} aria-label={`Copy table: ${title}`}>
        Copy table
      </button>
    </div>
  );
}
