import { SheetMeta } from '../shared/SheetMeta';
import { useActiveSheet } from '../store/editorStore';

/** The sheet's title and metadata, as readers will see it. Edited in the side panel. */
export function SheetHeader() {
  const sheet = useActiveSheet();
  return sheet ? <SheetMeta sheet={sheet} /> : null;
}
