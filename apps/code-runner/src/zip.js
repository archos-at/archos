const LOCAL = 0x04034b50;
const CENTRAL = 0x02014b50;
const END = 0x06054b50;
const END_SIZE = 22;
const CENTRAL_SIZE = 46;
const MAX_COMMENT = 0xffff;
const OFFICE_FILE = /\.(?:pptx|pptm|potx|docx|docm|dotx|xlsx|xlsm|xltx)$/i;

function endOf(view) {
  const lowest = Math.max(0, view.byteLength - END_SIZE - MAX_COMMENT);
  for (let at = view.byteLength - END_SIZE; at >= lowest; at--) {
    if (view.getUint32(at, true) === END) return at;
  }
  return -1;
}

function centralEntries(view, start, count) {
  const entries = [];
  let at = start;
  for (let index = 0; index < count; index++) {
    if (at + CENTRAL_SIZE > view.byteLength || view.getUint32(at, true) !== CENTRAL) return null;
    const nameLength = view.getUint16(at + 28, true);
    const length = CENTRAL_SIZE + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
    const nameEnd = at + CENTRAL_SIZE + nameLength;
    entries.push({ at, length, offset: view.getUint32(at + 42, true), directory: view.getUint8(nameEnd - 1) === 0x2f && nameLength > 0 });
    at += length;
  }
  return entries;
}

export function isOfficeFile(path) {
  return OFFICE_FILE.test(path);
}

export function withoutDirectoryEntries(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const end = endOf(view);
  if (end < 0) return bytes;
  const count = view.getUint16(end + 10, true);
  const centralStart = view.getUint32(end + 16, true);
  if (count === 0xffff || centralStart === 0xffffffff) return bytes;
  const entries = centralEntries(view, centralStart, count);
  if (!entries || !entries.some((entry) => entry.directory)) return bytes;
  const byOffset = [...entries].sort((a, b) => a.offset - b.offset);
  const spans = new Map(byOffset.map((entry, index) => [entry, [entry.offset, byOffset[index + 1]?.offset ?? centralStart]]));
  const kept = entries.filter((entry) => !entry.directory);
  const parts = [];
  const offsets = new Map();
  let written = 0;
  for (const entry of kept) {
    const [from, to] = spans.get(entry);
    if (view.getUint32(from, true) !== LOCAL) return bytes;
    offsets.set(entry, written);
    parts.push(bytes.subarray(from, to));
    written += to - from;
  }
  const central = kept.map((entry) => {
    const copy = bytes.slice(entry.at, entry.at + entry.length);
    new DataView(copy.buffer).setUint32(42, offsets.get(entry), true);
    return copy;
  });
  const centralBytes = central.reduce((sum, part) => sum + part.byteLength, 0);
  const tail = bytes.slice(end);
  const tailView = new DataView(tail.buffer);
  tailView.setUint16(8, kept.length, true);
  tailView.setUint16(10, kept.length, true);
  tailView.setUint32(12, centralBytes, true);
  tailView.setUint32(16, written, true);
  const out = new Uint8Array(written + centralBytes + tail.byteLength);
  let at = 0;
  for (const part of [...parts, ...central, tail]) {
    out.set(part, at);
    at += part.byteLength;
  }
  return out;
}
