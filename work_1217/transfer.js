// CMVIDEO v1. LE header length and CRC32, UTF-8 JSON, then the unmodified media blocks.
// CRC32 detects accidental damage. It does not authenticate the person sending the file.
(() => {
  'use strict';
  const MiB = 1024 * 1024;
  const MAGIC = 'CMVIDEO\x01', PREFIX = 16, MAX_HEAD = MiB, MAX_FILE = 200 * MiB;
  const MAX_TOTAL = 256 * MiB, MAX_COUNT = 64;
  const enc = new TextEncoder();
  const fail = message => { throw new Error(message); };
  const plain = o => !!o && typeof o === 'object' &&
    (Object.getPrototypeOf(o) === Object.prototype || Object.getPrototypeOf(o) === null);
  const uint = n => Number.isInteger(n) && n >= 0 && n <= 0xffffffff;
  const banned = new Set(['__proto__','prototype','constructor','__defineGetter__','__defineSetter__',
    '__lookupGetter__','__lookupSetter__']);
  const link = /(?:\b(?:https?|ftps?|file|blob|data|javascript|vbscript|filesystem|content|intent):|^\s*[\\/]{2})/i;
  function checkDoc(doc) {
    if (!plain(doc)) fail('剪辑稿需要是普通数据对象。');
    let budget = 50000;
    function visit(v, depth) {
      if (depth > 32 || --budget < 0) fail('剪辑稿内容过多或嵌套过深。');
      if (v === null || typeof v === 'boolean' || Number.isFinite(v)) return;
      if (typeof v === 'string') {
        if (v.length > MAX_HEAD) fail('单条文字过长。');
        if (link.test(v.replace(/[\u0000-\u001f]/g, ''))) fail('工程中不能保存链接，请直接附上本机素材。');
        return;
      }
      const array = Array.isArray(v);
      if (!array && !plain(v)) fail('剪辑稿包含无法保存的数据。');
      if (array && v.length > budget) fail('剪辑稿中的列表过长。');
      const keys = Object.keys(v);
      if (array && keys.length !== v.length) fail('剪辑稿中的列表不完整。');
      for (const key of keys) {
        if (banned.has(key) || key.length > 256 || /[\x00-\x1f]/.test(key) || link.test(key))
          fail('剪辑稿包含不安全的字段名。');
        const d = Object.getOwnPropertyDescriptor(v, key);
        if (!d || !('value' in d)) fail('剪辑稿包含不支持的动态字段。');
        visit(d.value, depth+1);
      }
    }
    visit(doc, 0);
  }

  const crcTable = Uint32Array.from({ length: 256 }, (_, n) => {
    for (let i = 0; i < 8; i++) n = n & 1 ? (n >>> 1) ^ 0xedb88320 : n >>> 1;
    return n;
  });
  function crc32(bytes, seed = 0) {
    let n = ~seed;
    for (let i = 0; i < bytes.length; i++) n = crcTable[(n ^ bytes[i]) & 255] ^ (n >>> 8);
    return ~n >>> 0;
  }
  async function read(blob, start, end) {
    let buf;
    try { buf = new Uint8Array(await blob.slice(start, end).arrayBuffer()); }
    catch { fail('文件读取失败，请将文件完整保存到本机后重试。'); }
    if (buf.length !== end - start) fail('文件不完整，请重新传输。');
    return buf;
  }
  const formats = new Map([
    ['image/jpeg', 'jpg jpeg jfif jpe'], ['image/png', 'png apng'], ['image/webp', 'webp'],
    ['image/gif', 'gif'], ['image/avif', 'avif'], ['image/heic', 'heic heif'], ['image/heif', 'heif heic'],
    ['video/mp4', 'mp4 m4v mov'], ['video/quicktime', 'mov mp4'], ['video/webm', 'webm'],
    ['video/3gpp', '3gp 3gpp'], ['video/ogg', 'ogv ogg'],
    ['audio/wav', 'wav wave'], ['audio/mpeg', 'mp3'], ['audio/aac', 'aac'],
    ['audio/mp4', 'm4a mp4 m4b aac'], ['audio/ogg', 'ogg opus oga'],
    ['audio/webm', 'webm weba'], ['audio/flac', 'flac']
  ].map(([type, names]) => [type, names.split(' ')]));
  const aliases = new Map([['image/jpg','image/jpeg'],['image/pjpeg','image/jpeg'],
    ['audio/x-wav','audio/wav'],['audio/wave','audio/wav'],['audio/x-m4a','audio/mp4'],
    ['audio/mp3','audio/mpeg'],['audio/x-flac','audio/flac'],['video/x-m4v','video/mp4']]);
  function checkName(name, type) {
    if (typeof name !== 'string' || !name || name.length > 255 || name !== name.trim() ||
      /[<>:"/\\|?*\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]|^\.|\.$/.test(name) ||
      /^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i.test(name) ||
      /\.(?:exe|bat|cmd|scr|msi|com|dll|ps1|vbs|js|mjs|svg|html?|hta|lnk|url|sh|jar|apk)(?:\.|$)/i.test(name))
      fail('素材文件名不安全，请改名后重试。');
    if (!formats.has(type) || (name.includes('.') && !formats.get(type).includes(name.split('.').pop().toLowerCase())))
      fail('素材类型或扩展名不受支持，请使用常见的照片、视频或音频格式。');
  }
  function checkSignature(b, type) {
    const prefix = String.fromCharCode(...b.subarray(0, 128));
    const boxSize = b.length >= 4 ? new DataView(b.buffer, b.byteOffset, 4).getUint32(0) : 0;
    const box = boxSize >= 16 && boxSize <= b.length && boxSize % 4 === 0 && prefix.startsWith('ftyp', 4);
    switch (type) {
      case 'image/jpeg': return b.length >= 4 && prefix.startsWith('\xff\xd8\xff');
      case 'image/png': return prefix.startsWith('\x89PNG\r\n\x1a\n') && prefix.startsWith('IHDR', 12);
      case 'image/webp': return prefix.startsWith('RIFF') && prefix.startsWith('WEBPVP8', 8);
      case 'image/gif': return /^GIF8[79]a/.test(prefix) && b.length >= 13;
      case 'image/avif': return box && /avi[fs]/.test(prefix.slice(8));
      case 'image/heif': case 'image/heic': return box && /heic|heix|hevc|hevx|mif1|msf1/.test(prefix.slice(8));
      case 'audio/mp4': case 'video/mp4': case 'video/quicktime': case 'video/3gpp':
        return box && /^(?:iso.|mp4.|M4[AVB] |qt  |avc1|3g..|dash|MSNV|mp71|F4[AV] )/.test(prefix.slice(8));
      case 'audio/webm': case 'video/webm': return prefix.startsWith('\x1a\x45\xdf\xa3') && prefix.includes('webm');
      case 'audio/ogg': case 'video/ogg': return prefix.startsWith('OggS\x00') && b.length >= 27;
      case 'audio/wav': return prefix.startsWith('RIFF') && prefix.startsWith('WAVE', 8) && b.length >= 44;
      case 'audio/flac': return prefix.startsWith('fLaC') && b.length >= 42;
      case 'audio/mpeg': case 'audio/aac':
        return b.length >= 10 && (prefix.startsWith('ID3') || (b[0] === 255 && (b[1] & 0xe0) === 0xe0 && b[1] !== 0xd8));
      default: return false;
    }
  }
  async function checksum(blob, type) {
    let crc = 0;
    for (let at = 0; at < blob.size; at += MiB) {
      const bytes = await read(blob, at, Math.min(at+MiB, blob.size));
      if (!at && !checkSignature(bytes, type)) fail('素材内容与文件格式不符，请替换素材。');
      crc = crc32(bytes, crc);
    }
    return crc;
  }
  function checkList(files) {
    if (!Array.isArray(files) || files.length > MAX_COUNT) fail('每个工程最多携带 64 个素材。');
    let total = 0;
    for (const entry of files) {
      if (!plain(entry) || Object.keys(entry).length !== 5 || !uint(entry.crc32) ||
        !Number.isSafeInteger(entry.lastModified) || Math.abs(entry.lastModified) > 8640000000000000)
        fail('工程的素材目录损坏。');
      checkName(entry.name, entry.type);
      if (!uint(entry.size) || !entry.size || entry.size > MAX_FILE) fail('素材不能为空，单个文件不能超过 200 MiB。');
      total += entry.size;
      if (total > MAX_TOTAL) fail('工程素材合计不能超过 256 MiB，请分批导出。');
    }
    return total;
  }
  function encode(header) {
    const bytes = enc.encode(JSON.stringify(header));
    if (bytes.length > MAX_HEAD) fail('工程描述超过 1 MiB，请精简剪辑稿。');
    return bytes;
  }
  window.packStudio = async (doc, files) => {
    checkDoc(doc);
    if (!Array.isArray(files) || files.length > MAX_COUNT) fail('每个工程最多携带 64 个素材。');
    const blobs = Array.from(files);
    const entries = blobs.map((f, i) => {
      if (!(f instanceof Blob)) fail('请选择本机媒体文件。');
      const mime = f.type.toLowerCase().split(';')[0].trim();
      const type = aliases.get(mime) || mime;
      if (!formats.has(type)) fail('不支持该素材类型，请换用 JPG、PNG、MP4 或常用音频。');
      const name = f.name || ('素材-' + (i+1) + '.' + formats.get(type)[0]);
      return { name, type, size: f.size, lastModified: f.lastModified ?? 0, crc32: 0 };
    });
    checkList(entries);
    // Snapshot the document before any awaits so edits during export cannot change this package.
    const snapshot = JSON.parse(JSON.stringify(doc));
    checkDoc(snapshot);
    const header = { doc: snapshot, files: entries };
    encode(header);
    for (let i = 0; i < blobs.length; i++) entries[i].crc32 = await checksum(blobs[i], entries[i].type);
    const json = encode(header);
    const prefix = new Uint8Array(PREFIX), view = new DataView(prefix.buffer);
    prefix.set(enc.encode(MAGIC));
    view.setUint32(8, json.length, true);
    view.setUint32(12, crc32(json), true);
    return new Blob([prefix, json, ...blobs], { type: 'application/octet-stream' });
  };
  window.unpackStudio = async file => {
    if (!(file instanceof Blob) || file.size < PREFIX) fail('请选择完整的 .cmvideo 工程文件。');
    if (file.size > PREFIX + MAX_HEAD + MAX_TOTAL) fail('工程文件过大，无法打开。');
    const prefix = await read(file, 0, PREFIX);
    if (String.fromCharCode(...prefix.subarray(0, 8)) !== MAGIC) fail('工程文件格式或版本不受支持。');
    const view = new DataView(prefix.buffer);
    const len = view.getUint32(8, true);
    if (!len || len > MAX_HEAD || PREFIX + len > file.size) fail('工程描述长度无效或文件不完整。');
    const bytes = await read(file, PREFIX, PREFIX + len);
    if (crc32(bytes) !== view.getUint32(12, true)) fail('工程描述校验失败，请重新传输。');
    let header, text;
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      header = JSON.parse(text);
    } catch { fail('工程描述不是有效的 UTF-8 JSON。'); }
    if (!plain(header) || Object.keys(header).length !== 2) fail('工程描述结构错误。');
    checkDoc(header.doc);
    const size = checkList(header.files);
    let pos = PREFIX + len;
    if (pos + size !== file.size) fail('素材长度与工程记录不符，请重新传输。');
    if (JSON.stringify(header) !== text) fail('工程描述的编码不规范或含有重复字段。');
    const files = [];
    for (const e of header.files) {
      const blob = file.slice(pos, pos+e.size, e.type);
      if (await checksum(blob, e.type) !== e.crc32) fail('素材校验失败，请重新传输工程。');
      files.push(new File([blob], e.name, { type: e.type, lastModified: e.lastModified }));
      pos += e.size;
    }
    return { doc: header.doc, files };
  };
})();
