import { createSheet, type LayoutDirection, type SheetData, type SheetKind } from '../format';
import { addOutline, parseOutline } from '../model/outline';

/**
 * Starters that ship with Flowbook. Each is an outline (the same syntax people paste), so
 * they are easy to read and change. Names and values are generic examples.
 */
export interface Template {
  id: string;
  title: string;
  description: string;
  kind: SheetKind;
  direction?: LayoutDirection;
  summary: string;
  outline: string;
}

export const builtInTemplates: Template[] = [
  {
    id: 'lead-routing',
    title: 'Lead routing',
    description: 'A HubSpot workflow that assigns new leads by territory and company size.',
    kind: 'hubspotWorkflow',
    summary: 'Assigns new inbound leads to the right team and makes sure someone follows up.',
    outline: `
[Trigger] Contact submits a demo request form
  Set property: Lead status = New
    ? Country is in a sales territory?
      Yes:
        ? Company size
          1-200 employees: Rotate owner among SMB reps
            Create task: Call within 1 business day
              [Delay] 1 business day
                ? Task completed?
                  Yes: [End] Routed
                  No: Send internal notification to the SMB manager
          201+ employees: Rotate owner among Enterprise reps
            Send internal notification to the account executive
              [End] Routed
      No:
        Set property: Lead owner = Partner team queue
          Add to list: International leads
            [End] Done
[Goal] Contact becomes a sales qualified lead
`,
  },
  {
    id: 'lifecycle',
    title: 'Lifecycle stage progression',
    description: 'How a contact moves from subscriber to customer, and what moves them.',
    kind: 'flowchart',
    direction: 'right',
    summary: 'The rules that move a contact from one lifecycle stage to the next.',
    outline: `
[Start] New contact created
  Lifecycle stage: Subscriber
    ? Filled out a content form?
      Yes: Lifecycle stage: Lead
        ? Lead score 50 or higher?
          Yes: Lifecycle stage: Marketing qualified lead
            ? Sales accepts the lead?
              Yes: Lifecycle stage: Sales qualified lead
                Deal created
                  Lifecycle stage: Opportunity
                    ? Deal closed won?
                      Yes: Lifecycle stage: Customer
                        [End] Customer onboarding
                      No: Return to nurture
              No: Return to nurture
          No: Keep nurturing
      No: Stay a subscriber
`,
  },
  {
    id: 'deal-stages',
    title: 'Deal stage automation',
    description: 'A HubSpot workflow with one path per deal stage.',
    kind: 'hubspotWorkflow',
    summary: 'What happens automatically as a deal moves through the pipeline.',
    outline: `
[Trigger] Deal stage changes
  ? Which stage
    Appointment scheduled: Create task: Prepare the discovery agenda
    Contract sent: Send internal notification to the deal desk
      [Delay] 3 days
        ? Contract signed?
          Yes: [End] Done
          No: Create task: Follow up on the contract
    Closed won: Set property: Onboarding status = Not started
      Create record: Onboarding ticket
        Send email: Welcome to the customer
    Closed lost: Set property: Loss review = Needed
      [End] Done
[Goal] Deal reaches Closed won
`,
  },
  {
    id: 'mql-sql',
    title: 'MQL to SQL handoff',
    description: 'The handoff from marketing to sales, with who does what.',
    kind: 'flowchart',
    summary: 'How a marketing qualified lead becomes a sales qualified lead, or goes back.',
    outline: `
[Start] Contact becomes an MQL
  Assign to an SDR by territory
    SDR reviews within 1 business day
      ? Meets the qualification criteria?
        Yes: SDR books a discovery call
          ? Account executive accepts?
            Yes: Mark as SQL and create a deal
              [End] Handed to sales
            No: Return to the SDR with a reason
        No:
          ? Recycle or disqualify?
            Recycle: Return to nurture
            Disqualify: Mark as disqualified with a reason
              [End] Closed
`,
  },
  {
    id: 'request-approval',
    title: 'Request and approval',
    description: 'A general process: a request comes in, may need approval, and gets done.',
    kind: 'flowchart',
    summary: 'How a request is checked, approved when it needs to be, and carried out.',
    outline: `
[Start] Someone sends a request
Check that it has everything needed
? Does it need approval?
  Yes:
    Send it to a manager
    ? Approved?
      Yes: Schedule the work
      No: [End] Tell the requester why
  No: Add it to the queue
Do the work
Tell the requester it's done
[End] Done
`,
  },
  {
    id: 'decision-tree',
    title: 'Decision tree',
    description: 'Questions with yes and no answers, ending in outcomes.',
    kind: 'decisionTree',
    summary: '',
    outline: `
? First question
  Yes:
    ? Second question
      Yes: Outcome A
      No: Outcome B
  No:
    ? Third question
      Yes: Outcome C
      No: Outcome D
`,
  },
];

/** A new sheet built from a template. */
export function sheetFromTemplate(template: Template): SheetData {
  const sheet = createSheet(template.title, template.kind);
  if (template.direction) sheet.layoutDirection = template.direction;
  if (template.summary) sheet.metadata.summary = template.summary;
  sheet.metadata.status = 'draft';
  const items = parseOutline(template.outline, { hubspot: template.kind === 'hubspotWorkflow' });
  addOutline(sheet, items, { origin: { x: 0, y: 0 } });
  return sheet;
}
