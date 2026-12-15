# Flowbook

A lightweight tool for building **decision trees, flowcharts and workflow documentation**, built for RevOps work and especially for documenting **HubSpot workflows**.

Flowbook works like a spreadsheet workbook. A **workbook** holds many **sheets**, and each sheet is one diagram, such as a single HubSpot workflow, a lead-routing decision tree or a lifecycle-stage flow. You can share the whole workbook, or just one sheet.

> **Status:** planning. Nothing is built yet. See [`docs/PLAN.md`](docs/PLAN.md) for the feature list, what was cut, and the build plan.

## What it's for

- **Build fast.** Use the keyboard to add nodes and branches, and let auto-layout keep the diagram tidy. You can also paste an indented outline to turn it into a tree.
- **Speak RevOps.** It has node types for enrollment triggers, if/then branches, delays, property updates, tasks, emails and links to other workflows.
- **Share cleanly with clients.** Clients get a read-only link to an interactive view where they can pan, zoom, search, open node details, and expand or collapse branches. They can't edit anything.
- **Export anywhere.** Export to PDF for decks and SOWs, to PNG or SVG, or to a single self-contained HTML file. The HTML file keeps the interactive view and works offline, with no login needed.

## Planned stack

| Layer | Choice |
|---|---|
| App | React + TypeScript + Vite |
| Canvas | [React Flow](https://reactflow.dev) (`@xyflow/react`, MIT) |
| Auto-layout | [ELK.js](https://github.com/kieler/elkjs) |
| Auth + data | Supabase (Postgres, Google sign-in limited to the company domain, row-level security) |
| Hosting | Static hosting for the frontend (Vercel, Netlify or Cloudflare Pages) |
| Exports | svg2pdf.js + jsPDF (vector PDF), single-file viewer build for HTML export |

## Public repository: what not to commit

This repository is public. The **code** is public, but **workbooks are not**. They live in the database behind company sign-in, and clients only see them through share links.

- Never commit client workbooks, exports, screenshots or HubSpot data.
- Never commit secrets. Supabase service keys and HubSpot tokens go in environment variables only.
- Example and template content must use made-up companies and data.
