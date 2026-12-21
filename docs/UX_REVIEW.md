# Flowbook UX review and redesign plan

A review of the editor and viewer as they stand after Phase 5, from the point of view of a diagramming-tool designer, followed by a plan to fix what slows people down. Everything here was checked in the live app with the built-in templates.

## The short version

The engine is solid: files, layout, exports and the viewer work. **The editing experience is the problem.** Flowbook is built like a form with a diagram attached, not like a canvas tool:

1. **You can't build with the mouse.** There's no shape panel to drag from and no "+" on a step to add the next one. A step's small connection dots only show once it's selected. The fast path is a set of keyboard shortcuts nobody knows until they press **?**.
2. **Properties live far from the work.** Color, type, notes and HubSpot fields sit in a 300-pixel panel on the right that never closes. When nothing is selected, it shows a long sheet settings form instead.
3. **The canvas fights you.** The scroll wheel zooms instead of scrolling. Dragging on empty space pans instead of selecting. Templates open zoomed out to about 55%, where text is unreadable. The floating toolbar covers the top of the diagram.
4. **Too much chrome, too little hierarchy.** A row of same-looking text buttons, file commands taking prime space, a legend and an empty minimap sitting on the canvas, and a debug "Diagnostics" bar on every screen.

Lucidchart, Whimsical and Miro solve the same problems with a small set of well-known patterns. The plan below adopts them in order of how much time they save.

## What a common task costs today

Mouse counts are for someone who doesn't know the shortcuts, which is everyone at first.

| Task                               | Today                                                                                           | Target                                                                   |
| ---------------------------------- | ----------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| Add the next step after a step     | Select the step, click **+ Step** in the top-left toolbar, type                                 | Click the **+** on the step's edge, type                                 |
| Add a HubSpot "Delay" after a step | Select, **+ Step**, type, then open **Type** in the right panel (or press **/**) and pick Delay | Drag **Delay** from the shape panel onto the step, or **+** → pick Delay |
| Add a decision with Yes and No     | **+ Decision**, type, then **Tab** to get the branches (no button does it)                      | Type a label ending in **?**: it becomes a decision with Yes and No      |
| Connect two existing steps         | Select the first step, find a 6-pixel dot, drag it to the other step                            | Hover, drag the **+** to the other step (large target)                   |
| Change a step's color              | Select, move to the right panel, find the swatch row                                            | Select, pick the color in the toolbar that appears above the step        |
| Select several steps               | Hold **Shift** and drag (plain drag pans)                                                       | Drag on empty space                                                      |
| Read a 17-step template            | Opens at about 55% zoom: text is around 7 pixels. Zoom in with the wheel, then pan by dragging  | Opens at a readable 100%, top of the flow in view; the wheel scrolls     |
| Rename the workbook                | Click the title, a settings dialog opens, edit, **Done**                                        | Click the title and type                                                 |
| Find a step on a big sheet         | No search in the editor                                                                         | **Ctrl/⌘+F**                                                             |

## Findings

Severity: **High** slows down every session. **Medium** slows down common tasks or confuses new users. **Low** is polish.

### A. Building on the canvas

| #   | Finding                                                                                                                                                                                                           | Severity | Proposal                                                                                                                                                                                                                                               |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| A1  | No hover affordance on steps. Nothing suggests a step can grow a next step or a connection.                                                                                                                       | High     | **Quick-add "+" handles** on all four sides on hover. Click: add a connected step that way. Drag to a step: connect. Drag to empty space: a small shape picker opens where you let go (as in Lucidchart).                                              |
| A2  | No shape panel. The step types (including the HubSpot ones) are only reachable through **/** or a dropdown after a step exists.                                                                                   | High     | A slim **shape panel** on the left: Steps (Process, Decision, Start/End, Note), HubSpot (Trigger, Branch, Delay, Action, Goal, End), Containers (Group, Lane). Drag onto the canvas, onto a step to add after it, or click to add after the selection. |
| A3  | Keys don't match what people expect from flowcharts. **Enter** adds a step _beside_ the selected one, **Tab** adds one _after_ it. That's the mind-map convention, and the opposite of "press Enter to continue". | High     | **Enter continues the flow** (adds the next step), **Tab adds a branch** beside it, **Ctrl/⌘+arrow** adds a connected step in that direction (as in Whimsical). Show the keys in tooltips and menus so people learn them.                              |
| A4  | A label ending in "?" stays a process step. Only pasted outlines turn questions into decisions. **+ Decision** makes a decision with no branches.                                                                 | Medium   | A step whose label ends in **?** becomes a decision with **Yes** and **No** branches when you finish typing (Undo reverts). The same rule applies everywhere.                                                                                          |
| A5  | Connection dots are 6 pixels, show only on a selected step, and can't be used to re-attach a connector. A connector can't be moved to another step at all.                                                        | High     | Larger handles on hover. **Drag a connector's end** to re-attach it. Clicking a connector selects it, with its label ready to edit.                                                                                                                    |
| A6  | Double-clicking empty canvas adds a step, but nothing tells you that once the first step exists.                                                                                                                  | Low      | Keep it. Mention it in the empty-state hint and in the context menu ("Add step here").                                                                                                                                                                 |

### B. Moving around the canvas

| #   | Finding                                                                                                                         | Severity | Proposal                                                                                                                                                                                     |
| --- | ------------------------------------------------------------------------------------------------------------------------------- | -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| B1  | The **scroll wheel zooms**. On a trackpad, two-finger scrolling zooms instead of moving, which feels broken.                    | High     | **Wheel and trackpad scroll pan**. **Ctrl/⌘+wheel** and pinch zoom. This is the default in Lucidchart, Figma and Miro.                                                                       |
| B2  | **Dragging on empty space pans**, so selecting an area needs **Shift**. Lucidchart users expect a drag to draw a selection box. | High     | **Drag on empty space selects.** **Space+drag**, middle-drag or the scroll wheel pans.                                                                                                       |
| B3  | **Fit to screen makes text unreadable.** The 17-step Lead routing template opens at about 55% zoom.                             | High     | Open at **100%** with the start of the flow in view, unless the whole sheet fits at 75% or more. "Fit" stays one keystroke away.                                                             |
| B4  | The floating toolbar sits on top of the diagram, covering the first step after a fit.                                           | Medium   | Leave room for it when fitting, or move tools into the shape panel and the selection toolbar so nothing floats over the top-left.                                                            |
| B5  | No zoom level shown, no zoom shortcuts.                                                                                         | Medium   | A **zoom control** (−, 100%, +, Fit) in the bottom-right corner. Shortcuts: **Ctrl/⌘+=** and **−** to zoom, **Shift+1** to fit, **Shift+2** to zoom to the selection, **Ctrl/⌘+0** for 100%. |
| B6  | No find in the editor.                                                                                                          | Medium   | **Ctrl/⌘+F** finds steps across the sheet (the viewer already has search). **Enter** jumps to the next match.                                                                                |
| B7  | The minimap is always on, and is an empty white box on a new sheet.                                                             | Low      | Hide it by default. Turn it on from **View**. Show it automatically only on large sheets.                                                                                                    |

### C. Editing what's selected

| #   | Finding                                                                                                                                                                                                                                 | Severity | Proposal                                                                                                                                                                                                                              |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| C1  | Style and type changes need a trip to the right panel.                                                                                                                                                                                  | High     | A **selection toolbar** floating just above the selection: type, color, text size, link to sheet, notes, group, delete. It works for one step or many.                                                                                |
| C2  | The right panel is always open and takes 300 pixels. With nothing selected it shows **sheet settings** (kind, layout, direction, client view, status, owner, review date, source link, summary): rarely-changed fields, always in view. | High     | The panel opens **only for step details** (notes, HubSpot fields, link), and closes with **Esc** or its close button. Sheet settings move into a **Sheet settings** dialog from the sheet tab's menu and the sheet title.             |
| C3  | The label is shown twice: on the step and again in a text box in the panel. Two places to edit the same thing.                                                                                                                          | Low      | Edit labels on the canvas only. The panel shows notes and fields.                                                                                                                                                                     |
| C4  | HubSpot fields repeat what the label says. "Set property: Lead status = New" has an empty Property field. People type it twice, or leave the fields empty.                                                                              | Medium   | Pick an **action from a searchable list** (Set property value, Create task, Send internal email…). It fills in the label pattern, such as `Set property: ___ = ___`, and the fields fill as you type. Existing labels are left alone. |
| C5  | Settings are spread across three places with different shapes: the sheet panel, the **Workbook settings** dialog (opened by clicking the title) and the **Share** dialog. Branding is inside workbook settings.                         | Medium   | One **Settings** dialog with tabs: Workbook, Sheet, Branding. Clicking the workbook title renames it in place.                                                                                                                        |

### D. Layout modes

| #   | Finding                                                                                                                                     | Severity | Proposal                                                                                                                                                                                                                                                        |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------- | -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | On a **Tidy** sheet, steps can't be dragged at all. Nothing on the canvas says why. Switching to Freeform is a dropdown in the right panel. | High     | Make dragging in Tidy useful. Drop a step **onto another step** to move it under that step. Drop it **between two branches** to reorder them. A ghost shows where it will go. To place steps by hand, a note offers to switch the sheet to Freeform, with Undo. |
| D2  | Freeform has a grid but no alignment guides, and no "Tidy this selection".                                                                  | Medium   | **Smart guides** (snap to other steps' edges and centers, equal spacing). **Tidy up** works on the selection when there is one.                                                                                                                                 |

### E. App chrome and look

| #   | Finding                                                                                                                                                                                                       | Severity | Proposal                                                                                                                                                                                                                                                                  |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| E1  | The top bar starts with **New, Open…, Save, Save as…**: four rarely-used, same-looking buttons in the most valuable spot. Undo and Redo are text buttons on the right. **Share…** is the only one with color. | Medium   | A slim **app bar**: logo, workbook name (rename in place), saved status. Then menus: **File, Edit, View, Insert, Arrange, Help**. Menus show each command's shortcut, which is how people learn them. Undo and Redo become icons. On the right: **Share** and **Export**. |
| E2  | No right-click menu anywhere.                                                                                                                                                                                 | High     | **Context menus.** On a step: add after, add branch, change type, color, group, link to sheet, copy, duplicate, delete. On a connector: label, line style, delete. On the canvas: add step here, paste, select all, tidy up, fit.                                         |
| E3  | Toolbar buttons are text only ("+ Step", "Type…", "Outline…", "Tidy up"), and disabled ones look almost the same as enabled ones.                                                                             | Medium   | **Icons with tooltips** (the tooltip shows the shortcut), grouped. A clear disabled state.                                                                                                                                                                                |
| E4  | The **legend** sits over the canvas while you edit, and it's mostly noise ("Process step, Start / end").                                                                                                      | Medium   | Show the legend in the viewer and exports, where it helps readers. In the editor it's off by default, and **View → Legend** previews it.                                                                                                                                  |
| E5  | A **Diagnostics** bar is on every screen.                                                                                                                                                                     | Low      | Move it to **Help → Diagnostics**.                                                                                                                                                                                                                                        |
| E6  | Step type tags ("ACTION", "BRANCH") are tiny capitals that are hard to read below 100%. Shapes all have the same weight, so there's little hierarchy.                                                         | Medium   | Larger icon-led tags, a stronger type color on the left edge of action steps, and a slightly larger default text size. Check readability at 75%.                                                                                                                          |
| E7  | **Autosave** is a checkbox in the top bar, but nothing can autosave before the first save. A new workbook just says "Not saved yet".                                                                          | Medium   | The first change on a new workbook shows "Save to Box to keep your work" with a **Save** button. After that, autosave is on, and the checkbox moves to **File** or Settings.                                                                                              |

### F. Starting, sharing and exporting

| #   | Finding                                                                                                                                                  | Severity | Proposal                                                                                                                                                                                                                                                                     |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| F1  | The start screen is three buttons on an empty page. Templates are text cards with no pictures. "From template…" next to the sheet tabs looks like a tab. | Medium   | A start screen with **template thumbnails** (drawn by the existing export code), recent files and recovered drafts. A **+** menu on the sheet tabs: blank sheet, from template, from outline.                                                                                |
| F2  | **Share** is one long scrolling dialog holding four different outputs (HTML, link, PDF, picture), each with its own options.                             | Medium   | Split it. **Share** covers the client-facing copies (view-only link, HTML file), with "what to include" at the top. **Export** covers files (PDF, PNG, SVG) and shows a **preview** of the first PDF page or the picture. This follows Lucidchart's Share and File → Export. |

### G. The client viewer

The viewer works well and passed the accessibility check. Small items:

| #   | Finding                                                                              | Severity | Proposal                                                                                    |
| --- | ------------------------------------------------------------------------------------ | -------- | ------------------------------------------------------------------------------------------- |
| G1  | It uses the same zoom defaults as the editor (wheel zooms, opens small).             | Medium   | Same fixes as B1 and B3.                                                                    |
| G2  | Text buttons in a row (Expand all, Collapse all, Print / Save as PDF, Save picture). | Low      | Icon buttons with labels on hover. Print and Save picture go in a single **Download** menu. |
| G3  | The minimap is an empty white box on small sheets.                                   | Low      | Show it only on large sheets.                                                               |

## The proposed layout

```text
┌──────────────────────────────────────────────────────────────────────────────┐
│ ◆ Flowbook  Lead routing ✎  · Saved   File Edit View Insert Arrange Help   ↶ ↷  [Share] [Export] │
├────┬─────────────────────────────────────────────────────────────────────────┤
│ ▭  │                       ┌─────────────────────────┐                        │
│ ◇  │                       │ ■ ● ● ●  Aa  🔗  ✎  🗑   │  ← selection toolbar   │
│ ⬭  │                    ┌──┴───────────────┐         │                        │
│ ─  │                  + │  Set lead status │ +       │                        │
│ ⚡  │                    └──┬───────────────┘         │                        │
│ ⑂  │                       +    ← quick-add handles   │                        │
│ ⏱  │                                                                          │
│ ⚙  │                                                          (details panel  │
│ ⬚  │                                                           slides in only │
│    │                                                           when needed)   │
├────┴─────────────────────────────────────────────────────────────────────────┤
│ Lead routing ▾ │ Lifecycle ▾ │ + ▾                              −  100%  +  ⤢ │
└──────────────────────────────────────────────────────────────────────────────┘
```

## The plan (Phase 6: editor UX)

Six steps, ordered so each is usable on its own and the biggest time savings come first. Sizes: **S** is about a day, **M** a few days, **L** a week or more.

### 6.1 Quick wins (S–M): done

The canvas stops fighting people. Mostly settings and small components. Shipped as planned; the "done when" checks are in `e2e/navigation.spec.ts`. Two details settled while building: Tab after typing a question goes straight to its Yes branch, and the legend and minimap toggles live on the zoom bar until the **View** menu arrives in 6.4.

- Wheel and trackpad scroll pan, Ctrl/⌘ and pinch zoom; drag on empty space selects (B1, B2). Editor and viewer.
- Readable zoom on open and after fit; room left for the toolbar (B3, B4, G1).
- Zoom control and zoom shortcuts (B5).
- Context menus on steps, connectors and the canvas (E2).
- Labels ending in "?" become decisions with Yes and No (A4).
- Legend and minimap off in the editor by default, Diagnostics in Help (B7, E4, E5).
- Click the workbook name to rename it in place (C5, part).
- **Done when:** a scripted test opens the Lead routing template at 100% with the trigger in view. Scrolling moves the canvas, and a drag selects 3 steps.

### 6.2 Build with the mouse (M): done, except the shape panel (waiting on question 3)

- Quick-add "+" handles on hover: click to add, drag to connect, drop on empty space for a shape picker (A1, A5).
- Drag connector ends to re-attach them (A5).
- Shape panel on the left with drag-and-drop and click-to-add (A2).
- **Done when:** a 10-step flow with two decisions, one Delay and one Action can be built with the mouse only, never touching the right panel. A scripted test counts the clicks: at most 2 per step plus typing.

### 6.3 Edit in place (M): done

Shipped as planned; the "done when" checks are in `e2e/inplace.spec.ts`. Settled while building: the toolbar sits in the gap above the step, so it goes see-through while you point at another step and steps aside when you point at that step's "+" or a group's header. Group, ungroup and delete are on the toolbar too, and **Alt+Enter** opens the details.

- Selection toolbar above the selection (C1).
- Right panel only for step details; sheet settings move to a dialog; one Settings dialog with tabs (C2, C3, C5).
- HubSpot action picker that fills the label pattern and the fields (C4).
- Find in the editor, **Ctrl/⌘+F** (B6).
- **Done when:** changing type, color and text size never opens the right panel. With nothing selected, the canvas is full width.

### 6.4 App bar, menus and look (M): done

The menus, first-save prompt and visual pass are in; the "done when" check is in `e2e/menus.spec.ts`. Settled while building: the canvas toolbar (+ Step, Type…, Group, Outline…, Tidy up) went away, since Insert and Arrange hold the same commands; the first-save prompt sits beside the saved status in the app bar instead of a banner, so the canvas never shifts; with the answers to questions 1 and 4, Enter continues the flow, Tab adds a branch and Ctrl/⌘+arrow adds a step that way, and the toolbars use Lucide icons. While typing a label, Tab still finishes and adds the next step: it is the quickest way to type a chain of steps.

- App bar with menus showing shortcuts, icon buttons, saved status, Share and Export (E1, E3).
- Keyboard model: Enter continues the flow, Tab adds a branch, Ctrl/⌘+arrow adds a step in that direction. Shortcuts help is rewritten to match (A3).
- First-save prompt instead of the autosave checkbox (E7).
- Visual pass: icon-led type tags, spacing, button hierarchy, readability at 75% (E6).
- **Done when:** every command is in a menu with its shortcut, and the accessibility check still passes.

### 6.5 Starting, sharing and exporting (M)

- Start screen with template thumbnails, recent files and drafts; a **+** menu on the sheet tabs (F1).
- Share and Export split; Export shows a preview (F2).
- Viewer toolbar tidy-up (G2, G3).
- **Done when:** a new person can start from a template and export a PDF without help, checked in a hallway test.

### 6.6 Layout you can steer (L): drag in Tidy done early

- Drag in Tidy to move a step under another step or reorder branches, with a ghost preview (D1).
- Smart guides and "Tidy up selection" in Freeform (D2).
- **Done when:** a branch can be moved to another parent by dragging, and Undo restores it.

### How we'll know it's faster

- **Scripted benchmarks** (run with each phase in the end-to-end tests): count the clicks and keystrokes for five tasks: build a 10-step flow, add a HubSpot Delay, connect two steps, recolor three steps, and move a branch. Record them before 6.1 and after each step.
- **Hallway test:** after 6.2 and after 6.5, three teammates who haven't used Flowbook each do the same five tasks with no instructions. Note where they hesitate. Fix the top three issues before moving on.

## Questions for you

1. **Keyboard model.** Should **Enter** continue the flow and **Tab** add a branch (flowchart habit), or keep today's mind-map keys? Changing them matters most for anyone who has already learned them. _Answered: yes, the flowchart way (6.4)._
2. **Mouse or trackpad.** "Scroll moves the canvas" suits trackpads and is the Lucidchart default. Some mouse users prefer the wheel to zoom. Should it be a setting, defaulting to scroll?
3. **Shape panel.** A left shape panel is the most familiar layout, but costs about 56 pixels of width. Is it wanted, or are quick-add handles and the **/** menu enough?
4. **Icons.** Use a small open-source icon set (for example Lucide, ISC license, about 1 KB per icon) or draw our own? A set looks more polished and is quicker. _Answered: Lucide (6.4)._
