# PDFolio — Document Scanner & Visual PDF Manager

[![Live Demo](https://img.shields.io/badge/Live%20Demo-GitHub%20Pages-gold?style=for-the-badge&logo=github)](https://lone-w0lves.github.io/pdfolio/)
[![Client-Side Privacy](https://img.shields.io/badge/Privacy-100%25%20Client--Side-brightgreen?style=for-the-badge)](https://lone-w0lves.github.io/pdfolio/)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue?style=for-the-badge)](LICENSE)

A high-performance, private, client-side web application for organizing, reordering, grouping, rotating, duplicating, and assembling PDF pages with zero server uploads.

Import PDFs and document photos together through **Browse Files**, **Open Files**, **Add Files**, or drag and drop. With **Auto-clean imports** enabled (the default), image files and image-only scanned PDF pages are automatically cropped, cleaned, straightened, and added to the same page grid. Digital PDF pages containing text keep their original content. **Camera** opens system capture first on phones, using the phone camera app for flash, lenses, and framing. Desktop users choose browser capture or a photo from their camera app. PDFolio automatically finds edges after each returned photo. Review the original shot, then choose Discard, Capture more, or Proceed. Collect up to 30 pages before confirming crops, cleaning, and adding them together. The phone layout has separate Crop, Preview, and Settings steps; grouping, assembly, and PDF export stay in one workspace.

🔗 **Live Website**: [https://lone-w0lves.github.io/pdfolio/](https://lone-w0lves.github.io/pdfolio/)

---

## ✨ Features

- **📷 Document Scanner**:
  - Automatic document boundary detection with OpenCV.js, using both edges and light/dark segmentation.
  - Four draggable crop corners with a magnifier and keyboard adjustment. Long paper edges can reconstruct a folded corner and crop the visible table even when the sheet touches the photo frame. Nested text inside printed form borders is checked before a crop is accepted. If a table rule excludes a header, only the affected side searches outward for a sustained paper boundary; nearby edge marks expand only the necessary edges. Unverifiable boundaries preserve the full image.
  - Perspective correction, automatic text and column alignment, and 90° rotation, with an original-photo comparison. Deskew expands the output canvas with white space rather than clipping rotated content.
  - **Document · white paper** is the default: estimates paper illumination, whitens the background, and automatically sets the dark end from printed ink for clearer text.
  - Clean color, grayscale, adaptive black & white, and original-color alternatives for different content.
  - Adjustable brightness, contrast, shadow reduction, paper whitening, ink strength, sharpening, and text threshold.
  - Automatic paper-size matching from the crop's proportions: A4, US Letter, US Legal, or Tabloid; unmatched shapes use Free size. A3/A4/A5 and custom sizes are also available manually, with margins and 150/200/300 DPI controls.
  - Live page-layout preview. The document fits the chosen page without stretching or clipping.
  - Batch reordering/removal and a **Sync settings across selected pages** checkbox for live edits to appearance and paper options. Each page keeps its own corners and computed text angle; Free size is calculated independently from each crop.
  - Automatic cleanup of images and image-only PDF scan pages, with an import checkbox to keep originals unprocessed when desired, a **Scan / Adjust** button on every page, and batch editing from the main toolbar.
  - Native camera capture is the default on phones. Browser capture remains an explicit fallback, with a circular shutter, front/rear switch, camera-selection sheet, framing guides matched to the visible preview, and a captured-page stack. Desktop users choose browser capture or Camera app / photo. After capture, automatic edge detection overlays the original photo; Discard removes only that shot, Capture more keeps it and reopens the camera, and Proceed opens the crop/cleanup editor for the whole batch. Camera and torch access stop after capture/closure; no microphone is requested.
  - The native camera app provides its own flash and lens controls. In browser capture, a flash icon cycles Off/On/Auto when those modes are available, or Off/On for a continuous torch. The chosen mode is reused for subsequent shots where supported. Unsupported devices disable the icon and offer Camera app for native flash controls.
  - Phone layout with a horizontal group strip, two-column page grid, large touch crop handles, separate editor steps, and an export bar that fits the screen.
  - Edits update existing page cards while preserving group memberships. Duplicated pages can be adjusted independently.
  - One workspace and one export workflow for scanned photos and original PDFs, including mixed-file import order.
  - Processing happens in a Web Worker. Photos stay on your device.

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
  - Drop or browse common image formats (PNG, JPEG, WebP, GIF, SVG, BMP)—automatically cropped and cleaned with a paper-size estimate from the crop. Size and appearance can be overridden with **Scan / Adjust**.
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

- **Rendering Engine**: [PDF.js](https://mozilla.github.io/pdf.js/) (v4.10.38) with dedicated Web Worker and CMaps support for international documents.
- **Document Scanning**: [OpenCV.js](https://github.com/TechStark/opencv-js) (4.12.0-release.1), lazily loaded in a worker for contour detection, perspective warping, illumination correction, and adaptive thresholding.
- **PDF Manipulation & Assembly**: [PDF-Lib](https://pdf-lib.js.org/) (v1.17.1) for loss-free page extraction, copying, rotation, and serialization.
- **Archive Generation**: [JSZip](https://stuk.github.io/jszip/) (v3.10.1) for client-side compression of individual page batches.
- **UI & Typography**: Vanilla HTML5, modern CSS3 (Custom Properties, Grid, Flexbox, backdrop-filter blur), and Google Fonts (*Outfit* and *JetBrains Mono*).
- **Deployment**: Static application with no build step, bundler, or backend. Deploy the HTML files together with `scanner.css`, `scanner.js`, `scanner-core.js`, and `scanner-worker.js` to GitHub Pages, Netlify, or another static host. Libraries and fonts load from CDNs; initial use needs an internet connection.

---

## 🚀 Running Locally

Serve the project folder with any static HTTP server. The scanner needs HTTP/HTTPS because it uses a separate worker script.

### Option 1: Python HTTP Server
```bash
python -m http.server 8000
```
Then visit `http://localhost:8000/`.

### Option 2: Node.js (npx serve)
```bash
npx serve .
```

### Scanner workflow

1. Leave **Auto-clean images and scanned PDFs on import** checked, then import through a normal picker or drag and drop. Image-only PDF pages are processed automatically; text/vector PDF pages are preserved. Uncheck it to import originals without cleanup. For **Camera** on a phone, take a photo in the system camera opened by the Camera button. On desktop, choose **Use browser camera** or **Camera app / photo**. Wait for automatic edge detection on the returned original photo. Choose **Discard** to retake without losing earlier pages, **Capture more** to keep the shot and take another, or **Proceed** to review all kept pages in the editor. The page-stack button also opens the editor. Adjust corners as needed and tap **Use crop** before whitening starts; **Keep full image** explicitly accepts an uncertain full-frame shot. Preview the cleanup, then tap **Add page** or **Add N pages**. **Capture more** in the editor preserves current edits and returns to the camera. Closing a camera/editor keeps unsaved captures in memory until saved or the page is reloaded.
2. Click **Scan / Adjust** on any photo or PDF card, or use the toolbar action for selected pages (all pages if nothing is selected; up to 30 per edit session). PDF pages are rendered for crop/cleanup review at up to 300 DPI with a 4096-pixel limit. Single-image PDF pages use a source-aware working resolution to avoid enlarging a low-resolution photo into an unnecessarily large PDF. Drag corners or focus a corner and use arrow keys (hold Shift for larger steps). **Detect edges** retries detection; **Full image** resets the crop.
3. Open **Scan preview**. **Auto straighten text and columns** levels text lines and independently corrects sideways column lean when repeated text margins provide enough evidence. Each page keeps its own measured correction. **Document · white paper** removes shading and strengthens ink; **Clean color** is gentler for photographs and pale gray detail. For multiple selected pages, check **Sync settings across selected pages**: current appearance/paper options copy to the batch and subsequent sidebar edits stay linked. Corners, per-page rotation, and automatically measured text angles remain independent. Uncheck it for individual edits; **Apply to all** remains a one-time finish copy.
4. **Auto · match cropped page** is the default for photos. It compares the crop's aspect ratio with A4, Letter, Legal, and Tabloid and uses Free size when no close match exists. Matching uses the crop before deskew adds padding. Override the estimate manually when needed. PDF pages initially retain their existing physical size. **Free · auto from each crop** derives each page's own physical size from its corrected pixels and DPI, even during linked batch edits. Custom width/height are used as entered; orientation can swap them.
5. **Save changes** updates the same page cards. **Cancel** discards pending adjustments. Arrange/group pages as usual, then use **Export Selected** or the existing assembly export to create your PDF. There is no separate scanner export or transfer step.

### Practical limits

- Detection is a geometric heuristic, not a guarantee. Paper candidates are ranked using surface consistency, with visible boundary segments available when overlapping objects leave the contour open. Folded corners are reconstructed only when paper boundaries can be estimated. Unreliable or incomplete boundaries preserve the full image for manual review. Text alignment corrects small overall tilt and column shear; it does not flatten curved paper or reconstruct words already outside the original photo. Review corners on busy backgrounds and difficult pages.
- Automatic paper matching estimates proportions, not absolute physical size. A3, A4, and A5 have the same shape, so a photograph without a ruler/reference cannot distinguish them; Auto defaults this shape to A4. Choose the physical size manually when it is known. Perspective, folds, or incomplete edges can also affect the estimate.
- Document finish can suppress pale pencil marks or faint gray graphics. Review the preview; reduce paper whitening/ink strength or choose Clean color when those marks matter. Document JPEG export balances size and text clarity; binary pages use lossless PNG.
- Photos and automatically processed image-only PDF pages are raster images in the exported PDF. Manually applying **Scan / Adjust** to a digital PDF page also turns that edited page into a scanned image; the editor shows this before saving. Digital pages not edited retain their text and vectors, and **Cancel** discards pending editor changes. OCR/searchable text is not included for scanned images.
- Phone capture uses an image input with `capture="environment"`, which requests the rear camera through the operating system. A website cannot detect installed camera apps or force a particular app to launch. Desktop browsers generally show a photo picker for this path. An unsupported native-capture interface or a reported launch failure falls back to browser capture; cancellation keeps the choice screen open and does not start a webcam. **Use browser camera** remains available if the operating system does not offer capture. Browser camera access requires HTTPS or localhost and browser permission. Flash/torch controls depend on capabilities exposed by that particular camera/browser; having an LED on the phone does not guarantee web access to it. **Camera app** uses the device's camera picker, where native flash controls may be available, then returns the photo to crop review. Choosing this path releases the live camera first. Closing or hiding the preview also stops its tracks/light, including if a pending request resolves after closure.
- Scan up to 30 photos per batch, up to 50 MB each. Working images are limited to a 4096-pixel longest edge to bound memory use. Selecting 300 DPI does not invent detail absent from the source photo.
- Common browser-decodable formats work, including JPEG, PNG, and WebP. HEIC support depends on the browser; convert unsupported photos first. Camera EXIF orientation is applied by the browser during decoding.
- Original photos and saved edit recipes are kept in memory with the workspace until pages are removed, the workspace is replaced, or the page reloads. **Cancel** discards pending editor changes. Export your result before leaving the page.
- The scanner engine downloads on first use. If it cannot load, the photo is imported without cleanup and its **Scan / Adjust** button carries a warning. Restore the connection, open that editor, and use **Detect edges** to retry.
- Imports are prepared before the workspace changes. An unreadable file does not wipe existing pages; fix or remove the bad file and retry the import.
- `file://` opening is not supported for the scanner. Use the local-server command above.

### Development checks

The app itself has no npm build step. The optional test harness uses local copies of the same pinned libraries so browser tests do not depend on CDN access.

```bash
npm ci --omit=optional --ignore-scripts
npx playwright install chromium
npm test
```

Tests use installed Google Chrome on Windows when available, otherwise Playwright's Chromium. Set `PLAYWRIGHT_CHANNEL` to override the browser channel. Checks cover internal-rule/header recovery at multiple resolutions, unverified-side text protection, crop validation, folded corners with frame contact, noisy-background handling, deskew and column alignment with edge marks, live batch sync, scan-PDF imports, digital text, capture/review/save order, kept/discarded batch order and resume, camera switching, late detection cancellation, conditional torch/flash calls, automatic paper matching, and touch layouts in portrait/landscape. Camera tests use simulated video devices, mocked light capabilities, and the native file-return contract. They verify mobile-first routing, cancellation, fallback, repeated native captures, and desktop choice; they do not launch a physical phone camera app or verify its flash. `npm start` serves production assets at `http://127.0.0.1:8000` without rewriting CDN URLs.

---

## 📄 License

This project is licensed under the [MIT License](LICENSE).
