import type { Scope, SheetChoiceState } from './useSheetChoice';

/** "What to include", the same in Share and Export. */
export function SheetChoice({ choice }: { choice: SheetChoiceState }) {
  const { sheets, sheetIds, scope, setScope, chosen, setChosen } = choice;
  const drafts = sheets.filter(
    (s) =>
      sheetIds.includes(s.id) &&
      (s.metadata.status === 'draft' || s.metadata.status === 'deprecated'),
  );
  const option = (value: Scope, label: string) => (
    <label className="check">
      <input type="radio" name="scope" checked={scope === value} onChange={() => setScope(value)} />
      {label}
    </label>
  );
  return (
    <fieldset>
      <legend>What to include</legend>
      {option(
        'workbook',
        `Whole workbook (${sheets.length} sheet${sheets.length === 1 ? '' : 's'})`,
      )}
      {option('sheet', 'This sheet only')}
      {sheets.length > 1 && option('choose', 'Choose sheets')}
      {scope === 'choose' && (
        <div className="sheet-choices">
          {sheets.map((s) => (
            <label key={s.id} className="check">
              <input
                type="checkbox"
                checked={chosen.has(s.id)}
                onChange={(e) => {
                  const next = new Set(chosen);
                  if (e.target.checked) next.add(s.id);
                  else next.delete(s.id);
                  setChosen(next);
                }}
              />
              {s.title || 'Untitled sheet'}
            </label>
          ))}
        </div>
      )}
      {sheetIds.length === 0 && <p className="field-error">Choose at least one sheet.</p>}
      {drafts.length > 0 && (
        <p className="hint">
          Marked {drafts.map((s) => `“${s.title}” ${s.metadata.status}`).join(', ')}. Clients will
          see that status.
        </p>
      )}
    </fieldset>
  );
}
