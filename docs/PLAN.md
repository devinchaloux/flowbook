# Flowbook: product and build plan

_Last updated: 2026-12-15_

## 1. Goals

| # | Requirement | How Flowbook meets it |
|---|---|---|
| R1 | Anyone at the company can use it | A web app with company Google sign-in. Only accounts on the company domain get in, and no per-user setup is needed. |
| R2 | Many diagrams in one document, shareable whole or one at a time | **Workbook → sheets** model, like Excel. Share links point at either a workbook or a single sheet. |
| R3 | Build decision trees and workflows quickly | Keyboard-first building, auto-layout, an outline-to-tree paste, templates, and a node set built for HubSpot work. |
| R4 | The core of Lucidchart or Miro, without the extras | Infinite canvas, shapes, connectors with labels, containers or swimlanes, styling, align and snap, undo, copy and paste. Nothing beyond that. |
| R5 | Clients can read it easily, explore it, but not edit it | A read-only **viewer**: pan, zoom, expand or collapse branches, click a node for details, search. |
| R6 | Export to PDF or something more shareable | Vector PDF, PNG and SVG, plus a **single-file interactive HTML** export that works offline and needs no login. |

**Guiding rule:** each feature must help someone **document a process** or **explain it to a client**. If it doesn't, it's left out.

---

## 2. Features we will build

### 2.1 Workbooks and sheets
- A home page listing every workbook, with search and filters by **client**, owner and last edited date.
- A workbook has a title, a client name, a description and an ordered list of **sheets**, shown as tabs along the bottom, as in Excel.
- Sheets can be added, renamed, reordered, duplicated and deleted. A sheet can also be **moved or copied to another workbook**.
- Each sheet has a **kind** that sets its defaults: `Flowchart`, `Decision tree` or `HubSpot workflow`.
- Each sheet has a **metadata header**, shown in both the editor and the viewer: status (Live, Draft, Proposed, Deprecated), owner, last reviewed date, a link to the source (for example the workflow URL in HubSpot), and a short summary.
- **Links between sheets:** a node can point to another sheet, for example "Enrolls in → Lead Rotation". Clicking it opens that sheet. In a single-sheet share, links to sheets that aren't shared appear as plain labels.

### 2.2 Canvas editor (the core of a Lucidchart-style tool)
- Infinite canvas with pan and zoom, a minimap, fit to screen, and an optional grid with snapping.
- **Node shapes:** process (rectangle), decision (diamond), start/end (pill), note, and container (group or swimlane).
- **Connectors:** straight, orthogonal or curved. They carry labels (for example "Yes", "No" or "Lifecycle = MQL"), take arrowheads, and reconnect when you drag their ends.
- Multi-select, align and distribute, bring forward or send back, lock nodes.
- Undo and redo, plus copy, paste and duplicate, within a sheet and across sheets.
- **Styling** stays small: a fixed palette of about 8 colors, 3 line styles and 2 font sizes, so diagrams look consistent without effort. A **legend** is built automatically from the colors used, and authors can rename its entries.
- Node text is markdown-lite (bold, italics, line breaks). Every node also has a **details panel** for longer notes, which the viewer shows on click.
- Autosave, with a clear "Saved" indicator.

### 2.3 Fast building (the main differentiator)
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
- **Templates:** a starter set to begin with (Lead routing, Lifecycle stage progression, Deal stage automation, MQL to SQL handoff, Generic decision tree). Any sheet can also be saved as a template for the team.

### 2.4 RevOps and HubSpot kit
- HubSpot node types, each with its own icon, color and structured fields in the details panel:
  - **Enrollment trigger:** object type, criteria (free text or structured), and whether re-enrollment is on.
  - **If/then branch** and **value-equals branch**, with named branches.
  - **Delay:** fixed time, until a date or property, or until a weekday or time.
  - **Actions:** set property, create record, create task, send email, rotate owner, add or remove from list, webhook, custom code, enroll in another workflow.
  - **Goal / unenrollment criteria**, and **End**.
- Structured fields (object, property, value) are what make search and the viewer details useful. Free-text notes still sit alongside them.
- All of these are standard nodes with extra fields. A HubSpot sheet uses the same editor as everything else.

### 2.5 Sharing and permissions
- **Internal:** anyone signed in with a company account can **view** every workbook. Edit rights are set per workbook:
  - "Anyone at the company can edit", which is the default, or
  - "Owner + named editors".
  - _See open question Q4._
- **Publish, then share:** editors work on a draft, and clients see the last **published version**. A half-finished edit never shows up on a client's screen. Publishing is one click with an optional note, such as "v3: added Enterprise branch".
- **Share links** are hard-to-guess token links, created for either:
  - a **whole workbook**, where the viewer shows all its sheet tabs, or
  - a **single sheet**, where the viewer shows only that sheet, and links to other sheets are disabled.
- Each link can have an **expiry date** and can be **revoked**. A workbook can have several links, for example one per client contact. The share dialog lists all of them.
- Simple **version history**: a list of past publishes that can be viewed and restored.
- **Embed code**, so the viewer can be placed inside Notion, Confluence or a HubSpot knowledge base article.

### 2.6 Client viewer (read-only, interactive)
- A clean layout using the brand: the workbook title, sheet tabs (only the shared ones), and the sheet's metadata header.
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
- Buttons to download the PDF and HTML exports, if the share link allows downloads.

### 2.7 Export
- **PDF (vector):**
  - Options are the current sheet or the whole workbook, and **fit to one page** or **split across pages**.
  - Includes an optional **cover page** (workbook title, client, date, version) and a contents page.
  - Each sheet starts on a new page, with its metadata header and legend.
  - Includes an optional **appendix** listing every node's notes and details, so a printed copy loses nothing.
- **PNG and SVG** of the current sheet, at the current expand/collapse state or fully expanded.
- **Interactive HTML file:**
  - A single `.html` file that holds the viewer plus the workbook data.
  - It can be emailed or dropped in a shared drive. It opens in any browser, offline, with no account, and keeps expand/collapse, search and details.
  - This is the "more shareable than a PDF" option.
- **JSON** export and import of a workbook, for backups and for moving workbooks between environments.

### 2.8 HubSpot import (later phase)
- Import a live HubSpot workflow by its **flow ID**, using HubSpot's Automation API (v4 flows).
- The importer turns triggers, branches, delays and actions into Flowbook nodes and lays them out automatically. You then add notes and publish.
- It needs a HubSpot private-app token for that client's portal. The token is used for that one request through a small server function and is **never stored**. A pasted-JSON option covers cases where we can't get a token.
- Import is **read-only and one-way**. Nothing is ever written back to HubSpot.

---

## 3. Features we considered and dropped (or deferred)

| Feature | Decision | Why |
|---|---|---|
| **Real-time co-editing** (live cursors, edits merging as they happen) | **Deferred** | This is the hardest and costliest piece of a Miro-style tool. Workflow docs are usually written by one person at a time. For v1, a sheet shows "Alex is editing" and warns about conflicting saves. If needed later, Yjs could add live co-editing without changing the data model. |
| **Comments and client feedback threads** | **Deferred** | Useful, but they turn a viewer into a collaboration product. For now, client feedback comes by email or call. A later "feedback mode" for share links is the likely path. |
| **Freehand drawing, sticky-note brainstorming, voting, timers, reactions** | **Dropped** | These are Miro's whiteboard features, not process documentation. They're the extras we're deliberately skipping. |
| **Large shape libraries** (UML, BPMN, AWS or network icons, org charts) | **Dropped** | A small, focused shape set plus the HubSpot kit covers RevOps work, and a short palette keeps diagrams consistent. |
| **Writing workflows back to HubSpot** | **Dropped** | Risky, since a diagram could change a live portal. HubSpot's API also can't create every action type. Flowbook documents workflows and does not run them. |
| **HubSpot OAuth app** (connect a portal once, browse its workflows) | **Deferred** | Needs a registered public app, token storage and security review. Importing by flow ID with a one-time token gives most of the value for much less work. |
| **Password-protected share links** | **Deferred** | Hard-to-guess tokens plus expiry and revoke cover the need. A password can be added later if a client requires it. |
| **Comment-only or "suggest edits" roles for clients** | **Dropped** | Clients only need to view. One mode for clients (read-only) keeps permissions simple. |
| **Native mobile or desktop apps** | **Dropped** | The viewer works on phones and tablets. Editing is a desktop task. |
| **Offline and local-first editing** | **Dropped** | Adds sync complexity for little gain. The exported HTML file covers offline viewing. |
| **Importing Lucidchart, Visio or draw.io files** | **Dropped** | Those formats are complex, and existing diagrams are faster to rebuild with outline-to-tree or templates. |
| **PowerPoint or Visio export** | **Dropped** | PDF, PNG and SVG drop into slides fine. |
| **Mermaid import and export** | **Deferred** | Nice for technical users. Outline-to-tree covers the main need of building from text. Mermaid is a small add-on later. |
| **AI generation** (describe a workflow, get a diagram) | **Deferred** | Promising, but it brings data-handling questions around client details. It also isn't needed to prove the tool. It's a strong Phase 6 candidate once the data model is stable. |
| **Nested folders** | **Dropped** | Tagging workbooks by client plus search is enough at our scale. |
| **Fine-grained sharing** (per-node visibility, redacting branches for some clients) | **Dropped** | Sharing a single sheet covers this. To hide part of a sheet, duplicate the sheet and share the copy. |
| **Using an existing tool** (Lucidchart, Miro, FigJam, Whimsical) | **Rejected** | Per-seat costs for everyone at the company, no workbook/sheet sharing model, weak collapsible read-only views for clients, and no HubSpot-specific nodes. |
| **Building on an embeddable editor** (draw.io, Excalidraw, tldraw) | **Rejected** | draw.io is powerful but hard to restyle and to give structured HubSpot data and collapsing. Excalidraw is freehand-first. tldraw needs a commercial license for production use. React Flow is MIT-licensed, structured (nodes and edges as data), and makes collapse and auto-layout straightforward. |

---

## 4. Architecture

```
┌────────────── Browser ──────────────┐          ┌────────── Supabase ──────────┐
│  Editor app (React + React Flow)     │  auth    │  Auth: Google, company domain │
│  Viewer app (same codebase, read-    │ ───────▶ │  Postgres + row-level security│
│    only entry point)                 │  data    │  Edge Functions:              │
│  Export: PDF / PNG / SVG / HTML      │ ◀─────── │   - share-link resolver       │
└──────────────────────────────────────┘          │   - HubSpot import proxy      │
        ▲ static hosting                          └───────────────────────────────┘
```

- **One codebase, two entry points:** `/app` (the editor, sign-in required) and `/view/:token` (the viewer, no sign-in).
  - The viewer is also built as a single-file bundle for HTML export.
  - So the viewer, the HTML export and the PDF all share one rendering path.
- **Data model:**
  - `workbooks` (id, title, client, description, owner, edit_policy, timestamps)
  - `sheets` (id, workbook_id, title, kind, position, metadata, `draft_doc` JSON)
  - `sheet_versions` (id, sheet_id, `doc` JSON, published_by, note, created_at)
  - `share_links` (token, workbook_id, sheet_id NULL = whole workbook, allow_download, expires_at, revoked_at)
  - `editors` (workbook_id, user_id)
  - `templates`
- **Sheet document JSON:**
  - nodes: id, type, label, details, hubspot fields, style, position, parent container, `defaultCollapsed`
  - edges: id, source, target, label, style
  - layout mode
  - viewport
  - Each sheet's document is stored separately, so a sheet loads, saves, publishes and shares independently.
- **Security:**
  - Row-level security allows reads only when the signed-in email is on the company domain.
  - Edit policies are enforced in SQL.
  - Share links are resolved by an Edge Function that returns only the published version of the linked sheets.
  - The company domain and keys come from environment configuration and never appear in the repository.

---

## 5. Build plan

Size estimates assume one developer. **S** is about 1 to 2 days, **M** is about 3 to 5 days, and **L** is about 1 to 2 weeks.

### Phase 0: Foundations (S to M)
- [ ] Set up Vite + React + TypeScript, with ESLint, Prettier and Vitest.
- [ ] Add GitHub Actions to lint, type-check, test and build on every PR.
- [ ] Create the Supabase project: schema migrations, row-level security policies, and Google sign-in limited to the company domain.
- [ ] Deploy to static hosting, with preview builds for each PR.
- [ ] Add an empty app shell with sign-in and the workbook list.
- **Done when:** a company account can sign in on the deployed URL and sees an empty workbook list. A personal Gmail account is refused.

### Phase 1: Editor core (L)
- [ ] Create, rename and delete workbooks. Add the sheet tab bar with add, rename, reorder, duplicate and delete.
- [ ] Set up the React Flow canvas: pan, zoom, minimap, grid and snapping.
- [ ] Add the base node shapes and connectors with labels.
- [ ] Add selection, multi-select, align, undo/redo and copy/paste.
- [ ] Add keyboard building (`Tab`, `Enter`, arrows, `/` menu).
- [ ] Add ELK auto-layout with the Tidy and Freeform modes.
- [ ] Add the details panel and the metadata header.
- [ ] Add autosave and the "someone else is editing" notice.
- **Done when:** a 30-node decision tree can be built from the keyboard in under 5 minutes, it survives a reload, and undo works.

### Phase 2: Sharing and viewer, the full loop (M to L)
- [ ] Add publish with a note, and version history (view and restore).
- [ ] Add share links for a workbook or a sheet, with expiry and revoke, plus the share dialog.
- [ ] Build the viewer route: sheet tabs, metadata header, pan and zoom, details on click, search.
- [ ] Add expand and collapse: default state, badges, expand and collapse all, and correct handling where branches merge.
- [ ] Add path highlighting.
- [ ] Add mobile layout and an embed snippet.
- **Done when:** a single-sheet link opened in a private window, with no sign-in, shows only that sheet, can't be edited, and doesn't change until the next publish.

### Phase 3: RevOps kit and faster building (M)
- [ ] Add the HubSpot node types with structured fields and icons.
- [ ] Add links between sheets.
- [ ] Add containers and swimlanes that collapse in the viewer.
- [ ] Add outline-to-tree paste.
- [ ] Add the starter templates, plus "save as template".
- [ ] Add the auto-generated legend and the fixed style palette.
- [ ] Add move or copy of a sheet to another workbook.
- **Done when:** a real HubSpot lead-routing workflow (about 25 actions) can be documented from a template in under 15 minutes.

### Phase 4: Export (M)
- [ ] Add the vector PDF: one sheet or the whole workbook, fit to one page or split across pages, cover page, contents page, and node-details appendix.
- [ ] Add PNG and SVG export.
- [ ] Add the single-file interactive HTML export.
- [ ] Add JSON export and import.
- [ ] Add download buttons in the viewer, controlled per share link.
- **Done when:** a 5-sheet workbook exports to a clean, readable PDF, and the HTML file opens offline with collapse and search working.

### Phase 5: HubSpot import (M)
- [ ] Add the Edge Function proxy for the HubSpot Automation API (v4), with the token used once per request and never stored.
- [ ] Map HubSpot flow actions and branches to Flowbook nodes, then auto-layout the result.
- [ ] Add a pasted-JSON fallback.
- [ ] Add an "unmapped action" placeholder node, so imports never fail silently.
- **Done when:** importing three real (non-trivial) workflows gives diagrams that need only notes added, not rebuilding.

### Phase 6: Hardening and backlog
- [ ] Accessibility pass (keyboard use in the viewer, contrast, screen-reader labels on nodes).
- [ ] Performance check with sheets of 300 or more nodes.
- [ ] Usage logging: who opened which share link, and when.
- [ ] Backlog candidates: real-time co-editing, client feedback mode, Mermaid, AI-assisted drafting, password-protected links.

**Milestones:**
- **Internal alpha** at the end of Phase 2, when the team can build and share.
- **Client-ready** at the end of Phase 4.

---

## 6. Open questions (need answers before Phase 0)

1. **Company sign-in:** does the team use Google Workspace or Microsoft 365, and on which domain? The domain goes into environment configuration, not this repository.
2. **Hosting and billing:** is Supabase plus Vercel (or Netlify) acceptable? Both have free tiers that should cover the start. Whose account should own them?
3. **Branding:** should the viewer and exports use company branding? Should client logos be shown together with ours (co-branding) on the PDF cover and viewer header?
4. **Edit rights:** should the default be that "anyone at the company can edit any workbook", or should workbooks be owner-only unless shared?
5. **Client access:** are hard-to-guess links with expiry enough, or do some clients need password or email-verified access?
6. **HubSpot import:** do we usually have (or can we get) private-app tokens in client portals?
