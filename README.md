# PDFolio — Visual PDF Page Manager & Assembly Tool

[![Live Demo](https://img.shields.io/badge/Live%20Demo-GitHub%20Pages-gold?style=for-the-badge&logo=github)](https://lone-w0lves.github.io/pdfolio/)
[![Client-Side Privacy](https://img.shields.io/badge/Privacy-100%25%20Client--Side-brightgreen?style=for-the-badge)](https://lone-w0lves.github.io/pdfolio/)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue?style=for-the-badge)](LICENSE)

A high-performance, private, client-side web application for organizing, reordering, grouping, rotating, duplicating, and assembling PDF pages with zero server uploads.

🔗 **Live Website**: [https://lone-w0lves.github.io/pdfolio/](https://lone-w0lves.github.io/pdfolio/)

---

## ✨ Features

- **🔒 100% Private & In-Browser**: All PDF processing is performed locally in your browser using Web Workers and WebAssembly. No files or data ever leave your machine.
- **📑 Visual Drag & Drop Reordering**: Reorder pages effortlessly. Features instant DOM repositioning and sequence number updates (`#1, #2...`) without thumbnail re-render lag.
- **🏷️ Multi-Group Categorization**:
  - Assign pages to multiple custom color-coded groups.
  - Rename, delete, and cycle group colors on the fly.
  - Set export mode per group: **Merged PDF** or **Split (Individual Pages)**.
- **🧩 Preview & Assembly Workspace**:
  - Full-screen multi-group assembly screen.
  - Add unassigned pages from an interactive ribbon.
  - Rearrange pages within specific groups independently or sync back to document grid order with one click.
- **🔄 In-Place & Batch Page Rotation**:
  - Rotate individual pages clockwise (↻) or counter-clockwise (↺).
  - Batch-rotate all selected pages (or the entire document) in one click.
- **📋 Duplicate & Delete**:
  - Clone any page or batch-duplicate selections.
  - Remove unwanted pages with confirmation guards.
- **🖼️ Multi-File & Image Import**:
  - Merge multiple PDFs into a single workspace.
  - Drop or browse any common image format (PNG, JPEG, WebP, GIF, SVG, BMP)—automatically converted to high-resolution vector-scaled PDF pages.
- **🔍 High-Res Retina Preview Modal**:
  - Full-screen high-resolution preview with HiDPI (`devicePixelRatio`) crispness.
  - In-modal rotation, duplication, deletion, and group toggle controls.
- **📦 Smart Export**:
  - **Quick Export**: 1-click export of selected pages or active group.
  - **Merged Export**: Generates a single sanitized PDF preserving all original vector paths, text, annotations, and orientations.
  - **Individual Page Export**: Automatically packages multiple single-page PDFs into a clean `.zip` archive via `JSZip`, bypassing browser multi-download blockers.
- **↩️ Reset Order**: Quickly restore pages back to original document sequence at any time.

---

## ⌨️ Keyboard Shortcuts

| Shortcut | Action |
| :--- | :--- |
| **Click** | Toggle page selection in active group |
| **Shift + Click** | Select a range of pages |
| **Double-Click** | Open high-resolution preview modal |
| **Ctrl + Click** | Open preview modal |
| **Ctrl + A** | Select all pages in document |
| **Del / Backspace** | Delete selected pages (with confirmation) |
| **← / →** | Navigate previous / next page in preview |
| **Esc** | Close preview modal, assembly modal, or export panel |

---

## 🛠️ Tech Stack & Architecture

- **Rendering Engine**: [PDF.js](https://mozilla.github.io/pdf.js/) (v3.11.174) with dedicated Web Worker and CMaps support for international documents.
- **PDF Manipulation & Assembly**: [PDF-Lib](https://pdf-lib.js.org/) (v1.17.1) for loss-free page extraction, copying, rotation, and serialization.
- **Archive Generation**: [JSZip](https://stuk.github.io/jszip/) (v3.10.1) for client-side compression of individual page batches.
- **UI & Typography**: Vanilla HTML5, modern CSS3 (Custom Properties, Grid, Flexbox, backdrop-filter blur), and Google Fonts (*Outfit* and *JetBrains Mono*).
- **Deployment**: Standalone single-page architecture—no build step, bundler, or backend required. Ready for instant hosting on GitHub Pages, Netlify, or local offline use.

---

## 🚀 Running Locally

Because PDFolio is a self-contained web application, you can run it with any static server or directly open it in your browser:

### Option 1: Python HTTP Server
```bash
python -m http.server 8000
```
Then visit `http://localhost:8000/`.

### Option 2: Node.js (npx serve)
```bash
npx serve .
```

### Option 3: Direct File Opening
Double-click `index.html` or open it directly in Google Chrome, Microsoft Edge, Mozilla Firefox, or Safari.

---

## 📄 License

This project is licensed under the [MIT License](LICENSE).
