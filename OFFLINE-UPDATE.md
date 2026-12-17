# QdotPDF.com offline test package: Stage 1.44 (combined)

This one package holds everything not yet published: the earlier Stage 1.44 test copy (how-to videos, locked PDF message), the letter formatting work that was tested as "Stage 1.45", and the new site-review fixes. From now on there is one stage number per publish, so all of this goes live together as Stage 1.44.

1. Use this folder as it is. Do not copy it over an earlier package.
2. Close any older QdotPDF launcher window that uses port 8080.
3. Double-click `Start-QdotPDF.cmd`. Your browser opens QdotPDF by itself (normally at http://127.0.0.1:8080). Keep the launcher window open.

Sample files for testing are in the folder `QdotPDF-Stage-1.44-test-files` next to this one. The password of `Locked-salary-letter.pdf` is 1234.

## What changed

### From the earlier 1.44 test copy
- **How-to videos.** Nine short silent videos (Merge, Split, Compress, Delete pages, Edit text, Sign, JPG to PDF, OCR, Redact). Guide pages show a "Watch it first" video; the 8 Popular tools and Delete Pages have a "Watch how it works" button. The Merge video shows dragging single pages in Pages view.
- **Password-protected PDFs in Merge.** A clear message names the locked file and offers "Open Unlock PDF"; other files are still added.
- **Sign PDF start screen** now says "Sign PDF in three steps".

### From the letter formatting test copy (was called 1.45)
- **Edit PDF:** select some letters inside a text box and make only those bold, italic, underlined, struck through or a different colour. Size and font still apply to the whole box.

### New site-review fixes
- **Faster tool pages on phones.** The 340 KB font engine now loads only when a PDF really needs a special font (Page numbers, Watermark and Edit with a non-standard font). The main PDF engine no longer holds up the page while it downloads.
- **No more jumping page.** On the homepage the "Find a tool" box was added after the page appeared and pushed everything down; on about 20 tool pages the drop box appeared late and pushed the text down. Both are now in place from the first moment.
- **Phones: drop box first.** On phones and small tablets the "Choose" button now comes before "How it works", so it is visible without scrolling.
- **Size limit line.** Under every Choose button: "No file size cap. No daily limits." Redact says "Up to 80 MB and 120 pages per PDF", PDF Metadata says "Up to 80 MB per PDF"; Fill Forms and Flatten say "Up to 80 MB and 600 pages per PDF" (these are the real limits in the code).
- **Cookie notice on phones** is now a slim bar along the bottom edge instead of a big card over the drop box.
- **Wording:** "free with no limits" now says "no daily limits" on the free-tools guide page.
- **About page:** new "How it stays free" (self-funded, your browser does the work, no ads, your files are never the product) and "Who makes it" (an independent developer who keeps their name off the site).
- **Privacy page:** new "Check it yourself" steps (Network tab) and the Last updated date. Tool pages link to it from the "Are my files uploaded?" question. Operator and legal lines were not changed.
- **Merge start screen fix:** the drop box showed "or choose files from your device" twice. It now shows the title once, then the subtitle.

### Added on 17 December (items 12 to 17)
- **Redact limit line** now says "Up to 80 MB and 120 pages per PDF". The free-tools guide page says the same.
- **Share button on Edit PDF**, on the start screen only. It hides once a PDF is open for editing.
- **Video card.** "Watch how it works" is now a card with a still frame from the video, an orange play button, the length (for example 0:24), "24-second video, no sound" and an arrow. On all 9 tool pages with a video.
- **Edit PDF fonts.**
  - A character the font cannot show (for example ▌, ✓, →) no longer stops you. It is written with DejaVu Sans in the same weight. Only characters no bundled font has become "?", and a note says which ones.
  - Existing text is matched to the closest bundled font from its real name: Calibri → Carlito, Cambria → Caladea, Arial → Helvetica, Times New Roman → Times, Verdana/Tahoma → DejaVu Sans, Segoe UI → Open Sans, Georgia → PT Serif, plus Roboto, Lato, Montserrat, Poppins and others by name. Bold and italic are kept.
  - 8 new fonts in the font list: DejaVu Sans, Caladea, Poppins, Nunito, Raleway, Merriweather, Oswald, Playfair Display. They download only when used.
  - Fixed: Carlito (the Calibri substitute) came out with missing letters in the saved PDF. This was already happening on the live site.
- **Guides link** in the header after "All tools": thin divider, teal book icon and "Guides". On phones and tablets, where the menu is hidden, a round book button sits next to Share.
- **Button icons.** Sign panel tabs Draw, Upload and Type have icons; Recent signatures sit as bigger tiles on the right on wide screens. Merge and the other page tools show icons on Add blank page and Delete selected; Rotate left, Rotate right and Duplicate show the icon only (name on hover, full name in the More menu). Change PDF, Reset and Start Over on tool pages, and All tools and Start over on the finish page, have icons. Main buttons stay text-only.
- **Lines with broken stored letters (Edit PDF).** Some PDFs (often made with PDF24) look right but store the wrong letters, so clicking a line showed boxes like "S□□□ C□□su□ts". Now such a line is spotted, its words are read from the page picture with the built-in OCR engine (on your device), and an amber note asks you to check them before saving. Lines split by missing letters are kept whole. If reading fails, the box opens empty with a note so you can type the text. Tested with the real file that showed the problem: both heading lines came back correctly.
- **Page previews keep their real shape.** Landscape pages now show as wide tiles and portrait pages as tall tiles, all in the same row height, instead of every page sitting in a portrait box. On the finish page of every tool (for example Merge) and on the page tiles while working: Original pages (Compress, Page numbers, Watermark, Protect, Metadata), Source pages (Booklet, Grayscale), Pages per sheet, and the page thumbnails of PDF to JPG/PNG/WebP, PDF to text, Crop and Resize. The zoom slider still works. The saved files are not affected.

## Checks performed
- Output compared old (live 1.43) vs new for 19 jobs: Compress, Page numbers (Helvetica and Lato), Watermark (PT Serif), Unlock, JPG to PDF, PNG to PDF, PDF to JPG, PDF to text, Crop, Resize, Merge, Rotate, Grayscale, OCR, Booklet, Pages per sheet: identical files apart from the date stamp. Protect differs on every run by design (new random encryption key).
- All 34 tool pages open a file with no errors.
- Lighthouse, phone: Edit PDF 74 → 95, Merge 78 → 89, Compress 61 → 83, JPG to PDF 71 → 83. Layout shift on Compress 0.34 → 0.01, homepage desktop 0.25 → 0.01.

- 17 December: the 19-job output comparison was run again after items 12 to 17: still identical. All 34 tool pages open a file with no errors. Edit PDF test: a "Calibri" quote with ▌ was edited and saved with no error; the saved PDF uses Carlito plus DejaVu Sans for ▌ and ✓.
- 17 December, after the page preview change: the 19-job comparison is still identical and all pages open with no errors. Checked with a file that mixes landscape A4, portrait A4 and landscape A3, on desktop and phone width.

This package is for offline testing. The live site was not changed.
