# QdotPDF.com offline test package: Stage 1.44

1. Use this folder as it is. Do not copy it over an earlier package.
2. Close any older QdotPDF launcher window that uses port 8080.
3. Double-click `Start-QdotPDF.cmd`. Your browser opens QdotPDF by itself (normally at http://127.0.0.1:8080). Keep the launcher window open.

Sample files for testing are in the folder next to this one: `QdotPDF-Stage-1.44-test-files`. The password of `Locked-salary-letter.pdf` is 1234.

## What changed

- **How-to videos.** Nine short silent screen recordings (14 to 35 seconds; the Merge video now also shows dragging single pages in Pages view, made with sample files): Merge, Split, Compress, Delete pages, Edit text, Sign, JPG to PDF, OCR and Redact.
  - Guide pages show a "Watch it first" video above the written steps: How to merge PDF files, Merge PDF without uploading, How to split a PDF, How to delete pages, How to edit text, Sign PDF without uploading, Redact a bank statement.
  - The 8 Popular tools (Merge, Split, Compress, Edit, Sign, JPG to PDF, OCR, Redact) and Delete Pages have a "Watch how it works" button under the three steps. It opens the video in a small window.
  - A video loads only when someone presses play. Each one is 150 to 340 KB. Files: `assets/video/`.
- **Password-protected PDFs.** Merge (and the other page tools that share its engine) no longer shows a technical error. A window names the locked file, explains that it must be unlocked first with Unlock PDF if you know the password, and offers an "Open Unlock PDF" button (new tab, so nothing is lost). Other files chosen at the same time are still added.
- **Small fix.** The Sign PDF start screen said "Edit PDF in three steps". It now says "Sign PDF in three steps".
- The local launchers now know the video file type.

## Checks performed

- Every video plays on its guide page and in its tool window (Microsoft Edge on Windows). No video loads before play is pressed.
- Each tool still opens a file after the video window is closed. Merged a PDF with a locked file in the list: the locked file was skipped with the message, and the merged PDF had the right pages.
- Light mode, dark mode and phone width checked.
- Videos are WebM. They play in Chrome, Edge and Firefox, and in recent Safari. Where a browser cannot play them, the page says so and the written steps remain.

This package is for offline testing. The live site was not changed.
