# Flowbook: product and build plan

_Last updated: 2026-12-15 (v2: changed to a file-based app with no accounts)_

## 1. Goals

| #   | Requirement                                                     | How Flowbook meets it                                                                                                                                                                                   |
| --- | --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| R1  | Anyone at the company can use it                                | A free web app on GitHub Pages: **no accounts, no sign-in, no database**. Who can see and edit a workbook is set by the Box folder it's saved in.                                                       |
| R2  | Many diagrams in one document, shareable whole or one at a time | **Workbook → sheets** model, like Excel. A workbook is one file. Deliverables can be exported for the whole workbook or for chosen sheets.                                                              |
| R3  | Build decision trees and workflows quickly                      | Keyboard-first building, auto-layout, an outline-to-tree paste, templates, and a node set built for HubSpot work.                                                                                       |
| R4  | The core of Lucidchart or Miro, without the extras              | Infinite canvas, shapes, connectors with labels, containers or swimlanes, styling, align and snap, undo, copy and paste. Nothing beyond that.                                                           |
| R5  | Clients can read it easily, explore it, but not edit it         | Clients only ever get **read-only deliverables**: an interactive viewer (an HTML file or a view-only link) where they can pan, zoom, expand or collapse branches, click a node for details, and search. |
| R6  | Export to PDF or something more shareable                       | Vector PDF, PNG and SVG, a **single-file interactive HTML** export, and a **view-only link** that carries the diagram inside it.                                                                        |

**Guiding rules:**

- Each feature must help someone **document a process** or **explain it to a client**. If it doesn't, it's left out.
- Flowbook stores nothing. Files live in Box, and the app is a tool that opens them, like a text editor.

---

## 2. How it works

```
 Box (synced to your computer by Box Drive)       Flowbook (static web app on GitHub Pages)
 ┌───────────────────────────────┐   open / save   ┌───────────────────────────────────┐
 │ Clients/Acme/                 │ ◀─────────────▶ │ Editor: workbooks, sheets, canvas  │
 │   Acme RevOps.flowbook        │                 │                                    │
 │   Acme RevOps.pdf             │ ◀── export ──── │ Export: PDF · PNG · SVG · HTML ·   │
 │   Acme Lead Routing.html      │                 │         view-only link             │
 └───────────────────────────────┘                 └───────────────────────────────────┘
                                                     Viewer: opens exported HTML files and
                                                     view-only links (read-only)
```

- **Working file:** `Name.flowbook` is a small JSON file holding the whole workbook (all sheets, notes, styles and the client logo).
  - It's for internal use. It is what you open and edit.
  - Clients never get this file. They get deliverables.
- **Opening and saving:**
  - In Chrome or Edge, Flowbook opens a `.flowbook` file from the Box Drive folder and **saves back to the same file**, like a desktop app. Autosave is optional.
  - In Safari or Firefox, "Save" downloads a copy instead.
- **Access:** set by the Box folder.
  - Team folders give everyone at the company **edit** access (the agreed default).
  - Version history comes from Box.
- **Deliverables for clients**, always read-only, for the whole workbook or chosen sheets:
  1. **Interactive HTML file:** one file holding the viewer and the data. It works offline and needs no login.
     - Box doesn't display HTML files as web pages, so clients download it and open it in their browser.
  2. **View-only link:** the diagram data is compressed into the part of the link after the `#`, which browsers never send to the server.
     - Clicking it opens the viewer on GitHub Pages, and no server stores the diagram.
     - It works best for one or a few sheets. Very large workbooks make very long links, and the export warns when that happens.
  3. **PDF:** previews right inside Box, and works for decks, SOWs and printing.
- **Snapshots:** every deliverable is a snapshot. After edits, export again and replace the file in the client's Box folder, or send a new link.

---

## 3. Features we will build

### 3.1 Files, workbooks and sheets

- **Files:**
  - New, Open, Save and Save As, for `.flowbook` files.
  - A start screen of **recent files**. Chrome asks for permission again with one click per session.
  - **Crash recovery:** unsaved changes are kept in the browser, so a closed tab or a crash doesn't lose work.
  - **Changed-file check:** if someone else saved the file after you opened it, Flowbook warns you before saving. You choose "Reload theirs" or "Save as a copy", and nothing is overwritten silently.
- **Workbooks** have a title, client name, client logo, description, and an ordered list of **sheets** shown as tabs along the bottom, as in Excel.
- **Sheets:**
  - Add, rename, reorder, duplicate and delete. Copy a sheet into another workbook with copy and paste between open files.
  - Each sheet has a **kind** that sets its defaults: `Flowchart`, `Decision tree` or `HubSpot workflow`.
  - Each sheet has a **metadata header**, shown in both the editor and the viewer: status (Live, Draft, Proposed, Deprecated), owner, last reviewed date, a link to the source (for example the workflow URL in HubSpot), and a short summary.
- **Links between sheets:** a node can point to another sheet, for example "Enrolls in → Lead Rotation". Clicking it opens that sheet. In an export of selected sheets, links to sheets left out appear as plain labels.

### 3.2 Canvas editor (the core of a Lucidchart-style tool)

- Infinite canvas with pan and zoom, a minimap, fit to screen, and an optional grid with snapping.
- **Node shapes:** process (rectangle), decision (diamond), start/end (pill), note, and container (group or swimlane). Added later: the standard flowchart symbols (subprocess, input / output, document, database and so on).
- **Connectors:** straight, orthogonal or curved. They carry labels (for example "Yes", "No" or "Lifecycle = MQL"), take arrowheads, and reconnect when you drag their ends.
- Multi-select, align and distribute, bring forward or send back, lock nodes.
- Undo and redo, plus copy, paste and duplicate, within a sheet and across sheets and files.
- **Styling** stays small: a fixed palette of about 8 colors, 3 line styles and 2 font sizes, so diagrams look consistent without effort. A **legend** is built automatically from the colors used, and authors can rename its entries.
- Node text is markdown-lite (bold, italics, line breaks). Every node also has a **details panel** for longer notes, which the viewer shows on click.

### 3.3 Fast building (the main differentiator)

- **Keyboard-first creation:**
  - `Tab` adds a connected child.
  - `Enter` adds a sibling.
  - Arrow keys move between nodes.
  - Typing edits the selected node's label.
  - `/` opens a quick menu for choosing the node type.
- On a decision node, `Tab` creates **Yes/No branches** in one keystroke. Branch labels can be set to other values, such as a list of property values.
- **Auto-layout** uses ELK, top-down or left-right. Each sheet has a mode:
  - **Tidy:** the layout is recalculated whenever you edit.
  - **Freeform:** nodes stay where you drag them, and you can run "Tidy up" once on demand.
- **Outline to tree:** paste an indented list (from Google Docs, Notion, Slack or a text file) and get a diagram. Indentation becomes parent and child. Lines like `? Is owner assigned?` become decision nodes.
- **Templates:**
  - Built-in starters: Lead routing, Lifecycle stage progression, Deal stage automation, MQL to SQL handoff, Generic decision tree.
  - **Team templates** are ordinary `.flowbook` files in a shared Box "Templates" folder. Starting from one opens a new, unsaved copy, so the template itself is never changed (see `docs/TEMPLATES.md`).

### 3.4 RevOps and HubSpot kit

- HubSpot node types, each with its own icon, color and structured fields in the details panel:
  - **Enrollment trigger:** object type, criteria (free text or structured), and whether re-enrollment is on.
  - **If/then branch** and **value-equals branch**, with named branches.
  - **Delay:** fixed time, until a date or property, or until a weekday or time.
  - **Actions:** set property, create record, create task, send email, rotate owner, add or remove from list, webhook, custom code, enroll in another workflow.
  - **Goal / unenrollment criteria**, and **End**.
- Structured fields (object, property, value) are what make search and the viewer details useful. Free-text notes still sit alongside them.
- All of these are standard nodes with extra fields. A HubSpot sheet uses the same editor as everything else.

### 3.5 Client viewer (read-only, interactive)

Used by both the exported HTML file and view-only links.

- **Branding:** a configurable **brand theme** (name, logo, colors, fonts) for whoever is using Flowbook, with the **client's logo** in the header (the agreed default). No organization's branding is built into the code. It shows the workbook title, the sheet tabs that were included, and each sheet's metadata header.
- Pan, zoom, fit to screen, and works on phones and tablets.
- **Expand and collapse:**
  - A collapsed node shows a badge such as "+7".
  - Containers collapse into a single summary node.
  - "Expand all" and "Collapse all" are always available.
  - Authors pick the **default** state (for example, every branch collapsed below level 2) so clients start with an overview.
  - For flows where branches merge back together, collapsing a node hides only the nodes that are reachable _solely_ through it. This keeps the diagram correct.
- **Click a node** to open the details panel with notes and HubSpot fields.
- **Highlight path:** clicking a node highlights the route from the start to it.
- Search across the sheet, which highlights and jumps to matches.
- **"Print / Save as PDF"** button.
- The viewer includes **no editing tools**.

### 3.6 Export

- **Choose what to include:** the whole workbook, the current sheet, or a set of chosen sheets. This replaces "share a single sheet".
- **Interactive HTML file:**
  - A single `.html` file holding the viewer plus the selected data.
  - It opens in any browser, offline, with no account.
- **View-only link:** the data is compressed into the part of the link after the `#`, and the link opens the viewer on GitHub Pages. The export shows the link length and recommends the HTML file instead when the link is too long.
- **PDF (vector):**
  - Options are **fit to one page** or **split across pages** for each sheet.
  - Includes an optional **cover page** (the brand theme plus the client logo, workbook title, client, date and version label) and a contents page.
  - Each sheet starts on a new page, with its metadata header and legend.
  - Includes an optional **appendix** listing every node's notes and details, so a printed copy loses nothing.
- **PNG and SVG** of the current sheet, at the current expand/collapse state or fully expanded.

---

## 4. Features we considered and dropped (or deferred)

| Feature                                                                                                 | Decision              | Why                                                                                                                                                                                                                                                                                                   |
| ------------------------------------------------------------------------------------------------------- | --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Hosted app with accounts and a database** (company sign-in, share links that update when you publish) | **Dropped (v1 plan)** | It needs accounts, hosting, a security setup and ongoing ownership. Files in Box use permissions and version history we already have, cost nothing, and keep client data off any server we run. The cost is that client deliverables are snapshots, not links that update themselves.                 |
| **Revocable or expiring share links**                                                                   | **Dropped**           | Without a server, a link or file can't be withdrawn once sent. For anything sensitive, share the PDF or HTML file through a Box folder, where access can be removed, rather than sending a link.                                                                                                      |
| **Box API integration** (open and save in Box from the browser, without Box Drive installed)            | **Deferred**          | Needs a Box developer app (an account and an admin approval). Box Drive plus Chrome or Edge saving to the same file gives the same result for free. Revisit if Box Drive is a blocker.                                                                                                                |
| **Making the working file self-viewing** (save the workbook itself as HTML)                             | **Dropped**           | Mixing editable files and client deliverables makes it easy to send the wrong one. Keeping `.flowbook` (internal, editable) separate from exports (client-facing, read-only) is safer and keeps working files small.                                                                                  |
| **HubSpot workflow import**                                                                             | **Deferred**          | API tokens for client portals are rarely available, and without a server the browser can't call HubSpot's API directly. Fast keyboard building plus templates covers the need. A "paste workflow JSON" importer was considered and dropped (there is no practical way to get the JSON).               |
| **Writing workflows back to HubSpot**                                                                   | **Dropped**           | Risky, since a diagram could change a live portal. Flowbook documents workflows and does not run them.                                                                                                                                                                                                |
| **Real-time co-editing** (live cursors, edits merging as they happen)                                   | **Dropped**           | Can't work with plain files, and workflow docs usually have one author at a time. The changed-file check prevents overwrites.                                                                                                                                                                         |
| **Comments and client feedback threads**                                                                | **Deferred**          | Without a server there's nowhere to store comments. Client feedback comes by email or call, and the node notes hold internal comments.                                                                                                                                                                |
| **Freehand drawing, sticky-note brainstorming, voting, timers, reactions**                              | **Dropped**           | These are Miro's whiteboard features, not process documentation. They're the extras we're deliberately skipping.                                                                                                                                                                                      |
| **Large shape libraries** (UML, BPMN, AWS or network icons, org charts)                                 | **Dropped**           | A small, focused shape set plus the HubSpot kit covers RevOps work, and a short palette keeps diagrams consistent.                                                                                                                                                                                    |
| **Per-workbook editor lists or locks inside the app**                                                   | **Dropped**           | Box folder permissions already handle this. Box's own file lock can be used when needed.                                                                                                                                                                                                              |
| **Native mobile or desktop apps**                                                                       | **Dropped**           | The viewer works on phones and tablets. Editing is a desktop task in Chrome or Edge. An installable browser app (PWA) is a cheap later option.                                                                                                                                                        |
| **Importing Lucidchart, Visio or draw.io files**                                                        | **Dropped**           | Those formats are complex, and existing diagrams are faster to rebuild with outline-to-tree or templates.                                                                                                                                                                                             |
| **PowerPoint or Visio export**                                                                          | **Dropped**           | PDF, PNG and SVG drop into slides fine.                                                                                                                                                                                                                                                               |
| **Mermaid import and export**                                                                           | **Deferred**          | Outline-to-tree covers building from text. Mermaid is a small add-on later.                                                                                                                                                                                                                           |
| **AI generation** (describe a workflow, get a diagram)                                                  | **Deferred**          | Promising, but it raises data-handling questions about client details and would need a server or API key. It's a backlog candidate once the file format is stable.                                                                                                                                    |
| **Fine-grained sharing** (per-node visibility, redacting branches)                                      | **Dropped**           | Exporting chosen sheets covers this. To hide part of a sheet, duplicate it, trim the copy, and export that.                                                                                                                                                                                           |
| **Using an existing tool** (Lucidchart, Miro, FigJam, Whimsical)                                        | **Rejected**          | Per-seat costs for everyone at the company, no workbook/sheet model, weak collapsible read-only views for clients, and no HubSpot-specific nodes.                                                                                                                                                     |
| **Building on an embeddable editor** (draw.io, Excalidraw, tldraw)                                      | **Rejected**          | draw.io is powerful but hard to restyle and to give structured HubSpot data and collapsing. Excalidraw is freehand-first. tldraw needs a commercial license for production use. React Flow is MIT-licensed, structured (nodes and edges as data), and makes collapse and auto-layout straightforward. |

---

## 5. Technical design

- **Stack:**
  - React + TypeScript + Vite.
  - React Flow (`@xyflow/react`, MIT) for the canvas, and ELK.js for auto-layout.
  - Zod to validate files.
  - svg2pdf.js + jsPDF for vector PDF.
- **Hosting:** GitHub Pages, deployed by GitHub Actions from `main`. The app's code is public. **No workbook data is ever sent to it.**
- **One codebase, two builds:**
  - **Editor:** the full app at `/`.
  - **Viewer:** read-only, at `/view` for links. It is also built as a single-file bundle that gets placed inside HTML exports.
  - The viewer, HTML export, links and PDF all share one rendering path, so they always look the same.
- **File format (`.flowbook`, JSON):**
  ```
  { format: "flowbook", version: 1,
    workbook: { id, title, client, clientLogo (data URI), description, updatedAt },
    sheets: [ { id, title, kind, metadata, layoutMode, viewport,
                nodes: [ { id, type, label, details, hubspot, style, position,
                           parentId, defaultCollapsed } ],
                edges: [ { id, source, target, label, style } ] } ] }
  ```
  - The `version` field plus upgrade code mean old files and old view-only links keep opening after the format changes.
  - Tests cover every past version.
- **Opening and saving** use the browser's File System Access API (Chrome and Edge), which saves to the same file. Other browsers fall back to upload and download. The `lastModified` value recorded at open time drives the changed-file check.
- **Link encoding:** the selected sheets are compressed with deflate and written to `#d=…` in base64url form, with the format version included. The part after `#` is never sent to GitHub's servers.
- **Privacy rules (the repository is public):**
  - No client data, exports, screenshots or HubSpot data in the repository.
  - Built-in templates use made-up companies.
  - No analytics or third-party scripts in the viewer, so client data never leaves the client's browser.

---

## 6. Build plan

Size estimates assume one developer. **S** is about 1 to 2 days, **M** is about 3 to 5 days, and **L** is about 1 to 2 weeks.

### Phase 0: Foundations and a Box test (S to M)

- [x] Set up Vite + React + TypeScript, with ESLint, Prettier and Vitest.
- [x] Add GitHub Actions to lint, type-check, test and build on every PR, and to deploy `main` to GitHub Pages.
- [x] Define the file format v1 with Zod validation, sample files and the upgrade structure.
- [ ] **Box Drive test** (built, waiting on a manual run; see [`BOX_DRIVE_TEST.md`](BOX_DRIVE_TEST.md)): confirm that Chrome and Edge can open and save in place inside the Box Drive folder on **Mac and Windows**, including files that aren't downloaded locally yet ("online-only").
  - Chrome blocks some system folders, so this is the main risk in the file-based plan.
  - If it fails, use download-to-save and raise the priority of the Box API option.
- **Done when:** the deployed page can open a sample `.flowbook` file from Box Drive, change it, and save it back on both Mac and Windows.

### Phase 1: Editor core (L)

- [x] Add autosave to the file and crash recovery. _(New, Open, Save, Save As, recent files and the changed-file check were built in Phase 0 for the Box test.)_ Autosave is on by default and can be turned off in the top bar. Unsaved work is kept in the browser and offered back on the start screen.
- [x] Add the workbook settings (title, client, logo) and the sheet tab bar with add, rename, reorder, duplicate and delete.
- [x] Set up the React Flow canvas: pan, zoom, minimap, grid and snapping. _(The viewport is not saved in the file; each sheet opens fitted to view.)_
- [x] Add the base node shapes and connectors with labels.
- [x] Add selection, multi-select, align, undo/redo, and copy/paste (including between files).
- [x] Add keyboard building (`Tab`, `Enter`, arrows, `/` menu).
- [x] Add ELK auto-layout with the Tidy and Freeform modes. Tidy sheets lay out top-down or left-to-right.
- [x] Add the details panel and the metadata header.
- **Done when:** a 30-node decision tree can be built from the keyboard in under 5 minutes, saved to Box, reopened by a teammate, and edited by them. _(Covered by an end-to-end test against browser file storage; the Box part still needs the manual check in `docs/BOX_DRIVE_TEST.md`.)_
- **Internal alpha:** the team can start building in Flowbook at this point.
- **Carried forward:** containers and swimlanes can be placed and typed, but grouping and collapsing them is Phase 3. HubSpot types and their fields, and links to other sheets, can already be set in the details panel; Phase 3 adds icons and jumping between sheets.

### Phase 2: Viewer and interactive deliverables (M to L)

- [x] Add the brand theme setting (name, logo, main color, header style, font), used by the viewer and every export. It is saved in the workbook; each person can also keep a default for their new workbooks. Fonts first were ones already on the reader's computer; since 2026-12-23 six come with Flowbook.
- [x] Build the read-only viewer: branding with the client logo, sheet tabs, metadata header, pan and zoom, details on click, search.
- [x] Add expand and collapse: default state, badges, expand and collapse all, and correct handling where branches merge. Tidy sheets re-lay themselves out as branches open and close.
- [x] Add path highlighting and the mobile layout.
- [x] Add the export dialog for choosing sheets (the **Share** button).
- [x] Add the **interactive HTML export** (single-file viewer build). The file carries a security policy that blocks every network connection.
- [x] Add the **view-only link** export with the length warning.
- **Done when:** a two-sheet HTML export and a one-sheet link both open on a machine with no Flowbook access and no internet (the HTML file) or no login (the link). Both are read-only and include only the chosen sheets. _(Covered by end-to-end tests: the HTML file opens from disk in an offline browser and makes no requests; the link opens in a fresh browser with no storage.)_
- **Carried forward:** containers still don't collapse into a summary step (Phase 3, with containers). The viewer's "Print / Save as PDF" prints the current view; the full PDF export is Phase 4.

### Phase 3: RevOps kit and faster building (M)

- [x] Add the HubSpot node types with structured fields and icons. Each type shows only the fields that apply to it (branch type, wait type and length, action type with a list of common actions). Steps show an icon chosen from the action type, and steps added from an outline get their action type guessed from the label.
- [x] Add links between sheets. A linked step shows "→ sheet name"; clicking it jumps there, and a Back button returns. "New sheet" in the link field creates the sheet and links it in one step. Clients can follow links in the viewer too.
- [x] Add containers and swimlanes that collapse in the viewer. Select steps and press `Ctrl/⌘+G` (or Group / Lane in the toolbar). Groups are boxes around their steps; swimlanes are full-width bands (or full-height, for left-to-right sheets). Tidy sheets lay groups out together; on Freeform sheets, steps join or leave a group by dragging, and groups can be resized. In the viewer, clients can close a group into one summary step and open it again; the flow still runs through it, and search opens it. A group can start closed. Groups don't nest.
- [x] Add outline-to-tree paste. Paste an indented list onto the canvas (or use Outline… for a preview first). Bullets, tabs and Google Docs list levels all work. `?` makes a decision, `Yes:` names a branch, `[Delay]` sets a type, and `>` adds a note.
- [x] Add the built-in templates and set up the Box "Templates" folder. Five built-in starters (Lead routing, Lifecycle stage progression, Deal stage automation, MQL to SQL handoff, Decision tree), for a new workbook or as a new sheet. Team templates open from Box as a new copy. _(Setting up the Box folder itself is a manual step: see `docs/TEMPLATES.md`.)_
- [x] Add the auto-generated legend and the fixed style palette. The legend appears when a sheet uses two or more colors, names each color after the step types that use it, and can be renamed or hidden per sheet. Steps gain a large text size.
- **Done when:** a real HubSpot lead-routing workflow (about 25 actions) can be documented from a template in under 15 minutes. _(An end-to-end test grows the Lead routing template from 17 to 25 steps with the keyboard and an outline, checking types and fields along the way. Timing it on a real workflow is a check for the team.)_

### Phase 4: PDF and images (M)

- [x] Add the vector PDF: fit to one page or split across pages, branded cover page with the client logo, contents page, legend, and node-details appendix. Share → PDF has the options: large sheets split across pages (the default; a sheet is split only when fitting would print its steps under 8pt, and steps are never cut in half) or shrink to fit one page, Letter or A4, everything open or as clients first see it, cover page, contents, step details at the end, and an optional version label. Each sheet page has its title, status, owner, summary and legend. Text is real, selectable text in an embedded font, and the PDF has bookmarks and links from the contents page.
- [x] Add PNG and SVG export. Share → "Picture of this sheet" saves the current sheet with everything open or as clients first see it (closed groups and "+N more" badges). The viewer has a "Save picture" button that saves what the client is looking at.
- **Done when:** a 5-sheet workbook exports to a clean, readable PDF that previews correctly in Box. _(An end-to-end test exports the five built-in templates as one workbook and checks the cover, contents, bookmarks, every sheet's text, the step details, the embedded font and the size, which is under 1 MB. Previewing it in Box is a check for the team.)_
- **Ready for clients:** client deliverables can be sent at this point.

### Phase 5: Hardening

- [x] Accessibility pass (keyboard use in the viewer, contrast, screen-reader labels on nodes). In the viewer, arrow keys move between steps by what is on screen, Enter shows details, Space opens or closes a branch or group, and the sheet tabs work with the arrow keys. Every step is announced with its type, label, hidden steps, notes and links. Contrast fixes: a darker gray for secondary text, brand colors darkened when used for text, readable text on brand-colored headers, and steps off a highlighted route fade to gray without losing readable text. An automated check (axe, WCAG 2.2 AA) covers every screen in the end-to-end tests.
- [x] Performance check with sheets of 300 or more nodes. Checked with made-up 400- and 800-step sheets. Typing on a 400-step sheet took half a second per key because layout ran on every keystroke and froze the page. Layout now runs in a background worker, waits for a pause in typing on sheets of 150 or more steps, and unchanged steps aren't redrawn. Typing is now instant, adding a step takes under 0.2 seconds, and the viewer opens a 400-step sheet in under a second. A test keeps a 400-step sheet within limits.
- [x] Make the app installable (PWA) so it opens in its own window and works offline. Install from the start screen or the address bar. A service worker keeps the whole app, including layout and PDF export, for use with no internet. An update notice appears when a new version is out, and only changed files download. Once installed, double-clicking a `.flowbook` file opens it in Flowbook, ready to save in place.
- [x] Write a short team guide: Box folder setup, working files vs. deliverables, what to send clients. See `docs/TEAM_GUIDE.md`.

### Phase 6: Editor UX (in progress)

A review after Phase 5 found the editor slow to use: it is built like a form with a diagram attached. The full review, with findings, proposals and the plan, is in `docs/UX_REVIEW.md`. In short:

- [x] 6.1 Quick wins: scrolling pans, drag selects, readable zoom on open, zoom control, context menus, "?" makes a decision, less clutter on the canvas. Scrolling moves the canvas in the editor and the viewer; Ctrl/⌘+scroll and pinching zoom. Dragging on empty space draws a selection box; Space+drag or the middle button pans. A sheet opens whole if that is 75% or more, otherwise at 100% with the start of the flow at the top, clear of the toolbar. A zoom control (−, level, +, Fit) sits bottom-right, with Ctrl/⌘+= / − / 0, Shift+1 (fit) and Shift+2 (selection). Right-click menus on steps, connectors and the canvas. A step whose label ends in "?" becomes a decision with Yes and No (one Undo turns it back). The legend and minimap are off in the editor until turned on from the zoom bar (the minimap turns on by itself from 60 steps); Diagnostics moved to the Help menu; the workbook name renames in place. The Lead routing template now opens at 100% instead of about 55%.
- [x] 6.2 Build with the mouse: quick-add "+" handles, re-attach connectors. Hovering a step shows a "+" on each side. The one in the direction of the flow adds the next step, the one on the other side puts a step in before (it takes over the incoming connectors and their labels), and the two at the sides add a step beside it. Drag a "+" onto a step to connect them, or onto empty canvas to pick what to add (shapes and HubSpot actions). Select a connector and drag either end to another step to move it. A test builds a 10-step flow with two decisions, a Delay and an Action using the mouse only, in 17 clicks plus typing. The shape panel waits on question 3 in the review.
- [x] 6.3 Edit in place: selection toolbar, details panel only when needed, one Settings dialog, HubSpot action picker, find. A toolbar floats above the selected step with its type, color, large text, link to a sheet, details, group and delete; a selected connector gets one for its label, line and shape. The right-hand panel opens only for notes and HubSpot fields (the toolbar's **Details** button, **Alt+Enter** or the right-click menu) and closes with **Esc**; with nothing selected the canvas is full width. Workbook, sheet and branding settings are tabs in one **Settings** dialog, opened from the top bar, the sheet's title or the sheet tab's menu. Picking a HubSpot action puts its pattern in the label, such as "Set property: ___ = ___": type over each blank and **Tab** to the next, and the fields fill in from the label. **Ctrl/⌘+F** finds steps by label, notes or fields on every sheet.
- [x] 6.4 App bar, menus and look: menus with shortcuts, icons, keyboard model, first-save prompt, visual pass. The app bar has **File, Edit, View, Insert, Arrange** and **Help** menus that hold every command with its shortcut (**F10** goes to them), Undo and Redo are icons, and **Share…** sits on the right. The canvas toolbar and the zoom bar's Map and Legend buttons are gone: their commands are in Insert, Arrange and View. A new workbook shows **Save to Box** once it has changes, and **Autosave** moved to the File menu. Steps read better: type tags are larger and lead with their icon, HubSpot steps have their type's color down the left edge, and step text is a little larger. Keys work the flowchart way: with a step selected, **Enter** adds the next step, **Tab** adds a branch beside it, and **Ctrl/⌘+arrow** adds a connected step in that direction (while typing a label, Enter still finishes and Tab still finishes and adds the next step). Toolbar buttons use Lucide icons (ISC license) with tooltips that name the shortcut.
- [x] Fixes from the second review (`docs/UX_REVIEW_2.md`), after 6.4: the toolbar's Type and Link menus show every item; menu labels line up; **Shift+click** adds to the selection; the building keys only work on the canvas, so **Tab** moves focus everywhere else and typing on a button renames nothing; opening a file no longer marks it changed or rewrites it when only the Tidy layout moved its steps; type tags meet 4.5:1 contrast; a rename or type change keeps that step still instead of sliding the tree.
- [x] Deleting a step keeps the flow connected (M8), and HubSpot actions have fields that fit them (M9), such as Team or users for Rotate owner, and Title, Assigned to and Due for Create task. Still open from M9: opening the action list as soon as an Action is added.
- [x] RevOps handoff: open questions and internal notes on a step, and a workbook summary. Research into how RevOps teams document portals found three gaps: internal comments had nowhere safe to go, questions for the client got lost, and nothing listed which workflows touch a property. **Internal notes** are removed from every client copy, **open questions** are marked on the diagram, and **View → Workbook summary…** (also in client copies) gathers questions, sheets, and properties and assets from the steps' HubSpot fields, each copying as a table.
- [ ] Next from the second review: toolbar placement, balanced layout, grouping keeps branch order, one type list with icons, empty-state hints. See its recommended order.
- [x] 6.5 Starting, sharing and exporting: template thumbnails, Share and Export split with preview. The start screen and the template dialog show each template as a picture, drawn by the export code. **Share…** has the two copies clients explore (view-only link and HTML file). **Export…**, beside it, saves a PDF, PNG or SVG and shows the PDF page by page, or the picture, before you save; its result shows next to the button.
- [x] Fixes after trying 6.2:
  - Adding a step no longer moves the step you clicked from, and the view only pans if the new step would be off screen (it used to re-center on it).
  - Steps that shift to make room glide there instead of jumping.
  - Steps drag in Tidy layout (pulled forward from 6.6).
  - The canvas stays light when the computer uses dark mode.
- [x] 6.6 Layout you can steer: smart guides in Freeform. A dragged step snaps to the edges and centers of the steps around it, or to the same gap as its neighbors, and thin lines show what it lines up with; away from other steps it still snaps to the grid. (Dragging to move or reorder in Tidy was done earlier.)
- **Done when:** the five benchmark tasks in the review take fewer clicks after each step, and three new teammates can build and export a flow without help.

### Backlog

- Mermaid import and export
- Box API integration
- AI-assisted drafting
- Client feedback mode

---

## 7. Decisions log

| Date       | Decision                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 2026-12-15 | **File-based app with no accounts.** Workbooks are `.flowbook` files stored in Box. The app is hosted on GitHub Pages.                                                                                                                                                                                                                                                                                                           |
| 2026-12-15 | **Storage is Box**, through Box Drive.                                                                                                                                                                                                                                                                                                                                                                                           |
| 2026-12-15 | **Anyone at the company can edit by default**, handled with Box team folder permissions.                                                                                                                                                                                                                                                                                                                                         |
| 2026-12-15 | **Branding:** a configurable brand theme plus the client's logo on the viewer and PDF cover.                                                                                                                                                                                                                                                                                                                                     |
| 2026-12-15 | **HubSpot import moved to the backlog**, because client API tokens are rarely available.                                                                                                                                                                                                                                                                                                                                         |
| 2026-12-15 | **Ownership:** Flowbook is the personal work of its author, kept in a personal GitHub account. Organizations use it under a separate written license.                                                                                                                                                                                                                                                                            |
| 2026-12-15 | **License: all rights reserved** (see `LICENSE`). The repository stays public, but no use rights are granted beyond GitHub's own terms.                                                                                                                                                                                                                                                                                          |
| 2026-12-15 | **Hosting stays with the owner** at the personal GitHub Pages address, which view-only links depend on. A licensee that needs independence can host its own copy of the static site under its license.                                                                                                                                                                                                                           |
| 2026-12-15 | **Format addition:** sheets gain `layoutDirection` (`down` or `right`). Older files without it read as `down`, so no format version bump is needed.                                                                                                                                                                                                                                                                              |
| 2026-12-15 | **Format additions for the RevOps kit:** steps gain an optional `containerStyle` (group or lane) and text size; HubSpot fields gain branch type, wait type and wait length; sheets gain an optional `legend`. All optional, so no version bump.                                                                                                                                                                                  |
| 2026-12-15 | **Containers don't nest**, and step positions stay absolute in the file. One level of grouping keeps diagrams readable and files simple.                                                                                                                                                                                                                                                                                         |
| 2026-12-15 | **Format additions for sharing:** workbooks gain an optional `theme` (brand), sheets an optional `collapseBelowLevel`, and deliverables an `exportedAt` time. All optional, so no version bump.                                                                                                                                                                                                                                  |
| 2026-12-16 | **Exports share one drawing path:** PDF, PNG and SVG draw steps with the same components and styles as the editor, so they look the same everywhere.                                                                                                                                                                                                                                                                             |
| 2026-12-16 | **PDFs embed the Inter font** (SIL Open Font License), so text looks the same on every machine and stays selectable. PNG and SVG use the brand fonts.                                                                                                                                                                                                                                                                            |
| 2026-12-16 | **PDF library: jsPDF with svg2pdf.js** (both MIT). It loads only when a PDF is saved. No format changes in Phase 4.                                                                                                                                                                                                                                                                                                              |
| 2026-12-16 | **Layout runs in a background worker.** Where a worker can't start (the offline HTML export allows no extra files), it runs on the page as before.                                                                                                                                                                                                                                                                               |
| 2026-12-16 | **Installable app with a hand-written service worker**, generated at build time from the built files. No new dependency. Updates wait for the person to reload.                                                                                                                                                                                                                                                                  |
| 2026-12-16 | **Editor sheet tabs are navigation buttons**, not ARIA tabs, because each tab carries its own actions menu. The viewer's sheet tabs are ARIA tabs.                                                                                                                                                                                                                                                                               |
| 2026-12-16 | **HubSpot workflow JSON import dropped**: there is no practical way to get a workflow's JSON out of HubSpot.                                                                                                                                                                                                                                                                                                                     |
| 2026-12-16 | **Scrolling pans and dragging selects**, as in Lucidchart, Figma and Miro. Ctrl/⌘+scroll and pinch zoom. A setting for wheel-zooms can follow if mouse users ask for it.                                                                                                                                                                                                                                                         |
| 2026-12-16 | **View choices are per person**: minimap and legend preview are kept in the browser, not in the workbook file.                                                                                                                                                                                                                                                                                                                   |
| 2026-12-16 | **Phase 6 is editor UX**, from the review in `docs/UX_REVIEW.md`. Mermaid, Box API, AI drafting and client feedback stay in the backlog.                                                                                                                                                                                                                                                                                         |
| 2026-12-21 | **Deleting a step closes the gap only when there is one way to.** What led to it then leads to the one step that followed, keeping its label. When several steps followed, they stay unconnected and a notice offers Undo or deleting them too.                                                                                                                                                                                  |
| 2026-12-21 | **Format additions for Create task:** HubSpot fields gain an optional `assignee` and `due`. Other actions rename the existing `value` on screen only. All optional, so no version bump.                                                                                                                                                                                                                                          |
| 2026-12-22 | **Format additions for handoffs:** steps gain an optional `openQuestion` (clients see it) and `internalNotes` (removed when a client copy is made). Both optional, so no version bump. The workbook summary is worked out from the steps and never stored.                                                                                                                                                                       |
| 2026-12-23 | **Google Drive is in V1; Box sign-in waits for V2 or later.** Drive works from the browser alone, while Box needs a server to hold a secret. Flowbook asks only for files it made or that were picked in it. See [`GOOGLE_DRIVE.md`](GOOGLE_DRIVE.md).                                                                                                                                                                           |
| 2026-12-23 | **Six fonts come with Flowbook** (Inter, Open Sans, Montserrat, Poppins, Raleway, Lora; all SIL Open Font License), so a workbook looks the same on every computer. Client HTML files and SVGs carry the chosen font; PDFs embed it, with Inter for characters it lacks, such as arrows. View-only links may now fetch from Flowbook's own site, for the font files. The theme gains an optional `typeface`, so no version bump. |

## 8. Open questions (none block Phase 0)

1. **Browsers:** the plan assumes the team edits in Chrome or Edge. Is anyone on Safari only?
