# QdotPDF Stage 1.53 (25 Dec 2026), test copy, not published

Two new tools: PDF to Word and PDF to Excel. To test: double-click Start-QdotPDF.cmd in this folder.

- PDF to Word: makes an editable .docx with text styles, lists, tables, pictures, two-column pages and repeated headers and footers.
- PDF to Excel: takes the tables out as Excel (.xlsx) or CSV, one sheet for a list that runs over several pages, one sheet per page, or all on one sheet. Amounts become real numbers.
- Both read scanned pages in English on the device. Choose "Skip them" to turn that off.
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

Known limits: "Easy to edit" can still move things in complex designs. A few Arabic letters can be wrong in other fonts, and scanned Arabic is kept as a picture, not as text. Bold is not seen in scans. Not tested in Safari and Firefox.

Not included: Word, Excel or PowerPoint to PDF, and PDF to PowerPoint.
