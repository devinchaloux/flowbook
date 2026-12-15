# Flowbook

A lightweight tool for building **decision trees, flowcharts and workflow documentation**, built for RevOps work and especially for documenting **HubSpot workflows**.

Flowbook works like a spreadsheet workbook. A **workbook** holds many **sheets**, and each sheet is one diagram, such as a single HubSpot workflow, a lead-routing decision tree or a lifecycle-stage flow.

> **Status:** planning. Nothing is built yet. See [`docs/PLAN.md`](docs/PLAN.md) for the feature list, what was cut, and the build plan.

## How it works

- **No accounts, no database.** Flowbook is a web app hosted for free on GitHub Pages. A workbook is a `.flowbook` file you keep in Box, and you open and save it like a document. Who can see and edit it is set by the Box folder.
- **Build fast.** Use the keyboard to add nodes and branches, and let auto-layout keep the diagram tidy. You can also paste an indented outline to turn it into a tree.
- **Speak RevOps.** It has node types for enrollment triggers, if/then branches, delays, property updates, tasks, emails and links to other workflows.
- **Read-only deliverables for clients.** Export the whole workbook or chosen sheets as:
  - an **interactive HTML file**, which works offline and lets clients pan, zoom, search, open node details, and expand or collapse branches;
  - a **view-only link**, where the diagram is stored inside the link itself so no server keeps it;
  - a **PDF**, PNG or SVG.

## Planned stack

| Layer | Choice |
|---|---|
| App | React + TypeScript + Vite |
| Canvas | [React Flow](https://reactflow.dev) (`@xyflow/react`, MIT) |
| Auto-layout | [ELK.js](https://github.com/kieler/elkjs) |
| Files | File System Access API (Chrome and Edge save to the same file). Other browsers save by downloading a copy. |
| Hosting | GitHub Pages (static site, no backend) |
| Exports | svg2pdf.js + jsPDF (vector PDF), single-file viewer build for HTML export |

## Public repository: what not to commit

This repository is public. The **code** is public, but **workbooks never come here**. They stay in Box, and the app never sends them to a server.

- Never commit `.flowbook` files from real work, client exports, screenshots or HubSpot data.
- Never commit secrets.
- Example and template content must use made-up companies and data.
