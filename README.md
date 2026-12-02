# QdotPDF

QdotPDF runs the PDF workflow in your browser. The package includes the website source, PDF engines, and QA/QC report.

## Milestone 1A - 21 PDF tools

This local package retains the original 13 tools and adds Images to PDF, PDF to JPG, PDF to PNG, PDF to WebP, PDF to Text, Text to PDF, Crop PDF, and Resize PDF. All conversions run in the browser using the included PDF.js and pdf-lib files. Nothing is uploaded and the pages load their scripts and workers from this package, so GitHub Pages hosting does not need a server or paid API.

PDF-to-image tools place the selected pages into one ZIP download. Images to PDF accepts JPG, PNG and WebP. PDF to Text extracts selectable text only; it does not perform OCR. Text to PDF uses the bundled Western standard font set. Page Numbers and Watermark include live output previews, and PDF result screens let you browse every output page before downloading. Cropping permanently removes content outside the selected crop area by rasterizing cropped pages at up to 300 DPI; cropped page text is no longer selectable. See [Milestone-1A-QA-Report.md](Milestone-1A-QA-Report.md) for the browser checks and coverage limits.

## Run locally on Windows

1. Extract the entire ZIP.
2. With Node.js installed, run `Start-QPDF-Tools.cmd` from the extracted `qpdf-tools` folder.
3. Open `http://127.0.0.1:8080` in Chrome or Edge. Keep the launcher window open while using the tools.

You can also run `node serve.mjs 8080` from the extracted folder. To use another port, replace 8080 and open the matching address. The launcher serves static files on your own computer. The application uses HTTP to load JavaScript modules and the PDF rendering worker, so start the launcher before opening the site.

For an existing local web server, serve the entire `qpdf-tools` directory over HTTP with `.mjs` configured as JavaScript. Both PDF libraries, their worker, font data, and character maps are included under `assets/vendor`. An internet connection is unnecessary while using the local site.

## Work with a PDF

- In Merge, use **Files View** for source documents and **Pages View** for the exact page order. Switching views preserves the arrangement and selection. An interleaved file shows its page positions on hover. Moving a whole file gathers its pages together.
- In Split, choose marked cut points, every N pages, or one output per page. Cut markers and page-range labels show each output; you can enter an optional filename per output.
- Use **Organize PDF** to arrange, rotate, duplicate, insert, delete, or extract pages. Use **Edit PDF** to add text, images, highlights, shapes, stamps, and signatures. The switch between these tools keeps the current document and its edits.
- In Edit PDF, choose **Text**, click a point, enter your text, and press Enter or choose **Add**. Double-click added text to edit it. Drag objects or use their resize and rotation handles. You can set fonts and colors in the formatting toolbar, enter exact coordinates in Properties, and manage object order, duplication, or locking there.
- On the results screen, download the file or choose the next tool and select **Continue with this PDF**. Multi-file results let you pick which PDF to transfer.
- In page tools, click an item to select it, Shift-click for a range, or Ctrl-click (Command-click on macOS) to toggle another item. Use the master checkbox, Clear, and the Thumbnails or List controls above the pages.
- Select **Add Pages After** on a thumbnail in Merge or Organize to insert a PDF or blank page at that location.
- Use **Reset** to restore the first successful load of the job. **Undo** reverses Reset.
- Open a full-page preview and select **Download Page as PDF** for a one-page file. Use **Save Changes** in Edit PDF or Organize for the full document.

- Once a PDF opens, Edit PDF fits the page in the workspace. Use the highlighted **Organize PDF** or **Edit PDF** switch on the right. Page navigation and page zoom are in the editor footer.
- In Edit PDF, use the arrow keys to move a selected object by one PDF point, or hold Shift to move by ten. Use Ctrl+Z to undo and Ctrl+Shift+Z or Ctrl+Y to redo. On macOS, use Command in place of Ctrl.

See [QA-QC.md](QA-QC.md) for browser coverage, PDF checks, and known limitations.




## Editor features

- **Edit Text:** choose a line in a supported PDF, type the replacement, and press Enter. Use the formatting controls to adjust the added text.
- **Add Text** is multi-line (Shift+Enter for a new line). **Highlight**, **Whiteout**, **Rectangle**, **Ellipse**, **Line** and **Arrow** are drawn by dragging on the page. Rectangles and ellipses can be filled or outline; every shape has opacity.
- **Theme:** use the theme switch in the header to move between the light QdotPDF theme and Dark mode. Theme colours come from the tokens in `assets/themes.css`.
- Text that is sideways in the view (a page rotated with Organize PDF) is not offered for editing. Rotate the page back, edit, and rotate again. Pages stored with a /Rotate value that display upright are supported.
- English (Latin letters, numbers and common punctuation) only. Arabic and other scripts need an embedded font and are not included yet.

See [REVIEW.md](REVIEW.md) for the technical review and the improvement roadmap.

## Stage 3 changes

- Text replacement checks the exported page content. An affected page can be saved as an image after the user confirms.
- **Exit** button on every tool page (top left of the editor and above each tool).
- **Images, signatures and stamps** are inserted at their original size, the last size used is remembered, and floating icons appear on the selected object (duplicate, forward, back, lock, delete). Signatures and stamps can be uploaded as pictures. There is an explicit Insert button. The last 5 of each kind are kept in **Recent** on your device only.
- **SEO page names**: edit-pdf.html, merge-pdf.html, split-pdf.html, extract-pdf-pages.html, organize-pdf.html, rotate-pdf.html, delete-pdf-pages.html, add-blank-page-to-pdf.html. Each has its own title, description, how-to text, FAQ and structured data. Old names redirect and are marked noindex.
- **Before publishing** run `node build-pages.mjs https://your-domain.com`. This rewrites the pages with canonical links and creates sitemap.xml and robots.txt for your domain. Edit page wording in build-pages.mjs, not in the generated pages.
- The teal logo was redrawn from the high-resolution image.

## Stage 3b changes

- Home page: "How it works" is now a guide strip (not tool-like cards), with a privacy note.
- Stamp panel: "Ready-made stamps" and "Your own stamp" rows. Uploaded signature/stamp pictures show a preview on a chequered background with a "Remove white background" switch and a Transparent / Original tag; nothing is inserted until you press Insert.
- Recent items: hover a thumbnail and press × to remove just that one ("Clear history" removes all).
- Grid: Show grid draws lines on the page; Grid size (Fine 10 pt, Medium 20 pt, Large 40 pt) controls both the lines and Snap to grid. Showing the grid turns snapping on. Hold Alt while dragging to ignore snapping.
- Done screen shows the file size and a note that the original is unchanged. The home footer has "Clear saved data on this device".

## Stage 3c changes

- **Preview before download:** the "PDF ready" screen shows the first pages of the finished file, its name, page count and size.
- **Restore unsaved work:** while you work, a copy of the unsaved job (PDF, edits, images) is kept in this browser every few seconds. If the tab or browser closes by accident, the tool page offers "Restore it" or "Discard". The copy is removed when you save or choose to exit without saving. It never leaves your computer.
- **Keyboard shortcuts:** press ? in Edit PDF (or the ? button at the bottom right) to see them.

## Stage 4 changes

- One theme only (Teal & Navy); the theme selector and the forest theme were removed.
- **Colours:** every colour control opens an Office-style palette (Automatic, Theme Colors with shades, Standard Colors). There is no custom colour picker.
- **Tools:** the toolbar shows icons only (names appear on hover). Click an active tool again, or press Esc, to return to Select.
- **Text bar:** font, size, Bold, Italic, Underline, Strikethrough and colour. The same bar edits the selected text object.
- **Gridlines:** Fine / Medium / Large icons (click the selected one again to turn gridlines off). Choosing a size shows the lines and turns on snapping.
- **Stamps:** one row (STAMPS, chips, your own text, Insert, Upload). The Recent row and the picture preview appear only when needed.

## Stage 5 – UI/UX refinements
- Exit button sits right of Save Changes; Zoom moved to the options row, left of Gridlines; `?` shortcuts button in the Properties header.
- Properties panel redesigned: floating-label fields (X, Y, ∠ / W, H rows), Content section (e.g. Replace image), Arrange buttons with icons (Bring forward primary, Delete red) for every object type; duplicate top-bar controls removed.
- Handles: rotate circle and resize square at the bottom-right with rotate / diagonal-resize cursors. Lock icon: closed + active = locked, open = unlocked.
- Signature: pen cursor on the drawing box; dark "Insert" button in the tabs row.
- Select button and colour box removed (options bar hidden when no tool/object is active).
- Page thumbnails follow each page's real aspect ratio (landscape pages no longer letterboxed).

## Stage 1.1 – 1.8 (fixes)
- 1.1 Esc with an object selected only deselects it (a second Esc turns the tool off).
- 1.2 "Insert last image" removed; recent items insert on click or can be dragged from Recent and dropped exactly where wanted on the page.
- 1.3 Cursor follows the active tool (highlighter marker, signature pen, text I-beam, whiteout, stamp).
- 1.4 Bold / Italic / Underline / Strikethrough update on every click.
- 1.5 Page canvas is re-rendered at zoom × display scaling (capped) for sharp text at 150 %.
- 1.6 Duplicate-looking HTML files are SEO landing pages + legacy redirect stubs (kept; not live yet).
- 1.7 Homepage heading "New here? Three simple steps" removed (nothing else).
- 1.8 Dragging a selected page moves all selected pages together, with a count badge.

## Stage 1.9 – 1.13 (closing Stage 1)
- 1.9 Fixes from the external review: (a) replaced/flattened page content is now removed from the file as an unused object after "Replace" (`assets/pdf-clean.js`), checked with qpdf and pdftotext; (b) "Download Page as PDF" uses the same export path as the full download; (c) the recovery copy is cleared right after a successful save and by the autosave timer whenever nothing is unsaved.
- 1.10 Add page numbers (`add-page-numbers-to-pdf.html`): position, format, first number, font, colour, page range, skip first page; rotated pages handled.
- 1.11 Watermark (`watermark-pdf.html`): text or picture, angle, opacity, centre or repeated, page range.
- 1.12 Compress (`compress-pdf.html`): three levels; JPEG and plain RGB/grey pictures are re-saved smaller; shows before/after size.
- 1.13 Protect (`protect-pdf.html`, AES-256 with open/owner passwords and permissions) and Unlock (`unlock-pdf.html`, RC4 40/128, AES-128, AES-256). Known limit: protected files that keep objects in object streams (some Acrobat-made files) cannot be unlocked in the browser yet; a clear message is shown.
- All five run from `assets/finish-tools.js`; password code is in `assets/pdf-crypto.js` (needs no extra library).

## Stage 1.14 – 1.18 (polish after review)
- 1.14 New tools use the same file picker and drop box as the old tools.
- 1.15 Messages are coloured by seriousness: red = problem, amber = needs your action, green = done.
- 1.16 Header note ("Local processing" / "Files stay in your browser") removed on every page.
- 1.17 Uploaded stamp picture is scaled to fit inside its preview box. Recent stamps keep only uploaded pictures; ready-made stamps are no longer stored (old entries are dropped).
- 1.18 Home page: smaller gap between the hero and the first section, and tighter section spacing.

