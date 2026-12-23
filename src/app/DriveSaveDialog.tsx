import { Folder } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { DriveFolder } from '../files/driveApi';
import { driveAccount } from '../files/driveAuth';
import { pickDriveFolder } from '../files/drivePicker';
import { lastDriveFolder, switchDriveAccount, userMessage } from '../files/fileActions';
import { LIMITS } from '../format';

/** Name a new workbook in Google Drive and choose its folder. */
export function DriveSaveDialog({
  name: suggested,
  answer,
}: {
  name: string;
  answer: (choice: { name: string; folder: DriveFolder | null } | null) => void;
}) {
  const [name, setName] = useState(suggested);
  const [folder, setFolder] = useState(lastDriveFolder);
  const [account, setAccount] = useState(driveAccount);
  const [problem, setProblem] = useState<string | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  // While Google's window is up this one steps aside: it would cover Google's.
  const aside = useRef(false);
  useEffect(() => dialog.current?.showModal(), []);

  async function chooseFolder() {
    aside.current = true;
    dialog.current?.close();
    setProblem(null);
    try {
      const picked = await pickDriveFolder();
      if (picked) setFolder(picked);
    } catch (e) {
      setProblem(userMessage(e));
    }
    dialog.current?.showModal();
    aside.current = false;
  }

  async function switchAccount() {
    if (!(await switchDriveAccount())) return;
    setAccount(driveAccount());
    setFolder(lastDriveFolder());
  }

  return (
    <dialog
      ref={dialog}
      className="drive-save"
      aria-labelledby="drive-save-title"
      onClose={() => !aside.current && !dialog.current?.open && answer(null)}
    >
      <h2 id="drive-save-title">Save to Google Drive</h2>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          answer({ name, folder });
        }}
      >
        <label>
          Name
          <input
            value={name}
            maxLength={LIMITS.workbookTitle}
            autoFocus
            onFocus={(e) => e.target.select()}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <div className="drive-folder">
          <Folder size={16} aria-hidden />
          <span>{folder?.name ?? 'My Drive'}</span>
          <button type="button" onClick={() => void chooseFolder()}>
            Change folder…
          </button>
        </div>
        {problem && <p className="problem">{problem}</p>}
        <p className="muted">
          Flowbook saves here as you work. Anyone who can edit the folder can edit the workbook.
          {account && (
            <>
              {' '}
              Signed in as {account}.{' '}
              <button type="button" className="link" onClick={() => void switchAccount()}>
                Switch account
              </button>
            </>
          )}
        </p>
        <div className="actions end">
          <button type="button" onClick={() => answer(null)}>
            Cancel
          </button>
          <button className="primary" disabled={!name.trim()}>
            Save
          </button>
        </div>
      </form>
    </dialog>
  );
}
