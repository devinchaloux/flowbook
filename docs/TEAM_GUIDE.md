# Flowbook team guide

How the team keeps workbooks in Box, and what to send clients. It takes about five minutes to read.

## Get set up

1. Install **Box Drive** and sign in, so Box folders show up in Finder or File Explorer.
2. Open **https://devinchaloux.github.io/flowbook/** in **Chrome or Edge**. Other browsers can only download copies instead of saving back to the file.
3. **Install it.** Click **Install Flowbook** on the start screen, or the install icon at the right end of the address bar. Once installed, Flowbook:
   - opens in its own window, from the Dock, Start menu or Launchpad;
   - works with no internet;
   - opens a `.flowbook` file when you double-click it in Box Drive. The first time, the computer or Chrome may ask which app to use: choose Flowbook.

4. **Try the example.** Click **Explore an example** on the start screen (or **Help → Example workbook** any time). Its first sheet has steps that say what to try on them; its second is a finished workflow with notes, an open question and an internal note. Nothing in it is saved unless you save it.

When a new version comes out, Flowbook says so at the top of the window. Click **Reload to update** when it suits you.

## Box folders (set up once per team)

```text
Flowbook/
  Templates/                  team templates (see TEMPLATES.md)
  Clients/
    Client name/
      Working files/          .flowbook workbooks: the team edits these
      Deliverables/           PDFs, HTML files and pictures for the client
```

- The team gets **Editor** access to `Flowbook/`. The team templates guide explains who can change `Templates/`.
- **Clients never get access to `Working files/`.** If a client has a shared Box folder, put only deliverables there.
- Box keeps **version history** for every file. To undo a bad save, restore an earlier version in Box on the web.

## Working files and deliverables

|                | Working file (`.flowbook`)                                       | Deliverable (PDF, HTML, link, picture)                    |
| -------------- | ---------------------------------------------------------------- | --------------------------------------------------------- |
| Who it's for   | The team                                                         | The client                                                |
| Can be edited  | Yes, in Flowbook                                                 | No. It's a read-only snapshot                             |
| What's in it   | Every sheet: drafts, internal notes, everything                  | Only the sheets you choose when you share                 |
| When it's made | You save it (autosave saves a moment after each change, when on) | **Share…** or **Export…**, each time you want to send one |

A deliverable doesn't change when the workbook does. After changes, make it again and send the new one. The **Version** box on the PDF cover helps clients tell versions apart.

**Before you share, check what goes out.** A step's **notes**, **open question**, **web link** and **HubSpot fields** are part of what the client sees: in the viewer's step details and in the PDF's "Step details" pages. Put anything meant only for the team in **Internal notes**: they stay in the working file and are taken out of everything you share. Also set each shared sheet's status (Draft, Proposed, Live), owner and last-reviewed date. They show at the top of the sheet.

## What to send clients

| The client needs…                       | Send                                | How                                                                                                                                                                                                                      |
| --------------------------------------- | ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| A document to read, print or sign off   | **PDF**                             | Export → **Save PDF…** into the client's Box folder. Box previews it without a download. A wide workflow prints as an overview, then a section at a time, with markers such as “Page 7: Territory” where a line goes on. |
| To explore: search, open/close branches | **HTML file**                       | Share → **Save HTML file…** into the client's Box folder. Box's preview doesn't run it, so the client downloads it and opens it in their browser. It works offline and contacts no server.                               |
| A quick look, without a file            | **View-only link**                  | Share → copy the link. The diagram is inside the link itself, so **anyone with the link can open it, and it can't be taken back.** Use a PDF or HTML file in Box for anything sensitive.                                 |
| A picture for a slide or a doc          | **PNG** (or SVG for crisp resizing) | Export → **PNG** or **SVG**. The viewer's **Save picture** button does the same for what's on screen.                                                                                                                    |

Clients see the diagram first. On a computer, a short hint says to click a step for its details, and goes once they do. The **Legend** button shows what the colors mean; it starts open only if you gave a color a name of your own in the sheet's settings.

Clients don't need an account, Box access to the working file, or Flowbook installed for any of these.

## Day to day

- **Saving.** A new workbook shows **Save to computer** once you've changed it: save it into your Box folder in Finder or File Explorer, so the team can reach it. If you hadn't named the workbook, it takes the file's name. After that, Flowbook saves a moment after each change (turn this off under **File → Autosave**). **Ctrl+S** (Windows) or **Cmd+S** (Mac) saves now.
- **Earlier versions.** **File → Earlier versions…** goes back to how a workbook was, even after closing it. Flowbook keeps a version about every ten minutes while you work, for 60 days, in the browser you worked in. Versions made on another computer aren't in the list; for those, use Box's version history.
- **Opening files.** Drop a `.flowbook` file anywhere on the window to open it. A workbook opens on the sheet, and at the spot, where you left it. **Alt+↓** and **Alt+↑** (**⌥** on a Mac) go to the next and previous sheet.
- **Bringing in Xmind maps.** Drop an `.xmind` file on the window, or choose **File → Import from Xmind…**. It opens as a new workbook with a sheet for each map; the Xmind file isn't changed. Topics become steps in the same order. From a topic that starts with "Trigger:" or "Enrollment criteria:" on, they become HubSpot steps, in a box named after the workflow. "Type:", "Re-enrollment:" and "Description:" topics go into the trigger's **Details** instead of being steps, and a map's own name goes in the sheet's summary when only workflows hang from it. "If/then" topics become branches, and "Yes" and "No" become labels on the connectors. Notes, web links and colors come along, lines between topics turn into dashed connectors, and crossed-out text is mentioned in the step's notes. Topics you had folded start closed for clients. Pictures, icons, attached files and fonts stay behind. **Xmind notes become step notes, which clients see**, so look through them before you share.
- **Google Drive.** Where it's set up, **Save to Drive** and **File → Open from Google Drive…** work without anything installed, in any modern browser. Flowbook sees only the files you make with it or pick in Google's window. About once an hour Google wants a new sign-in: click **Reconnect to Drive** in the top bar. Until then your changes stay in the browser.
- **Switching workbooks.** Opening or starting another workbook saves your changes to this one first. If it has never been saved, or the save doesn't work, Flowbook asks: save it, stay, or let the changes go.
- **Two people, one file.** Neither Box nor Drive merges changes. If someone saved after you opened the file, Flowbook says **"This file changed after you opened it"** and lets you choose: save yours as a copy, load theirs, or overwrite. Agree who edits which workbook.
- **A closed tab or a crash.** Unsaved work comes back under **Unsaved work** on the start screen.
- **Big flows.** Flowbook handles sheets of several hundred steps. Past about 150 steps, a flow is easier for clients to read as several sheets joined by link steps (the **Link** button on a step's toolbar).
- **Getting around.** Scroll (or two-finger swipe) to move around; hold **Ctrl** (Windows) or **Cmd** (Mac) while scrolling, or pinch, to zoom. You can also drag the empty canvas, while **Move around** is chosen at the bottom left (it is at first). The zoom bar at the bottom right has **Fit** to see the whole sheet (**Shift+1**). The overview map and a preview of the clients’ color legend are under **View**.
- **Building with the mouse.** The bar on the left has the step types that fit the sheet, with the rest under **More**. Click one to add it after the selected step, or drag it onto the canvas: onto a connector to put it in between, onto a step to put it after that one, or onto empty space. Or hover a step to see a **+** on each side. Click the one that points along the flow to add the next step (in between, when a step already follows), the one on the other side to put a step in before, or one at the side to add another branch from that step, on that side. A trigger starts its workflow, so it has no **+** before it and nothing can connect to it, except an action that enrolls records in that workflow. Point at a **+** to see what it does. Drag a **+** onto another step to connect them, or onto empty space to choose what to add (a shape or a HubSpot action). To add a step in the middle of a connector, click the connector and choose **Add step**. To move a connector, click it, then drag either end onto another step.
- **Step numbers.** **View → Show step numbers** puts a number on every step of a sheet, so people on a call can say "step 12". Clients, PDFs and pictures show the same numbers. They follow the flow and update as you add or move steps, so they can differ from a copy you sent earlier. Search for **12** or **step 12** to go to that step.
- **Collapsing branches.** To make room on a big sheet, point at a step and click the small arrow at its lower right to hide everything after it. A badge such as **7 more** shows how many steps are hidden; click it to bring them back. **Ctrl+.** (Windows) or **Cmd+.** (Mac) does the same for the selected step, and **View** has **Collapse all branches** and **Expand all branches**. This is only your view while you work: it isn't saved in the file and doesn't change what clients see. To choose what starts closed for clients, tick **Hide the steps after this one until clients open them** in the step's **Notes and details**. Deleting a collapsed step deletes only that step, not the ones hidden after it.
- **Moving steps.** **Auto-arrange**, a switch above the canvas, is on at first: steps line themselves up as you build. Turn it off to drag steps anywhere, or move the selected ones with the arrow keys; nothing moves until you do, and a side **+** adds a step on that side. Turn it on again and every step goes back in line; **Undo** returns them to where you had them. With it on, drag a step onto a connector to put it there, by itself, or past the first or last step of its run to make it the first or last. Drag it onto another step to put it right after that one. If nothing follows that step, or it is a question, everything after the step you drag comes along. Drag it along its row to change the order of branches. Drag a flow's first step, or a group by its title, to move the whole flow. Drag a swimlane by its title past another to change their order. Hold **Alt** (Windows) or **Option** (Mac) while dragging to leave the original and drag a copy. A note, or a step connected to nothing, stays where you put it, and only moves aside when a flow needs the room. Anywhere else, a step slides back. **Arrange → Tidy up the whole sheet** puts everything in a row again, and **Top to bottom** and **Left to right**, above the canvas, turn the whole sheet.
- **Changing a step.** Click a step and a toolbar appears beside it (or at the top of the canvas when space is tight): type, color, large text, link to another sheet, group and delete. Click a connector for its label, line (solid, dashed, dotted), arrow (one way, both ways or none) and shape. **Arrow → Flip direction** turns it around: the step it led to now comes first, and with Auto-arrange on the steps line up again to match. Right-click a connector for the same choices.
- **Flowchart symbols.** Besides the everyday shapes, a step can be a subprocess, input / output, document, multiple documents, database, manual step, manual input, preparation, wait, or an on-page or off-page reference. Pick one from the step's type on its toolbar, from **Insert**, from **More** in the bar on the left, by dragging a **+** onto empty space, or press **/** and type its name. Changing a step's type keeps its label, notes and connectors. References are meant for a letter or number, such as “A”; link an off-page reference to its sheet with the toolbar's **Link** button. A colleague whose Flowbook hasn't updated yet sees these as plain steps, and nothing is lost when they save.
- **Deleting a step.** The step before it connects to the step after it. If several steps followed, as after a decision, they stay on the sheet unconnected, and a message offers **Undo** or **Delete them too**.
- **Notes and HubSpot fields.** Click **Notes and details**, above the canvas on the right, to open a panel beside the canvas. It shows whichever step is selected and stays open, also next time, until you close it. With nothing selected it lists the sheet's steps that have notes; click one to go to it. To start writing right away, click **Notes** on a step's toolbar or press **Alt+Enter**; **Esc** takes you back to the canvas. The panel goes away while you hide the menus to share your screen.
- **Open questions.** In the same panel, write what still needs an answer under **Open question**. The step gets an orange **?**, in client copies too. Clear the text once it's answered.
- **Internal notes.** Also in that panel, in the box marked **Only your team**. A small lock marks the step in the editor; clients never get the note or the lock.
- **Workbook summary.** **View → Workbook summary…** lists every open question, every sheet with its status, owner and trigger, and every property, list, email, team and workflow the HubSpot steps name, with the steps that use each one. **Steps to fill in**, at the end, lists the steps it can’t read in full, such as a branch that doesn’t say which property it checks. Clear that list before relying on the summary to change a property, and remember it knows only what’s in the workbook, not what’s live in HubSpot. **Copy table** pastes into Google Sheets or Excel. Clients have the same summary in the HTML file and the link.
- **HubSpot actions.** On an Action step, click **Choose action** and pick one, such as Set property. Its pattern goes in the label ("Set property: ___ = ___"): type over each blank, press **Tab** for the next one, and the fields fill in from the label. **Notes and details** shows the fields that fit the action, such as Title, Assigned to and Due for Create task.
- **Settings.** The **Settings** button (the gear) in the top bar has tabs for the workbook, the current sheet and branding. Click the sheet's title to go straight to its settings. The font is under **Branding**: it shows on the canvas and travels inside client copies and PDFs.
- **Many sheets.** The tabs stay in one row; the arrows at its ends, or the mouse wheel over it, bring the others into view. **24 sheets** (or however many there are) at the left lists them all: type part of a name and press **Enter** to go there. **Ctrl+K** (Windows) or **Cmd+K** (Mac) opens the list too. If what you typed is in a step rather than a sheet's name, the last line of the list finds it there. Clients get the same tabs and list.
- **Finding a step.** **Ctrl+F** (Windows) or **Cmd+F** (Mac) searches every sheet by label, notes and fields. **Enter** goes to the next match.
- **Renaming something everywhere.** After a property or a team is renamed, press **Ctrl+H** (Windows) or **Cmd+Shift+H** (Mac), type the old and new names, and choose **Replace** for one step or **Replace all** for every sheet, connector labels included. Only whole words change, in any capitals and in the plural too: “contact” to “company” also turns “Contacts” into “Companies”, and leaves “Last contacted” alone. One **Undo** takes it all back.
- **A similar workflow for another object.** Right-click any step and choose **Select whole workflow**, then copy and paste. The copy lands beside the original, or on whichever sheet you paste it. While the copy is still selected, press **Ctrl+H** (**Cmd+Shift+H**) and replace “contact” with “company”: **Only in the … steps you selected** is ticked, so the original stays as it is. Untick it to replace on every sheet. Web links are copied unchanged, so check that they point to the right workflow.
- **Web links.** Copy the address of a workflow, list or document, select a step and paste: the step gets a link such as **↗ HubSpot**. Or fill in **Web link** in **Notes and details**. Clients see the link too, but a HubSpot page opens only for people with access to that account.
- **A picture for a message.** **Ctrl+Shift+C** (Windows) or **Cmd+Shift+C** (Mac) copies the selected steps as a picture, or the whole sheet with nothing selected. Paste it into Slack, an email or a slide. Internal notes are never in it.
- **Right-click** a step, a connector or the canvas for what you can do there.
- **Questions become decisions.** End a step's label with **?** and it turns into a decision with **Yes** and **No**. **Ctrl+Z** turns it back.
- **Waits become delays.** On a HubSpot step, a label such as “Wait 2 days” makes it a Delay with the time filled in, typed or pasted in a list. **Ctrl+Z** turns it back.
- **“End” ends the flow.** A step you call just **End** becomes an End step.
- **Starting a sheet.** An empty sheet asks what you’re mapping: **a process**, **a HubSpot workflow** or **a decision tree**. Your choice sets the first step and which step types come first in the menus. Any sheet can still use every type, and you can change the kind later in **Settings**.
- **Several workflows on one sheet.** Click **Separate workflow** in the bar on the left (**Separate flow** on other sheets) to start another one, not connected to the first. To keep them apart, click a step and choose **Arrange → Box the whole flow**, or right-click it: everything connected to that step goes in one box, ready for a name. Steps you add later join the box.
- **Starting from a list.** Write the workflow as a list in a document, copy it, and paste it on an empty sheet (or use **Insert → Steps from a list…**). Each line follows the one before it. Under a question, indent **Yes:** and **No:** with their steps below them. The next line that isn't indented is where the branches meet again. A chain on one line, such as “Receive invoice → Check it → Pay”, works too. Start the list with **Trigger:** and the sheet becomes a HubSpot workflow, with waits, branches and actions recognized.
- **Talking it through instead of writing a list.** An AI assistant can write the list for you. Set it up once: on an empty sheet, choose **Paste a list…**, then **Copy instructions**. In Claude, paste them into a chat and ask it to make a skill from them. For a custom GPT or a Gem, paste them into its instructions. From then on, go to that assistant and describe the process in your own words, dictate it, or paste call notes. It answers with a list, and only that list goes into Flowbook. What was left unclear comes back as **open questions** on the steps. Check the steps before you share them.
- **Building with the keyboard.** With a step selected, **Enter** adds the next step and **Tab** adds another branch from it. To set up several branches before you know what is in them, press **Tab** once for each, or keep clicking the **+** at the step's side, and name them later. If a step already follows, Enter puts the new one in between. After a question, Enter goes to the blank **Yes**, and an arrow key goes from there to the blank **No**, ready to type. The arrow keys follow the flow: down from a question goes to its first branch. **Ctrl** (Windows) or **Cmd** (Mac) with an arrow key adds a connected step in that direction. While you type a label, **Enter** finishes it and **Tab** finishes it and adds the next step, so you can type a whole chain without the mouse.
- **Selecting several steps.** Hold **Shift** and drag on empty canvas to draw a box (or choose **Select** at the bottom left and just drag), or **Shift+click** (or **Ctrl/Cmd+click**) to add steps one at a time. For everything in one workflow, right-click a step and choose **Select whole workflow**.
- **Where the keys go.** The building keys work while the canvas or a step has focus. In a menu or the toolbar, **Esc** takes you back to the canvas; with nothing selected, **Tab** moves on to the rest of the page.
- **Menus.** Every command is in the menus along the top (**File, Edit, View, Insert, Arrange, Help**), with its shortcut beside it. **F10** moves to the menus from the keyboard.
- **Sharing your screen.** **View → Hide menus while sharing your screen** (`Ctrl+\` on Windows, `Cmd+\` on a Mac) leaves only the diagram, the sheet tabs and the zoom bar. You can go on adding and changing steps. **Show menus** at the bottom left, or the same keys, brings everything back.
- **Keyboard.** The keys for what you have selected show along the bottom of the canvas (turn them off with **View → Show quick keys**). Press **?** for all of them.

## For clients who use the keyboard or a screen reader

In the viewer (HTML file or link):

- **Scroll** moves around; **Ctrl/Cmd+scroll** or pinching zooms.
- **Tab** reaches the steps.
- **Arrow keys** move to the next step in that direction.
- **Enter** shows a step's details.
- **Space** opens or closes what comes after a step.
- **/** jumps to search.

Screen readers read each step's type, label, and anything hidden under it.

## Something's wrong

Click **?** at the top right, choose **Diagnostics…**, click **Copy diagnostics**, and paste the result into your message. It lists file names, times and errors, but no workbook content.
