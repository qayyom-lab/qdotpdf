# QdotPDF.com offline test package

1. Extract the complete ZIP into a new folder. Do not overlay an earlier package.
2. Close any older QdotPDF local launcher that uses port 8080.
3. Double-click `Start-QdotPDF.cmd`. Your browser opens QdotPDF by itself (normally at http://127.0.0.1:8080). Nothing needs to be installed: the launcher uses Node.js if you have it, otherwise the PowerShell built into Windows. Keep the launcher window open.

## What changed

- Split PDF opens the dedicated visual splitter: use scissors between the thumbnail cards, check the grouped ranges, and download PDFs individually or as one ZIP. The work grid wraps; finished PDF previews scroll horizontally.
- Job results replace the controls instead of appearing underneath them. The result has a green check and an emphasized download button. Use the result's Back or Change settings button to return to the same job.
- Home has a maximum content width and centers every row of tool cards, including the shorter rows.
- The package includes the approved compact tools layout, Merge workspace, and full-window Edit PDF with movable text and 17 font choices. It also fixes the home file picker handoff to Edit PDF and enables direct typing in Text to PDF without a TXT file.
- The maintenance command updates page metadata without rebuilding the tool screens from the older templates.

## Checks performed

- Local Chromium with nonlocal browser requests blocked in offline integration tests. Home checked from 320 px through 2560 px.
- Generated a downloadable output in all 21 tools. Verified contents or page counts for Split, Merge, page-management and editor exports; spot-checked the PNG ZIP and the final thumbnail of a long PDF result.
- Split: tested cut-line toggles, custom output names, split by interval, per page and odd/even, individual outputs, ZIP contents, return to the same job after completion, and Merge-to-Split transfer. Tested desktop and touch viewport.
- Edit PDF: exercised text dragging, all 17 fonts in actual PDF export, and all 68 font/style combinations.
- Windows launcher included; browser tests ran in Chromium on the test computer, not on a native Windows installation.

This package is for offline testing. Neither live site was changed.
