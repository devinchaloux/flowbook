import { z } from 'zod';
import { HUBSPOT_LIMITS, LIMITS } from './limits';

/**
 * The .flowbook file format, version 1.
 *
 * A .flowbook file is a JSON document holding one workbook and all of its sheets.
 * A new optional field can be added as is: a Flowbook that doesn't know it yet keeps it when it
 * saves (see parseFlowbook) and leaves it out of client copies. Any other change, including a
 * new value for an existing field, needs a new version number and an upgrade step in
 * migrate.ts, so that older files and older view-only links keep opening.
 */
export const FORMAT_ID = 'flowbook';
export const CURRENT_VERSION = 1;

/** Fixed palette keys. Colors are resolved by the theme, so files never hold raw hex values. */
export const PaletteColor = z.enum([
  'neutral',
  'blue',
  'green',
  'yellow',
  'orange',
  'red',
  'purple',
  'teal',
]);

export const NodeType = z.enum([
  // General shapes
  'process',
  'decision',
  'terminal',
  'note',
  'container',
  // HubSpot workflow kit
  'hubspot.trigger',
  'hubspot.branch',
  'hubspot.delay',
  'hubspot.action',
  'hubspot.goal',
  'hubspot.end',
]);

export const SheetKind = z.enum(['flowchart', 'decisionTree', 'hubspotWorkflow']);
export const SheetStatus = z.enum(['live', 'draft', 'proposed', 'deprecated']);
export const LayoutMode = z.enum(['tidy', 'freeform']);
export const LayoutDirection = z.enum(['down', 'right']);

const Id = z.string().min(1).max(64);
const IsoDate = z.iso.datetime({ offset: true });

export const BrandFont = z.enum(['system', 'humanist', 'geometric', 'serif']);
export const HeaderStyle = z.enum(['light', 'brand']);

/**
 * The look of client deliverables: whoever uses Flowbook sets their own name, logo, color
 * and font. Nothing organization-specific is built into the code.
 */
export const BrandTheme = z.object({
  name: z.string().max(LIMITS.brandName).default(''),
  logo: z.string().startsWith('data:image/').max(1_000_000).optional(),
  /** Main color for headers, highlights and selected tabs, as #rrggbb. */
  primary: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .default('#2f5bd3'),
  /** Plain white header, or a header in the main color. */
  header: HeaderStyle.default('light'),
  /** A font on the reader's computer; also what shows if `typeface` isn't known. */
  font: BrandFont.default('system'),
  /** A font that comes with Flowbook (see typefaces.ts). Any text, so that new ones can be added. */
  typeface: z.string().max(40).optional(),
});

export const Point = z.object({ x: z.number(), y: z.number() });

export const TextSize = z.enum(['normal', 'large']);

export const NodeStyle = z.object({
  color: PaletteColor.optional(),
  textSize: TextSize.optional(),
});

/** A group draws a box around its steps; a lane is a band with its title down the side. */
export const ContainerStyle = z.enum(['group', 'lane']);

export const BranchKind = z.enum(['ifThen', 'valueEquals']);
export const DelayKind = z.enum(['fixed', 'untilDate', 'untilDayTime']);

/** Structured HubSpot fields. All optional: authors fill in what they know. */
export const HubspotFields = z.object({
  objectType: z.string().max(HUBSPOT_LIMITS.objectType).optional(),
  actionType: z.string().max(HUBSPOT_LIMITS.actionType).optional(),
  property: z.string().max(HUBSPOT_LIMITS.property).optional(),
  value: z.string().max(HUBSPOT_LIMITS.value).optional(),
  /** Create task: who gets it, and when it is due, e.g. "3 days after". */
  assignee: z.string().max(HUBSPOT_LIMITS.assignee).optional(),
  due: z.string().max(HUBSPOT_LIMITS.due).optional(),
  criteria: z.string().max(HUBSPOT_LIMITS.criteria).optional(),
  reenrollment: z.boolean().optional(),
  /** Branches: an if/then branch, or one path per property value. */
  branchKind: BranchKind.optional(),
  /** Delays: how long to wait, e.g. "2 days", "Close date" or "Weekdays at 9am". */
  delayKind: DelayKind.optional(),
  delay: z.string().max(HUBSPOT_LIMITS.delay).optional(),
});

export const FlowNode = z.object({
  id: Id,
  type: NodeType,
  /** Process steps only: drawn as a flowchart symbol (see symbols.ts). Any text, so that new ones can be added. */
  symbol: z.string().max(40).optional(),
  label: z.string().max(LIMITS.label),
  details: z.string().max(LIMITS.details).default(''),
  /** For the team only: taken out of everything a client gets. */
  internalNotes: z.string().max(LIMITS.internalNotes).optional(),
  /** Something still to be answered about this step. Clients see it. */
  openQuestion: z.string().max(LIMITS.openQuestion).optional(),
  position: Point,
  size: z.object({ width: z.number().positive(), height: z.number().positive() }).optional(),
  parentId: Id.optional(),
  style: NodeStyle.optional(),
  hubspot: HubspotFields.optional(),
  /** In the viewer, start with this node's branch collapsed. */
  defaultCollapsed: z.boolean().optional(),
  /** Clicking this node opens another sheet in the same workbook. */
  linkToSheetId: Id.optional(),
  /** A web page about this step, such as the workflow in HubSpot. Clients see it. */
  url: z
    .url({ protocol: /^https?$/ })
    .max(2000)
    .optional(),
  /** Containers only: drawn as a group box (the default) or a swimlane. */
  containerStyle: ContainerStyle.optional(),
});

export const FlowEdge = z.object({
  id: Id,
  source: Id,
  target: Id,
  label: z.string().max(LIMITS.edgeLabel).optional(),
  style: z
    .object({
      line: z.enum(['solid', 'dashed', 'dotted']).optional(),
      shape: z.enum(['orthogonal', 'straight', 'curved']).optional(),
      /** Arrowheads (see arrowsOf). Any text, so that new ones can be added. */
      arrows: z.string().max(40).optional(),
    })
    .optional(),
});

export const SheetMetadata = z.object({
  status: SheetStatus.optional(),
  owner: z.string().max(LIMITS.owner).optional(),
  lastReviewed: z.iso.date().optional(),
  // Web links only: a javascript: link from a crafted file or view-only link would run code.
  sourceUrl: z.url({ protocol: /^https?$/ }).optional(),
  summary: z.string().max(LIMITS.summary).optional(),
});

export const Sheet = z.object({
  id: Id,
  title: z.string().min(1).max(LIMITS.sheetTitle),
  kind: SheetKind,
  metadata: SheetMetadata.default({}),
  layoutMode: LayoutMode.default('tidy'),
  layoutDirection: LayoutDirection.default('down'),
  viewport: z.object({ x: z.number(), y: z.number(), zoom: z.number().positive() }).optional(),
  /** In the viewer, steps at this level (1 = the first steps) start with their branches closed. */
  collapseBelowLevel: z.number().int().min(1).max(20).optional(),
  /** Show a number on each step, for readers too. */
  numbered: z.boolean().optional(),
  /** The color key shown to readers: hide it, or rename what each color means. */
  legend: z
    .object({
      hidden: z.boolean().optional(),
      labels: z.partialRecord(PaletteColor, z.string().max(LIMITS.legendLabel)).optional(),
    })
    .optional(),
  nodes: z.array(FlowNode).default([]),
  edges: z.array(FlowEdge).default([]),
});

export const Workbook = z.object({
  id: Id,
  title: z.string().min(1).max(LIMITS.workbookTitle),
  client: z.string().max(LIMITS.client).default(''),
  /** Client logo as a data: URI, embedded so the file stays self-contained. */
  clientLogo: z.string().startsWith('data:image/').max(1_000_000).optional(),
  description: z.string().max(LIMITS.description).default(''),
  theme: BrandTheme.optional(),
  createdAt: IsoDate,
  updatedAt: IsoDate,
});

export const FlowbookFileV1 = z
  .object({
    format: z.literal(FORMAT_ID),
    version: z.literal(1),
    workbook: Workbook,
    sheets: z.array(Sheet).min(1),
    /** Set on client deliverables (HTML exports and links): when the snapshot was taken. */
    exportedAt: IsoDate.optional(),
  })
  .superRefine((file, ctx) => {
    const sheetIds = new Set<string>();
    file.sheets.forEach((sheet, s) => {
      if (sheetIds.has(sheet.id)) {
        ctx.addIssue({
          code: 'custom',
          message: `Duplicate sheet id "${sheet.id}"`,
          path: ['sheets', s, 'id'],
        });
      }
      sheetIds.add(sheet.id);
    });

    file.sheets.forEach((sheet, s) => {
      const nodeIds = new Set<string>();
      sheet.nodes.forEach((node, n) => {
        if (nodeIds.has(node.id)) {
          ctx.addIssue({
            code: 'custom',
            message: `Duplicate node id "${node.id}"`,
            path: ['sheets', s, 'nodes', n, 'id'],
          });
        }
        nodeIds.add(node.id);
      });
      sheet.nodes.forEach((node, n) => {
        if (node.parentId !== undefined && !nodeIds.has(node.parentId)) {
          ctx.addIssue({
            code: 'custom',
            message: `Node "${node.id}" is inside missing container "${node.parentId}"`,
            path: ['sheets', s, 'nodes', n, 'parentId'],
          });
        }
        if (node.linkToSheetId !== undefined && !sheetIds.has(node.linkToSheetId)) {
          ctx.addIssue({
            code: 'custom',
            message: `Node "${node.id}" links to missing sheet "${node.linkToSheetId}"`,
            path: ['sheets', s, 'nodes', n, 'linkToSheetId'],
          });
        }
      });
      const edgeIds = new Set<string>();
      sheet.edges.forEach((edge, e) => {
        if (edgeIds.has(edge.id)) {
          ctx.addIssue({
            code: 'custom',
            message: `Duplicate edge id "${edge.id}"`,
            path: ['sheets', s, 'edges', e, 'id'],
          });
        }
        edgeIds.add(edge.id);
        for (const end of ['source', 'target'] as const) {
          if (!nodeIds.has(edge[end])) {
            ctx.addIssue({
              code: 'custom',
              message: `Connector "${edge.id}" points to missing node "${edge[end]}"`,
              path: ['sheets', s, 'edges', e, end],
            });
          }
        }
      });
    });
  });

export type FlowbookFile = z.infer<typeof FlowbookFileV1>;
export type WorkbookData = FlowbookFile['workbook'];
export type SheetData = FlowbookFile['sheets'][number];
export type FlowNodeData = SheetData['nodes'][number];
export type FlowEdgeData = SheetData['edges'][number];
export type NodeType = z.infer<typeof NodeType>;
export type SheetKind = z.infer<typeof SheetKind>;
export type SheetStatus = z.infer<typeof SheetStatus>;
export type PaletteColor = z.infer<typeof PaletteColor>;
export type LayoutMode = z.infer<typeof LayoutMode>;
export type LayoutDirection = z.infer<typeof LayoutDirection>;
export type BrandThemeData = z.infer<typeof BrandTheme>;
export type BrandFont = z.infer<typeof BrandFont>;
export type HeaderStyle = z.infer<typeof HeaderStyle>;
export type ContainerStyle = z.infer<typeof ContainerStyle>;
export type BranchKind = z.infer<typeof BranchKind>;
export type DelayKind = z.infer<typeof DelayKind>;
export type TextSize = z.infer<typeof TextSize>;
export type HubspotFieldsData = z.infer<typeof HubspotFields>;
