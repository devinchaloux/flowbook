import type { FlowNodeData, NodeType } from './schema';

/**
 * The standard flowchart symbols. In the file, one is a plain process step with a `symbol`, so a
 * Flowbook that doesn't know it shows an ordinary step and keeps the symbol when it saves.
 */
export const symbolNames = [
  'subprocess',
  'data',
  'document',
  'documents',
  'database',
  'manual',
  'manualInput',
  'preparation',
  'wait',
  'onPage',
  'offPage',
] as const;

export type SymbolName = (typeof symbolNames)[number];
export type SymbolKind = `symbol.${SymbolName}`;

/** What people choose for a step: one of the file's types, or a flowchart symbol. */
export type StepKind = NodeType | SymbolKind;

/** The symbol a step is drawn as, if it has one this version knows. */
export function symbolOf(node: Pick<FlowNodeData, 'type' | 'symbol'>): SymbolName | undefined {
  if (node.type !== 'process') return undefined;
  return symbolNames.find((name) => name === node.symbol);
}

export function stepKind(node: Pick<FlowNodeData, 'type' | 'symbol'>): StepKind {
  const symbol = symbolOf(node);
  return symbol ? `symbol.${symbol}` : node.type;
}

/** A step's type and symbol in the file, for what was chosen. */
export function kindFields(kind: StepKind): { type: NodeType; symbol?: SymbolName } {
  if (!kind.startsWith('symbol.')) return { type: kind as NodeType };
  return { type: 'process', symbol: kind.slice('symbol.'.length) as SymbolName };
}
