use crate::pdf::{Sheet, document};
use crate::today;
use futures::stream::{self, StreamExt};
use memory::Room;
use reader::{Pdf, Raster};
use std::sync::Arc;
use std::time::Duration;
use tokio::sync::Semaphore;

pub type Failure = Box<dyn std::error::Error + Send + Sync>;

pub const FILES_AT_ONCE: usize = 8;
pub const PAGES_AT_ONCE: usize = 32;
pub const READ_LONG_SIDE: u32 = 2048;
pub const LOOK_LONG_SIDE: u32 = 1024;
pub const ANSWERING: Duration = Duration::from_millis(500);
const READ_QUALITY: u8 = 85;
const LOOK_QUALITY: u8 = 80;
const HELD_PER_SENT_BYTE: u64 = 4;
const A0: (f32, f32) = (2384.0, 3370.0);
const A4: (f32, f32) = (595.0, 842.0);
const COLOUR_SCAN: (u32, u32) = (9_900, 14_000);
const BILEVEL_SCAN: (u32, u32) = (9_933, 14_043);
const OFFICE_SCAN: (u32, u32) = (1_654, 2_339);
const CAD_SEGMENTS: usize = 300_000;
const TEXT_LINES: usize = 24;

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Read {
    pub documents: usize,
    pub pages: usize,
}

pub fn colour_scan() -> Result<Sheet, Failure> {
    Ok(Sheet::scan(COLOUR_SCAN, A0, true)?)
}

pub fn bilevel_scan() -> Result<Sheet, Failure> {
    Ok(Sheet::bilevel_scan(BILEVEL_SCAN, A0)?)
}

pub fn cad_drawing() -> Sheet {
    Sheet::lines(CAD_SEGMENTS, A0)
}

pub fn office_documents(count: usize) -> Result<Vec<Vec<u8>>, Failure> {
    let scan = Sheet::scan(OFFICE_SCAN, A4, true)?;
    let mut sheets = vec![scan; PAGES_AT_ONCE / 4];
    sheets.resize(PAGES_AT_ONCE, Sheet::text(TEXT_LINES));
    (0..count).map(|_| Ok(document(&sheets)?)).collect()
}

pub fn mix() -> Result<Vec<Vec<u8>>, Failure> {
    let mut documents = Vec::with_capacity(FILES_AT_ONCE);
    for heavy in [colour_scan()?, bilevel_scan()?, cad_drawing()] {
        let mut sheets = vec![heavy];
        sheets.resize(PAGES_AT_ONCE, Sheet::text(TEXT_LINES));
        documents.push(document(&sheets)?);
    }
    documents.extend(office_documents(FILES_AT_ONCE - documents.len())?);
    Ok(documents)
}

pub async fn read_together(room: &Room, documents: Vec<Vec<u8>>, answering: Duration) -> Result<Read, Failure> {
    let read: Vec<Result<usize, Failure>> =
        stream::iter(documents).map(|bytes| read_document(room, bytes, answering)).buffer_unordered(FILES_AT_ONCE).collect().await;
    counted(read)
}

pub async fn read_as_today(drawing_at_once: usize, documents: Vec<Vec<u8>>, answering: Duration) -> Result<Read, Failure> {
    let turns = Arc::new(Semaphore::new(drawing_at_once));
    let read: Vec<Result<usize, Failure>> =
        stream::iter(documents).map(|bytes| read_document_as_today(&turns, bytes, answering)).buffer_unordered(FILES_AT_ONCE).collect().await;
    counted(read)
}

fn counted(read: Vec<Result<usize, Failure>>) -> Result<Read, Failure> {
    let mut together = Read::default();
    for pages in read {
        together.documents += 1;
        together.pages += pages?;
    }
    Ok(together)
}

struct Shared(Arc<Vec<u8>>);

impl AsRef<[u8]> for Shared {
    fn as_ref(&self) -> &[u8] {
        self.0.as_slice()
    }
}

async fn read_document_as_today(turns: &Arc<Semaphore>, bytes: Vec<u8>, answering: Duration) -> Result<usize, Failure> {
    let bytes = Arc::new(bytes);
    let reading = Shared(Arc::clone(&bytes));
    let pages = tokio::task::spawn_blocking(move || Pdf::open(reading).map(|pdf| pdf.pages().len())).await??;
    let pdf = Arc::new(today::parsed(bytes)?);
    let count = u32::try_from(pdf.pages().len())?;
    let drawn: Vec<Result<(), Failure>> = stream::iter(1..=count)
        .map(|number| draw_and_hold_as_today(turns, Arc::clone(&pdf), number, answering))
        .buffer_unordered(PAGES_AT_ONCE)
        .collect()
        .await;
    for page in drawn {
        page?;
    }
    Ok(pages)
}

async fn draw_and_hold_as_today(turns: &Arc<Semaphore>, pdf: Arc<hayro::hayro_syntax::Pdf>, number: u32, answering: Duration) -> Result<(), Failure> {
    let turn = Arc::clone(turns).acquire_owned().await?;
    let (look, read) = tokio::task::spawn_blocking(move || -> Result<(Vec<u8>, Vec<u8>), Failure> {
        let raster = today::drawn(&pdf, number, READ_LONG_SIDE)?;
        let sent = (today::jpeg(&today::fitted(&raster, LOOK_LONG_SIDE), LOOK_QUALITY)?, today::jpeg(&raster, READ_QUALITY)?);
        drop(turn);
        Ok(sent)
    })
    .await??;
    held_while_answered(look, read, answering).await
}

async fn read_document(room: &Room, bytes: Vec<u8>, answering: Duration) -> Result<usize, Failure> {
    let pdf = Arc::new(Pdf::open(bytes)?);
    let reading = Arc::clone(&pdf);
    let (pages, claim) = room.run(pdf.reading_bytes(), move || reading.pages()).await?;
    drop(claim);
    let drawn: Vec<Result<(), Failure>> = stream::iter(1..=pdf.page_count())
        .map(|number| draw_and_hold(room, Arc::clone(&pdf), number, answering))
        .buffer_unordered(PAGES_AT_ONCE)
        .collect()
        .await;
    for page in drawn {
        page?;
    }
    Ok(pages.len())
}

async fn draw_and_hold(room: &Room, pdf: Arc<Pdf>, number: u32, answering: Duration) -> Result<(), Failure> {
    let measuring = Arc::clone(&pdf);
    let (footprint, measured) = room.run(pdf.page_reading_bytes(number)?, move || measuring.footprint(number)).await?;
    drop(measured);
    let footprint = footprint?;
    let needs = footprint.drawing(READ_LONG_SIDE) + Raster::fitting_bytes(READ_LONG_SIDE, LOOK_LONG_SIDE);
    let (drawn, mut claim) = room
        .run(needs, move || -> Result<(Vec<u8>, Vec<u8>), Failure> {
            let raster = pdf.render_measured(number, &footprint, None, READ_LONG_SIDE)?;
            Ok((raster.fitted(LOOK_LONG_SIDE).jpeg(LOOK_QUALITY)?, raster.jpeg(READ_QUALITY)?))
        })
        .await?;
    let (look, read) = drawn?;
    claim.shrink_to(u64::try_from(look.len() + read.len())? * HELD_PER_SENT_BYTE);
    held_while_answered(look, read, answering).await?;
    drop(claim);
    Ok(())
}

async fn held_while_answered(look: Vec<u8>, read: Vec<u8>, answering: Duration) -> Result<(), Failure> {
    let sent = u64::try_from(look.len() + read.len())?;
    let request = vec![0_u8; usize::try_from(sent * (HELD_PER_SENT_BYTE - 1))?];
    tokio::time::sleep(answering).await;
    drop((request, look, read));
    Ok(())
}
