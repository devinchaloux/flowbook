import type { FlowNodeData, StepKind } from '../format';

/** Small line icons for HubSpot steps and the basic shapes, drawn on a 24×24 grid in the current text color. */
export const iconPaths = {
  trigger: 'M13 2 4 14h7l-1 8 9-12h-7z',
  branch: 'M6 3v6a3 3 0 0 0 3 3h6a3 3 0 0 1 3 3v6M6 21V9M15 18l3 3 3-3',
  delay: 'M12 7v5l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z',
  action: 'M5 12h14M13 6l6 6-6 6',
  goal: 'M5 21V4M5 4h11l-2 4 2 4H5',
  end: 'M8 8h8v8H8zM21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z',
  property: 'M4 20h4L19 9l-4-4L4 16zM13 7l4 4',
  record: 'M5 4h14v16H5zM12 9v6M9 12h6',
  task: 'M5 4h14v16H5zM8 12l3 3 5-6',
  email: 'M3 6h18v12H3zM3 7l9 6 9-6',
  notify: 'M18 16V11a6 6 0 0 0-12 0v5l-2 2h16zM10 20a2 2 0 0 0 4 0',
  owner: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0',
  list: 'M9 6h11M9 12h11M9 18h11M4 6h1M4 12h1M4 18h1',
  webhook:
    'M10 14a4 4 0 0 1 0-5.7l3-3a4 4 0 0 1 5.7 5.7l-1.5 1.5M14 10a4 4 0 0 1 0 5.7l-3 3a4 4 0 0 1-5.7-5.7l1.5-1.5',
  code: 'M8 7l-5 5 5 5M16 7l5 5-5 5',
  workflow: 'M4 6h6v4H4zM14 14h6v4h-6zM7 10v6h7',
  process: 'M5 6h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2z',
  decision: 'M12 3l9 9-9 9-9-9z',
  terminal: 'M8 7h8a5 5 0 0 1 0 10H8A5 5 0 0 1 8 7z',
  note: 'M5 4h14v10l-6 6H5zM13 20v-6h6',
  'symbol.subprocess': 'M3 6h18v12H3zM7 6v12M17 6v12',
  'symbol.data': 'M7 6h15l-5 12H2z',
  'symbol.document': 'M4 5h16v13c-4-3-5-2-8 0s-5 2-8 0z',
  'symbol.documents': 'M3 9h14v10c-3-2-4-2-7 0s-5 1-7 0zM6 9V6h14v10h-3M9 6V3h13v10h-2',
  'symbol.database': 'M4 6c0-4 16-4 16 0v12c0 4-16 4-16 0zM4 6c0 4 16 4 16 0',
  'symbol.manual': 'M2 6h20l-4 12H6z',
  'symbol.manualInput': 'M3 10l18-5v14H3z',
  'symbol.preparation': 'M2 12l4-6h12l4 6-4 6H6z',
  'symbol.wait': 'M4 6h10a6 6 0 0 1 0 12H4z',
  'symbol.onPage': 'M20 12a8 8 0 1 1-16 0 8 8 0 0 1 16 0z',
  'symbol.offPage': 'M5 4h14v11l-7 6-7-6z',
} as const;

export type IconName = keyof typeof iconPaths;

/** The icon for an action, from its action type when it's one we know. */
function actionIcon(actionType: string | undefined): IconName {
  const t = (actionType ?? '').toLowerCase();
  if (t.includes('property')) return 'property';
  if (t.includes('task')) return 'task';
  if (t.includes('record')) return 'record';
  if (t.includes('notification')) return 'notify';
  if (t.includes('email')) return 'email';
  if (t.includes('owner')) return 'owner';
  if (t.includes('list')) return 'list';
  if (t.includes('webhook')) return 'webhook';
  if (t.includes('code')) return 'code';
  if (t.includes('workflow')) return 'workflow';
  return 'action';
}

/** The icon a step shows in its tag. The basic shapes have no tag, so no icon. */
export function iconFor(node: FlowNodeData): IconName | null {
  if (node.type === 'hubspot.action') return actionIcon(node.hubspot?.actionType);
  return node.type.startsWith('hubspot.') ? typeIcon(node.type) : null;
}

/** The icon for a type in menus and pickers: the same one its steps show. */
export function typeIcon(type: StepKind): IconName | null {
  switch (type) {
    case 'hubspot.trigger':
      return 'trigger';
    case 'hubspot.branch':
      return 'branch';
    case 'hubspot.delay':
      return 'delay';
    case 'hubspot.action':
      return 'action';
    case 'hubspot.goal':
      return 'goal';
    case 'hubspot.end':
      return 'end';
    case 'process':
    case 'decision':
    case 'terminal':
    case 'note':
      return type;
    case 'container':
      return null;
    default:
      return type;
  }
}
