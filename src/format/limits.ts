/**
 * The longest text the file format takes. Every box people type in stops at its limit, because
 * a workbook with longer text couldn't be saved. Raising one needs a new format version.
 */
export const LIMITS = {
  workbookTitle: 200,
  client: 200,
  description: 5000,
  brandName: 100,
  sheetTitle: 200,
  owner: 200,
  summary: 5000,
  legendLabel: 80,
  label: 500,
  edgeLabel: 200,
  details: 20000,
  internalNotes: 20000,
  openQuestion: 2000,
} as const;

export const HUBSPOT_LIMITS = {
  objectType: 100,
  actionType: 100,
  property: 200,
  value: 2000,
  assignee: 200,
  due: 200,
  criteria: 5000,
  delay: 200,
} as const;
