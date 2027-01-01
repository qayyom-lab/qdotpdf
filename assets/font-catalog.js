const BUILTIN={Helvetica:{regular:'Helvetica',bold:'Helvetica-Bold',italic:'Helvetica-Oblique',boldItalic:'Helvetica-BoldOblique'},Times:{regular:'Times-Roman',bold:'Times-Bold',italic:'Times-Italic',boldItalic:'Times-BoldItalic'},Courier:{regular:'Courier',bold:'Courier-Bold',italic:'Courier-Oblique',boldItalic:'Courier-BoldOblique'}};
const ASSETS={'Liberation Sans':{regular:'vendor/standard_fonts/LiberationSans-Regular.ttf',bold:'vendor/standard_fonts/LiberationSans-Bold.ttf',italic:'vendor/standard_fonts/LiberationSans-Italic.ttf',boldItalic:'vendor/standard_fonts/LiberationSans-BoldItalic.ttf'},Carlito:{regular:'fonts/carlito/Carlito-Regular.ttf',bold:'fonts/carlito/Carlito-Bold.ttf',italic:'fonts/carlito/Carlito-Italic.ttf',boldItalic:'fonts/carlito/Carlito-BoldItalic.ttf'},'Fira Sans':{regular:'fonts/fira-sans/FiraSans-Regular.ttf',bold:'fonts/fira-sans/FiraSans-Bold.ttf',italic:'fonts/fira-sans/FiraSans-Italic.ttf',boldItalic:'fonts/fira-sans/FiraSans-BoldItalic.ttf'},Lato:{regular:'fonts/lato/Lato-Regular.ttf',bold:'fonts/lato/Lato-Bold.ttf',italic:'fonts/lato/Lato-Italic.ttf',boldItalic:'fonts/lato/Lato-BoldItalic.ttf'},'PT Serif':{regular:'fonts/pt-serif/PT_Serif-Web-Regular.ttf',bold:'fonts/pt-serif/PT_Serif-Web-Bold.ttf',italic:'fonts/pt-serif/PT_Serif-Web-Italic.ttf',boldItalic:'fonts/pt-serif/PT_Serif-Web-BoldItalic.ttf'}};

const addedFamilies = {"Open Sans": "opensans", "Tinos": "tinos", "Cousine": "cousine", "Noto Sans": "notosans", "Noto Serif": "notoserif", "Roboto": "roboto", "Source Sans 3": "sourcesans3", "Inter": "inter", "Montserrat": "montserrat",
  // Stage 1.44: more families, so more real fonts in a PDF find a close match.
  "DejaVu Sans": "dejavusans", "Caladea": "caladea", "Poppins": "poppins", "Nunito": "nunito", "Raleway": "raleway", "Merriweather": "merriweather", "Oswald": "oswald", "Playfair Display": "playfairdisplay"};
// Families with no italic files use the upright file for italic.
const noItalic = new Set(["Oswald"]);
const labels = {"Liberation Sans": "Liberation Sans (Arial substitute)", "Carlito": "Carlito (Calibri substitute)", "Tinos": "Tinos (Times New Roman substitute)", "Cousine": "Cousine (Courier New substitute)", "Caladea": "Caladea (Cambria substitute)", "DejaVu Sans": "DejaVu Sans (Verdana substitute)"};
const variants = {
  regular: ['Regular', 400, 'normal'],
  bold: ['Bold', 700, 'normal'],
  italic: ['Italic', 400, 'italic'],
  boldItalic: ['BoldItalic', 700, 'italic']
};
const rules = [];
const ASSETS_ARABIC = {};
for (const [family, slug] of Object.entries(addedFamilies)) {
  const basename = family.replaceAll(' ', '');
  ASSETS[family] = {};
  for (const [variant, [suffix, weight, style]] of Object.entries(variants)) {
    const file = noItalic.has(family) ? suffix.replace('Italic', '') || 'Regular' : suffix;
    const path = `fonts/${slug}/${basename}-${file}.ttf`;
    ASSETS[family][variant] = path;
    const url = new URL(path, import.meta.url).href;
    rules.push(`@font-face { font-family: "${family}"; src: url("${url}") format("truetype"); font-style: ${style}; font-weight: ${weight}; font-display: swap; }`);
  }
}
// Stage 1.51: Arabic letters always use one of two Arabic families, on screen and in the saved PDF, whatever
// font is chosen: a plain one beside the sans-serif fonts and a classic one beside the serif fonts. They are
// not in the font lists. The unicode-range keeps every other character (and the line height) with the chosen font.
const ARABIC_FILES = { 'Qdot Arabic Sans': 'fonts/ibmplexsansarabic/IBMPlexSansArabic', 'Qdot Arabic Serif': 'fonts/amiri/Amiri' };
for (const [family, base] of Object.entries(ARABIC_FILES)) {
  ASSETS_ARABIC[family] = {};
  for (const [variant, [, weight, style]] of Object.entries(variants)) {
    const path = base + (weight === 700 ? '-Bold.ttf' : '-Regular.ttf');
    ASSETS_ARABIC[family][variant] = path;
    rules.push(`@font-face { font-family: "${family}"; src: url("${new URL(path, import.meta.url).href}") format("truetype"); font-style: ${style}; font-weight: ${weight}; font-display: swap; unicode-range: U+0600-06FF, U+0750-077F, U+08A0-08FF, U+FB50-FDFF, U+FE70-FEFC; }`);
  }
}
if (typeof document !== 'undefined') {
  const faceSheet = document.createElement('style');
  faceSheet.textContent = rules.join('\n');
  document.head.append(faceSheet);
}
export const FONT_FAMILIES = Object.freeze([...Object.keys(BUILTIN), ...Object.keys(ASSETS)]);
export const fontLabel = family => labels[family] ?? family;
const fontBytes = new Map();
const registered = new WeakSet();

export function fontNameFor(family, style = 'regular') {
  if (Object.hasOwn(BUILTIN, family)) return BUILTIN[family][style] ?? BUILTIN[family].regular;
  if (Object.hasOwn(ASSETS, family)) {
    return `@embedded:${family}:${Object.hasOwn(variants, style) ? style : 'regular'}`;
  }
  return BUILTIN.Helvetica.regular;
}
const SERIF = new Set(['Times', 'PT Serif', 'Tinos', 'Noto Serif', 'Caladea', 'Merriweather', 'Playfair Display']);
/** The Arabic family that goes with a font family. */
export const arabicFamilyFor = family => SERIF.has(family) ? 'Qdot Arabic Serif' : 'Qdot Arabic Sans';
/** The Arabic font to write with, for a font name such as "Helvetica-Bold" or "@embedded:Tinos:regular". */
export function arabicFontName(name) {
  const family = name.startsWith('@embedded:') ? name.split(':')[1] : /^Times/.test(name) ? 'Times' : 'Helvetica';
  const style = styleOfFontName(name);
  // DejaVu Sans has its own Arabic letters, but not in italic.
  if (family === 'DejaVu Sans' && !/italic/i.test(style)) return name;
  return `@embedded:${arabicFamilyFor(family)}:${style}`;
}
export const previewFontFamily = family => family === 'DejaVu Sans' ? '"DejaVu Sans", "Qdot Arabic Sans", sans-serif' : `"${arabicFamilyFor(family)}", ${latinPreview(family)}`;
function latinPreview(family) {
  if (family === 'Helvetica') return 'Arial, Helvetica, sans-serif';
  if (family === 'Times') return '"Times New Roman", Times, serif';
  if (family === 'Courier') return '"Courier New", Courier, monospace';
  const fallback = family === 'Cousine' ? 'monospace' :
    ['PT Serif', 'Tinos', 'Noto Serif', 'Caladea', 'Merriweather', 'Playfair Display'].includes(family) ? 'serif' : 'sans-serif';
  return Object.hasOwn(ASSETS, family) ? `"${family}", ${fallback}` : 'Arial, Helvetica, sans-serif';
}
// Stage 1.44: fontkit (about 340 KB) is only needed when a non-standard font is
// written into a PDF, so it is fetched the first time that happens, not on page load.
let fontkitLoading = null;
function loadFontkit() {
  if (globalThis.fontkit) return Promise.resolve();
  if (!fontkitLoading) {
    fontkitLoading = new Promise(resolve => {
      const script = document.createElement('script');
      script.src = new URL('./vendor/fontkit.umd.min.js', import.meta.url).href;
      script.onload = () => resolve();
      script.onerror = () => { fontkitLoading = null; script.remove(); resolve(); };
      document.head.appendChild(script);
    });
  }
  return fontkitLoading;
}
// Stage 1.63: fonts that presentations often use. Not in the font lists; a missing bold or italic file means the plain one.
const ASSETS_SLIDES = { 'Quattrocento Sans': { regular: 'fonts/quattrocentosans/QuattrocentoSans-Regular.ttf', bold: 'fonts/quattrocentosans/QuattrocentoSans-Bold.ttf', italic: 'fonts/quattrocentosans/QuattrocentoSans-Italic.ttf', boldItalic: 'fonts/quattrocentosans/QuattrocentoSans-BoldItalic.ttf' }, 'Qdot Calm Light': { regular: 'fonts/calm-light/QdotCalmLight-Regular.ttf', italic: 'fonts/calm-light/QdotCalmLight-Italic.ttf' }, Liter: { regular: 'fonts/liter/Liter-Regular.ttf' }, Oranienbaum: { regular: 'fonts/oranienbaum/Oranienbaum-Regular.ttf' } };
/** The styles a slide font really has, or null when it is not one of them. */
export const slideFont = family => Object.hasOwn(ASSETS_SLIDES, family) ? ASSETS_SLIDES[family] : null;
// Fonts that a presentation carries inside itself: only for that file, never kept.
const OWN = new Map();
export function addOwnFont(files) { const family = 'File font ' + (OWN.size + 1); OWN.set(family, files); return family; }
export const ownFont = family => OWN.get(family) || null;
export async function embedPdfFont(pdfDocument, name) {
  if (!name.startsWith('@embedded:')) return pdfDocument.embedFont(name);
  const [, family, style] = name.split(':');
  const own = OWN.get(family);
  const files = Object.hasOwn(ASSETS, family) ? ASSETS : Object.hasOwn(ASSETS_SLIDES, family) ? ASSETS_SLIDES : ASSETS_ARABIC;
  const path = own ? 'own' : Object.hasOwn(files, family) && (files[family][style] || files === ASSETS_SLIDES && files[family].regular);
  if (!path) throw Error('This font style is unavailable.');
  if (!registered.has(pdfDocument)) {
    await loadFontkit();
    if (!globalThis.fontkit || typeof pdfDocument.registerFontkit !== 'function') {
      throw Error('The local font service is unavailable. Reload this page and try again.');
    }
    pdfDocument.registerFontkit(globalThis.fontkit);
    registered.add(pdfDocument);
  }
  let pending = own ? own[style] || own.regular || Object.values(own)[0] : fontBytes.get(path);
  if (!pending) {
    pending = fetch(new URL(path, import.meta.url)).then(response => {
      if (!response.ok) throw Error(`Could not load ${family} from the local package.`);
      return response.arrayBuffer();
    }).then(buffer => new Uint8Array(buffer)).catch(error => {
      fontBytes.delete(path);
      throw error;
    });
    fontBytes.set(path, pending);
  }
  const font = await pdfDocument.embedFont(await pending, { subset: true });
  // Stage 1.51: fontkit writes small fonts with half-size glyph offsets, which loses letters whose data has an
  // odd length (IBM Plex Sans Arabic, Amiri). Full-size offsets are always right.
  const subset = font.embedder?.subset, add = subset?._addGlyph;
  if (add) subset._addGlyph = function (glyph) { this.loca.version = 1; return add.call(this, glyph); };
  return font;
}

// Stage 1.44: a character the chosen font cannot show no longer stops the edit. It is written with
// DejaVu Sans (wide symbol and letter coverage) in the same weight; only if that font lacks it too
// is it replaced with "?", and the caller is told so it can say which characters changed.
export const FALLBACK_FAMILY = 'DejaVu Sans';
export function styleOfFontName(name) {
  if (name.startsWith('@embedded:')) return name.split(':')[2] || 'regular';
  for (const styles of Object.values(BUILTIN)) for (const [style, value] of Object.entries(styles)) if (value === name) return style;
  return 'regular';
}
export const fallbackFontName = name => fontNameFor(FALLBACK_FAMILY, styleOfFontName(name));
export function fontCanShow(font, char) {
  const cp = char.codePointAt(0);
  const real = font?.embedder?.font;
  if (real && typeof real.hasGlyphForCodePoint === 'function') return real.hasGlyphForCodePoint(cp);
  try { font.encodeText(char); return true; } catch { return false; }
}
/** Splits one line into pieces that each use a font able to show them: [{ t, font, fallback }]. */
export async function splitByFont(text, font, getFallback, missing) {
  const out = [];
  let fallback;
  for (const char of text) {
    let use = font, isFallback = false, piece = char;
    if (!fontCanShow(font, char)) {
      fallback ??= await getFallback();
      if (fallback && fontCanShow(fallback, char)) { use = fallback; isFallback = true; }
      else { piece = '?'; if (missing) missing.add(char); }
    }
    const last = out[out.length - 1];
    if (last && last.font === use) last.t += piece; else out.push({ t: piece, font: use, fallback: isFallback });
  }
  return out;
}
