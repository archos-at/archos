use crate::storage::store::{Store, StoreError};
use bytes::Bytes;
use futures::channel::mpsc;
use futures::{SinkExt, Stream, StreamExt};
use std::io::{self, Write};
use std::mem;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use zip::result::ZipResult;
use zip::write::{SimpleFileOptions, StreamWriter};
use zip::{CompressionMethod, ZipWriter};

const PIECES_AHEAD: usize = 4;

pub(crate) const LARGEST_ENTRY: u64 = 0xFFFF_FFFE;

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Entry {
    pub(crate) path: String,
    pub(crate) key: String,
}

#[derive(Debug, Clone, Default)]
struct Written(Arc<Mutex<Vec<u8>>>);

impl Written {
    fn held(&self) -> MutexGuard<'_, Vec<u8>> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn taken(&self) -> Bytes {
        Bytes::from(mem::take(&mut *self.held()))
    }
}

impl Write for Written {
    fn write(&mut self, bytes: &[u8]) -> io::Result<usize> {
        self.held().extend_from_slice(bytes);
        Ok(bytes.len())
    }

    fn flush(&mut self) -> io::Result<()> {
        Ok(())
    }
}

fn stored() -> SimpleFileOptions {
    SimpleFileOptions::default().compression_method(CompressionMethod::Stored)
}

#[derive(Debug)]
struct Zipper {
    archive: ZipWriter<StreamWriter<Written>>,
    written: Written,
}

impl Zipper {
    fn new() -> Self {
        let written = Written::default();
        Self { archive: ZipWriter::new_stream(written.clone()), written }
    }

    fn directory(&mut self, path: &str) -> ZipResult<Bytes> {
        self.archive.add_directory(path, stored())?;
        Ok(self.written.taken())
    }

    fn file(&mut self, path: &str) -> ZipResult<Bytes> {
        self.archive.start_file(path, stored())?;
        Ok(self.written.taken())
    }

    fn data(&mut self, piece: &[u8]) -> io::Result<Bytes> {
        self.archive.write_all(piece)?;
        Ok(self.written.taken())
    }

    fn finish(self) -> ZipResult<Bytes> {
        self.archive.finish()?;
        Ok(self.written.taken())
    }
}

type Piece = Result<Bytes, io::Error>;

pub(crate) fn packed(store: Store, directories: Vec<String>, entries: Vec<Entry>) -> impl Stream<Item = Piece> + Send + 'static {
    let (mut out, packed) = mpsc::channel::<Piece>(PIECES_AHEAD);
    tokio::spawn(async move {
        if let Err(error) = pack(&store, &directories, &entries, &mut out).await {
            let _ = out.send(Err(error)).await;
        }
    });
    packed
}

async fn pack(store: &Store, directories: &[String], entries: &[Entry], out: &mut mpsc::Sender<Piece>) -> io::Result<()> {
    let mut zipper = Zipper::new();
    for directory in directories {
        out.send(Ok(zipper.directory(directory)?)).await.map_err(io::Error::other)?;
    }
    for entry in entries {
        out.send(Ok(zipper.file(&entry.path)?)).await.map_err(io::Error::other)?;
        let mut pieces = store.stream(&entry.key).await.map_err(|error| broken(&error))?.boxed();
        while let Some(piece) = pieces.next().await {
            let piece = piece.map_err(|error| broken(&StoreError::Objects(error)))?;
            out.send(Ok(zipper.data(&piece)?)).await.map_err(io::Error::other)?;
        }
    }
    out.send(Ok(zipper.finish()?)).await.map_err(io::Error::other)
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
        let mut zipper = Zipper::new();
        let archive = [zipper.directory("Pläne/leer")?, zipper.finish()?].concat();
        let mut read = zip::ZipArchive::new(Cursor::new(archive))?;
        assert_eq!(read.len(), 1);
        assert!(read.by_name("Pläne/leer/")?.is_dir());
        Ok(())
    }

    #[test]
    fn a_zip_holds_each_file_under_its_path_with_its_bytes() -> Result<(), Box<dyn std::error::Error>> {
        let files: [(&str, &[u8]); 3] = [("Pläne/EG.pdf", b"%PDF-1.4 ground floor"), ("leer.txt", b""), ("Pläne/OG.pdf", &[7; 70_000])];
        let mut zipper = Zipper::new();
        let mut archive = Vec::new();
        for (path, bytes) in files {
            archive.extend_from_slice(&zipper.file(path)?);
            for piece in bytes.chunks(4096) {
                let handed_on = zipper.data(piece)?;
                assert_eq!(handed_on, piece, "a piece is handed on as it comes, stored as it is");
                archive.extend_from_slice(&handed_on);
            }
        }
        archive.extend_from_slice(&zipper.finish()?);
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
