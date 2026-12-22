import type { SheetData } from '../format';
import { describeError } from '../files/fileActions';
import { sheetSvg, svgToPng } from '../export/imageExport';
import { copyFragment } from '../model/clipboard';
import { getActiveSheet, getCollapsed, useEditor } from '../store/editorStore';
import { useUi } from '../store/uiStore';

/** Only the selected steps and the connectors between them. */
function selectedPart(sheet: SheetData, ids: string[]): SheetData {
  const part = copyFragment(sheet, ids)!;
  const copied = new Set(part.nodes.map((n) => n.id));
  for (const n of part.nodes) if (n.parentId && !copied.has(n.parentId)) delete n.parentId;
  return { ...sheet, nodes: part.nodes, edges: part.edges };
}

/**
 * Put a PNG of the selected steps on the clipboard, or of the whole sheet with none selected,
 * to paste into Slack, an email or a slide. Collapsed branches stay collapsed, and marks for
 * the team (internal notes) aren't drawn.
 */
export async function copyPicture(): Promise<void> {
  const { doc, selection } = useEditor.getState();
  const sheet = getActiveSheet();
  if (!doc || !sheet?.nodes.length) return;
  const some = selection.nodes.length > 0;
  const draw = async () => {
    const { svg, drawing } = await sheetSvg(
      doc.file,
      some ? selectedPart(sheet, selection.nodes) : sheet,
      { kind: 'collapsed', collapsed: getCollapsed() },
      { legend: !some },
    );
    return svgToPng(svg, drawing.width, drawing.height);
  };
  try {
    // The picture goes in as a promise: Safari only allows copying right at the key press.
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': draw() })]);
    useUi.getState().notify('Picture copied. Paste it into a message, a document or a slide.');
  } catch (e) {
    useUi.getState().set({
      error: 'The picture couldn’t be copied. Use File → Export… and choose PNG instead.',
    });
    useEditor.getState().note(`Copy as picture failed: ${describeError(e)}`, 'error');
  }
}
