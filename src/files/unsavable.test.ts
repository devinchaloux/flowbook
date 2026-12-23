import { describe, expect, it } from 'vitest';
import { createWorkbook, LIMITS } from '../format';
import { makeNode } from '../model/graph';
import { toFileText, userMessage } from './fileActions';

describe('a workbook that cannot be saved', () => {
  it('says which step is the problem', () => {
    const file = createWorkbook('Acme');
    const label = `Assign owner ${'x'.repeat(LIMITS.label)}`;
    file.sheets[0]!.nodes.push(makeNode('process', label, { x: 0, y: 0 }));
    let message = '';
    try {
      toFileText(file);
    } catch (e) {
      message = userMessage(e);
    }
    expect(message).toContain('step “Assign owner');
    expect(message).toContain('on sheet “Sheet 1”');
    expect(message).toContain('label');
  });
});
