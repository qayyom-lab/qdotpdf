# QdotPDF Stage 1.62 (test copy, not live): PowerPoint to PDF, dates and footer year

- New tool PowerPoint to PDF (.pptx and .ppsx): one slide per page as in PowerPoint, fitted to a paper size, or a handout with 2 to 9 slides per page. Choose slides, hidden slides, slide numbers and bookmarks. Text stays real text. Animations, videos and speaker notes are left out.
- PowerPoint to PDF is in the Convert menu, on the homepage (the "Soon" tab is now a link), in the search and in the sitemap. The site now counts 41 tools. The comparisons, guides and the About page say so too.
- New free fonts, loaded only when a file needs them: Quattrocento Sans, Liter, Oranienbaum and our own Qdot Calm Light (in place of Calibri Light). A small unpacker (assets/vendor/mtx, MPL 2.0) reads fonts that are stored inside a presentation.
- Excel to PDF: the sheets are now tabs under the page, as in Excel, in place of the round buttons above it. Empty and unticked sheets are grey, and clicking one says why it has no page. In the list on the left the sheets stand one step in under "All sheets".
- Sejda comparison: PowerPoint is in the table and the questions, in both directions.
- Homepage question and the "Free PDF tools" guide: PDF to PowerPoint added. The guide's tool table also names Word to PDF.
- Both comparisons and the "Free PDF tools" guide: new "Updated" date. "Checked on 6 December 2026" stays. Set the dates to the day of publishing.
- Homepage: the 8 big cards have a coloured line on top, orange or teal like their icon.
- Footer: the year is 2027 on every page and moves on by itself each January.
- "Watch on YouTube" is there for PNG to PDF, PDF to PNG, Compare PDF, PDF to Text, Text to PDF, Grayscale, Resize, Add blank pages, Multiple pages per sheet, Booklet, Flatten, Metadata, WebP to PDF and PDF to WebP. Now every how-to video on a tool page has it. The links work for visitors only when the videos are Public.

# QdotPDF Stage 1.61 (31 Dec 2026): PDF to PowerPoint

- New tool PDF to PowerPoint with two choices: "Exact look" (every line, picture and shape in its place) and "Easy to edit" (paragraphs, lists and tables). It works on scans too. Charts come back as shapes without their numbers.
- PDF to PowerPoint is in the Convert menu, on the homepage under All tools, in the search and in the sitemap. The site now counts 40 tools.
- Homepage: a new row of six coloured file tabs under the 8 big cards, for Word, Excel and PowerPoint in both directions. PowerPoint to PDF is marked "Soon" and has no link yet. The big cards PDF to Word, PDF to Excel and Excel to PDF are now JPG to PDF, Organize PDF and Protect PDF.
- PDF to Word and PDF to Excel: fonts and table colours are right in files made with "Microsoft Print to PDF". Before, they turned into Times New Roman and grey.
- PDF to Word, Easy to edit: short texts beside each other no longer break one word too early.
- Contains the Create PDF fixes of 1.60a, listed below.

New files: pdf-to-powerpoint.html, assets/slide-reader.js, assets/slide-files.js. No new outside library.

# QdotPDF Stage 1.60a (31 Dec 2026, published with 1.61): side ruler on every page in Create PDF

- Create PDF: every page has its own side ruler. Before, it stopped at the end of page 1. Each ruler measures from the top edge of its own page, so the numbers match the PDF. The editor closes up the empty space between two pages, so on page 2 and later the ruler often starts close to the top margin (about 15 to 20 mm) instead of at 0.
- Create PDF: the top and bottom margins can be dragged on the ruler of any page where they show.
- Create PDF: after empty lines, the "Page 2" line now stands where the ruler of page 2 starts. Before, it stood halfway through the empty lines, with a stretch without ruler below it. At a manual page break the line is always at the break, also when nothing is written after it yet. Empty lines that the PDF leaves out are shaded, with a note.
- Create PDF: "Page 2 of 3" at the bottom names the page in the middle of the screen and changes while you scroll. Before, it followed the text cursor and only changed after an edit.
- Pasting (Create PDF and Text to PDF): when a web page's diagram is pasted together with its picture, its labels are no longer added as a line of joined words. Without the picture, the labels are kept, with spaces between them.

Changed files: assets/doc-editor.js, assets/doc-editor.css, assets/doc-engine.js, assets/create-pdf.js, and the version numbers in assets/doc-finish.js, assets/text-to-pdf.js, create-pdf.html and text-to-pdf.html.

# QdotPDF Stage 1.60 (30 Dec 2026): new footer, new Guides pages, longer text on 7 tool pages and a better Edit PDF

To test: double-click Start-QdotPDF.cmd in this folder and scroll to the bottom of any page.

- Footer: 21 tools in three groups (Organize & optimize, Convert, Edit & protect) beside the QdotPDF links, on every page with a footer. Before, it had 8 tools and none for Word or Excel. "All 39 tools" opens the full list.
- Footer: links are brighter and easier to read on the dark theme.
- Tool pages: links in the text are brighter on the dark theme too.
- Guides list: a banner with jump buttons, a drawn picture for every guide, one colour for each group, and a small tag with the video length.
- Inside every guide: picture banner, contents with icons, numbered step circles, coloured Tips and Safety boxes, and "Read next" with three other guides. Apart from the corrections below, the wording is the same.
- Five guides now have a video: PDF to Word, PDF to Excel, Excel to PDF, booklet, and black and white.
- Corrected wording: the iLovePDF and Sejda comparisons now say that QdotPDF turns Word into PDF, and the PDF to Word guide sends people to our own Word to PDF tool.
- Split PDF: the line under the title also names odd and even pages.
- "Free PDF tools with no daily limit" guide: the answer about a paid plan now says that all online tools are free.
- Comparison guides: the "Send it to a colleague" box is at the end again. Before, it stood in the middle of the page.
- Create PDF: when a saved draft is still there, starting a new document first asks "Replace your saved draft?". Before, the old draft was replaced without a warning. "Open in Create PDF" on Text to PDF asks too. A template that nobody changed is no longer kept as a draft, so it brings up neither this question nor "Continue where you left off", and Exit closes it at once.
- Longer text on 7 tool pages: Create PDF, Organize PDF, Images to PDF, PDF to JPG, Protect PDF, Unlock PDF and Rotate PDF. Each has clearer steps, tips and more questions, with links to the tools it mentions.
- Corrected: Rotate PDF said that all pages are selected at the start. They are not, and the steps now say what to press. Organize PDF now says that bookmarks and form fields may not carry over.
- Edit PDF, text: long text wraps inside its box and stops a quarter inch before the page edge. A paragraph keeps its own width when it is edited or replaced. Pasted text loses line breaks that only came from the old layout. The box on screen, the text while typing and the saved PDF have the same lines. A message says so when text runs past the bottom of the page.
- Edit PDF, handles: the tall handles left and right change the width of a text box; the corners change the letter size and show a round "Aa" and the size. All handles and outlines are teal.
- Edit PDF, turning: every object turns around its own middle, with the turn dot below it. This also goes for an angle typed in the side panel. Before, it turned around a corner. While turning, the angle shows beside the dot; it holds gently at 0, 45, 90 degrees and so on, with a line through the object. Shift turns in steps of 15 degrees, Alt turns freely.
- Edit PDF: when a heading with an underline a little longer than its words is moved, the whole underline moves along. Before, it could be lost, with a small piece left behind.
- Edit PDF: Lock replaces Pin, a chain stands for "width and height change together", and the small toolbar has bigger icons with less empty space.
- Edit PDF, Repeat on pages: works directly on pictures and text that are already in the PDF, also turned pictures and pictures inside stamps or headers. Pages that already show the same item are left alone, and repeating again replaces the earlier copies. Repeated text keeps the PDF's own font. In a PDF with one page the button is grey and says why.
- Edit PDF: text in Office's newer fonts (Aptos and others) is matched with a similar font when it is edited. Before, it could turn into Times.

New files: assets/text-wrap.js, assets/guides.css and the pictures assets/guides/cover-*.svg. No new outside library.

# QdotPDF Stage 1.59 (30 Dec 2026): 20 new how-to videos, new Flatten PDF page, better Word to PDF, PDF to Excel and PDF to Word

To test: double-click Start-QdotPDF.cmd in this folder.

- PDF to Excel: the Excel file prints on no more pages than the PDF has. A 2-page list no longer runs on to a third page. Paper size, direction and margins come from the PDF. With "Tables only", more pages are used only when the text would become too small to read.
- Excel to PDF: the "Date style" choice is gone. Dates keep the format they have in the file. Only Excel's own "Short Date", which has no fixed look in the file, follows the country of the browser, for example 31/12/2026.
- PDF to Excel and PDF to Word: every page on the finished page has a download button, which saves only that page as an Excel or Word file.
- PDF to Word, "Easy to edit": a coloured heading bar inside a table keeps its full length, and short Arabic lines that begin at the left edge stay on the left.
- Word to PDF: tables in a header or footer stand in their right place, with all their text and logos. Before, their contents were shifted or missing. Page numbers in such tables count on every page, and a page border goes around the header and footer as in Word.
- Finished page of every tool: each page picture has the same two buttons, enlarge and download. On phones and tablets both are always visible.
- Word to PDF and Excel to PDF: new "Watch how it works" video on both pages. It loads only when it is opened.
- Eighteen more tools have a "Watch how it works" video: PDF to JPG, PDF to PNG, PDF to WebP, PDF to Text, Text to PDF, Images to PDF, PNG to PDF, WebP to PDF, Rotate, Extract pages, Add blank pages, Resize, Grayscale, Booklet, Multiple pages per sheet, PDF Metadata, Compare PDF and Flatten PDF. "Watch on YouTube" is there for PDF to JPG, Rotate, Extract pages and Images to PDF; the others follow when their videos are on YouTube.
- Flatten PDF: new page in the same design as the other tools. It shows the page with a frame around every answer that will be locked, and "Download PDF" now gives the locked copy straight away. People choose between two locks: "Lock answers and comments" (text can still be copied) and "Turn every page into a picture" (text can no longer be edited, selected or searched). It also locks comments, highlights, stamps and signatures, and it takes forms that were refused before. "Open in Fill PDF Forms" takes the file along to change an answer first.
- Fill PDF Forms: answers keep the letter size and colour of the form in more files.
- Fill PDF Forms: in a box for several lines without a fixed letter size, the letters have a normal size (12 or smaller) and every line fits. Before, they could be very large and the last line was cut a little.
- Merge, Organize, Rotate, Delete, Extract and Add blank pages: a page that takes long to draw, such as a big technical drawing, says "Loading…" until its picture is there. Before, it said "Preview unavailable" and kept saying so after the picture had come.
- Delete PDF pages: after removing pages with × or "Delete selected", the "Delete pages" button makes the PDF. Before, it asked to select pages again.
- Compare PDF: the "Loading your files" box now goes away once both files are open. Before, it stayed on the screen.
- "Watch on YouTube" is there for Word to PDF and Excel to PDF. The links work for visitors only when the videos are Public.

New files: assets/video/ (a video, a still picture and a small picture for each tool). No new outside library.

# QdotPDF Stage 1.58 (28 Dec 2026): Word to PDF, Convert menu, how-to videos and smaller header buttons

To test: double-click Start-QdotPDF.cmd in this folder. Open "Word to PDF" from the Convert menu, or drop a Word file on the homepage.

Word to PDF (new tool):

- Turns .docx and .docm files into PDF in the browser. Nothing is uploaded.
- The preview shows the real pages, with small pictures of all pages below it.
- Settings, in the same order as Excel to PDF: page fit (Fit to width, Fit to page, As in Word); orientation; all pages or chosen pages; paper size and margins; page numbers in six places and four styles, also without a number on the first page; bookmarks from the headings. Without any change the pages stay as in the Word file.
- Table rows with a fixed height that is too low for their text become taller, so that no text overlaps or is cut off. Word itself keeps the height and cuts the text; the finish page says when this was done.
- Kept: fonts of the same width, lists, tables, pictures, text boxes, shapes, charts, watermarks, headers, footers, page numbers, footnotes, columns, landscape pages, links, table of contents, Arabic.
- Not possible yet: old .doc files, files with a password, pictures in the old Windows formats EMF and WMF. Equations are written on one line. The finish page says when something was left out.
- Homepage: Word to PDF in All tools with "New", 39 tools, search and the drop window know Word files. Sentences saying "Word to PDF is not available yet" are corrected.
- Excel to PDF: same results as before.

Convert menu:

- New "Convert" menu on every page: PDF to Word, Excel, JPG, PNG and Text, and Word, Excel, JPG, images and text to PDF. "See all conversion tools" goes to the Convert list on the homepage.
- PDF to Word and PDF to Excel moved from the header into this menu. Edit, Merge, Split and Compress stay one click away.
- On a conversion page, "Convert" is underlined and the tool you are on is marked in the menu.
- It closes when you click elsewhere, choose a tool or press Escape. It also works with the keyboard.
- Phones and tablets: a new "All tools" button beside Guides, in place of the menu. The smallest phones have no room for it.

New files: word-to-pdf.html, assets/word-to-pdf.js, assets/docx-open.js, assets/docx-pages.js, assets/docx-vml.js, assets/docx-widths.js, assets/convert-menu-icons.svg. No new outside library.

How-to videos, header buttons and small changes (test: open a tool below and press "Watch how it works"):

- New "Watch how it works" video on eight pages: PDF to Word, PDF to Excel, Protect PDF, Unlock PDF, Watermark, Page numbers, Organize PDF and Crop PDF.
- Compress PDF has a new video that shows its present page.
- A video loads only when it is opened, so the pages stay fast.
- "Watch on YouTube" is there for all nine. The links work for visitors only when the videos are Public on YouTube.
- Crop PDF: the "Each page" button no longer sticks out of its card on smaller laptop screens.
- Header: the theme switch, Share and the round Guides button (phones and tablets) are about 20% smaller, so the logo is the largest item. They also stand closer together. On phones the area you can tap stays about as large as before.
- Excel to PDF: pictures, logos and shapes in the repeated header rows (or columns) now stand on every page, as in Excel. Before, only the text and colors were repeated.
- Edit PDF and Sign PDF, Signature: "Upload" now opens the file window directly, and the second button "Upload signature picture" is gone. "Change picture" stands beside "Remove picture".
- The "Top" button is now also on the Guides page, all guides, About, Contact, Privacy, Terms and the "page not found" page. It shows after you scroll down a little.

New files: assets/video/ (a video, a still picture and a small picture for each tool). No new outside library.

# QdotPDF Stage 1.57 (27 Dec 2026): Excel to PDF

To test: double-click Start-QdotPDF.cmd in this folder, then open Excel to PDF from All tools, or drop an Excel file on the homepage.

- New tool: Excel to PDF for .xlsx, .xlsm and .csv files. Nothing is uploaded.
- Sheets: choose which sheets go in. Hidden sheets are listed but start unticked.
- Page fit: Fit to width (all columns on one page), Fit to page (the whole sheet on one page), or As in Excel (print area, page breaks, scaling, title rows, headers and footers from the file).
- Orientation: Automatic, Portrait or Landscape. Paper: as in the file, A4, A3, A5, US Letter, US Legal, Tabloid. Margins: as in the file, Normal, Moderate, Narrow, Wide, or Custom for each side. Grid lines on or off.
- Date style: when the look of the dates depends on the computer, choose 31/12/2026, 31-12-2026, 31-12-26 and more.
- The preview shows the real PDF page, and says how much the sheet was reduced. Small pictures of all pages are below it; click one to go there. The preview can be zoomed up to 400% and moved by dragging.
- Repeat header rows: found by itself for every sheet (table, filter, frozen rows, or by its look), or type the rows. As in Excel repeats only what the file sets.
- Page numbers: six positions and four styles, such as Page 1 of 9.
- Kept: colors, borders, fonts, merged cells, number and date formats, conditional formatting, pictures, common charts, sparklines, shapes, links, headers and footers, Arabic and right-to-left sheets.
- Text in the PDF can be selected and searched. Several sheets get one bookmark each.
- Files without saved results are calculated here where possible. The finish page says when something was left out.
- Not possible: .xls and .xlsb (save as .xlsx first), files with a password, SmartArt, form buttons and the newest chart types. 3D charts are drawn flat.
- Homepage: Excel to PDF stands next to PDF to Excel in All tools. PDF to Word, PDF to Excel and Excel to PDF have a small "New" text there. Excel to PDF is also in the eight big cards in place of Create PDF (still in All tools), 38 tools, found by the search box, and offered when an Excel or CSV file is dropped.
- New file icons in the style of our PDF icon: green for Excel and CSV, blue for Word. They are on the Excel to PDF file line, the As in Excel choice, and the finish page of PDF to Word and PDF to Excel.
- Homepage: the Word and Excel tools have blue and green icons.
- About, the no-limits page, the homepage questions and the sitemap say that Excel to PDF exists.
- Five new guides: PDF to Word, PDF to Excel, Excel to PDF, printing a booklet, making a PDF black and white. They are on the Guides page, linked from their tools, and in the sitemap.
- Corrected: one guide still said that QdotPDF can't convert PDF to Word or Excel; the iLovePDF and Sejda comparisons and the free tools page now name the new tools.
- More links between related tools.

New files: five how-to-*.html guides, assets/guides/, excel-to-pdf.html, assets/excel-to-pdf.js, assets/excel-to-pdf.css and assets/xlsx-*.js. No new outside library.

# QdotPDF Stage 1.56 (27 Dec 2026): Grayscale PDF and Booklet PDF

To test: double-click Start-QdotPDF.cmd in this folder.

- Grayscale PDF: new layout. The settings stand on the left, one large page on the right. Drag the line on the page to compare it before and after.
- What do you need (new): Shades of gray as before, or Black and white with no gray at all, for text, forms and scans.
- How dark (new): a slider from lighter to darker. The page changes while you move it.
- The small pages below show which ones change and which stay as they are. Click one to see it large.
- Color pages keep their real text now. The colors inside the PDF are changed, so text can still be selected and searched, lines stay sharp, and links and form boxes keep working. Before, every color page became a picture.
- Files stay small: most are about the size of the original.
- Every changed page is compared with your original before you get the file. A page that does not match becomes a picture, as before, and the finish page names it.
- Small file, Standard and Sharp are about photos now. Text is sharp at every level.
- When the new PDF is larger than the original, the finish page says so. That note was hidden before.
- Black and white files are saved as "black-and-white_name.pdf".

Booklet PDF:

- New layout. The settings stand on the left, the booklet on the right.
- Read the booklet (new): turn the pages on the screen as they will read after folding.
- Sheets to print: front and back of each sheet together.
- Blank pages (new choice): at the end as before, or before the last page, so your back cover stays the back cover. It shows only when blank pages are needed.
- How does your printer work (new): "One side at a time" puts all fronts first, then all backs in the PDF.
- The steps to print, stack and fold stand below the pages and on the finish page.
- The PDF asks the printer for both sides, flip on short edge and 100% size. Not every program follows that, so check the printer window.

# QdotPDF Stage 1.55 (27 Dec 2026): Crop, Protect, Unlock, Metadata, Multiple Pages per Sheet, buttons on top and the finish page

To test: double-click Start-QdotPDF.cmd in this folder.

Added in 1.55a (27 Dec 2026), the finish page of Protect PDF:

- Protect PDF, with a password to open the file: the finish page shows a locked file instead of the pages, with "Your PDF is locked" and a list of what is allowed and blocked. No page can be opened large or downloaded on its own there.
- Protect PDF, with limits only: the pages stay, because anyone can open that file. The same list stands beside them ("What people can do").
- Protect PDF: "Continue with this PDF" is gone from the finish page. The other tools can't open a protected file, so it only led to a "This PDF has a password" message.
- Reminders on the page: test the password on the downloaded copy, and keep the password safe.
- The other tools, Unlock PDF included, work as before.

The rest of 1.55:

- Four picture cards on top, in the look of Split PDF:
  - Same crop on all pages: draw one box and every page gets it. This card is chosen at the start, and for every new file.
  - Auto-fit content: cuts the empty margins and leaves 3 mm of room. "Same size" uses one box that fits every page, "Each page" fits every page on its own.
  - Page by page: a different crop on each page.
  - Selected pages (new): type the pages, for example 1, 3-4. Only these are cropped. The other pages stay as they are and are pale in the list.
- All pages together: now a button in the row with the settings. The other pages show in a light shade behind the page on show.
- A note names the pages where the crop cuts something. Click a number to go to that page.
- Margins can be typed: top, bottom, left and right, in mm or inches.
- Outside part: "Hide, keep text" (new, the normal choice) keeps the text sharp and selectable and the file small. "Remove for good" works as before: the pages become pictures.
- The part outside the crop box is shown darker.
- Crop, Watermark, Page numbers and Resize: the list of pages ends level with the page preview and scrolls inside.
- All tools: no tick on chosen cards and buttons any more, also in Split PDF. The outline and the colour show the choice, both a little stronger.
- All tools: number boxes show their small up and down arrows all the time, as the font size box does. In Crop one press is 1 mm or 0.05 inch.

All tools, the buttons on top:
- Change file | Reset, Start Over, Exit: the same words, look and order everywhere. "Change PDF", "Change File" and "+ Change file" are now all "Change file".
- New "Change file" in Organize, Rotate, Delete, Extract, Add blank pages, Edit, Sign, Fill and Flatten.
- Edit, Sign, Fill and Flatten: the four buttons stand together at the end of the top bar.
- Merge keeps "Add Files". Exit stands beside Reset and Start Over.
- Images, JPG, PNG and WebP to PDF: "Change images" and "+ Add images".
- Redact: "Clear All Marks" is now "Reset". OCR has a Reset for the size of the page previews, its only setting.
- Compare and Text to PDF: Start Over beside Exit, once there is something to clear.
- Change file asks first when unsaved work would be lost. Exit now does the same in Crop, Redact and the image tools.
- Compress, Protect, OCR and Metadata: the settings and the main button now stand above the pages, not below them.
- Compress: the file name is no longer shown a second time above the button. The chosen level stands there instead.
- Multiple Pages per Sheet: all settings on the left in one view (How many, Paper beside Orientation, Order beside Direction & borders, then Create PDF), the sheet on the right. "More options" is gone, the preview arrows are smaller and the sheet has more room.
- Protect PDF: new layout. First choose Lock the file, Limit actions or Both. Only the boxes for that choice show. Your pages stand on the right, with arrows.
- Protect PDF: a Show password tick under each password box, and Generate password with Copy, New one, length and symbols. The dashes are part of the password.
- Protect PDF: Print, Edit, Copy and Comment in one row under "After opening, people can:". A note shows when both passwords are the same or the owner password is missing, and the button waits until that is put right. Before, a file without an owner password could be made with limits that did nothing.
- Unlock PDF: a Show password tick under the password box.
- PDF Metadata: new layout. First choose Edit details, Remove some or Remove all. Only the boxes for that choice show. On the right, "What people will see" lists every detail now and in the new PDF, with the changes in colour. Small pages stand below it.
- PDF Metadata: Remove some (new) takes out the author, programs and dates, and keeps the title. You can tick others. It also finds extra details, such as Company and Manager.
- PDF Metadata: the hidden second copy of the details, which many PDFs have, is now removed from the start when you save, so the old author no longer stays behind. Files marked PDF/A or PDF/UA keep it unless you tick the box, because it carries that mark.
- All tools, the finish page: click or double-click any page to open it large, with arrows to the other pages, zoom and "Download this page". The small arrow button on a page downloads only that page. It works the same in every tool. Before, some tools opened a page and others did not.
- A page from a PDF comes as its own PDF: "merged_doc-page-2.pdf". A page from PDF to JPG, PNG or WebP comes as the full-size picture. A page from Protect PDF keeps the same password and limits. Word, Excel and CSV pages open large, but the file is one document, so they have no download of their own. PDF to Text has no pages.
- The finish page: sharper words in the small pages and in the large view. Redact PDF now shows its finished pages too. On phones three pages stand in a row (they were too small to recognise).
- Safari: landscape pages keep their full width on the finish page. They were small inside an upright frame.
- Safari: the numbered headings of the setting boxes stand inside the box, as in Chrome, and no longer across its top edge.
- Unlock PDF: files locked by other programs now open with the right password. Before, most of them were refused. Passwords with letters such as é or ü work too.

# QdotPDF Stage 1.54 (26 Dec 2026): Watermark, Page numbers, Crop, Resize and OCR

To test: double-click Start-QdotPDF.cmd in this folder.

- Watermark and Add page numbers: new layout. All settings stand in one slim row on top, the pages on the left and the page itself on the right, with zoom buttons. The chosen page stays in view in the list.
- Watermark: the angle can also be typed. Page numbers: "Skip page 1" stands beside the first number.
- Watermark and Add page numbers: a changed setting shows at once. The page itself is drawn only once, so it no longer refreshes on every small change. Dragging is smooth.
- Watermark: a picture can now be dragged and turned on the page, as text could already. The preview leaves out pages that are not chosen.
- Watermark: a phone photo used as a watermark is no longer saved on its side.
- Both tools: on cropped PDFs the watermark and numbers are placed on the visible part of the page.
- Checked in Firefox and in Safari's engine: on phones the boxes no longer make an iPhone zoom in, and "Select…" under Pages works in Safari.
- Resize PDF: the preview rebuilds only the page on show, not the whole document.
- Crop PDF and Resize PDF: the same new layout as Watermark, with the settings in one slim row, the pages on the left, the page on the right and zoom. Crop shows the size of the part to keep, with its own Reset button.
- PDF to Word and PDF to Excel: the tip "Clear, straight scans give the best result" shows from the start while Run OCR is on.
- All tools: work no longer stops when you go to another browser tab. Before, OCR, PDF to Word and PDF to images waited until you came back, and OCR PDF could end with an error.

# QdotPDF Stage 1.53a (26 Dec 2026)

To test: double-click Start-QdotPDF.cmd in this folder.

- PDF to Word and PDF to Excel: small signs beside words and amounts, such as the UAE dirham sign or picture bullets, are no longer left out. The amounts stay real numbers in Excel. In Excel they stand level with the amount.
- PDF to Word, Easy to edit: two texts side by side at the bottom or top of a page stay side by side, so the document keeps its number of pages. Every page starts at the same height as in the PDF. A footer with a page number stays on one line, and no longer goes missing on the first page. English and Arabic on one line keep their sides.
- Scanned pages: thin table lines are no longer drawn across a dark logo.
- PDF to Word, PDF to Excel and OCR PDF: after reading a scanned page, a soft yellow note asks to check names, dates and amounts. It shows only when a page was really read from a scan.
- Compress PDF and Edit metadata: the page previews keep their exact width in Safari.

# QdotPDF Stage 1.53 (26 Dec 2026)

Two new tools: PDF to Word and PDF to Excel. To test: double-click Start-QdotPDF.cmd in this folder.

- PDF to Word: makes an editable .docx with text styles, lists, tables, pictures, two-column pages and repeated headers and footers.
- PDF to Excel: takes the tables out as Excel (.xlsx) or CSV, one sheet for a list that runs over several pages, one sheet per page, or all on one sheet. Amounts become real numbers.
- Both read scanned pages in English on the device. Choose "Skip OCR" to turn that off.
- Both show a quick look of the result, with a note on what to check, before the download.
- Homepage: both tools in the Convert column, 37 tools, new answer to "Can I convert PDF to Word or Excel?", search finds them by word, docx, excel, csv and bank statement.
- Both tools are also in the drop-a-file pop-up and in "Continue with this PDF".
- About, the no-limits page and the iLovePDF and Sejda comparison pages now say what is and is not converted. Sitemap has the two new pages.

Improved after the first test (25 Dec):

- Word: new choice "Easy to edit" or "Exact look" (every line at its own place, in text boxes).
- Word: bold and fonts are found when the PDF hides the font names (Microsoft Print to PDF). Dotted and dashed lines are kept and count as table lines. Labels stay in their coloured boxes. Pictures stay in their table cells. Rows no longer grow.
- Word: slanted watermarks are kept as a picture. Upright side notes stay at the side.
- Word: logos, stamps, signatures and unread writing in scans are kept as pictures.
- Arabic: Calibri documents from Word are read with the right letters. Mixed Arabic and English cells keep their order.
- Excel: a list over several pages becomes one sheet, a total under a table is taken with it, +10 is a number, dates have a day-first or month-first choice, and sheets print one page wide.
- Excel (25 Dec, second round): new "Pictures" choice, on as standard. A picture inside a table stands on its own cell and the row is made high enough. Logos get a row of their own above the table. A logo repeated on every page of a joined list appears once. CSV files cannot hold pictures.
- Excel (second round): with "Everything on the page", title bars keep their colour, dates are wide enough, and the heading row of a long list prints on every page.
- Word (second round): coloured bars and lines are placed so that Word and LibreOffice agree, and Arabic text in "Exact look" lines up on the right.

Changed after the second test (25 Dec, afternoon). Where this differs from the lists above, this is right:

- Excel: new standard choice "Same as PDF". The sheet takes over the columns, row heights, fonts, letter sizes, colours, borders and pictures of the page, and prints on the same paper. "Tables only" is there for clean rows. The choice "Everything on the page" is gone.
- Excel: the date choice is gone. Dates keep the look they have in the PDF, and unclear dates such as 05/06/2026 stay as text.
- Scans: short words, single numbers and lines that were missed are now read. Letter sizes, bold, fonts and coloured cells are kept. What cannot be read stays in its place as a picture, and the finish page says so. Nothing is written twice.
- Word: "Exact look" with pictures is the standard choice.
- Both tools: one slim card holds the file name with the QdotPDF file icon, the settings and the Convert button. Every setting is a small card with an icon, joined buttons and a tick on the chosen one. The line under it explains the choice you just made. On smaller screens the Convert button moves down into that line.
- Every tool: an Exit button beside Reset and Start Over. It closes the file and opens the All tools list, and asks first when there is work to lose. Compare PDF and Text to PDF have it in the title line. Edit, Sign, Fill, Flatten and Create PDF keep the Exit button they had. Merge, Organize, Rotate, Delete, Extract and Add blank pages ask only after a real change.
- Create PDF and Text to PDF: the word "null" no longer shows under the finish page.
- Create PDF: the watermark and page numbers now show on the main page, not only in the small previews. Between two pages the number stands in the right margin, because the editor runs the pages together.
- All tools: smaller top buttons (the size of Edit PDF) and the QdotPDF file icon beside the file name. In Compress, Protect, Unlock, Watermark, Page numbers and Metadata the file name and the buttons now share one row.
- "Save your changes?": only "Save and Exit" is solid teal.
- Homepage: the 8 big cards are now Edit, Merge, Compress, PDF to Word, PDF to Excel, Split, Sign and Create PDF. Organize PDF and Images to PDF stay in All tools.
- Top menu: PDF to Word and PDF to Excel added. On smaller windows Excel drops out first, then Word.
- Homepage: a small "New" badge in the corner of the PDF to Word and PDF to Excel cards (to be removed about a month after publishing).
- Homepage and tools: on wide screens the light green ring behind the page no longer ends in a straight line. In Safari the ring on the tool pages is round again.
- PDF to Word and PDF to Excel: a pale watermark picture behind the words is now see-through, so it no longer hides cells in Excel. Table lines and underlines on a watermark, and small pictures on it such as a signature, are no longer left out.
- PDF to Excel: words beside a label (such as a payment term) no longer lose their first letters.
- PDF to Word, Easy to edit: a letterhead or address strip that reaches into the page margins now stays in its place and is not cut off.
- PDF to Excel, one sheet: every page of the PDF now prints on a page of its own, and the heading of a table is printed again only when that table really goes on over the page.
- Finish page of both tools: all pages are shown and can be scrolled and made larger. "Continue with the original PDF" opens the PDF in another tool. The ring shows real progress, also inside one page, and does not play a second time (all tools). DOCX, XLSX and CSV stand in the middle of the orange band.
- All tools with settings remember the last ones on this device: also Split, Protect (allowed actions, never the password), Page numbers, Watermark, Compress, Resize, Crop, Booklet, Pages per sheet, Compare, Redact quality and the preview sizes.

Known limits: "Easy to edit" can still move things in complex designs. A few Arabic letters can be wrong in other fonts, and scanned Arabic and handwriting are kept as pictures, not as text. Not tested in Safari and Firefox.

Not included: Word, Excel or PowerPoint to PDF, and PDF to PowerPoint.
