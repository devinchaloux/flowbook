import { stepKind, type FlowNodeData } from '../format';
import { hubspotSubline } from './hubspot';
import { nodeTypeInfo } from './theme';
import { webLinkName } from './webLink';

const count = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** A step's type in words, with groups and swimlanes named as such. */
export function stepTypeName(node: FlowNodeData): string {
  if (node.type === 'container') return node.containerStyle === 'lane' ? 'Swimlane' : 'Group';
  return nodeTypeInfo[stepKind(node)].label;
}

/**
 * What a screen reader says for a step: its type and label, then what a sighted reader sees
 * around it (the HubSpot setting, steps hidden under it, notes, a link to another sheet).
 */
export function stepAriaLabel(
  node: FlowNodeData,
  around: {
    number?: number;
    linkTitle?: string;
    /** Steps hidden under a closed branch. */
    hidden?: number;
    /** Steps inside a closed group. */
    inside?: number;
  } = {},
): string {
  const step = around.number === undefined ? '' : `Step ${around.number}, `;
  const parts = [`${step}${stepTypeName(node)}: ${node.label.trim() || 'Untitled'}`];
  const subline = hubspotSubline(node);
  if (subline) parts.push(subline);
  if (around.inside !== undefined) parts.push(`closed, ${count(around.inside, 'step')} inside`);
  if (around.hidden) parts.push(`${count(around.hidden, 'more step')} hidden`);
  if (node.openQuestion) parts.push('has an open question');
  if (node.details) parts.push('has notes');
  if (around.linkTitle) parts.push(`continues on the sheet “${around.linkTitle}”`);
  if (node.url) parts.push(`links to ${webLinkName(node.url)}`);
  return parts.join(', ');
}
