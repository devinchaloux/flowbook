import { useEffect, useState } from 'react';
import { openDroppedFile } from '../files/fileActions';
import { importXmind } from '../import/importActions';
import { isXmindName } from '../import/xmind';

/**
 * Drop a workbook's file, or an Xmind file, anywhere on the window to open it. Without this the browser would
 * leave Flowbook to show the file itself. Other drags, such as sheet tabs, are left alone.
 * True while a file is held over the window.
 */
export function useFileDrop(): boolean {
  const [over, setOver] = useState(false);
  useEffect(() => {
    const hasFiles = (e: DragEvent) => !!e.dataTransfer?.types.includes('Files');
    // A dialog is in the middle of something else.
    const blocked = () => !!document.querySelector('dialog[open]');
    const onDragOver = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      e.dataTransfer!.dropEffect = blocked() ? 'none' : 'copy';
      setOver(!blocked());
    };
    const onDragLeave = (e: DragEvent) => {
      if (!e.relatedTarget) setOver(false); // left the window
    };
    const onDrop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      setOver(false);
      const file = e.dataTransfer!.files[0];
      if (!file || blocked()) return;
      if (isXmindName(file.name)) return void importXmind(file);
      // Asked now: what was dropped can't be read once this event is over.
      const item = [...e.dataTransfer!.items].find((i) => i.kind === 'file');
      const handle = item?.getAsFileSystemHandle?.() ?? Promise.resolve(null);
      void openDroppedFile(file, handle);
    };
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('dragleave', onDragLeave);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('dragleave', onDragLeave);
      window.removeEventListener('drop', onDrop);
    };
  }, []);
  return over;
}
