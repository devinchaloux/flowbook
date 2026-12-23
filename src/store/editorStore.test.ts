import { beforeEach, describe, expect, it } from 'vitest';
import { createWorkbook } from '../format';
import { addChild, makeNode } from '../model/graph';
import { isDirty, useEditor, whenLayoutSettled } from './editorStore';

function open() {
  const file = createWorkbook('Store test');
  useEditor.getState().openDoc({ file, fileName: 'x.flowbook', diskText: null, savedFile: file });
}

const state = () => useEditor.getState();
const nodes = () => state().doc!.file.sheets[0]!.nodes;

describe('editor store', () => {
  beforeEach(open);

  it('records each edit as an undo step', () => {
    state().editSheet((s) => void s.nodes.push(makeNode('process', 'A', { x: 0, y: 0 })));
    state().editSheet((s) => void s.nodes.push(makeNode('process', 'B', { x: 0, y: 0 })));
    expect(nodes()).toHaveLength(2);
    state().undo();
    expect(nodes()).toHaveLength(1);
    state().undo();
    expect(nodes()).toHaveLength(0);
    state().redo();
    expect(nodes()).toHaveLength(1);
  });

  it('merges edits with the same merge key into one step', () => {
    state().editSheet((s) => void s.nodes.push(makeNode('process', '', { x: 0, y: 0 })));
    for (const text of ['L', 'Le', 'Lea', 'Lead']) {
      state().editSheet((s) => void (s.nodes[0]!.label = text), { merge: 'label:1' });
    }
    expect(nodes()[0]!.label).toBe('Lead');
    state().undo();
    expect(nodes()[0]!.label).toBe('');
    state().undo();
    expect(nodes()).toHaveLength(0);
  });

  it('is clean again after undoing back to the saved file', () => {
    expect(isDirty(state().doc)).toBe(false);
    state().editSheet((s) => void s.nodes.push(makeNode('process', 'A', { x: 0, y: 0 })));
    expect(isDirty(state().doc)).toBe(true);
    state().undo();
    expect(isDirty(state().doc)).toBe(false);
  });

  it('clears redo after a new edit', () => {
    state().editSheet((s) => void s.nodes.push(makeNode('process', 'A', { x: 0, y: 0 })));
    state().undo();
    state().editSheet((s) => void s.nodes.push(makeNode('process', 'B', { x: 0, y: 0 })));
    state().redo();
    expect(nodes().map((n) => n.label)).toEqual(['B']);
  });

  it('selects the step before one that an undo removed, and the one a redo brings back', () => {
    state().editSheet((s) => void s.nodes.push(makeNode('process', 'A', { x: 0, y: 0 })));
    const root = nodes()[0]!.id;
    let child = '';
    state().editSheet((s) => void (child = addChild(s, root)));
    state().select({ nodes: [child] });
    state().undo();
    expect(state().selection.nodes).toEqual([root]);
    state().redo();
    expect(state().selection.nodes).toEqual([child]);
  });

  it('asks for a layout only on Tidy sheets', () => {
    state().editSheet((s) => void s.nodes.push(makeNode('process', 'A', { x: 0, y: 0 })), {
      layout: true,
    });
    expect(state().layoutPending).toBe(true);
    state().layoutDone();
    state().editSheet((s) => void (s.layoutMode = 'freeform'));
    state().editSheet((s) => void s.nodes.push(makeNode('process', 'B', { x: 0, y: 0 })), {
      layout: true,
    });
    expect(state().layoutPending).toBe(false);
  });

  it('lets a save wait for a running layout', async () => {
    state().requestLayout();
    let settled = false;
    const wait = whenLayoutSettled().then(() => (settled = true));
    state().setLayoutRunning(true);
    state().layoutDone();
    await Promise.resolve();
    expect(settled).toBe(false);
    state().setLayoutRunning(false);
    await wait;
    expect(settled).toBe(true);
  });
});
