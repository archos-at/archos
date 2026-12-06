const ascii = (text: string) => [...text].map((char) => char.charCodeAt(0))

const padded = (head: number[], length = 64): Uint8Array => {
  const bytes = new Uint8Array(length)
  bytes.set(head)
  return bytes
}

export const PHOTO_BYTES = {
  jpeg: padded([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, ...ascii('JFIF'), 0]),
  png: Uint8Array.from(
    Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64')
  ),
  webp: padded([...ascii('RIFF'), 0x24, 0, 0, 0, ...ascii('WEBPVP8 ')]),
  heic: padded([0, 0, 0, 0x18, ...ascii('ftypheic'), 0, 0, 0, 0, ...ascii('mif1heic')]),
  gif: padded(ascii('GIF89a')),
  text: padded(ascii('a note, not a photo')),
}

/** A JPEG of `length` bytes: the header, then zeros. */
export const jpegOf = (length: number): Uint8Array => padded([...PHOTO_BYTES.jpeg.subarray(0, 11)], length)
