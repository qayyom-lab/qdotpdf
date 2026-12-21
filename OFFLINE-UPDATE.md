# QdotPDF.com offline test package: Stage 1.48 (part 1.48a, site fixes)

This folder is a test copy only. Nothing here is live on qdotpdf.com yet.

1. Use this folder as it is. Do not copy it over an earlier package.
2. Close any older QdotPDF launcher window that uses port 8080.
3. Double-click `Start-QdotPDF.cmd`. Your browser opens QdotPDF (normally http://127.0.0.1:8080). Keep the launcher window open.
4. If a page looks old, press Ctrl+F5 once.

## What changed

### Header, footer and banner
- Dark mode switch now also on Guides, every guide page, About, Privacy, Terms and Contact.
- New cookie card (your chosen design): narrow card, no heading, "Got it" (filled) and "No thanks" (outlined) on one row, "More details" on the right. On phones it is a bar along the bottom. Analytics stays off until "Got it".
- "Cookie settings" now shows your current choice ("Your choice now: analytics on/off") and highlights that button. Cookie settings is also in the 404 page footer.
- Footer share icons are bigger and darker, with the words "Tell a friend:" in front.
- Edge visitors see "Get the Edge extension" (Edge Add-ons link) in the footer and in the Share menu. Chrome and other browsers still see the Chrome link.
- "Skip to content" link for keyboard users (press Tab once on any page).
- Phones: the Top button is now a small round arrow. On every screen it rises above a bar stuck to the bottom (like "Save Changes"), and it hides while a page button is right under it.

### Homepage
- Popular tools now: Merge, Split, Compress, Edit, Sign, Create PDF, Organize, Images to PDF (Rotate, Extract and PDF to Images are still in All tools).
- The headline reads "No sign-up," correctly for screen readers.
- "All tools" link on very wide screens has a little more room.

### Guides
- Guides page: a heading for the first group ("How-to guides") and the updated date under every guide.
- Each guide: an "On this page" contents box and the full breadcrumb (QdotPDF › Guides › this guide).

### Tool pages
- Step 1 in "How it works" now says "Choose your PDF, or drag it into the drop box" (Merge: PDFs).
- Single-file tools now say "Drop your PDF here" and "Choose PDF" (not "PDFs" / "PDF files").
- All size messages say MB (not MiB).
- Create PDF: three new templates: Cover letter, Receipt, and Meeting minutes (replaces Meeting notes). 8 templates in two rows.

### Privacy, Terms, Contact (your 20 Dec wording)
- Privacy: "Who we are" (independent project based in the UAE, no accounts, no contact form, email used only to reply), files never leave your device, analytics kept 14 months, turn analytics off anytime in Cookie settings, "Your rights" line. Cookie wording now matches Got it / No thanks.
- Terms: free online tools, paid desktop versions planned with their own terms, the "never changes your original file" line, governed by UAE law (no courts clause).
- Contact: no contact form, run by one person so replies usually come within a few days, please don't attach sensitive documents.
- About, Contact, Privacy and Terms titles now end with "| QdotPDF" like every other page.

### Behind the scenes
- /index.html now goes to the home page address, and an address without .html (like /merge-pdf) goes to the .html page. (A true "301" is not possible on GitHub Pages; this is the closest. On the offline copy /merge-pdf just shows "not found", that is normal.)
- Sitemap dates updated.
- Faster first view: Split PDF's opening line is fuller, so the page counts as "ready" sooner; finish-screen styles and some Edit PDF styles no longer hold up the first paint; one Edit PDF program file was being downloaded twice, now once.
