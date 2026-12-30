# Flowbook

A lightweight tool for building **decision trees, flowcharts and workflow documentation**, built for RevOps work and especially for documenting **HubSpot workflows**.

Flowbook works like a spreadsheet workbook. A **workbook** holds many **sheets**, and each sheet is one diagram, such as a single HubSpot workflow, a lead-routing decision tree or a lifecycle-stage flow.

> **Status:** Phase 6 (editor UX), from the review in [`docs/UX_REVIEW.md`](docs/UX_REVIEW.md); its quick wins, building with the mouse, editing in place, the app bar's menus, sharing and exporting with a preview, and alignment guides are done. The editor, the client viewer, the RevOps kit and every export (HTML, view-only links, PDF, PNG and SVG) are built. The app is keyboard- and screen-reader-friendly, handles sheets of several hundred steps, and installs as an app that works offline. **Start with [`docs/TEAM_GUIDE.md`](docs/TEAM_GUIDE.md)** for Box folders and what to send clients. See [`docs/PLAN.md`](docs/PLAN.md) for the feature list, what was cut, and the build plan, [`docs/TEMPLATES.md`](docs/TEMPLATES.md) for the team templates folder, and [`docs/BOX_DRIVE_TEST.md`](docs/BOX_DRIVE_TEST.md) for the manual Box test.

## How it works

- **No accounts, no database.** Flowbook is a web app hosted for free on GitHub Pages, and it installs as an app that works offline. A workbook is a `.flowbook` file you keep in Box, and you open and save it like a document. Who can see and edit it is set by the Box folder. It can also open from and save to Google Drive, once set up ([`docs/GOOGLE_DRIVE.md`](docs/GOOGLE_DRIVE.md)).
- **Build fast.** Use the keyboard to add nodes and branches, and let auto-layout keep the diagram tidy. You can also paste an indented outline to turn it into a tree, or start from a template.
- **Speak RevOps.** It has node types for enrollment triggers, if/then branches, delays, property updates, tasks, emails and links to other workflows. Group steps or put them in swimlanes, and link a step to another sheet.
- **Read-only deliverables for clients.** Export the whole workbook or chosen sheets as:
  - an **interactive HTML file**, which works offline and lets clients pan, zoom, search, open node details, and expand or collapse branches;
  - a **view-only link**, where the diagram is stored inside the link itself so no server keeps it;
  - a **PDF**, PNG or SVG.

## Development

Needs Node 22 or later.

```bash
npm install
npm run dev        # local app at http://localhost:5173/flowbook/ (viewer at /flowbook/view/)
npm test           # unit tests
npm run test:e2e   # browser tests (builds the app, then runs Playwright in Chromium)
npm run lint
npm run typecheck
npm run build      # static site in dist/
```

The browser tests need Playwright's Chromium once: `npx playwright install chromium`. To use a Chromium you already have, set `PW_CHROMIUM_PATH` to its path.

`scripts/` builds the third-party notices and the service worker that keeps the app for offline use (`dist/sw.js`, from `scripts/sw-template.js`).

Every pull request runs these checks. Each push to `main` deploys to GitHub Pages.

| Folder           | What's in it                                                                    |
| ---------------- | ------------------------------------------------------------------------------- |
| `src/format/`    | The `.flowbook` file format: schema, version upgrades, read and write           |
| `src/files/`     | Opening, saving, autosave and crash recovery, recent files                      |
| `src/model/`     | Graph edits: add, connect, delete, align, copy and paste                        |
| `src/store/`     | Editor state with undo and redo, and each person's own settings                 |
| `src/layout/`    | Automatic layout with ELK                                                       |
| `src/editor/`    | The canvas, shapes, connectors, toolbars, details, settings, find and shortcuts |
| `src/app/`       | Top bar, start screen, diagnostics, installing and updating the app             |
| `src/viewer/`    | The read-only client viewer, built on its own into one file                     |
| `src/share/`     | Client deliverables: choosing sheets, view-only links, the HTML export          |
| `src/shared/`    | Shapes, connectors and styles used by both the editor and the viewer            |
| `src/export/`    | PDF, PNG and SVG: drawing sheets offscreen and writing them out                 |
| `src/import/`    | Turning Xmind files into workbooks                                              |
| `src/templates/` | Built-in templates and starting from a team template                            |
| `e2e/`           | Playwright browser tests                                                        |
| `samples/`       | Made-up example workbooks (the only `.flowbook` files allowed in the repo)      |

Folders build on each other in one direction, and `npm run lint` checks it: the file format and the diagram logic never import the editor or its state, and neither does the client viewer.

## Stack

| Layer       | Choice                                                                                                     |
| ----------- | ---------------------------------------------------------------------------------------------------------- |
| App         | React + TypeScript + Vite                                                                                  |
| Canvas      | [React Flow](https://reactflow.dev) (`@xyflow/react`, MIT)                                                 |
| Auto-layout | [ELK.js](https://github.com/kieler/elkjs) (EPL-2.0), in a background worker                                |
| Files       | File System Access API (Chrome and Edge save to the same file). Other browsers save by downloading a copy. |
| Hosting     | GitHub Pages (static site, no backend)                                                                     |
| Exports     | svg2pdf.js + jsPDF (vector PDF), single-file viewer build for HTML export                                  |

## Public repository: what not to commit

This repository is public. The **code** is public, but **workbooks never come here**. They stay in Box, on your computer or in your own Google Drive. The app sends them nowhere else.

- Never commit `.flowbook` files from real work, client exports, screenshots or HubSpot data.
- Never commit secrets.
- Example and template content must use made-up companies and data.

## License and ownership

Copyright (c) 2026 Devin Chaloux. **All rights reserved.** The code is public to read, but no rights to use, copy or host it are granted without written permission. See [`LICENSE`](LICENSE).

Organizations that use Flowbook do so under a separate written license from the owner.

Third-party libraries keep their own licenses. ELK.js is under the Eclipse Public License 2.0, so its notice must stay with any copy of the built app.
