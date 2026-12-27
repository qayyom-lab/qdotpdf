// Password protection (AES-256, PDF 2.0 "R6") and unlocking (RC4-40/128, AES-128, AES-256) done entirely in the browser.
const subtle = globalThis.crypto.subtle;
const text = new TextEncoder();
const concat = (...parts) => {
  const out = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
  let at = 0;
  for (const part of parts) { out.set(part, at); at += part.length; }
  return out;
};
const random = length => globalThis.crypto.getRandomValues(new Uint8Array(length));
const toHex = bytes => [...bytes].map(byte => byte.toString(16).padStart(2, '0')).join('');
const fromHex = hex => Uint8Array.from(hex.match(/../g) || [], pair => parseInt(pair, 16));
const sha = async (name, bytes) => new Uint8Array(await subtle.digest(name, bytes));
const passwordBytes = password => text.encode(password || '').slice(0, 127);

async function aesKey(raw, usage) { return subtle.importKey('raw', raw, 'AES-CBC', false, usage); }
// AES-CBC without padding (the PDF key blocks are exact multiples of 16 bytes).
async function aesNoPad(raw, iv, data, encrypt) {
  const key = await aesKey(raw, ['encrypt', 'decrypt']);
  if (encrypt) return new Uint8Array(await subtle.encrypt({ name: 'AES-CBC', iv }, key, data)).slice(0, data.length);
  const last = data.slice(data.length - 16);
  const closing = new Uint8Array(await subtle.encrypt({ name: 'AES-CBC', iv: last }, key, new Uint8Array(16).fill(16))).slice(0, 16);
  return new Uint8Array(await subtle.decrypt({ name: 'AES-CBC', iv }, key, concat(data, closing))).slice(0, data.length);
}
async function aesEncryptData(raw, data) {
  const iv = random(16);
  const key = await aesKey(raw, ['encrypt']);
  return concat(iv, new Uint8Array(await subtle.encrypt({ name: 'AES-CBC', iv }, key, data)));
}
async function aesDecryptData(raw, data) {
  const over = data.length % 16, whole = data.length - over;
  if (over > 2) return data; // Encrypted data comes in blocks of 16 (plus a stray line break at most): this was never encrypted.
  if (whole < 32) return new Uint8Array(0);
  const iv = data.slice(0, 16), body = data.slice(16, whole);
  const key = await aesKey(raw, ['decrypt']);
  try { return new Uint8Array(await subtle.decrypt({ name: 'AES-CBC', iv }, key, body)); }
  catch { return aesNoPad(raw, iv, body, false); } // Some programs write the closing padding wrongly.
}
// ISO 32000-2 algorithm 2.B (revision 6 hash).
async function hash2B(password, salt, extra = new Uint8Array(0)) {
  let k = await sha('SHA-256', concat(password, salt, extra));
  for (let round = 0; ; round++) {
    const unit = concat(password, k, extra);
    const k1 = new Uint8Array(unit.length * 64);
    for (let i = 0; i < 64; i++) k1.set(unit, i * unit.length);
    const e = await aesNoPad(k.slice(0, 16), k.slice(16, 32), k1, true);
    const mod = e.slice(0, 16).reduce((total, byte) => total + byte, 0) % 3;
    k = await sha(['SHA-256', 'SHA-384', 'SHA-512'][mod], e);
    if (round >= 63 && e[e.length - 1] <= round - 31) break;
  }
  return k.slice(0, 32);
}

// ---------- MD5 and RC4 (needed only to open older protected files) ----------
function md5(input) {
  const s = [7,12,17,22,7,12,17,22,7,12,17,22,7,12,17,22,5,9,14,20,5,9,14,20,5,9,14,20,5,9,14,20,4,11,16,23,4,11,16,23,4,11,16,23,4,11,16,23,6,10,15,21,6,10,15,21,6,10,15,21,6,10,15,21];
  const K = Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 4294967296) >>> 0);
  const length = input.length;
  const padded = new Uint8Array(((length + 8) >> 6 << 6) + 64);
  padded.set(input); padded[length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(padded.length - 8, (length * 8) >>> 0, true);
  view.setUint32(padded.length - 4, Math.floor(length * 8 / 4294967296), true);
  let a0 = 0x67452301, b0 = 0xefcdab89, c0 = 0x98badcfe, d0 = 0x10325476;
  for (let offset = 0; offset < padded.length; offset += 64) {
    const m = Array.from({ length: 16 }, (_, i) => view.getUint32(offset + i * 4, true));
    let a = a0, b = b0, c = c0, d = d0;
    for (let i = 0; i < 64; i++) {
      let f, g;
      if (i < 16) { f = (b & c) | (~b & d); g = i; }
      else if (i < 32) { f = (d & b) | (~d & c); g = (5 * i + 1) % 16; }
      else if (i < 48) { f = b ^ c ^ d; g = (3 * i + 5) % 16; }
      else { f = c ^ (b | ~d); g = (7 * i) % 16; }
      f = (f + a + K[i] + m[g]) >>> 0;
      a = d; d = c; c = b;
      b = (b + ((f << s[i]) | (f >>> (32 - s[i])))) >>> 0;
    }
    a0 = (a0 + a) >>> 0; b0 = (b0 + b) >>> 0; c0 = (c0 + c) >>> 0; d0 = (d0 + d) >>> 0;
  }
  const out = new Uint8Array(16);
  const result = new DataView(out.buffer);
  [a0, b0, c0, d0].forEach((word, i) => result.setUint32(i * 4, word, true));
  return out;
}
function rc4(key, data) {
  const state = Uint8Array.from({ length: 256 }, (_, i) => i);
  for (let i = 0, j = 0; i < 256; i++) { j = (j + state[i] + key[i % key.length]) & 255; [state[i], state[j]] = [state[j], state[i]]; }
  const out = new Uint8Array(data.length);
  for (let n = 0, i = 0, j = 0; n < data.length; n++) {
    i = (i + 1) & 255; j = (j + state[i]) & 255; [state[i], state[j]] = [state[j], state[i]];
    out[n] = data[n] ^ state[(state[i] + state[j]) & 255];
  }
  return out;
}
const PAD = Uint8Array.from([0x28,0xBF,0x4E,0x5E,0x4E,0x75,0x8A,0x41,0x64,0x00,0x4E,0x56,0xFF,0xFA,0x01,0x08,0x2E,0x2E,0x00,0xB6,0xD0,0x68,0x3E,0x80,0x2F,0x0C,0xA9,0xFE,0x64,0x53,0x69,0x7A]);

// ---------- walking every string and stream of a document ----------
async function mapStrings(PDFLib, value, transform) {
  const { PDFDict, PDFArray, PDFString, PDFHexString, PDFStream, PDFName, PDFRef } = PDFLib;
  const holder = value instanceof PDFStream ? value.dict : value;
  const entries = holder instanceof PDFDict ? [...holder.entries()] : holder instanceof PDFArray ? Array.from({ length: holder.size() }, (_, i) => [i, holder.get(i)]) : [];
  const signed = holder instanceof PDFDict && holder.has(PDFName.of('ByteRange'));
  for (const [key, child] of entries) {
    if (signed && key === PDFName.of('Contents')) continue; // A digital signature is never encrypted.
    if (child instanceof PDFString || child instanceof PDFHexString) {
      const next = PDFHexString.of(toHex(await transform(child.asBytes())));
      if (holder instanceof PDFDict) holder.set(typeof key === 'string' ? PDFName.of(key) : key, next); else holder.set(key, next);
    } else if (child instanceof PDFDict || child instanceof PDFArray) await mapStrings(PDFLib, child, transform);
  }
}
// Some programs store a text, such as the title, as an object of its own.
async function mapObject(PDFLib, context, ref, object, transform) {
  if (object instanceof PDFLib.PDFString || object instanceof PDFLib.PDFHexString) context.assign(ref, PDFLib.PDFHexString.of(toHex(await transform(object.asBytes()))));
  else await mapStrings(PDFLib, object, transform);
}
const nameOf = (PDFLib, dict, key) => {
  const value = dict?.lookup(PDFLib.PDFName.of(key));
  return value?.decodeText?.() ?? value?.asString?.();
};
function rawStreamFrom(PDFLib, stream, bytes) {
  stream.dict.set(PDFLib.PDFName.of('Length'), PDFLib.PDFNumber.of(bytes.length));
  return PDFLib.PDFRawStream.of(stream.dict, bytes);
}

// ---------- protect ----------
export const PERMISSIONS = [
  ['print', 'Printing', 4 + 2048], ['modify', 'Editing the document', 8 + 1024], ['copy', 'Copying text and images', 16 + 512],
  ['annotate', 'Comments and form filling', 32 + 256]
];
export async function protectDocument(PDFLib, doc, { userPassword = '', ownerPassword = '', allow = {} }) {
  if (!userPassword && !ownerPassword) throw Error('Type a password to open the file, or an owner password to restrict it.');
  const { PDFName, PDFNumber, PDFHexString, PDFBool, PDFStream } = PDFLib;
  const context = doc.context;
  const user = passwordBytes(userPassword);
  const owner = passwordBytes(ownerPassword || userPassword || toHex(random(8)));
  let flags = 0;
  for (const [id, , bits] of PERMISSIONS) if (allow[id] !== false) flags |= bits;
  const P = (0xFFFFF0C0 | flags) | 0;
  const fileKey = random(32);
  const [uValidation, uKeySalt, oValidation, oKeySalt] = [random(8), random(8), random(8), random(8)];
  const U = concat(await hash2B(user, uValidation), uValidation, uKeySalt);
  const UE = await aesNoPad(await hash2B(user, uKeySalt), new Uint8Array(16), fileKey, true);
  const O = concat(await hash2B(owner, oValidation, U), oValidation, oKeySalt);
  const OE = await aesNoPad(await hash2B(owner, oKeySalt, U), new Uint8Array(16), fileKey, true);
  const permBlock = new Uint8Array(16);
  new DataView(permBlock.buffer).setInt32(0, P, true);
  permBlock.set([0xff, 0xff, 0xff, 0xff, 0x54, 0x61, 0x64, 0x62], 4);
  permBlock.set(random(4), 12);
  const Perms = await aesNoPad(fileKey, new Uint8Array(16), permBlock, true);

  for (const [ref, object] of [...context.enumerateIndirectObjects()]) {
    await mapObject(PDFLib, context, ref, object, bytes => aesEncryptData(fileKey, bytes));
    if (object instanceof PDFStream) {
      if (object.dict.get(PDFName.of('Type')) === PDFName.of('XRef')) continue;
      if (object.updateDict) object.updateDict();
      const encrypted = await aesEncryptData(fileKey, object.getContents());
      context.assign(ref, rawStreamFrom(PDFLib, object, encrypted));
    }
  }
  const crypt = context.obj({ CFM: 'AESV3', AuthEvent: 'DocOpen', Length: 32 });
  const encryption = context.obj({ Filter: 'Standard', V: 5, R: 6, Length: 256, P, StmF: 'StdCF', StrF: 'StdCF', CF: { StdCF: crypt } });
  for (const [key, value] of [['O', O], ['U', U], ['OE', OE], ['UE', UE], ['Perms', Perms]]) encryption.set(PDFName.of(key), PDFHexString.of(toHex(value)));
  encryption.set(PDFName.of('EncryptMetadata'), PDFBool.True);
  context.trailerInfo.Encrypt = context.register(encryption);
  const id = PDFHexString.of(toHex(random(16)));
  context.trailerInfo.ID = context.obj([id, id]);
  return doc.save({ useObjectStreams: false });
}

// ---------- unlock ----------
export async function isEncrypted(PDFLib, bytes) {
  const { context } = await readLocked(PDFLib, bytes);
  return !!context.lookup(context.trailerInfo.Encrypt);
}
export async function unlockDocument(PDFLib, bytes, password = '') {
  try { return await unlockInner(PDFLib, bytes, password); }
  catch (error) {
    if (/password|not password protected|cannot be unlocked|protection type/i.test(error.message)) throw error;
    throw Error('This kind of protected file cannot be unlocked in the browser yet.');
  }
}
// Most programs pack the objects of a PDF in compressed "object streams". In a locked file those are encrypted
// as well, so pdf-lib cannot read them while it opens the file. This reader sets them aside until the key is known.
async function readLocked(PDFLib, bytes) {
  const { PDFParser, PDFName, PDFNumber, PDFRawStream, ParseSpeeds } = PDFLib;
  const packed = [], order = new Map(), openLengths = [];
  let step = 0;
  class LockedParser extends PDFParser {
    async parseIndirectObject() {
      const ref = this.parseIndirectObjectHeader();
      this.skipWhitespaceAndComments();
      const object = this.parseObject();
      this.skipWhitespaceAndComments();
      this.matchKeyword([...text.encode('endobj')]);
      const type = object instanceof PDFRawStream ? nameOf(PDFLib, object.dict, 'Type') : '';
      if (type === 'XRef') {
        // A file made for fast web view has two of these, and only one of them has to name the protection.
        const before = this.context.trailerInfo;
        PDFLib.PDFXRefStreamParser.forStream(object).parseIntoContext();
        const now = this.context.trailerInfo;
        for (const key of ['Root', 'Encrypt', 'Info', 'ID']) now[key] ||= before[key];
      }
      else if (type === 'ObjStm') packed.push({ ref, object, step: ++step });
      else { this.context.assign(ref, object); order.set(ref.tag, ++step); }
      return ref;
    }
    parseDictOrStream() {
      const object = super.parseDictOrStream();
      // When the length is stored elsewhere, pdf-lib looks for the end itself and can drop a last byte that looks like a line break.
      if (object instanceof PDFRawStream && !(object.dict.get(PDFName.of('Length')) instanceof PDFNumber)) {
        let end = this.bytes.offset() - 'endstream'.length;
        if (bytes[end - 1] === 10) end -= bytes[end - 2] === 13 ? 2 : 1;
        else if (bytes[end - 1] === 13) end--;
        openLengths.push({ object, start: end - object.contents.length, found: object.contents.length });
      }
      return object;
    }
    maybeRecoverRoot() {} // Done below: the root may be inside a packed stream.
  }
  const parser = new LockedParser(bytes, ParseSpeeds.Fast);
  const context = await parser.parseDocument();
  const fixLength = ({ object, start, found }) => {
    const length = object.dict.lookup(PDFName.of('Length'));
    const extra = length instanceof PDFNumber ? length.asNumber() - found : 0;
    if (extra === 1 || extra === 2) object.contents = bytes.slice(start, start + found + extra);
  };
  // Opens the packed streams. Returns the objects that came out of them: their text is not encrypted a second time.
  const unpack = async decrypt => {
    const free = new Set(), packs = new Set(packed.map(({ object }) => object));
    openLengths.filter(({ object }) => packs.has(object)).forEach(fixLength);
    for (const { ref, object, step: at } of packed) {
      const plain = rawStreamFrom(PDFLib, object, await decrypt(ref, object));
      const assign = context.assign;
      // A later change of the same object in the file wins, wherever it was saved.
      context.assign = (inner, value) => {
        if ((order.get(inner.tag) ?? 0) > at) return;
        assign.call(context, inner, value); order.set(inner.tag, at); free.add(inner.tag);
      };
      try { await PDFLib.PDFObjectStreamParser.forStream(plain).parseIntoContext(); }
      finally { delete context.assign; }
    }
    openLengths.filter(({ object }) => !packs.has(object)).forEach(fixLength);
    PDFParser.prototype.maybeRecoverRoot.call(parser);
    return free;
  };
  return { context, unpack, packed: packed.length > 0 };
}
// The same password can be stored in more than one way when it has letters such as é or ü.
function passwordForms(password, revision) {
  const typed = password || '', forms = [];
  if (revision >= 5) forms.push(passwordBytes(typed.normalize('NFKC')));
  else if ([...typed].every(letter => letter.codePointAt(0) < 256)) forms.push(Uint8Array.from(typed, letter => letter.charCodeAt(0)));
  forms.push(passwordBytes(typed));
  return forms.filter((form, i) => forms.findIndex(other => toHex(other) === toHex(form)) === i);
}
async function unlockInner(PDFLib, bytes, password) {
  const { PDFName, PDFArray, PDFDict, PDFStream, PDFRawStream } = PDFLib;
  let locked;
  try { locked = await readLocked(PDFLib, bytes); }
  catch { throw Error('This kind of protected file cannot be unlocked in the browser yet.'); }
  const { context } = locked;
  const encryptRef = context.trailerInfo.Encrypt;
  const encryption = encryptRef && context.lookup(encryptRef);
  if (!encryption) throw Error('This PDF is not password protected.');
  const num = key => encryption.lookup(PDFName.of(key))?.asNumber?.();
  const str = key => encryption.lookup(PDFName.of(key))?.asBytes?.();
  if (nameOf(PDFLib, encryption, 'Filter') !== 'Standard') throw Error('This PDF uses a protection type that cannot be unlocked here.');
  const V = num('V') ?? 0, R = num('R') ?? 2, P = num('P') | 0;
  const O = str('O'), U = str('U');
  const metadata = encryption.lookup(PDFName.of('EncryptMetadata'))?.asBoolean?.() !== false;
  const ids = context.lookup(context.trailerInfo.ID);
  const id0 = ids?.lookup?.(0)?.asBytes?.() ?? new Uint8Array(0);
  const none = new Uint8Array(0);
  const newKey = async pw => {
    const hashFor = (salt, extra) => (R === 5 ? sha('SHA-256', concat(pw, salt, extra)) : hash2B(pw, salt, extra));
    if (toHex(await hashFor(U.slice(32, 40), none)) === toHex(U.slice(0, 32))) return aesNoPad(await hashFor(U.slice(40, 48), none), new Uint8Array(16), str('UE').slice(0, 32), false);
    const user = U.slice(0, 48);
    if (toHex(await hashFor(O.slice(32, 40), user)) === toHex(O.slice(0, 32))) return aesNoPad(await hashFor(O.slice(40, 48), user), new Uint8Array(16), str('OE').slice(0, 32), false);
  };
  const oldKey = (pw, keyLength, ownerPart) => {
    const pad = concat(pw, PAD).slice(0, 32), ownerEntry = O.slice(0, 32);
    const keyFrom = userPad => {
      const pBytes = new Uint8Array(4); new DataView(pBytes.buffer).setInt32(0, P, true);
      let digest = md5(concat(userPad, ownerEntry, pBytes, id0, R >= 4 && !metadata ? new Uint8Array(4).fill(255) : none));
      if (R >= 3) for (let i = 0; i < 50; i++) digest = md5(digest.slice(0, keyLength));
      return digest.slice(0, keyLength);
    };
    const userMatches = key => {
      if (R === 2) return toHex(rc4(key, PAD)) === toHex(U.slice(0, 32));
      let check = md5(concat(PAD, id0));
      for (let i = 0; i < 20; i++) check = rc4(key.map(byte => byte ^ i), check);
      return toHex(check) === toHex(U.slice(0, 16));
    };
    const asUser = keyFrom(pad);
    if (userMatches(asUser)) return asUser;
    let ownerKey = md5(pad);
    if (R >= 3) for (let i = 0; i < 50; i++) ownerKey = md5(ownerKey.slice(0, ownerPart));
    ownerKey = ownerKey.slice(0, keyLength);
    let userPad = ownerEntry;
    if (R === 2) userPad = rc4(ownerKey, userPad);
    else for (let i = 19; i >= 0; i--) userPad = rc4(ownerKey.map(byte => byte ^ i), userPad);
    const asOwner = keyFrom(userPad);
    if (userMatches(asOwner)) return asOwner;
  };
  // The key length is normally given in bits. Some programs give bytes, and some leave it out for AES-128.
  const stated = num('Length'), keyLengths = new Set();
  if (R === 2) keyLengths.add(5);
  else {
    if (stated) keyLengths.add(Math.min(16, Math.max(5, stated < 40 ? stated : stated >> 3)));
    keyLengths.add(V >= 4 ? 16 : 5);
  }
  let fileKey;
  for (const pw of passwordForms(password, R)) {
    if (R >= 5) fileKey ||= await newKey(pw);
    else for (const keyLength of keyLengths) fileKey ||= oldKey(pw, keyLength, 16) || oldKey(pw, keyLength, keyLength); // Programs differ in the owner password of short keys.
  }
  if (!fileKey) throw Error('Incorrect password.');

  const filters = encryption.lookup(PDFName.of('CF'));
  const methodNamed = name => {
    if (!name || name === 'Identity') return 'None';
    const how = nameOf(PDFLib, filters?.lookup?.(PDFName.of(name)), 'CFM') || 'None';
    if (!['None', 'V2', 'AESV2', 'AESV3'].includes(how)) throw Error('This PDF uses a protection type that cannot be unlocked here.');
    return how;
  };
  const method = kind => (V < 4 ? 'V2' : methodNamed(nameOf(PDFLib, encryption, kind)));
  const decryptWith = async (how, ref, data) => {
    if (how === 'None') return data;
    if (how === 'AESV3') return aesDecryptData(fileKey, data);
    const tail = new Uint8Array([ref.objectNumber & 255, (ref.objectNumber >> 8) & 255, (ref.objectNumber >> 16) & 255, ref.generationNumber & 255, (ref.generationNumber >> 8) & 255]);
    const aes = how === 'AESV2';
    const objectKey = md5(concat(fileKey, tail, aes ? text.encode('sAlT') : none)).slice(0, Math.min(fileKey.length + 5, 16));
    return aes ? aesDecryptData(objectKey, data) : rc4(objectKey, data);
  };
  const stringMethod = method('StrF'), streamMethod = method('StmF');
  const fileMethod = V >= 4 && encryption.has(PDFName.of('EFF')) ? method('EFF') : streamMethod;
  // A stream can name its own protection with a "Crypt" filter. Returns that name and takes the filter out, as it has no meaning in an open file.
  const takeCryptFilter = dict => {
    const filterKey = PDFName.of('Filter'), parmsKey = PDFName.of('DecodeParms');
    const filter = dict.lookup(filterKey), parms = dict.lookup(parmsKey);
    const list = filter instanceof PDFArray ? filter.asArray().map(item => context.lookup(item)) : filter ? [filter] : [];
    const at = list.indexOf(PDFName.of('Crypt'));
    if (at < 0) return undefined;
    const own = parms instanceof PDFArray ? (at < parms.size() ? parms.lookup(at) : undefined) : parms;
    if (list.length === 1) { dict.delete(filterKey); dict.delete(parmsKey); }
    else {
      dict.set(filterKey, context.obj(list.filter((_, i) => i !== at)));
      if (parms instanceof PDFArray) dict.set(parmsKey, context.obj(parms.asArray().filter((_, i) => i !== at)));
    }
    return (own instanceof PDFDict && nameOf(PDFLib, own, 'Name')) || 'Identity';
  };
  const openStream = (ref, object) => {
    const type = nameOf(PDFLib, object.dict, 'Type');
    const named = takeCryptFilter(object.dict);
    const how = named !== undefined ? methodNamed(named) : type === 'Metadata' && !metadata ? 'None' : type === 'EmbeddedFile' ? fileMethod : streamMethod;
    return decryptWith(how, ref, object instanceof PDFRawStream ? object.contents : object.getContents());
  };
  const free = await locked.unpack(openStream);
  for (const [ref, object] of [...context.enumerateIndirectObjects()]) {
    if (ref.tag === encryptRef.tag || free.has(ref.tag)) continue;
    await mapObject(PDFLib, context, ref, object, data => decryptWith(stringMethod, ref, data));
    if (object instanceof PDFStream) context.assign(ref, rawStreamFrom(PDFLib, object, await openStream(ref, object)));
  }
  context.delete(encryptRef);
  delete context.trailerInfo.Encrypt;
  const doc = new PDFLib.PDFDocument(context, false, false);
  return doc.save({ useObjectStreams: locked.packed });
}
