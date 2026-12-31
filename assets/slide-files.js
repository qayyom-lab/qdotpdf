// Stage 1.61: writes PowerPoint (.pptx) files on this device, without any outside library, and draws the slides for the finish page.
import { hasRtl } from './text-layout.js?v=stage-1-51b';
import { zip, props, rootRels, relsXml, esc, crc32, LINE } from './office-files.js?v=stage-1-61d';
import { pathText, isBox } from './slide-reader.js?v=stage-1-61d';

const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const NS = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="' + REL + '" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
const EMU = 12700;
const near = (a, b, by) => Math.abs(a - b) <= by;

/* ---------- letters ---------- */
let pen;
const installed = new Map();
const has = family => {
  pen ||= document.createElement('canvas').getContext('2d');
  if (!installed.has(family)) { const wide = other => { pen.font = '100px "' + family + '", ' + other; return pen.measureText('mWil1,.Qa').width; }; installed.set(family, wide('monospace') === wide('serif')); }
  return installed.get(family);
};
const widthOf = runs => runs.reduce((n, r) => { pen.font = (r.italic ? 'italic ' : '') + (r.bold ? 'bold ' : '') + '100px "' + r.family + '"'; return n + pen.measureText(r.text).width * r.size / 100; }, 0);
/** Space between letters that makes a line exactly as wide as in the PDF, when this device has the font. */
const fitted = line => {
  const runs = line.runs.filter(r => r.text), count = runs.reduce((n, r) => n + r.text.length, 0);
  if (count < 2 || runs.some(r => r.up || !has(r.family) || hasRtl(r.text)) || line.rtl) return line.runs;
  const each = (line.x1 - line.x0 - widthOf(runs)) / count;
  return Math.abs(each) < 0.15 * line.size && Math.abs(each) >= 0.02 ? line.runs.map(r => ({ ...r, space: Math.round(each * 100) || undefined })) : line.runs;
};
// How PowerPoint places lines, measured in PowerPoint 2021. Every font gets lines of 1.2 times its size; only the place of the
// letters in the first line depends on the font. From the top of a line to where its words stand, for size 1:
const FIRST = { Calibri: 0.937, 'Calibri Light': 0.937, Arial: 0.974, 'Segoe UI': 0.975, 'Segoe UI Light': 0.975, 'Segoe UI Semibold': 0.975, Georgia: 0.969, 'Times New Roman': 0.968, Verdana: 0.993, Tahoma: 0.998, Cambria: 0.973, 'Courier New': 0.883, 'Trebuchet MS': 0.973, Consolas: 0.943, 'Comic Sans MS': 0.949, Garamond: 0.919, 'Century Gothic': 0.979, 'Palatino Linotype': 0.934, 'Book Antiqua': 0.934, 'Arial Black': 0.937, 'Arial Narrow': 0.979 };
const HIGH = 1.2;
/** The same for a line with this spacing (1 = single). `letters`: [font, size] of everything in the line. */
const ascent = (letters, spacing) => {
  const tall = ([family, size]) => size * (LINE[family] || 1.2), [family, size] = letters.reduce((a, b) => tall(b) > tall(a) + 0.01 ? b : a); // the tallest font decides
  return size * (spacing > 1 ? 0.9 * spacing : Math.max((FIRST[family] || 0.955) - HIGH * (1 - spacing), 0.9 * spacing));
};
const lettersOf = (runs, size) => { const list = runs.filter(r => r.text?.trim()).map(r => [r.family, r.up ? size : r.size || size]); return list.length ? list : [['Calibri', size]]; };
/** Spacing just above single counts as single in PowerPoint. */
const plainStep = spacing => spacing > 1 && spacing < 1.006 ? 1 : spacing;
/** The words without the bullet or number they begin with. */
const unmarked = (runs, mark) => {
  const list = runs.map(r => ({ ...r }));
  if (!list[0].text.startsWith(mark)) return null;
  const head = { ...list[0], text: mark, space: undefined };
  list[0].text = list[0].text.slice(mark.length);
  while (list.length && !list[0].text.trim()) list.shift();
  if (!list.length) return null;
  list[0].text = list[0].text.trimStart();
  return [head, list];
};

/** One presentation from the slides that were read. */
export async function makeSlides({ slides }, title) {
  // A presentation has one slide size: the most common page. Other pages are made to fit it.
  const sizes = new Map();
  for (const s of slides) { const key = Math.round(s.width * 2) + 'x' + Math.round(s.height * 2); sizes.set(key, [(sizes.get(key)?.[0] || 0) + 1, s]); }
  const main = [...sizes.values()].sort((a, b) => b[0] - a[0])[0][1];
  const k0 = Math.min(1, 4000 / Math.max(main.width, main.height)) * Math.max(1, 73 / Math.min(main.width, main.height)); // PowerPoint allows 1 to 56 inches
  const W = main.width * k0, H = main.height * k0;
  const media = [], stored = new Map(), parts = [];
  const mediaName = image => {
    const key = image.bytes.length + ':' + crc32(image.bytes);
    if (!stored.has(key)) { const name = 'image' + (media.length + 1) + (image.mime === 'image/jpeg' ? '.jpg' : '.png'); media.push(['ppt/media/' + name, image.bytes]); stored.set(key, name); }
    return stored.get(key);
  };

  for (const slide of slides) {
    const k = Math.min(W / slide.width, H / slide.height), ox = (W - slide.width * k) / 2, oy = (H - slide.height * k) / 2;
    const X = v => Math.round((ox + v * k) * EMU), Y = v => Math.round((oy + v * k) * EMU), D = v => Math.max(0, Math.round(v * k * EMU));
    const rels = [{ id: 'rId1', type: 'slideLayout', target: '../slideLayouts/slideLayout1.xml' }], links = new Map();
    const rel = (type, target, external) => { const id = 'rId' + (rels.length + 1); rels.push({ id, type, target, external }); return id; };
    const pictures = new Map(), pictureRel = image => { const name = mediaName(image); if (!pictures.has(name)) pictures.set(name, rel('image', '../media/' + name)); return pictures.get(name); };
    let ids = 1;
    const named = (what, more = '') => '<p:cNvPr id="' + ++ids + '" name="' + what + ' ' + ids + '"' + more + '/>';
    const paint = (color, alpha = 1) => { const a = alpha * (color.length > 6 ? parseInt(color.slice(6), 16) / 255 : 1); return '<a:srgbClr val="' + color.slice(0, 6) + '"' + (a < 0.99 ? '><a:alpha val="' + Math.round(a * 100000) + '"/></a:srgbClr>' : '/>'); };
    const solid = (color, alpha) => '<a:solidFill>' + paint(color, alpha) + '</a:solidFill>';
    const blendXml = (blend, alpha) => '<a:gradFill rotWithShape="1"><a:gsLst>' + blend.stops.map(([t, c]) => '<a:gs pos="' + Math.round(Math.max(0, Math.min(1, t)) * 100000) + '">' + paint(c, alpha) + '</a:gs>').join('') + '</a:gsLst><a:lin ang="' + Math.round(blend.angle * 60000) % 21600000 + '" scaled="0"/></a:gradFill>';
    const xfrm = (b, more = '') => '<a:xfrm' + more + '><a:off x="' + X(b.x0) + '" y="' + Y(b.y0) + '"/><a:ext cx="' + D(b.x1 - b.x0) + '" cy="' + D(b.y1 - b.y0) + '"/></a:xfrm>';
    const preset = (name, guides = '') => '<a:prstGeom prst="' + name + '"><a:avLst>' + guides + '</a:avLst></a:prstGeom>';
    /** The outline as a shape PowerPoint knows (box, round box, circle), else as free lines. */
    const outline = (path, b) => {
      const w = b.x1 - b.x0, h = b.y1 - b.y0, points = path.filter(c => c.length > 1), curves = path.filter(c => c[0] === 'C');
      if (isBox(path)) return preset('rect');
      if (path.filter(c => c[0] === 'M').length === 1 && points.length > 4 && curves.length >= 4) {
        const onOval = (x, y) => near(Math.hypot((x - (b.x0 + b.x1) / 2) / (w / 2), (y - (b.y0 + b.y1) / 2) / (h / 2)), 1, 0.012);
        if (path.every(c => c[0] === 'Z' || c[0] === 'M' && onOval(c[1], c[2]) || c[0] === 'C' && onOval(c[5], c[6])) && curves.length >= 4) return preset('ellipse');
        if (curves.length <= 8 && path.every(c => c[0] !== 'L' || near(c[1], b.x0, 0.2) || near(c[1], b.x1, 0.2) || near(c[2], b.y0, 0.2) || near(c[2], b.y1, 0.2))) { // round corners of one size
          const top = points.filter(c => near(c.at(-1), b.y0, 0.15)).map(c => c.at(-2)), side = points.filter(c => near(c.at(-2), b.x0, 0.15)).map(c => c.at(-1));
          if (top.length > 1 && side.length > 1) {
            const r = Math.min(...top) - b.x0, r2 = b.x1 - Math.max(...top), r3 = Math.min(...side) - b.y0, r4 = b.y1 - Math.max(...side);
            if (r > 0.3 && [r2, r3, r4].every(v => near(v, r, Math.max(0.3, r * 0.06))) && curves.length % 4 === 0) return preset('roundRect', '<a:gd name="adj" fmla="val ' + Math.min(50000, Math.round(r / Math.min(w, h) * 100000)) + '"/>');
          }
        }
      }
      const px = v => Math.round((v - b.x0) * 1000), py = v => Math.round((v - b.y0) * 1000), pt = (x, y) => '<a:pt x="' + px(x) + '" y="' + py(y) + '"/>';
      return '<a:custGeom><a:avLst/><a:gdLst/><a:ahLst/><a:cxnLst/><a:rect l="0" t="0" r="r" b="b"/><a:pathLst><a:path w="' + Math.max(0, px(b.x1)) + '" h="' + Math.max(0, py(b.y1)) + '">'
        + path.map(c => c[0] === 'M' ? '<a:moveTo>' + pt(c[1], c[2]) + '</a:moveTo>' : c[0] === 'L' ? '<a:lnTo>' + pt(c[1], c[2]) + '</a:lnTo>' : c[0] === 'C' ? '<a:cubicBezTo>' + pt(c[1], c[2]) + pt(c[3], c[4]) + pt(c[5], c[6]) + '</a:cubicBezTo>' : '<a:close/>').join('') + '</a:path></a:pathLst></a:custGeom>';
    };
    const lineXml = i => {
      if (!i.stroke) return '<a:ln><a:noFill/></a:ln>';
      let dash = '';
      if (i.dash?.some(v => v > 0)) { const d = i.dash.length % 2 ? [...i.dash, ...i.dash] : i.dash, part = v => Math.max(1000, Math.round(v / i.lw * 100000)); dash = '<a:custDash>'; for (let n = 0; n < Math.min(d.length, 8); n += 2) dash += '<a:ds d="' + part(d[n]) + '" sp="' + part(d[n + 1]) + '"/>'; dash += '</a:custDash>'; }
      return '<a:ln w="' + Math.max(1, D(i.lw)) + '" cap="' + (['flat', 'rnd', 'sq'][i.cap] || 'flat') + '">' + solid(i.stroke, i.lineAlpha) + dash + (i.join === 1 ? '<a:round/>' : i.join === 2 ? '<a:bevel/>' : '<a:miter lim="800000"/>') + '</a:ln>';
    };
    const shapeXml = i => {
      const points = i.path.filter(c => c.length > 1), b = i.box;
      if (i.stroke && !i.fill && !i.blend && points.length === 2 && points[1][0] === 'L') { // a line with two ends
        const flip = (points[1][1] < points[0][1] ? ' flipH="1"' : '') + (points[1][2] < points[0][2] ? ' flipV="1"' : '');
        return '<p:cxnSp><p:nvCxnSpPr>' + named('Line') + '<p:cNvCxnSpPr/><p:nvPr/></p:nvCxnSpPr><p:spPr>' + xfrm(b, flip) + preset('line') + lineXml(i) + '</p:spPr></p:cxnSp>';
      }
      return '<p:sp><p:nvSpPr>' + named('Shape') + '<p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>' + xfrm(b) + outline(i.path, b) + (i.blend ? blendXml(i.blend, i.alpha) : i.fill ? solid(i.fill, i.alpha) : '<a:noFill/>') + lineXml(i) + '</p:spPr></p:sp>';
    };
    const pictureXml = i => '<p:pic><p:nvPicPr>' + named('Picture') + '<p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="' + pictureRel(i) + '">' + (i.alpha < 0.99 ? '<a:alphaModFix amt="' + Math.round(i.alpha * 100000) + '"/>' : '') + '</a:blip><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr>' + xfrm(i.box) + (i.path ? outline(i.path, i.box) : preset('rect')) + '</p:spPr></p:pic>';
    const itemXml = i => i.type === 'picture' ? pictureXml(i) : shapeXml(i);

    /* words */
    const runXml = (r, rtl) => {
      if (r.tab) return '<a:r><a:rPr lang="en-US" sz="' + Math.round((r.size || 12) * k * 100) + '"/><a:t>\t</a:t></a:r>';
      const size = Math.max(100, Math.min(400000, Math.round(r.size * k * 10) * 10)), arabic = hasRtl(r.text || '');
      let link = '';
      if (r.href) { if (!links.has(r.href)) links.set(r.href, rel('hyperlink', r.href, true)); link = '<a:hlinkClick r:id="' + links.get(r.href) + '"><a:extLst><a:ext uri="{A12FA001-AC4F-418D-AE19-62706E023703}"><ahyp:hlinkClr xmlns:ahyp="http://schemas.microsoft.com/office/drawing/2018/hyperlinkcolor" val="tx"/></a:ext></a:extLst></a:hlinkClick>'; }
      return '<a:r><a:rPr lang="' + (arabic ? 'ar-SA' : 'en-US') + '" sz="' + size + '" b="' + (r.bold ? 1 : 0) + '" i="' + (r.italic ? 1 : 0) + '"' + (r.underline ? ' u="sng"' : '') + (r.up ? ' baseline="' + (r.up === 'super' ? 30000 : -25000) + '"' : '') + (r.space ? ' spc="' + Math.round(r.space * k) + '"' : '') + ' kern="1200" dirty="0">' + solid(r.color || '000000')
        + '<a:latin typeface="' + esc(r.family) + '"/><a:ea typeface="' + esc(r.family) + '"/><a:cs typeface="' + esc(r.family) + '"/>' + link + '</a:rPr><a:t>' + esc(rtl ? r.text.replace(/(^|[^\d-])(?=\d+(?:-\d+)+)/g, '$1\u200E') : r.text) + '</a:t></a:r>';
    };
    const paraXml = ({ runs, align = 'left', rtl, spacing = 1, points, before = 0, left = 0, indent = 0, right = 0, mark, count, level, tabs }) => {
      const side = { left: 'l', right: 'r', center: 'ctr', both: 'just' }[align]; // PowerPoint names the real side, also from right to left
      const first = runs.find(r => r.text) || {};
      return '<a:p><a:pPr marL="' + D(left) + '" marR="' + D(right) + '" indent="' + Math.round(indent * k * EMU) + '" algn="' + side + '"' + (level ? ' lvl="' + level + '"' : '') + (rtl ? ' rtl="1"' : '') + '>' + '<a:lnSpc>' + (points ? '<a:spcPts val="' + Math.round(points * k * 100) + '"/>' : '<a:spcPct val="' + Math.round(spacing * 100000) + '"/>') + '</a:lnSpc><a:spcBef><a:spcPts val="' + Math.max(0, Math.min(158400, Math.round(before * k * 100))) + '"/></a:spcBef><a:spcAft><a:spcPts val="0"/></a:spcAft>'
        + (mark ? '<a:buClr>' + paint((mark.color || first.color || '000000').slice(0, 6)) + '</a:buClr><a:buFont typeface="Arial"/><a:buChar char="' + mark.char + '"/>' : count ? '<a:buFont typeface="+mj-lt"/><a:buAutoNum type="' + count.type + '"' + (count.from > 1 ? ' startAt="' + count.from + '"' : '') + '/>' : '<a:buNone/>')
        + (tabs?.length ? '<a:tabLst>' + tabs.map(t => '<a:tab pos="' + D(t.at) + '" algn="' + t.align + '"/>').join('') + '</a:tabLst>' : '') + '</a:pPr>' + runs.map(r => runXml(r.tab ? { ...r, size: first.size } : r, rtl)).join('') + '</a:p>';
    };
    const boxXml = (b, paras, { wrap = 'square', turn = 0, title = false, anchor = 't' } = {}) => '<p:sp><p:nvSpPr>' + named(title ? 'Title' : 'Text') + '<p:cNvSpPr' + (title ? '><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="title"/></p:nvPr>' : ' txBox="1"/><p:nvPr/>') + '</p:nvSpPr><p:spPr>' + xfrm(b, turn ? ' rot="' + Math.round(turn * 60000) + '"' : '') + preset('rect') + '<a:noFill/></p:spPr><p:txBody><a:bodyPr vert="horz" wrap="' + wrap + '" lIns="0" tIns="0" rIns="0" bIns="0" rtlCol="0" anchor="' + anchor + '"><a:noAutofit/></a:bodyPr><a:lstStyle/>' + paras + '</p:txBody></p:sp>';

    /** "Exact look": every line stays a line of its own. */
    const exactBox = box => {
      const first = box.lines[0], last = box.lines.at(-1), align = box.align || (first.rtl ? 'right' : 'left'), gaps = box.lines.slice(1).map((l, i) => l.y - box.lines[i].y);
      // One font and one size: spacing that grows with the letters. Mixed lines: a fixed height, so that every line stands where it stood.
      const letters = box.lines.flatMap(l => lettersOf(l.runs, l.size)), plain = !first.rtl && letters.every(([f, z]) => f === letters[0][0] && near(z, letters[0][1], 0.05)), size = plain ? letters[0][1] : first.size;
      const fixed = !plain && gaps.length, lowest = Math.min(HIGH * size, ...gaps), whole = Math.ceil(HIGH * size * k - 0.01) / k, step = !fixed ? lowest : whole <= Math.min(...gaps) ? whole : Math.floor(lowest * k) / k, spacing = plain ? step / HIGH / size : 1, points = fixed ? step : 0;
      let owed = 0; // fixed heights are whole points: what is left over goes to the next line
      const paras = box.lines.map((l, i) => {
        let before = i ? gaps[i - 1] - step + owed : 0, runs = null, left = 0;
        if (fixed && i) { owed = before; before = Math.max(0, Math.round(before * k)) / k; owed -= before; }
        const [mark, next] = l.parts || [];
        if (align === 'left' && !l.rtl && next && /^(?:[^\p{L}\p{N}\s]|\(?(?:\d{1,3}|[a-zA-Z])[.)])$/u.test(mark.str.trim()) && next.x0 - mark.x0 < 5 * l.size && next.x0 - mark.x1 > 0.15 * l.size) { // the words after a bullet or number begin at their own place
          const cut = unmarked(l.runs, mark.str.trim());
          if (cut) { left = next.x0 - l.x0; runs = [cut[0], { tab: true }, ...fitted({ ...l, runs: cut[1], x0: next.x0 })]; }
        }
        return paraXml({ runs: runs || fitted(l), align, rtl: l.rtl, spacing, points, before, left, indent: -left });
      }).join('');
      const spare = Math.max(4, (box.x1 - box.x0) * (first.rtl ? 0.3 : 0.1)), x0 = box.x0 - (align === 'left' ? 0 : align === 'right' ? spare : spare / 2), x1 = box.x1 + (align === 'right' ? 0 : align === 'left' ? spare : spare / 2);
      const up = points >= HIGH * size - 0.01 ? 0.75 * points : ascent(lettersOf(first.runs, first.size), points ? points / HIGH / size : spacing);
      return boxXml({ x0, x1, y0: first.y - up, y1: last.y + Math.max(0.25 * size, step - up) }, paras, { wrap: align === 'left' ? 'none' : 'square' });
    };

    /** Paragraphs that can be edited; their place is counted from `L` and `top`. */
    const parasXml = (paras, L, R) => {
      let end = null, firstTop = 0, high = 0, before = 0, row = null;
      const steps = [...new Set(paras.filter(p => p.list || p.number).map(p => Math.round(p.rtl ? -p.edge : p.x0)))].sort((a, b) => a - b).filter((v, i, all) => !i || v - all[i - 1] > 5);
      const xml = paras.map((p, i) => {
        let runs = p.runs, left = 0, indent = 0, mark, count, tabs;
        const listed = p.list || p.number, level = listed ? Math.min(4, Math.max(0, steps.findLastIndex(v => v <= Math.round(p.rtl ? -p.edge : p.x0) + 1))) : 0;
        if (p.list) mark = { char: '•', color: p.dot };
        if (p.rtl && p.list && p.textEdge) { left = Math.max(6, R - p.textEdge); indent = -Math.min(left, Math.max(6, p.edge - p.textEdge)); } // counted from the right
        else if (p.align === 'left' || p.align === 'both') {
          if (p.textAt != null && listed) {
            const hang = Math.max(6, Math.min(60, p.textAt - p.x0)); left = Math.max(hang, p.textAt - L); indent = -hang;
            if (p.number) {
              const text = runs[0].text, after = text.slice(p.number.length).trimStart(), kind = p.number.match(/^(\(?)(\d{1,3})([.)])$/);
              if (kind && after && !p.rtl) { // numbers that PowerPoint counts itself
                const type = kind[1] ? kind[3] === ')' && 'arabicParenBoth' : kind[3] === '.' ? 'arabicPeriod' : 'arabicParenR', value = +kind[2];
                if (type) { row = row && row.type === type && row.at === level && row.value + 1 === value ? { ...row, value } : { type, at: level, value, from: value }; count = row; runs = [{ ...runs[0], text: after }, ...runs.slice(1)]; }
              }
              if (!count && text.startsWith(p.number)) runs = [{ ...runs[0], text: p.number }, { tab: true }, ...(after ? [{ ...runs[0], text: after }] : []), ...runs.slice(1)];
            }
          } else { left = Math.max(0, p.left - L); if (left < 1) left = 0; indent = Math.abs(p.first) > 1.5 ? Math.max(-left, p.first) : 0; }
        }
        if (!count) row = null;
        const letters = lettersOf(runs, p.size), size = Math.max(...letters.map(l => l[1]));
        let spacing = p.pitch ? plainStep(Math.min(2.5, Math.max(0.6, p.pitch / HIGH / size))) : 1, up = ascent(letters, spacing);
        if (i && p.y - end < up - 0.3 && p.lines === 1) { while (spacing > 0.85 && p.y - end < up) { spacing -= 0.005; up = ascent(letters, spacing); } }
        before = i ? Math.max(0, p.y - end - up) : 0;
        if (!i) firstTop = p.y - up;
        end = p.y1 + HIGH * spacing * size - up;
        high += before + HIGH * spacing * size * p.lines;
        if (p.tabs) tabs = runs.filter(r => r.tab && r.at > L).map(r => ({ at: r.at - L, align: 'l' }));
        if (p.lines === 1 && !p.tabs && !runs.some(r => r.tab)) runs = fitted({ runs, rtl: p.rtl, size: p.size, x0: mark || count ? p.textAt ?? p.x0 : p.x0, x1: p.edge });
        return paraXml({ runs, align: p.align, rtl: p.rtl, spacing, before, left, indent, mark, count, level, tabs });
      }).join('');
      return { xml, firstTop, high };
    };
    // Wide enough for the longest line, and not so wide that lines break at another word.
    const roomFor = (w, most, both) => most > w && most < Infinity ? both ? w + Math.min(0.5, (most - w) / 2) : Math.min((w + most) / 2, w * 1.06 + 2) : w * 1.01 + 2;
    const easyBox = t => {
      const L = t.x0, { xml, firstTop } = parasXml(t.paras, L, t.x1), last = t.paras.at(-1), flows = t.paras.some(p => p.lines > 1), w = t.x1 - t.x0;
      const room = flows ? roomFor(w, t.most, t.paras.some(p => p.align === 'both')) : w * 1.12 + 2, more = Math.max(0.5, room - w);
      const rtl = t.paras[0].rtl, x0 = t.x0 - (t.align === 'center' ? more / 2 : t.align === 'right' || rtl ? more : 0), x1 = t.x1 + (t.align === 'center' ? more / 2 : t.align === 'right' || rtl ? 0 : more);
      return boxXml({ x0, x1, y0: firstTop, y1: last.y1 + 0.3 * last.size }, xml, { wrap: flows || t.align !== 'left' || rtl ? 'square' : 'none', title: t.title });
    };
    const turnedBox = t => {
      const a = t.angle * Math.PI / 180, w = t.w * 1.04 + 2, h = HIGH * t.size, up = ascent([[t.family, t.size]], 1), rtl = hasRtl(t.str);
      const along = t.w / 2, off = h / 2 - up; // the middle of the box, seen from the start of the line of writing
      const cx = t.at[0] + Math.cos(a) * along - Math.sin(a) * off, cy = t.at[1] + Math.sin(a) * along + Math.cos(a) * off;
      return boxXml({ x0: cx - w / 2, x1: cx + w / 2, y0: cy - h / 2, y1: cy + h / 2 }, paraXml({ runs: [{ ...t, text: t.str }], align: 'center', rtl }), { wrap: 'none', turn: (t.angle + 360) % 360 });
    };
    const tableXml = t => {
      const C = t.xs.length - 1, R = t.ys.length - 1, at = new Map();
      for (const c of t.cells) for (let r = c.r0; r <= c.r1; r++) for (let q = c.c0; q <= c.c1; q++) at.set(r + ':' + q, c);
      const side = (name, line) => '<a:ln' + name + (line ? ' w="' + Math.max(3175, D(line.thick || 0.5)) + '" cap="flat" cmpd="sng" algn="ctr">' + solid(line.color || t.color || '000000') + '<a:prstDash val="' + (line.dash ? 'sysDash' : 'solid') + '"/>' : ' w="0"><a:noFill/>') + '</a:ln' + name + '>';
      let rows = '';
      for (let r = 0; r < R; r++) {
        rows += '<a:tr h="' + D(t.ys[r + 1] - t.ys[r]) + '">';
        for (let q = 0; q < C; q++) {
          const c = at.get(r + ':' + q), head = c && c.r0 === r && c.c0 === q;
          const span = !c ? '' : (c.c1 > c.c0 && c.c0 === q ? ' gridSpan="' + (c.c1 - c.c0 + 1) + '"' : '') + (c.r1 > c.r0 && c.r0 === r ? ' rowSpan="' + (c.r1 - c.r0 + 1) + '"' : '') + (q > c.c0 ? ' hMerge="1"' : '') + (r > c.r0 ? ' vMerge="1"' : '');
          let body = '<a:p><a:endParaRPr lang="en-US" sz="800"/></a:p>', pr = ' marL="0" marR="0" marT="0" marB="0"';
          if (head && c.paras.length) {
            const b = c.box, paras = c.paras.map(p => ({ ...p, left: p.align === 'left' ? p.left : b.x0, x0: p.x0 })), own = Math.max(0, Math.min(...c.pieces.map(p => p.x0)) - b.x0), gap = Math.max(0, b.x1 - Math.max(...c.pieces.map(p => p.x1)));
            const side = paras[0].align, L = b.x0 + (side === 'left' || side === 'both' ? own : 0), made = parasXml(paras, L, b.x1), high = b.y1 - b.y0;
            // The words stand where they stood: the space above and below them is counted, not guessed.
            let top = made.firstTop - b.y0, bottom = 0, right = Math.min(1.5, gap);
            if (c.middle) { const off = 2 * top - (high - made.high); top = Math.max(0, off); bottom = Math.max(0, -off); }
            top = Math.max(0, Math.min(top, high - made.high - bottom)); if (made.high + bottom > high) bottom = 0;
            if (side === 'right') right = gap; else if ((side === 'left' || side === 'both') && paras.some(p => p.lines > 1)) { const w = Math.max(...c.pieces.map(p => p.x1)) - L; right = Math.max(0, b.x1 - L - roomFor(w, c.most, side === 'both')); }
            body = made.xml;
            pr = ' marL="' + D(L - b.x0) + '" marR="' + D(right) + '" marT="' + D(top) + '" marB="' + D(bottom) + '" anchor="' + (c.middle ? 'ctr' : 't') + '"';
          }
          rows += '<a:tc' + span + '><a:txBody><a:bodyPr/><a:lstStyle/>' + body + '</a:txBody><a:tcPr' + pr + '>' + (c ? side('L', c.sides?.left) + side('R', c.sides?.right) + side('T', c.sides?.top) + side('B', c.sides?.bottom) : '') + (c?.fill ? solid(c.fill) : '<a:noFill/>') + '</a:tcPr></a:tc>';
        }
        rows += '</a:tr>';
      }
      return '<p:graphicFrame><p:nvGraphicFramePr>' + named('Table') + '<p:cNvGraphicFramePr><a:graphicFrameLocks noGrp="1"/></p:cNvGraphicFramePr><p:nvPr/></p:nvGraphicFramePr><p:xfrm><a:off x="' + X(t.x0) + '" y="' + Y(t.y0) + '"/><a:ext cx="' + D(t.x1 - t.x0) + '" cy="' + D(t.y1 - t.y0) + '"/></p:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tblPr/><a:tblGrid>' + t.xs.slice(1).map((x, i) => '<a:gridCol w="' + D(x - t.xs[i]) + '"/>').join('') + '</a:tblGrid>' + rows + '</a:tbl></a:graphicData></a:graphic></p:graphicFrame>';
    };

    /* small shapes that were drawn one after the other and touch, such as a logo, move as one */
    const small = 0.04 * slide.width * slide.height, touch = (a, b) => a.x0 < b.x1 + 2 && b.x0 < a.x1 + 2 && a.y0 < b.y1 + 2 && b.y0 < a.y1 + 2;
    let body = '';
    const exactlyWhole = near(k * slide.width, W, 0.5) && near(k * slide.height, H, 0.5), back = slide.backdrop;
    let bg = '<p:bg><p:bgPr><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>';
    if (back && exactlyWhole) bg = '<p:bg><p:bgPr>' + (back.type === 'picture' ? '<a:blipFill dpi="0" rotWithShape="1"><a:blip r:embed="' + pictureRel(back) + '"/><a:srcRect/><a:stretch><a:fillRect/></a:stretch></a:blipFill>' : back.blend ? blendXml(back.blend) : solid(back.fill)) + '<a:effectLst/></p:bgPr></p:bg>';
    else if (back) body += itemXml({ ...back, box: { x0: 0, y0: 0, x1: slide.width, y1: slide.height }, ...(back.type === 'path' ? { path: [['M', 0, 0], ['L', slide.width, 0], ['L', slide.width, slide.height], ['L', 0, slide.height], ['Z']] } : {}) });
    for (let i = 0; i < slide.items.length;) {
      const group = [slide.items[i]], able = o => o && o.type === 'path' && (o.box.x1 - o.box.x0) * (o.box.y1 - o.box.y0) < small;
      let box = { ...group[0].box };
      if (able(group[0])) for (let j = i + 1; able(slide.items[j]) && touch(box, slide.items[j].box); j++) { const b = slide.items[j].box; box = { x0: Math.min(box.x0, b.x0), y0: Math.min(box.y0, b.y0), x1: Math.max(box.x1, b.x1), y1: Math.max(box.y1, b.y1) }; group.push(slide.items[j]); }
      if (group.length > 2 && group.some(o => o.path.some(c => c[0] === 'C'))) { const at = '<a:off x="' + X(box.x0) + '" y="' + Y(box.y0) + '"/><a:ext cx="' + D(box.x1 - box.x0) + '" cy="' + D(box.y1 - box.y0) + '"/>'; body += '<p:grpSp><p:nvGrpSpPr>' + named('Group') + '<p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm>' + at + at.replace('a:off', 'a:chOff').replace('a:ext', 'a:chExt') + '</a:xfrm></p:grpSpPr>' + group.map(itemXml).join('') + '</p:grpSp>'; }
      else body += group.map(itemXml).join('');
      i += group.length;
    }
    body += slide.tables.map(tableXml).join('') + slide.texts.map(t => t.paras ? easyBox(t) : exactBox(t)).join('') + slide.turned.map(turnedBox).join('');
    parts.push({ xml: XML + '<p:sld ' + NS + '><p:cSld>' + bg + '<p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>' + body + '</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>', rels });
  }

  /* ---------- the frame of the presentation: one plain layout ---------- */
  const cx = Math.round(W * EMU), cy = Math.round(H * EMU), tree = inner => '<p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>' + inner + '</p:spTree>';
  const holder = '<p:sp><p:nvSpPr><p:cNvPr id="2" name="Title 1"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr><p:spPr><a:xfrm><a:off x="' + Math.round(cx * 0.06) + '" y="' + Math.round(cy * 0.05) + '"/><a:ext cx="' + Math.round(cx * 0.88) + '" cy="' + Math.round(cy * 0.15) + '"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr><p:txBody><a:bodyPr anchor="t"/><a:lstStyle/><a:p><a:r><a:rPr lang="en-US"/><a:t>Title</a:t></a:r></a:p></p:txBody></p:sp>';
  const level = n => '<a:lvl' + n + 'pPr marL="0" algn="l" rtl="0"><a:defRPr sz="1800"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill><a:latin typeface="+mn-lt"/><a:ea typeface="+mn-ea"/><a:cs typeface="+mn-cs"/></a:defRPr></a:lvl' + n + 'pPr>', levels = Array.from({ length: 9 }, (_, i) => level(i + 1)).join('');
  const master = XML + '<p:sldMaster ' + NS + '><p:cSld><p:bg><p:bgPr><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>' + tree(holder) + '</p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst><p:txStyles><p:titleStyle><a:lvl1pPr algn="l"><a:defRPr sz="3200"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill><a:latin typeface="+mj-lt"/><a:ea typeface="+mj-ea"/><a:cs typeface="+mj-cs"/></a:defRPr></a:lvl1pPr></p:titleStyle><p:bodyStyle>' + levels + '</p:bodyStyle><p:otherStyle>' + levels + '</p:otherStyle></p:txStyles></p:sldMaster>';
  const layout = XML + '<p:sldLayout ' + NS + ' type="titleOnly" preserve="1"><p:cSld name="Title Only">' + tree(holder) + '</p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>';
  const color = (name, value) => '<a:' + name + '><a:srgbClr val="' + value + '"/></a:' + name + '>', font = f => '<a:latin typeface="' + f + '"/><a:ea typeface=""/><a:cs typeface=""/>';
  const theme = XML + '<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="Office"><a:themeElements><a:clrScheme name="Office">' + [['dk1', '000000'], ['lt1', 'FFFFFF'], ['dk2', '44546A'], ['lt2', 'E7E6E6'], ['accent1', '4472C4'], ['accent2', 'ED7D31'], ['accent3', 'A5A5A5'], ['accent4', 'FFC000'], ['accent5', '5B9BD5'], ['accent6', '70AD47'], ['hlink', '0563C1'], ['folHlink', '954F72']].map(c => color(...c)).join('') + '</a:clrScheme><a:fontScheme name="Office"><a:majorFont>' + font('Calibri') + '</a:majorFont><a:minorFont>' + font('Calibri') + '</a:minorFont></a:fontScheme><a:fmtScheme name="Office"><a:fillStyleLst>' + '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>'.repeat(3) + '</a:fillStyleLst><a:lnStyleLst>' + [6350, 12700, 19050].map(w => '<a:ln w="' + w + '"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln>').join('') + '</a:lnStyleLst><a:effectStyleLst>' + '<a:effectStyle><a:effectLst/></a:effectStyle>'.repeat(3) + '</a:effectStyleLst><a:bgFillStyleLst>' + '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>'.repeat(3) + '</a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>';
  const presentation = XML + '<p:presentation ' + NS + ' saveSubsetFonts="1"><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst>' + parts.map((_, i) => '<p:sldId id="' + (256 + i) + '" r:id="rId' + (i + 3) + '"/>').join('') + '</p:sldIdLst><p:sldSz cx="' + cx + '" cy="' + cy + '"/><p:notesSz cx="6858000" cy="9144000"/><p:defaultTextStyle>' + levels + '</p:defaultTextStyle></p:presentation>';
  const type = (part, kind) => '<Override PartName="' + part + '" ContentType="application/vnd.openxmlformats-officedocument.presentationml.' + kind + '+xml"/>';
  const files = [
    ['[Content_Types].xml', XML + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="jpg" ContentType="image/jpeg"/>' + type('/ppt/presentation.xml', 'presentation.main') + type('/ppt/slideMasters/slideMaster1.xml', 'slideMaster') + type('/ppt/slideLayouts/slideLayout1.xml', 'slideLayout') + parts.map((_, i) => type('/ppt/slides/slide' + (i + 1) + '.xml', 'slide')).join('') + '<Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/><Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/></Types>'],
    ['_rels/.rels', rootRels('ppt/presentation.xml')], ...props(title),
    ['ppt/presentation.xml', presentation],
    ['ppt/_rels/presentation.xml.rels', relsXml([{ id: 'rId1', type: 'slideMaster', target: 'slideMasters/slideMaster1.xml' }, { id: 'rId2', type: 'theme', target: 'theme/theme1.xml' }, ...parts.map((_, i) => ({ id: 'rId' + (i + 3), type: 'slide', target: 'slides/slide' + (i + 1) + '.xml' }))])],
    ['ppt/slideMasters/slideMaster1.xml', master], ['ppt/slideMasters/_rels/slideMaster1.xml.rels', relsXml([{ id: 'rId1', type: 'slideLayout', target: '../slideLayouts/slideLayout1.xml' }, { id: 'rId2', type: 'theme', target: '../theme/theme1.xml' }])],
    ['ppt/slideLayouts/slideLayout1.xml', layout], ['ppt/slideLayouts/_rels/slideLayout1.xml.rels', relsXml([{ id: 'rId1', type: 'slideMaster', target: '../slideMasters/slideMaster1.xml' }])],
    ['ppt/theme/theme1.xml', theme],
    ...parts.flatMap((p, i) => [['ppt/slides/slide' + (i + 1) + '.xml', p.xml], ['ppt/slides/_rels/slide' + (i + 1) + '.xml.rels', relsXml(p.rels)]]), ...media
  ];
  return zip(files, 'application/vnd.openxmlformats-officedocument.presentationml.presentation');
}

export const slidesHaveArabic = ({ slides }) => slides.some(s => s.look.some(b => b.lines.some(l => l.runs.some(r => hasRtl(r.text || '')))) || s.tables.some(t => t.cells.some(c => hasRtl(c.text || ''))));

/* ---------- the finish page ---------- */
const n = v => Math.round(v * 100) / 100;
const ink = c => '#' + c.slice(0, 6), see = (c, a = 1) => { const v = a * (c.length > 6 ? parseInt(c.slice(6), 16) / 255 : 1); return v < 0.99 ? n(v) : null; };
const lookOf = r => ' font-family="' + esc(r.family || 'Calibri') + ', Carlito, Arial, sans-serif" font-size="' + n(r.size || 11) + '"' + (r.bold ? ' font-weight="700"' : '') + (r.italic ? ' font-style="italic"' : '') + (r.underline ? ' text-decoration="underline"' : '') + ' fill="' + ink(r.color || '000000') + '"' + (see(r.color || '') ? ' fill-opacity="' + see(r.color) + '"' : '');
let blends = 0;
/** The slides as pictures for the finish page; `keep` remembers the addresses of the pictures so they can be freed. */
export function slideViews({ slides }, keep) {
  return slides.map(slide => ({ width: slide.width, height: slide.height, name: 'Slide ' + (slide.index + 1), draw: () => {
    const draw = i => {
      const b = i.box, clip = i.path && i.type === 'picture' ? 'qs' + ++blends : '';
      if (i.type === 'picture') return (clip ? '<clipPath id="' + clip + '"><path d="' + pathText(i.path) + '"/></clipPath>' : '') + '<image href="' + keep(i) + '" x="' + n(b.x0) + '" y="' + n(b.y0) + '" width="' + n(b.x1 - b.x0) + '" height="' + n(b.y1 - b.y0) + '" preserveAspectRatio="none"' + (clip ? ' clip-path="url(#' + clip + ')"' : '') + (i.alpha < 0.99 ? ' opacity="' + n(i.alpha) + '"' : '') + '/>';
      let fill = i.fill ? ink(i.fill) : 'none', before = '';
      if (i.blend) {
        const id = 'qs' + ++blends, a = i.blend.angle * Math.PI / 180, w = b.x1 - b.x0, h = b.y1 - b.y0, half = (Math.abs(w * Math.cos(a)) + Math.abs(h * Math.sin(a))) / 2, mx = (b.x0 + b.x1) / 2, my = (b.y0 + b.y1) / 2;
        before = '<linearGradient id="' + id + '" gradientUnits="userSpaceOnUse" x1="' + n(mx - Math.cos(a) * half) + '" y1="' + n(my - Math.sin(a) * half) + '" x2="' + n(mx + Math.cos(a) * half) + '" y2="' + n(my + Math.sin(a) * half) + '">' + i.blend.stops.map(([t, c]) => '<stop offset="' + n(t) + '" stop-color="' + ink(c) + '"/>').join('') + '</linearGradient>';
        fill = 'url(#' + id + ')';
      }
      return before + '<path d="' + pathText(i.path) + '" fill="' + fill + '"' + (i.alpha < 0.99 ? ' fill-opacity="' + n(i.alpha) + '"' : '') + (i.stroke ? ' stroke="' + ink(i.stroke) + '" stroke-width="' + n(i.lw) + '"' + (i.lineAlpha < 0.99 ? ' stroke-opacity="' + n(i.lineAlpha) + '"' : '') + (i.dash?.some(v => v > 0) ? ' stroke-dasharray="' + i.dash.map(n).join(' ') + '"' : '') + ' stroke-linecap="' + ['butt', 'round', 'square'][i.cap || 0] + '" stroke-linejoin="' + ['miter', 'round', 'bevel'][i.join || 0] + '"' : '') + '/>';
    };
    const back = slide.backdrop && { ...slide.backdrop, box: { x0: 0, y0: 0, x1: slide.width, y1: slide.height } };
    const cells = slide.tables.flatMap(t => t.cells.map(c => { const b = c.box, s = c.sides || {}, line = (l, x0, y0, x1, y1) => l ? '<path d="M' + n(x0) + ' ' + n(y0) + 'L' + n(x1) + ' ' + n(y1) + '" stroke="' + ink(l.color || '000000') + '" stroke-width="' + n(l.thick || 0.5) + '"' + (l.dash ? ' stroke-dasharray="2 2"' : '') + '/>' : ''; return [c.fill ? '<rect x="' + n(b.x0) + '" y="' + n(b.y0) + '" width="' + n(b.x1 - b.x0) + '" height="' + n(b.y1 - b.y0) + '" fill="' + ink(c.fill) + '"/>' : '', line(s.top, b.x0, b.y0, b.x1, b.y0) + line(s.bottom, b.x0, b.y1, b.x1, b.y1) + line(s.left, b.x0, b.y0, b.x0, b.y1) + line(s.right, b.x1, b.y0, b.x1, b.y1)]; }));
    return (back ? draw(back) : '') + slide.items.map(draw).join('') + cells.map(c => c[0]).join('') + cells.map(c => c[1]).join('')
      + slide.look.flatMap(b => b.lines).map(l => '<text xml:space="preserve" x="' + n(l.rtl ? l.x1 : l.x0) + '" y="' + n(l.y) + '"' + (l.rtl ? ' direction="rtl"' : '') + (l.x1 - l.x0 > 4 ? ' textLength="' + n(l.x1 - l.x0) + '" lengthAdjust="spacingAndGlyphs"' : '') + '>' + l.runs.map(r => '<tspan' + lookOf(r) + '>' + esc(r.text) + '</tspan>').join('') + '</text>').join('')
      + slide.turned.map(t => '<text transform="translate(' + n(t.at[0]) + ' ' + n(t.at[1]) + ') rotate(' + n(t.angle) + ')"' + lookOf(t) + '>' + esc(t.str) + '</text>').join('');
  } }));
}
