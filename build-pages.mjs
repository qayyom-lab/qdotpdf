// Builds every tool page, the redirect stubs, sitemap.xml and robots.txt.
// Usage: node build-pages.mjs [https://your-domain.com]
import { readFile, writeFile } from 'node:fs/promises';

const domain = (process.argv[2] || 'https://qayyom-lab.github.io/qdotpdf').replace(/\/+$/, '');
const real = true;
const site = 'QdotPDF';

const tools = [
  {
    file: 'edit-pdf.html', mode: 'workspace', name: 'Edit PDF',
    title: 'Edit PDF Online Free – Change Text, Add Images and Signatures | QdotPDF',
    description: 'Edit a PDF free in your browser: replace text, add text, images, signatures, stamps, shapes and highlights. Your files never leave your device.',
    h1: 'Edit PDF', lead: 'Change text, add images, signatures and stamps. Everything happens in your browser.',
    steps: ['Choose your PDF, or drop it on the page.', 'Pick a tool: Edit text, Add text, Add image, Signature, Stamp or Shapes, then click the page.', 'Select any object to move, resize, duplicate or delete it.', 'Press Save Changes and download the edited PDF.'],
    faq: [
      ['Is it really free and private?', 'Yes. The PDF is processed inside your browser and is never uploaded to a server.'],
      ['Can I change the existing text of a PDF?', 'Yes. Choose Edit text, click an existing line in a supported PDF, and type your replacement.'],
      ['Can I add my signature?', 'Yes. Draw it, upload a picture of it, or type it, then place it on the page. Recent signatures are kept on your device for next time.']
    ]
  },
  {
    file: 'merge-pdf.html', mode: 'merge', name: 'Merge PDF',
    title: 'Merge PDF Files Online Free – Combine PDFs into One | QdotPDF',
    description: 'Combine several PDF files into one document in your browser. Reorder pages by drag and drop. Free and private, no upload.',
    h1: 'Merge PDF', lead: 'Combine PDF files into one document and put the pages in the order you want.',
    steps: ['Choose two or more PDF files.', 'Drag the files or pages into the order you want.', 'Press Merge and download the combined PDF.'],
    faq: [
      ['How many PDFs can I merge?', 'There is no fixed limit. The practical limit is your device memory.'],
      ['Are my files uploaded?', 'No. Merging is done on your device in the browser.'],
      ['Can I reorder pages before merging?', 'Yes. Drag pages or whole files to change the order.']
    ]
  },
  {
    file: 'split-pdf.html', mode: 'split', name: 'Split PDF',
    title: 'Split PDF Online Free – Separate Pages into New PDFs | QdotPDF',
    description: 'Split a PDF into separate files by selecting where to cut. Free, fast and private. Nothing is uploaded.',
    h1: 'Split PDF', lead: 'Cut one PDF into several smaller files.',
    steps: ['Choose your PDF.', 'Choose where each new file should start.', 'Press Split and download the new PDFs.'],
    faq: [
      ['Does splitting reduce quality?', 'No. Pages are copied as they are.'],
      ['Is my PDF uploaded?', 'No. Everything stays in your browser.'],
      ['Can I keep only some pages?', 'Yes. Use Extract PDF pages for that.']
    ]
  },
  {
    file: 'extract-pdf-pages.html', mode: 'extract', name: 'Extract PDF Pages',
    title: 'Extract Pages from PDF Online Free – Save Selected Pages | QdotPDF',
    description: 'Select the pages you need and save them as a new PDF. Free, private and done in your browser.',
    h1: 'Extract PDF pages', lead: 'Pick the pages you want and save them as a new PDF.',
    steps: ['Choose your PDF.', 'Click the pages you want to keep.', 'Press Extract and download the new PDF.'],
    faq: [
      ['Will the original file change?', 'No. You get a new PDF and your original stays as it is.'],
      ['Can I pick pages that are not next to each other?', 'Yes. Select any pages you like.'],
      ['Is it private?', 'Yes. No file is uploaded.']
    ]
  },
  {
    file: 'organize-pdf.html', mode: 'organize', name: 'Organize PDF',
    title: 'Organize PDF Pages Online Free – Reorder, Rotate, Delete | QdotPDF',
    description: 'Reorder, rotate, delete and add pages in a PDF. Drag and drop in your browser. Free and private.',
    h1: 'Organize PDF', lead: 'Reorder, rotate, delete and add pages by dragging them.',
    steps: ['Choose your PDF.', 'Drag pages to reorder them, or select pages to rotate or delete.', 'Press Save Changes and download the PDF.'],
    faq: [
      ['Can I add pages from another PDF?', 'Yes. Add another file and its pages join the list.'],
      ['Can I undo a change?', 'Yes. Use Undo and Redo above the pages.'],
      ['Are my files uploaded?', 'No. All work is done in your browser.']
    ]
  },
  {
    file: 'rotate-pdf.html', mode: 'rotate', name: 'Rotate PDF',
    title: 'Rotate PDF Pages Online Free – Turn Pages 90°, 180° | QdotPDF',
    description: 'Rotate all pages or only selected pages of a PDF and save the result. Free and private, nothing is uploaded.',
    h1: 'Rotate PDF pages', lead: 'Turn all pages, or only the ones you select, and save the PDF.',
    steps: ['Choose your PDF.', 'Select pages, or leave all selected.', 'Press a rotate button, then save and download.'],
    faq: [
      ['Can I rotate just one page?', 'Yes. Select that page, then rotate.'],
      ['Which angles are available?', 'Quarter turns left or right. Press twice for 180°.'],
      ['Is it private?', 'Yes. The file stays on your device.']
    ]
  },
  {
    file: 'delete-pdf-pages.html', mode: 'delete', name: 'Delete PDF Pages',
    title: 'Delete Pages from PDF Online Free – Remove Unwanted Pages | QdotPDF',
    description: 'Remove unwanted pages from a PDF and download the cleaned file. Free, private, in your browser.',
    h1: 'Delete PDF pages', lead: 'Remove the pages you do not need.',
    steps: ['Choose your PDF.', 'Select the pages to remove.', 'Press Delete and download the new PDF.'],
    faq: [
      ['Can I undo a deletion?', 'Yes, before you save. Use Undo.'],
      ['Does my original file change?', 'No. You download a new file.'],
      ['Is it private?', 'Yes. Nothing is uploaded.']
    ]
  },
  {
    file: 'add-page-numbers-to-pdf.html', mode: 'numbers', template: 'finish', name: 'Add Page Numbers to PDF',
    title: 'Add Page Numbers to PDF Online Free – Number Your Pages | QdotPDF',
    description: 'Add page numbers to a PDF: choose the position, format, first number and which pages. Free and private, done in your browser.',
    h1: 'Add page numbers to PDF', lead: 'Number the pages of your PDF. Choose where the numbers go and how they look.',
    steps: ['Choose your PDF.', 'Pick the position, number format and starting number.', 'Press Add page numbers and download the PDF.'],
    faq: [
      ['Can I start from a number other than 1?', 'Yes. Set the first number, for example 5.'],
      ['Can I skip the cover page?', 'Yes. Tick "Do not number the first page", or choose a page range such as 2-10.'],
      ['Is my file uploaded?', 'No. The numbers are added on your device in the browser.']
    ]
  },
  {
    file: 'watermark-pdf.html', mode: 'watermark', template: 'finish', name: 'Watermark PDF',
    title: 'Add Watermark to PDF Online Free – Text or Picture | QdotPDF',
    description: 'Stamp a text or picture watermark on your PDF pages. Set the angle, size and opacity. Free and private, nothing is uploaded.',
    h1: 'Add a watermark to PDF', lead: 'Put text such as CONFIDENTIAL, or your logo, on the pages of your PDF.',
    steps: ['Choose your PDF.', 'Type the watermark text or choose a picture, then set the angle and opacity.', 'Press Add watermark and download the PDF.'],
    faq: [
      ['Can I use my logo?', 'Yes. Choose a PNG or JPG picture and set its width.'],
      ['Can I watermark only some pages?', 'Yes. Type a range such as 1-3, 5.'],
      ['Is it private?', 'Yes. Your file never leaves your device.']
    ]
  },
  {
    file: 'compress-pdf.html', mode: 'compress', template: 'finish', name: 'Compress PDF',
    title: 'Compress PDF Online Free – Make PDF Files Smaller | QdotPDF',
    description: 'Reduce the size of a PDF by optimising its pictures. Three levels, text stays sharp. Free and private, in your browser.',
    h1: 'Compress PDF', lead: 'Make your PDF smaller so it is easier to email and share.',
    steps: ['Choose your PDF.', 'Pick a compression level.', 'Press Compress PDF and download the smaller file.'],
    faq: [
      ['Will the text become blurry?', 'No. Only pictures are re-saved at a lower quality. Text stays sharp and selectable.'],
      ['Why did my file not get smaller?', 'Some PDFs are already optimised or contain mostly text. In that case there is little to gain.'],
      ['Is my file uploaded?', 'No. Compression happens on your device.']
    ]
  },
  {
    file: 'protect-pdf.html', mode: 'protect', template: 'finish', name: 'Protect PDF',
    title: 'Protect PDF with Password Online Free – AES-256 Encryption | QdotPDF',
    description: 'Add a password to your PDF and limit printing, copying or editing. AES-256 encryption done in your browser, nothing is uploaded.',
    h1: 'Protect PDF with a password', lead: 'Lock your PDF with a password and choose what people may do with it.',
    steps: ['Choose your PDF.', 'Type a password to open the file and/or an owner password, and choose the allowed actions.', 'Press Protect PDF and download the protected file.'],
    faq: [
      ['How strong is the protection?', 'The file is encrypted with AES-256, the standard used by current PDF programs.'],
      ['What if I forget the password?', 'It cannot be recovered. Keep it somewhere safe.'],
      ['Is my password sent anywhere?', 'No. Everything happens on your device.']
    ]
  },
  {
    file: 'unlock-pdf.html', mode: 'unlock', template: 'finish', name: 'Unlock PDF',
    title: 'Unlock PDF Online Free – Remove PDF Password | QdotPDF',
    description: 'Remove the password or restrictions from a PDF you have the password for. Free and private, done in your browser.',
    h1: 'Unlock PDF', lead: 'Remove the password from a PDF that you are allowed to open.',
    steps: ['Choose the protected PDF.', 'Type its password (leave empty if it only has editing or printing limits).', 'Press Unlock PDF and download the file.'],
    faq: [
      ['Can you open a PDF if I forgot the password?', 'No. You need the password. This tool only removes protection from files you can already open.'],
      ['Which protection types work?', 'Standard password protection (RC4 and AES). A few newer file layouts cannot be unlocked in the browser yet.'],
      ['Is my file uploaded?', 'No. It is unlocked on your device.']
    ]
  },
  {
    file: 'add-blank-page-to-pdf.html', mode: 'blank', name: 'Add Blank Page to PDF',
    title: 'Add Blank Page to PDF Online Free – Insert Empty Pages | QdotPDF',
    description: 'Insert blank pages anywhere in a PDF. Free, private and done in your browser.',
    h1: 'Add blank pages to PDF', lead: 'Insert empty pages wherever you need them.',
    steps: ['Choose your PDF.', 'Choose where the blank page should go.', 'Press Save Changes and download the PDF.'],
    faq: [
      ['Can I add several blank pages?', 'Yes. Add as many as you need.'],
      ['What size is the blank page?', 'It matches the neighbouring page.'],
      ['Is it private?', 'Yes. Your file stays in your browser.']
    ]
  }
];

const esc = text => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
const templates = {
  tool: await readFile(new URL('./tools-src/tool-template.html', import.meta.url), 'utf8'),
  finish: await readFile(new URL('./tools-src/finish-template.html', import.meta.url), 'utf8')
};

for (const tool of tools) {
  const url = domain + '/' + tool.file;
  const head = '<meta name="description" content="' + esc(tool.description) + '">'
    + (real ? '<link rel="canonical" href="' + url + '">' : '')
    + '<meta property="og:title" content="' + esc(tool.title) + '"><meta property="og:description" content="' + esc(tool.description)
    + '"><meta property="og:type" content="website">' + (real ? '<meta property="og:url" content="' + url + '">' : '')
    + '<meta name="twitter:card" content="summary">';
  const ld = [
    { '@context': 'https://schema.org', '@type': 'WebApplication', name: tool.name + ' – ' + site, url,
      applicationCategory: 'UtilitiesApplication', operatingSystem: 'Any', description: tool.description,
      offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' } },
    { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: tool.faq.map(([q, a]) => ({
      '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })) }
  ];
  const seo = '<section class="seo-copy" aria-label="About this tool"><h2>How to use ' + esc(tool.name) + '</h2><ol>'
    + tool.steps.map(step => '<li>' + esc(step) + '</li>').join('') + '</ol><h2>Questions</h2>'
    + tool.faq.map(([q, a]) => '<h3>' + esc(q) + '</h3><p>' + esc(a) + '</p>').join('') + '</section>'
    + ld.map(item => '<script type="application/ld+json">' + JSON.stringify(item).replace(/</g, '\\u003c') + '</script>').join('');
  const page = templates[tool.template || 'tool'].replace('{{title}}', esc(tool.title)).replace('{{head}}', head).replace('{{mode}}', tool.mode)
    .replaceAll('{{h1}}', esc(tool.h1)).replace('{{lead}}', esc(tool.lead)).replace('{{start-steps}}', tool.steps.slice(0, 3).map((step, index) => '<li><span class="step-index">' + (index + 1) + '</span><span class="step-copy">' + esc(step) + '</span></li>').join('')).replace('{{seo}}', seo);
  await writeFile(new URL('./' + tool.file, import.meta.url), page);
}

const pagesList = ['index.html', ...tools.map(tool => tool.file)];
await writeFile(new URL('./sitemap.xml', import.meta.url), '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
  + pagesList.map(file => '  <url><loc>' + domain + '/' + (file === 'index.html' ? '' : file) + '</loc></url>').join('\n') + '\n</urlset>\n');
await writeFile(new URL('./robots.txt', import.meta.url), 'User-agent: *\nAllow: /\n\nSitemap: ' + domain + '/sitemap.xml\n');
console.log('Built ' + tools.length + ' tool pages for ' + domain);

