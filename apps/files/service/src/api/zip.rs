use crate::storage::store::{Store, StoreError};
use bytes::{BufMut, Bytes, BytesMut};
use futures::channel::mpsc;
use futures::{SinkExt, Stream, StreamExt};
use std::io;

const LOCAL: u32 = 0x0403_4b50;
const DESCRIPTOR: u32 = 0x0807_4b50;
const CENTRAL: u32 = 0x0201_4b50;
const END: u32 = 0x0605_4b50;
const END_64: u32 = 0x0606_4b50;
const LOCATOR_64: u32 = 0x0706_4b50;
const DESCRIBED_AFTER_AND_UTF8: u16 = 0x0808;
const PLAIN: u16 = 20;
const WIDE: u16 = 45;
const STORED: u16 = 0;
const FIRST_DAY: u16 = (1 << 5) | 1;
const WIDE_FIELD: u16 = 0x0001;
const NARROW: u64 = 0xFFFF_FFFF;
const FEW: u64 = 0xFFFF;
const PIECES_AHEAD: usize = 4;

pub(crate) const LARGEST_ENTRY: u64 = NARROW - 1;

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Entry {
    pub(crate) path: String,
    pub(crate) key: String,
}

#[derive(Debug, Default)]
pub(crate) struct Zipper {
    written: u64,
    central: BytesMut,
    entries: u64,
    open: Option<Open>,
}

#[derive(Debug)]
struct Open {
    path: String,
    at: u64,
    crc: crc32fast::Hasher,
    size: u64,
}

impl Zipper {
    pub(crate) fn begin(&mut self, path: &str) -> Bytes {
        let mut header = BytesMut::with_capacity(30 + path.len());
        header.put_u32_le(LOCAL);
        header.put_u16_le(PLAIN);
        header.put_u16_le(DESCRIBED_AFTER_AND_UTF8);
        header.put_u16_le(STORED);
        header.put_u16_le(0);
        header.put_u16_le(FIRST_DAY);
        header.put_bytes(0, 12);
        header.put_u16_le(path.len() as u16);
        header.put_u16_le(0);
        header.put_slice(path.as_bytes());
        self.open = Some(Open { path: path.to_owned(), at: self.written, crc: crc32fast::Hasher::new(), size: 0 });
        self.wrote(header.freeze())
    }

    pub(crate) fn data(&mut self, piece: Bytes) -> Bytes {
        if let Some(open) = self.open.as_mut() {
            open.crc.update(&piece);
            open.size += piece.len() as u64;
        }
        self.wrote(piece)
    }

    pub(crate) fn end(&mut self) -> Bytes {
        let Some(open) = self.open.take() else { return Bytes::new() };
        let crc = open.crc.finalize();
        let size = open.size.min(NARROW) as u32;
        let mut descriptor = BytesMut::with_capacity(16);
        descriptor.put_u32_le(DESCRIPTOR);
        descriptor.put_u32_le(crc);
        descriptor.put_u32_le(size);
        descriptor.put_u32_le(size);
        let far = open.at >= NARROW;
        let central = &mut self.central;
        central.put_u32_le(CENTRAL);
        central.put_u16_le(if far { WIDE } else { PLAIN });
        central.put_u16_le(if far { WIDE } else { PLAIN });
        central.put_u16_le(DESCRIBED_AFTER_AND_UTF8);
        central.put_u16_le(STORED);
        central.put_u16_le(0);
        central.put_u16_le(FIRST_DAY);
        central.put_u32_le(crc);
        central.put_u32_le(size);
        central.put_u32_le(size);
        central.put_u16_le(open.path.len() as u16);
        central.put_u16_le(if far { 12 } else { 0 });
        central.put_bytes(0, 10);
        central.put_u32_le(open.at.min(NARROW) as u32);
        central.put_slice(open.path.as_bytes());
        if far {
            central.put_u16_le(WIDE_FIELD);
            central.put_u16_le(8);
            central.put_u64_le(open.at);
        }
        self.entries += 1;
        self.wrote(descriptor.freeze())
    }

    pub(crate) fn finish(mut self) -> Bytes {
        let (at, size) = (self.written, self.central.len() as u64);
        let mut tail = std::mem::take(&mut self.central);
        let wide = self.entries >= FEW || at >= NARROW || size >= NARROW;
        if wide {
            let end_at = at + size;
            tail.put_u32_le(END_64);
            tail.put_u64_le(44);
            tail.put_u16_le(WIDE);
            tail.put_u16_le(WIDE);
            tail.put_bytes(0, 8);
            tail.put_u64_le(self.entries);
            tail.put_u64_le(self.entries);
            tail.put_u64_le(size);
            tail.put_u64_le(at);
            tail.put_u32_le(LOCATOR_64);
            tail.put_u32_le(0);
            tail.put_u64_le(end_at);
            tail.put_u32_le(1);
        }
        tail.put_u32_le(END);
        tail.put_bytes(0, 4);
        tail.put_u16_le(self.entries.min(FEW) as u16);
        tail.put_u16_le(self.entries.min(FEW) as u16);
        tail.put_u32_le(size.min(NARROW) as u32);
        tail.put_u32_le(at.min(NARROW) as u32);
        tail.put_u16_le(0);
        tail.freeze()
    }

    fn wrote(&mut self, bytes: Bytes) -> Bytes {
        self.written += bytes.len() as u64;
        bytes
    }
}

pub(crate) fn packed(store: Store, directories: Vec<String>, entries: Vec<Entry>) -> impl Stream<Item = Result<Bytes, io::Error>> + Send + 'static {
    let (mut out, packed) = mpsc::channel::<Result<Bytes, io::Error>>(PIECES_AHEAD);
    tokio::spawn(async move {
        let mut zipper = Zipper::default();
        for directory in directories {
            let mut folder = zipper.begin(&format!("{directory}/")).to_vec();
            folder.extend_from_slice(&zipper.end());
            if out.send(Ok(Bytes::from(folder))).await.is_err() {
                return;
            }
        }
        for entry in entries {
            let mut sent = out.send(Ok(zipper.begin(&entry.path))).await.is_ok();
            let mut pieces = match store.stream(&entry.key).await {
                Ok(pieces) => pieces.boxed(),
                Err(error) => {
                    let _ = out.send(Err(broken(&error))).await;
                    return;
                }
            };
            while sent && let Some(piece) = pieces.next().await {
                sent = match piece {
                    Ok(piece) => out.send(Ok(zipper.data(piece))).await.is_ok(),
                    Err(error) => {
                        let _ = out.send(Err(broken(&StoreError::Objects(error)))).await;
                        return;
                    }
                };
            }
            if !sent || out.send(Ok(zipper.end())).await.is_err() {
                return;
            }
        }
        let _ = out.send(Ok(zipper.finish())).await;
    });
    packed
}

fn broken(error: &StoreError) -> io::Error {
    tracing::warn!(%error, "a ZIP broke off while a file was packed");
    io::Error::other("a file could not be read while it was packed")
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{Cursor, Read};

    #[test]
    fn an_empty_folder_is_kept_as_a_directory_entry() -> Result<(), Box<dyn std::error::Error>> {
        let mut zipper = Zipper::default();
        let mut archive = zipper.begin("Pläne/leer/").to_vec();
        archive.extend_from_slice(&zipper.end());
        archive.extend_from_slice(&zipper.finish());
        let mut read = zip::ZipArchive::new(Cursor::new(archive))?;
        assert_eq!(read.len(), 1);
        assert!(read.by_index(0)?.is_dir());
        Ok(())
    }

    #[test]
    fn a_zip_holds_each_file_under_its_path_with_its_bytes() -> Result<(), Box<dyn std::error::Error>> {
        let files: [(&str, &[u8]); 3] = [("Pläne/EG.pdf", b"%PDF-1.4 ground floor"), ("leer.txt", b""), ("Pläne/OG.pdf", &[7; 70_000])];
        let mut zipper = Zipper::default();
        let mut archive = Vec::new();
        for (path, bytes) in files {
            archive.extend_from_slice(&zipper.begin(path));
            for piece in bytes.chunks(4096) {
                archive.extend_from_slice(&zipper.data(Bytes::copy_from_slice(piece)));
            }
            archive.extend_from_slice(&zipper.end());
        }
        archive.extend_from_slice(&zipper.finish());
        let mut read = zip::ZipArchive::new(Cursor::new(archive))?;
        assert_eq!(read.len(), 3);
        for (path, bytes) in files {
            let mut found = Vec::new();
            read.by_name(path)?.read_to_end(&mut found)?;
            assert_eq!(found, bytes, "{path}");
        }
        Ok(())
    }
}
