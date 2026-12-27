use crate::world::{Proof, Settings, World};
use bytes::Bytes;
use reqwest::StatusCode;
use std::time::Duration;
use uuid::Uuid;

const OFFICE: &str = "office_unreadable";
const LOCKED: &[u8] = include_bytes!("../fixtures/locked.pdf");
const NOT_A_PDF: &[u8] = b"PK\x03\x04 this is a spreadsheet, not a PDF";
const LIMIT: Duration = Duration::from_secs(60);
const LONG_ENOUGH_TO_RETRY: Duration = Duration::from_secs(8);

#[tokio::test(flavor = "multi_thread")]
async fn input_that_cannot_be_read_fails_once_with_its_reason() -> Proof {
    let world = World::open("unreadable").await?;
    let service = world.start("only", Settings::default()).await?;
    let desk = world.desk(&service, OFFICE);
    let cases = [("locked.pdf", LOCKED, "encrypted"), ("table.xlsx", NOT_A_PDF, "unreadable"), ("empty.pdf", &[][..], "unreadable")];
    let mut sent = Vec::new();
    for (name, bytes, failure) in cases {
        let document = Uuid::new_v4();
        desk.send(Uuid::new_v4(), document, name, Bytes::from_static(bytes)).await?;
        sent.push((document, name, failure));
    }
    world.until_settled(sent.len(), LIMIT).await?;
    tokio::time::sleep(LONG_ENOUGH_TO_RETRY).await;
    let rows = world.documents().await?;
    for (document, name, failure) in sent {
        let row = rows.iter().find(|row| row.id == document).ok_or("a failed document lost its row")?;
        assert_eq!((row.failed.as_deref(), row.waiting.as_deref(), row.claim, row.active), (Some(failure), None, 1, false), "{name} failed once, for good");
        let (status, seen) = desk.seen(document).await?;
        assert_eq!(
            (status, seen.pointer("/state"), seen.pointer("/reason")),
            (StatusCode::OK, Some(&"failed".into()), Some(&failure.into())),
            "{name} as a reader sees it"
        );
        world.note(name, failure)?;
    }
    assert!(world.in_flight().await?.is_empty(), "no lease is left");
    assert_eq!(world.count("files.page").await?, 0, "no page text is kept for unreadable input");
    world.index_shows_exactly(&rows).await?;
    let told = world.until_told(LIMIT).await?;
    world.heard_every_last_revision(&told)?;
    world.close().await
}
