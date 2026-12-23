# QdotPDF QA/QC

This file is kept in the repository and is not published on qdotpdf.com (see `_config.yml`). Newest records come first. Records under "Historical records" were written when the product was called QPDF.Tools or PDFQ.Tools, and describe the build of that time.

## Stage 1.52 checks (23 December 2026, offline)

- Firefox 162 and WebKitGTK 2.52.6 (Safari's engine on Linux, private session) driven with WebDriver, plus headless Chromium.
- Upload to download in 29 tools in Firefox and WebKit, plus Edit, Sign, Create PDF and Fill. Homepage file hand-over, Continue with this PDF and Organize to Edit checked in WebKit's private session. PDF opening checked with Promise.withResolvers and AbortSignal.any removed.
- All 64 pages load in Chromium with no errors; phone width (390 px) checked in WebKit with the iPhone font rule switched on.
- Not checked: a real iPhone, iPad or Mac, touch, the on-screen keyboard, saving to Files.

## Stage 1.27 checks (6 December 2026, offline)

- Edit PDF usability refinements agreed with Qayyom from mockups: Quick save and Finish & Download in the header, Organize PDF as an icon, Exit far right; shape tools as icons; Reset and Start Over after Undo/Redo with a warning pop-up; text formatting and Upload / Replace selected image in the top bar (no floating toolbar); clean in-place text box where a click outside applies the text; text resizes from 4 corners without stretching; images keep their aspect ratio (lock between W and H, 4 corners when locked, 8 when unlocked); Properties above the Objects list; Arrange as icons with Rotate 90° and Pin in place; Pages panel resized by dragging its edge; progress card styled like the cookie notice (all tools).
- Headless Chromium: Add Text, Edit Text (unchanged text adds nothing), Esc cancel, click-outside apply, image upload/replace controls, ratio lock/unlock and side-handle stretch, W→H sync, Rotate 90° keeps the centre, pinned objects do not move, Reset (Cancel and Yes) with Undo, Start Over warning, Quick save download, Finish & Download, Edit ⇄ Organize round trip, 300-page progress card, 700/1024/1280/1440 px widths. No console errors. Sign, Organize, Merge and Rotate pages load without errors and keep their previous layout.
- Not checked here: Firefox, Safari, touch devices, Windows launcher.

## Stage 1.23b checks (6 December 2026, offline)

- Added Edit PDF page-rail management, clipboard paste, Save & Continue, eight resize handles, inline text tools and cosmetic Blur. Blur is an overlay, not redaction.
- Chrome for Testing 151.0.7922.34 completed all six feature checks and 10/10 core Edit, Sign, Merge, Organize and Split tests with 150-page and rotated PDFs. No site console errors in those workflows. Desktop and phone-width checks included touch emulation.
- Organize ⇄ Edit retained editable objects; browser session restore recovered unsaved work. The Windows launcher and Edge workflows were not verified here; Edge could not start due to an environment socket restriction.
- This release was prepared for offline testing only. See the accompanying Stage 1.23b report for filenames, checks and limitations.

## Current status (Stage 1.22, 5 December 2026)

**In the build:** 34 tools: Merge, Split, Edit PDF, Organize, Rotate, Extract, Delete Pages, Add Blank Pages, Compress, Crop, Resize, Page Numbers, Watermark, Sign, Fill Forms, Flatten, Protect, Unlock, Redact, OCR (English), Compare, Grayscale, Metadata, Booklet, Multiple Pages per Sheet, PDF to JPG/PNG/WebP/Text, and JPG/PNG/WebP/Images/Text to PDF. Shared progress panel for long jobs (`assets/stage-progress.js`). Edit PDF Objects list with edit, duplicate and delete actions (`assets/edit-object-list.js`). OCR has no page cap; files of 60 pages or more get a long-job note, and Cancel keeps completed pages.

**Known limitations (current):**
- Rebuilt PDFs can lose bookmarks, links, form behaviour, tags and attachments. Saving edits can invalidate existing digital signatures.
- Edit Text uses cover and replace; Redact PDF is the tool for permanent removal. Text editing works best with Latin-script text; Arabic is deferred.
- Edit PDF objects are flattened on save, so a downloaded PDF cannot be reopened with editable objects. The browser session restore covers an unexpected close only.
- OCR recognises printed English only. Office conversion (Word, Excel, PowerPoint) is not available.
- Tested in Chromium-based browsers (Chrome, Edge) only. Firefox, Safari and native touch input are untested.

## Stage 1.23 checks (Chromium, 5 December 2026), Claude's part
- Job buttons hidden before a PDF opens on Merge, Organize, Delete, Edit and Sign; shown after loading; still shown (with Undo) when every page is deleted.
- Merge Files view: Show pages expands only that file (2 cards became 4), Hide pages collapses it; merged output still had all 153 pages.
- Continue work lists 22 tools in two groups; Merge result handed to Compress PDF opened there as merged_small.pdf, 153 pages, with no re-upload.
- Edit PDF: Properties has no object dropdown when the Objects list is shown; Filled/Outline icon buttons and an opacity slider work; a second rectangle took the last colour, outline style and opacity, and the choice survived a reload.
- All 55 pages load with no console errors or broken internal links.

## Stage 1.22 checks (Chromium, 5 December 2026)
- GitHub Pages build reproduced locally with the `github-pages` gem: README, review and QA notes, launchers, `serve.mjs`, `build-pages.mjs` and `tools-src` are no longer in the published site; every HTML, CSS, JS, image and vendor file is published byte-for-byte unchanged.
- All site pages load with no console errors or failed requests, including the five new guide pages.
- Edit PDF opened a 150-page PDF with the progress panel visible; Merge loaded a 3-page and a 150-page file (153 pages); Split and Delete Pages loaded and showed their controls.
- Home: the gap between the two Popular tools rows is 14 px at desktop widths (was 52 px).
- Structured data on edited tool pages and new guides parses as valid JSON-LD; every FAQ in JSON-LD is also shown on the page.

## Historical records

### PDFQ.Tools beta release checks

Chrome verified the supplied logo, repository-path routing, the Workspace redirect, the Edit PDF canonical URL, and ordinary text replacement. A synthetic PDF with nested page content exercised the image fallback. Declining left the job open. Accepting produced a readable one-page image PDF. No uncaught page errors were recorded.

## Earlier records
### QPDF.Tools — Themes, Edit Text and Shapes revision QA/QC

Tested on 29 November 2026 with headless Chromium (Playwright) against the local launcher, using generated PDFs. No external network requests were made and no uncaught page errors were recorded in any run.

- **Regression found and fixed.** In the first build of this revision, Merge, Split, Extract, Organize, Rotate, Delete and Blank stopped working because only edit.html had the new editor markup. All seven pages now share the same markup. After the fix, each tool was run in both themes and its downloaded PDF reopened: Merge gave 4 pages from a 3-page and a 1-page file, Split gave 2 files, Extract 1 page, Delete 2 of 3 pages, Rotate set all three pages to 90°, Blank gave 4 pages. Organize switched to Edit PDF with the same document.
- **Themes.** Both themes rendered on the home page, tool pages and Edit PDF. The saved choice survived a reload and applied before first paint.
- **Edit Text.** On a 3-page generated PDF, 14 text lines were offered. One line was replaced, the export was reopened and showed the new text in place. On a page stored with /Rotate 90 and upright text, the replacement patch matched the background and the new text appeared in the right place.
- **Shapes.** Highlight, Whiteout, Rectangle, Ellipse, Line and Arrow were each drawn by dragging. Undo and Redo worked, and the exported PDF showed the objects.
- **Layout.** At 1365 px the toolbar fitted without clipping after label collapsing was added. At 390 px the page had no horizontal overflow.
- **Known gaps.** Replaced text stays in the PDF text layer. Sideways text on pages rotated in Organize is not offered. Firefox, Safari, native touch, Arabic and other non-Latin text, scanned PDFs, encrypted PDFs and production PDFs from many generators were not tested. Fidelity of replaced fonts was judged only on Helvetica and Times fixtures.

## Earlier test records


Chrome 158.0.8127.37 and Edge 158.0.4370.45 passed the floating-controls checks with a 58-page test PDF.

- Scrolled through all seven page tools and verified the action toolbar and selection row stayed pinned together. Select all and Clear worked from the pinned row.
- Verified Clear follows the selection count, Thumbnails and List have labeled icons, and the action toolbar and More menu contain no duplicate selection actions.
- At 390 px, verified the dock stayed pinned, More opened and dismissed with Escape, and List showed all 58 pages. Edit PDF kept its docked editing tools while the document scrolled independently.
- The narrow layout was tested at desktop browser mobile width. Both runs recorded zero uncaught page errors.

## Earlier test records

### QPDF.Tools Stage 1 — Source Colors and Existing Text QA/QC

Chrome 158.0.8127.37 and Edge 158.0.4370.45 passed the browser checks on generated PDF fixtures.

- Source colors and F-number badges were distinct across two PDFs. Colors followed source pages from Files View into Pages and List, and stayed stable when pages were interleaved and selected. Source colors also carried through the live Organize to Edit switch.
- Edit Existing Text recognized a compatible phrase, rejected a replacement that was wider, applied the new value, and supported Undo and Redo. A page without supported text showed no editable targets.
- Reopened the four-page export and extracted its actual text. The replacement appeared in that text, the original value was absent, and surrounding text and the other pages were preserved. Both runs recorded zero uncaught page errors.
- The first release targets uniquely identifiable, simple horizontal text using a supported standard font. It does not cover scanned text, many embedded or subset fonts, complex or repeated text runs, and paragraph reflow. Testing used synthetic PDFs and did not establish coverage across production PDF generators.

## Earlier test records

### QPDF.Tools Stage 1 — Editor Layout Revision QA/QC

Compared screenshots of the running application against the proposed Edit PDF layout and the supplied Merge and selection references. Captures used a generated sample PDF. Desktop browser sizes were 1365 × 850 for Edit and 1120 × 820 for Merge. A 390 × 810 editor capture exposed clipped content during the first comparison. After correcting the layout, the full page fit horizontally and Properties and footer controls remained visible.

- **Edit PDF.** Verified the upload area disappears after opening a PDF. The compact header shows its filename, the highlighted Organize switch, and Save Changes. The editing and formatting rows remain visible while the document scrolls. The left thumbnail rail, right properties panel, and footer navigation and zoom were visible.
- **Organize PDF.** Verified the Edit switch remains right-aligned outside the More menu. Switching in both directions preserved the PDF and its editable object.
- **Merge PDF and selection.** Verified the centered Files and Pages controls, Add Files, file cards, selection strip and file/page counts next to the footer action. A selection remained in place when switching to List.
- **Exports.** In Chrome and Edge, reopened the three-page edited export and confirmed that the added text was present. Reopened the nine-page merged PDF and confirmed its page count.
- **Coverage.** Chrome 158.0.8127.37 and Edge 158.0.4370.45 passed with zero uncaught page errors and zero external requests. The narrow-layout test used a desktop browser viewport. Native mobile touch behavior was outside this test run.

## Earlier Organize and Edit PDF test record

Tested with headless Chrome 158.0.8127.37 and Edge 158.0.4370.45 on Windows. The application ran locally and the tests blocked external requests. Earlier Stage 1 results are retained below as historical records.

| Area | Revision verification |
|---|---|
| Selection and views | Selected a range with Shift and an additional page with Ctrl. Checked the indeterminate master checkbox, select all, clear, and preservation when switching to List. Verified Merge's separate Files View and Pages View and reopened the downloaded PDF to confirm exact page order after an interleaved arrangement. |
| Organize and Edit | Extracted a selected page from Organize and verified its contents. Opened Edit with the same document, navigated between pages, added objects, switched to Organize and back, and confirmed the objects were still editable. Verified the old Workspace link opens Edit PDF. |
| Page dragging | Dragged a page thumbnail across rows using browser pointer input. The insertion position stayed stable during small pointer movements. Switched to List and reopened the saved PDF to verify the resulting page order. |
| Docked controls and placement | Verified the editing toolbar stays put while the document scrolls. Placed and double-clicked text, dragged it at 150% zoom, nudged it by one PDF point, resized, rotated, and used grid snapping. Verified keyboard undo and redo. Confirmed zoom changes left PDF coordinates intact. |
| Object formatting and actions | Applied Courier Bold and verified the exported font resource. Resized an image without distorting it, replaced it with a different aspect ratio, and exercised layering, duplication, lock, unlock, and deletion. Added a highlight, resized a rectangle, added a stamp, and drew a signature. |
| PDF integrity and responsive layout | Reopened output to check page count, text coordinates and rotation, stamp text, and embedded images. Checked that the editor fits a 390 px viewport. Both browsers recorded zero uncaught page errors and zero external requests. |

Edit PDF works on added objects. It does not rewrite existing PDF text or images. The PDF output flattens additions into page content, so downloading and re-uploading a PDF does not restore editable object handles. Live objects remain editable when moving between Organize and Edit within a session. The bundled standard fonts support a limited character set. Preview fonts and PDF font metrics can differ slightly. Signatures are visible graphics. Native touch interaction, Firefox, and Safari were outside this test run.

## Earlier Workspace revision test record

The revision was tested in headless Chrome 158.0.8127.37 and Edge 158.0.4370.45 on Windows. The original Stage 1 test record follows for historical coverage.

| Workflow | Verification |
|---|---|
| Toolbar and filenames | At 320, 390, 768, 1024, and 1440 px, the action bar stayed on one row and kept Zoom visible on the right. Actions that overflowed remained accessible through More. Outside click, Escape, and selecting an action dismissed the menu. A long filename truncated with an ellipsis and exposed its full value on hover and keyboard focus. |
| PDF downloads and text placement | Entered text where clicked in Workspace. Reopened the single-page PDF and verified that it included the added text. Reopened the full document from Save Changes and verified the six-page count. Preview offered a one-page PDF download. |
| Page actions and Reset | In Organize, inserted both an uploaded PDF and a blank page at specific thumbnails. Rotated a page, reset the job to its initial load, and undid the reset. Reopened the exported PDF and checked the insertion order and rotation. |
| Reordering and Merge | Used actual browser pointer movement to drag a thumbnail across rows. Checked that small pointer movements and a scroll within the target slot preserved the insertion position. Also verified Merge insertion, page deletion, the Move to position control, and the downloaded PDF's exact page order. |
| Navigation and browser locality | Verified the dashboard removal and the old Insert URL redirect. Checked the shared control on Split, Extract, Rotate, Delete, and Blank Pages. The suite observed zero external requests and zero uncaught page errors. |

The drag test covered desktop Chromium. Native touch dragging, Firefox, Safari, and a full range of production PDF structures remain outside the revision test coverage. Move to position provides a keyboard and touch alternative. The inline editor adds new text to a PDF page using the bundled font. Full document-style formatting and edits to existing PDF content remain outside this revision.

## Original Stage 1 test record

Tested on Windows on 28 November 2026 using headless Chrome 158.0.8127.37 and Microsoft Edge 158.0.4370.45. Playwright exercised the website over localhost with synthetic PDFs containing known text, page dimensions, and rotations. Requests outside localhost were blocked and recorded. The suite observed zero attempted external requests and zero uncaught page errors in both runs.

## Requirements

| Requirement | Implementation and verification |
|---|---|
| Exit and back confirmation | Save and Exit downloads the full working document. Exit Without Saving leaves the job. Stay returns to it. Browser Back interception and in-app exit choices passed. Closing the tab or reloading uses the browser's native confirmation where available. |
| Last-page or last-file removal | Removing all pages in Delete and removing the last file in Merge kept the user in the tool. Undo restored the original pages or file. |
| Primary merge download | The result screen highlights Download PDF, gives it initial focus, and presents workflow actions separately. The downloaded file was reopened and its text order checked. |
| Files View and Pages View | Both views are available in Merge and Insert. Files View groups pages by source. Switching views preserves the output order. Moving whole files groups their pages in the new order. |
| Output filenames | Verified `qpdf-merged_Alpha.pdf`, the workspace `qpdf-edited_` prefix, and numbered split outputs. Names use the first source in the job even after reordering. Blank jobs use `untitled`. |
| Top toolbar | All nine PDF tools share the toolbar, task-specific action, and a Page actions menu. The 390 px viewport test detected no horizontal overflow. |
| Preview close button | The top-right × and Escape both closed the full-page preview. The preview's PNG download was checked for the PNG file signature. |
| Organize and Workspace | Organize handles page arrangement. Workspace adds editable elements. Switching between them preserved unsaved additions. |
| Smooth drag-and-drop | Real browser pointer drags moved file and page cards before release. Exported PDF text confirmed the committed page order. |
| Continue with the same PDF | Transferred merged output into Workspace and a chosen split output into Organize without re-uploading. |
| Local setup | The loopback launcher, PDF engines, worker, font data, and character maps are included. Advanced backend integration is deferred. |

## PDF output checks

- **Merge and insert** verified exact output page order by extracting text with PDF.js. Merge covered real file and page drags. Insert placed a second document after the selected thumbnail.
- **Split** verified all PDFs from noncontiguous thumbnail grouping and from a selected split boundary.
- **Rotate** verified a 90° source page became 180°, the other page stayed at 0°, and the document title survived.
- **Extract and delete** verified selected-page extraction, the filtered deletion output, recovery after deleting every page, and saving the full working document when leaving an extraction job.
- **Workspace** placed text, edited its size, moved it, placed a PNG, drew and placed a signature, added a highlight, and undid the highlight. The exported PDF contained the expected text and two image objects. Editing a duplicated rotated page affected only that page's text, and both copies kept the 90° rotation.
- **Organize and blank pages** verified duplication, undo, redo and a standalone A4 page. Invalid PDF input was also tested, followed by successful use of the same tool.

## Performance sample

| Browser | Load and show 100 thumbnails | Export and download 100 pages |
|---|---:|---:|
| Chrome | 519 ms | 278 ms |
| Edge | 504 ms | 293 ms |

These timings describe a single run per browser with a synthetic 100-page text PDF. Image-heavy drawings, scans, and larger jobs can take substantially longer and use more memory.

## Known limitations

- Workspace adds elements to the page. Editing existing PDF text or images, full Unicode text entry, and cryptographic signing are outside the implemented feature set. Drawn and uploaded signatures are visible graphics.
- Rebuilt PDFs can lose document-level structures such as bookmarks, form behavior, tags, attachments, or links. Saving edits can invalidate existing digital signatures. Password-protected PDFs are unsupported.
- The app holds its working session in memory. Save or download before closing the tab. The static launcher requires Node.js. An existing static web server with JavaScript MIME support for `.mjs` can also serve the site.
- Headless Chrome and Edge were tested on Windows. The narrow viewport check used desktop Chromium. Native touch drag and drop, Firefox, Safari, and a broad collection of scanned, encrypted, or complex production PDFs were outside the test coverage.
- OCR, advanced compression, Office conversion, secure redaction, PDF repair, and engineering tools remain outside this release. Publication, a desktop edition, and backend processing are deferred.






## Stage 3 checks (Chromium)
- Replace text on sample.pdf, landscape.pdf (/Rotate 90) and a compressed ReportLab-style PDF: old text no longer found by pdftotext; neighbouring lines unchanged.
- All 8 new pages load with unique titles, no console errors; help text hidden once a file is open; old names redirect.
- Image/signature/stamp insert, action icons, duplicate, delete, recents after reload: pass.
- Known: text on pages rotated with Organize is not offered for editing; only Chromium tested.
- Stage 3c: restore after closing (marks restored, banner shown, cleared after save), preview strip on the done screen, shortcuts dialog: pass in Chromium.
- Stage 4: palette selection, tool toggle-off, B/I/U/S (underline and strikethrough verified in the saved PDF), gridlines control, single-row stamps, 390 px layout: pass in Chromium.

## Stage 5 checks
Verified in Chromium: layout moves, Properties panel for rectangle/image/text, bottom-right resize keeps top-left fixed, rotation, lock states, signature Insert, Select removal, mobile 390px no overflow, thumbnails portrait 153x217 / landscape 153x109 across all tool pages, no console errors; regression t2/t3/t5/t12/t19 pass.

## Stage 1.1–1.8 checks
Home heading gone; bold toggles true/false/true/false on consecutive clicks; Esc deselects and returns to Select; regression t2/t3/t5/t12/t19 pass.

## Stage 1.9–1.13 checks
- Text removal: replaced line absent from pdftotext and from the uncompressed raw file (sample, rl-compressed, landscape); recovery entry cleared after saving.
- Protect output opens with the password in qpdf (AES-256, permissions as set) and pdf.js; refused without password.
- Unlock verified on qpdf-made files: AES-256, AES-128, RC4-128, RC4-40, user and owner passwords, wrong password rejected; object-stream files give a clear message.
- Page numbers (incl. landscape), watermark (text, picture, repeated), compress (qpdf --check clean) verified; mobile 390px no overflow.

## Stage 1.14–1.18 checks
New-tool picker matches old tools; status colours verified (warn amber, error red); header note gone on all pages; stamp image fully inside its frame; stamp history keeps pictures only, signature history unchanged; home gap 112px → 46px; regression t2/t3/t5/t12/t19/t27/t31 pass.


## Stage 1.23c (Claude, 6 Dec 2026)

Built on Stage 1.23 (Claude part) plus ChatGPT's Stage 1.23b engine work, kept as delivered after review.

- Fixed: the colour button no longer shows when the chosen tool has no colour (Blur, Image, Signature).
- Fixed: the Blur warning no longer makes the bottom bar three lines tall; it stays in Properties.
- Checked in headless Chromium, served both by a simple server and by a copy of the Windows launcher's request handling: all 55 pages open and accept a PDF with no console errors. Edit PDF: add text, paste text, Blur, page drag reorder, delete page, Save & Continue and Save Changes all give correct PDFs.
- Not checked here: the Windows launcher itself, Edge, touch devices.

### Stage 1.23c update: Windows launcher (6 Dec 2026)

- On Qayyom's laptop the page sometimes kept loading and nothing worked, while the same build worked at other times. The old `serve.ps1` answered one connection at a time and waited up to 1.5 s on any browser connection that sent nothing, so a page with many scripts and fonts could stall.
- `serve.ps1` now uses the web server built into Windows (HttpListener), which takes many requests at once. The address is now `http://localhost:8080/`. If Windows refuses it, the old server runs as `serve-tcp.ps1`.
- The launcher writes `serve-log.txt` next to it (start time, port, missing files, errors) to help find any further problem.
- Inline text toolbar shows the font size rounded to one decimal (was e.g. 38.981217391304355).
- Not testable in the cloud: the PowerShell launcher itself. First real test is on Windows.

## Stage 1.27b checks (6 December 2026, offline)
- Edit PDF: with a shape, highlight, whiteout, blur, line, arrow, text or image selected, its formatting (style, colour, opacity, font, size, bold/italic, blur strength) and the Arrange icons sit in the bar above the page; Properties shows only position and size (with the aspect-ratio lock for images) and the Objects list fills the rest of the column.
- Opacity, Filled/Outline and Duplicate from the top bar changed the selected ellipse; Replace selected image still swaps the picture (the Properties copy is gone).
- Edit Text on an existing line shows the same small floating bar: Duplicate added a copy one line below and opened it for typing; Delete removed the line; forward, back and pin are greyed out. Changing only the size of a line in the top bar and clicking outside applied it.
- At 1024 px the tool, Reset and Start Over labels hide (names on hover) and Quick save shows as an icon; checked at 700, 1024, 1280 and 1440 px.
- Earlier 1.27 flows (click-outside apply, Esc, ratio lock, Rotate 90°, pin, Reset/Undo, Quick save, Organize round trip) re-run with no console errors. Sign, Organize and Merge load with no errors.

## Stage 1.33 Edit PDF checks (7 December 2026, offline)
- Quick save is gone from Edit PDF; Finish & Download remains, and "← Back to Edit PDF" on the download page returns with edits still editable.
- Add Text starts at 11 pt in the top bar; clicking beside the sample's body text started the typing box at 12 pt (the nearby line's size).
- Changing the size with the up/down arrows while typing kept the text open; the next text elsewhere on the page used the same size. Changing a selected text to Times bold made the next text Times bold at that text's size.
- Start Over and opening the file again reset text to 11 pt Helvetica regular. Stamp kept 20 pt.
- The font size box looks the same (number box with up/down arrows) before typing, while typing and for a selected text.
- Earlier 1.27/1.27b flows re-run with no console errors; Sign, Organize and Merge load with no errors.
