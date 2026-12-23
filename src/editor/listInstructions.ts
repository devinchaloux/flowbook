import { actionTypes } from '../shared/hubspot';

/**
 * Instructions for an AI assistant (Claude, ChatGPT or any other) to turn a call transcript or
 * notes into a list Flowbook reads. Flowbook itself never sends anything: people copy these and
 * paste the answer back. They describe the format in model/outline.ts, so change them together.
 */
export const LIST_INSTRUCTIONS = `Turn a call transcript, meeting notes or a written description into a list that Flowbook, a diagram editor for RevOps teams, reads as a diagram. The text to use is below or attached. If there isn't any, ask me for it and stop there.

Before you write
- Find the process being described: what starts it, what happens in order, where it splits, and where each path ends. Leave out small talk, scheduling and side topics.
- People correct themselves on calls. Use the last thing they settled on.
- If they cover both how it works today and how it should work, write how it should work, unless I ask for today's version.
- Don't invent steps, names, numbers or property names. When something is unclear, missing or never decided, write what is known and add an open question to that step.
- If there are several separate processes, write only the main one.

How to write the list
- One step per line, in order. Each line follows the one before it. No bullets, numbers or bold.
- Keep a step short, about 3 to 8 words, starting with a verb. Put reasons, exceptions and details in a note.
- For a HubSpot workflow, make the first line "Trigger: " and what enrolls a record. For any other process, write the first step as a plain line, with no "Trigger:".
- For a decision, write a question ending in "?". Under it, indented by 2 spaces, every line starts with an answer and a colon: "Yes:" and "No:", or short names such as "Enterprise:" and "SMB:".
- An answer with one step goes on one line: "Yes: Send email: Welcome". For more steps, leave the answer on its own line and indent its steps 2 more spaces. A decision inside a branch works the same way, indented further.
- The first line after a decision that is back at the decision's own indentation is where its branches meet again. Don't repeat shared steps in each branch.
- When a path stops, make "End" its last step. If a path goes back to an earlier step, write "Go back to: " and that step's name, then "End".
- Write waits as "Wait 2 days" or "Wait until " and what it waits for.
- In a HubSpot workflow, start an action with one of these names when it fits, then a colon and the specifics: ${actionTypes.join(', ')}. For example "Set property: Lead status = New" or "Create task: Call the new lead". Otherwise use your own words.
- If the workflow has a goal that takes records out of it, add "Goal: " and the goal as the last line, not indented.
- For a note on a step, add a line under it starting with "> ". For an open question, start that line with "> Question: ". Clients can read both, so keep them neutral and leave out private remarks.

Example of a HubSpot workflow (another kind of process has the same shape, with plain steps and no "Trigger:" or "Goal:")
\`\`\`
Trigger: Contact submits the demo form
Set property: Lead status = New
Is it a large company?
  Yes:
    Rotate owner among Enterprise reps
    > Question: How many employees count as large?
    Create task: Call the new lead
    > Within 4 business hours
  No: Send email: Welcome
Wait 2 days
Did they book a meeting?
  Yes: End
  No: Create task: Follow up
Goal: Meeting booked
\`\`\`

Before you answer, check that every line directly under a question starts with an answer and a colon, that indentation uses spaces, and that every step comes from the text.

Answer with only the finished list, in one code block. If you left out other processes, name them in one line after it and offer to write them next.`;

/** The instructions, with the text to work from when there is some. */
export function instructionsFor(source: string): string {
  const text = source.trim();
  return text ? `${LIST_INSTRUCTIONS}\n\nThe text to use:\n\n${text}\n` : LIST_INSTRUCTIONS;
}

/** A time such as 00:12 or [1:02:45] at the start or end of a line, as transcripts have. */
const TIMESTAMP =
  /^[[(]?\d{1,2}:\d{2}(?::\d{2})?[\])]?(?=\s|$)|\s[[(]?\d{1,2}:\d{2}(?::\d{2})?[\])]?$/;

/** Whether text reads like a transcript or written notes, rather than a list of steps. */
export function readsLikeProse(text: string): boolean {
  const lines = text
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('>') && !l.startsWith('```'));
  if (!lines.length) return false;
  const timed = lines.filter((l) => TIMESTAMP.test(l)).length;
  if (timed >= 3 && timed >= lines.length / 4) return true;
  const words = lines.reduce((sum, l) => sum + l.split(/\s+/).length, 0);
  return words >= 40 && words / lines.length > 14;
}
