// Excel's built-in table looks ("Format as Table"). They are not stored in the file, only their name is, so they are rebuilt here from the theme colors.
import { tinted } from './xlsx-open.js?v=stage-1-59z3';

const line = (color, style = 'thin') => ({ style, color });
/** Table style name to { wholeTable, headerRow, totalRow, firstColumn, lastColumn, firstRowStripe, firstColumnStripe }. */
export function tableStyle(name, theme) {
  const m = /^TableStyle(Light|Medium|Dark)(\d+)$/.exec(name || '');
  if (!m) return null;
  const n = +m[2] - 1, black = theme.dk1, white = theme.lt1;
  const accent = i => i ? theme['accent' + i] : black, soft = (i, tint) => i ? tinted(accent(i), tint) : tinted(white, { .8: -.15, .6: -.35, .4: -.5 }[tint]);
  const bold = color => ({ bold: true, ...(color ? { color } : {}) });
  const box = (b, inner) => ({ left: b, right: b, top: b, bottom: b, ...(inner || {}) });
  const out = {};
  if (m[1] === 'Light') {
    const i = n % 7, c = accent(i), l = line(c);
    if (n < 7) {
      const ink = i ? tinted(c, -.25) : black;
      Object.assign(out, { wholeTable: { font: { color: ink }, border: { top: l, bottom: l } }, headerRow: { font: bold(ink), border: { bottom: l } }, totalRow: { font: bold(ink), border: { top: l } }, firstRowStripe: { fill: { color: soft(i, .8) } }, firstColumnStripe: { fill: { color: soft(i, .8) } } });
    } else if (n < 14) {
      Object.assign(out, { wholeTable: { font: { color: black }, border: box(l) }, headerRow: { font: bold(white), fill: { color: c } }, totalRow: { font: bold(black), border: { top: line(c, 'double') } }, firstRowStripe: { border: { top: l, bottom: l } }, firstColumnStripe: { border: { left: l, right: l } } });
    } else {
      Object.assign(out, { wholeTable: { font: { color: black }, border: box(l, { horizontal: l, vertical: l }) }, headerRow: { font: bold(black), border: { bottom: line(c, 'medium') } }, totalRow: { font: bold(black), border: { top: line(c, 'double') } }, firstRowStripe: { fill: { color: soft(i, .8) } }, firstColumnStripe: { fill: { color: soft(i, .8) } } });
    }
    out.firstColumn = out.lastColumn = { font: bold() };
  } else if (m[1] === 'Medium') {
    const i = n % 7, c = accent(i);
    if (n < 7) {
      const l = line(i ? soft(i, .4) : black);
      Object.assign(out, { wholeTable: { font: { color: black }, border: box(l, { horizontal: l }) }, headerRow: { font: bold(white), fill: { color: c } }, totalRow: { font: bold(black), border: { top: line(c, 'double') } }, firstRowStripe: { fill: { color: soft(i, .8) } }, firstColumnStripe: { fill: { color: soft(i, .8) } }, firstColumn: { font: bold() }, lastColumn: { font: bold() } });
    } else if (n < 14) {
      const l = line(white);
      Object.assign(out, { wholeTable: { font: { color: black }, fill: { color: soft(i, .8) }, border: { horizontal: l, vertical: l } }, headerRow: { font: bold(white), fill: { color: c }, border: { bottom: line(white, 'thick'), vertical: l } }, totalRow: { font: bold(white), fill: { color: c }, border: { top: line(white, 'thick'), vertical: l } }, firstRowStripe: { fill: { color: soft(i, .6) } }, firstColumnStripe: { fill: { color: soft(i, .6) } }, firstColumn: { font: bold(white), fill: { color: c } }, lastColumn: { font: bold(white), fill: { color: c } } });
    } else if (n < 21) {
      const l = line(black, 'medium'), t = line(black), gray = tinted(white, -.15);
      Object.assign(out, { wholeTable: { font: { color: black }, border: { top: l, bottom: l, ...(i ? {} : { left: t, right: t, horizontal: t, vertical: t }) } }, headerRow: { font: bold(white), fill: { color: c }, border: { bottom: l } }, totalRow: { border: { top: line(black, 'double') } }, firstRowStripe: { fill: { color: gray } }, firstColumnStripe: { fill: { color: gray } }, firstColumn: { font: bold(white), fill: { color: c } }, lastColumn: { font: bold(white), fill: { color: c } } });
    } else {
      const l = line(i ? soft(i, .4) : black);
      Object.assign(out, { wholeTable: { font: { color: black }, fill: { color: soft(i, .8) }, border: box(l, { horizontal: l, vertical: l }) }, headerRow: { font: bold(black) }, totalRow: { font: bold(black), border: { top: line(i ? c : black, 'medium') } }, firstRowStripe: { fill: { color: soft(i, .6) } }, firstColumnStripe: { fill: { color: soft(i, .6) } }, firstColumn: { font: bold() }, lastColumn: { font: bold() } });
    }
  } else if (n < 7) {
    const c = n ? accent(n) : tinted(black, .45), dark = n ? tinted(c, -.25) : tinted(black, .25);
    Object.assign(out, { wholeTable: { font: { color: white }, fill: { color: c } }, headerRow: { font: bold(white), fill: { color: black }, border: { bottom: line(white, 'medium') } }, totalRow: { font: bold(white), fill: { color: n ? tinted(c, -.5) : tinted(black, .15) }, border: { top: line(white, 'medium') } }, firstRowStripe: { fill: { color: dark } }, firstColumnStripe: { fill: { color: dark } }, firstColumn: { font: bold(white), fill: { color: dark } }, lastColumn: { font: bold(white), fill: { color: dark } } });
  } else {
    const i = [0, 1, 3, 5][Math.min(3, n - 7)], head = i ? accent(i + 1) : black;
    Object.assign(out, { wholeTable: { font: { color: black }, fill: { color: soft(i, .8) } }, headerRow: { font: { color: white }, fill: { color: head } }, totalRow: { font: bold(black), border: { top: line(black, 'double') } }, firstRowStripe: { fill: { color: soft(i, .6) } }, firstColumnStripe: { fill: { color: soft(i, .6) } }, firstColumn: { font: bold() }, lastColumn: { font: bold() } });
  }
  return out;
}
