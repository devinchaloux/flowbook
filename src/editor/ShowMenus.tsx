import { Panel } from '@xyflow/react';
import { PanelTop } from 'lucide-react';
import { modKey } from '../shared/useCanvasZoom';
import { useEditor } from '../store/editorStore';
import { toggleBars } from './hideBars';

/** While the menus and bars are hidden: the way back, and a word if saving goes wrong. */
export function ShowMenus() {
  const saveState = useEditor((s) => s.saveState);
  const unsaved = saveState === 'error' || saveState === 'signin';
  return (
    <Panel position="bottom-left" className="zoom-control show-menus">
      {unsaved && <span role="status">Not saved</span>}
      <button onClick={toggleBars} title={`Bring back the menus and bars (${modKey}+\\)`}>
        <PanelTop size={15} aria-hidden />
        Show menus
      </button>
    </Panel>
  );
}
