import { useState, type ReactNode } from 'react';
import { webLink } from '../shared/webLink';

/** A box for a web link. Text that isn't a full link yet is kept in the box but not saved. */
export function UrlField({
  label,
  hint,
  value,
  placeholder,
  onChange,
}: {
  label: string;
  /** Who gets to see it. */
  hint?: ReactNode;
  value: string | undefined;
  placeholder: string;
  onChange: (url: string | undefined) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const text = draft ?? value ?? '';
  const invalid = draft !== null && draft.trim() !== '' && webLink(draft) === null;
  return (
    <label>
      {hint ? (
        <span className="label-row">
          {label} {hint}
        </span>
      ) : (
        label
      )}
      <input
        value={text}
        placeholder={placeholder}
        aria-invalid={invalid}
        onChange={(e) => {
          const url = webLink(e.target.value);
          const done = url !== null || !e.target.value.trim();
          setDraft(done && (url ?? '') === e.target.value ? null : e.target.value);
          if (done) onChange(url ?? undefined);
        }}
      />
      {invalid && <span className="field-error">Enter a full link starting with https://</span>}
    </label>
  );
}
