use reqwest::Method;
use serde_json::{Value, json};
use std::sync::atomic::Ordering;
use uuid::Uuid;

use crate::world::{Fallible, ONE_AT_A_TIME, PAGES, World, number_of, searchable};
use testing::pdf;

const OLDER_CUT: &str = "UPDATE files.document SET shown_cut = shown_cut - 1 WHERE id = $1 RETURNING shown_cut";
const READS_LOST: &str = "WITH lost AS (UPDATE files.page SET read = NULL WHERE file = (SELECT file FROM files.document WHERE id = $1) RETURNING number)
                          SELECT count(*) FROM lost";
const CUTS: &str = "SELECT shown_cut, recut_skipped FROM files.document WHERE id = $1";

type Cuts = (Option<i32>, Option<i32>);

async fn read(world: &World, scope: &str, name: &str) -> Fallible<(Uuid, Value)> {
    let (file, document) = (world.stored("application/pdf", pdf::of(&PAGES)).await?, Uuid::new_v4());
    world.declare(document, searchable(file, scope, name, json!({ "check": "off" }))).await?;
    Ok((document, world.settled(document, "searchable").await?))
}

async fn now(world: &World, document: Uuid) -> Fallible<Value> {
    Ok(world.answer(world.ask(Method::GET, &format!("/v1/documents/{document}"))).await?.1)
}

#[tokio::test(flavor = "multi_thread")]
async fn flow_passages_of_an_older_cut_are_cut_again_from_the_kept_reads_and_only_those() -> Fallible<()> {
    let _turn = ONE_AT_A_TIME.lock().await;
    let world = World::open().await?;
    let scope = format!("proj_{}", Uuid::new_v4().simple());
    let (outdated, read_outdated) = read(&world, &scope, "Alt geschnitten.pdf").await?;
    let (current, read_current) = read(&world, &scope, "Neu geschnitten.pdf").await?;
    let (unread, read_unread) = read(&world, &scope, "Ohne Seitenlesung.pdf").await?;
    let this_cut = i32::from(passages::CUT_VERSION);
    let passages = number_of(&read_outdated, "passages");
    world.passage_of_an_older_cut(&scope, outdated).await?;
    assert_eq!(world.points(&scope, outdated).await?, passages as u64 + 1, "the older cut left a passage the new cut does not make");
    world.passage_otherwise_cut(&scope, outdated).await?;
    let (asked, embedded) = (world.asked(), world.outside.embedded.load(Ordering::SeqCst));

    let lost: (i64,) = world.row(READS_LOST, unread).await?;
    assert_eq!(lost.0, 4, "every page of the document lost its kept read");
    for document in [unread, outdated] {
        let marked: (Option<i32>,) = world.row(OLDER_CUT, document).await?;
        assert_eq!(marked.0, Some(this_cut - 1));
    }

    world
        .until("the sweep cut the outdated document again and left the one without kept reads alone", async || {
            let (outdated, unread): (Cuts, Cuts) = (world.row(CUTS, outdated).await?, world.row(CUTS, unread).await?);
            Ok(outdated.0 == Some(this_cut) && unread.1 == Some(this_cut))
        })
        .await?;
    assert_eq!(world.points(&scope, outdated).await?, passages as u64, "the passage of the older cut is gone");
    assert_eq!(world.asked(), asked, "cutting again asks no model");
    assert_eq!(world.outside.embedded.load(Ordering::SeqCst), embedded + 1, "only the passage the older cut left otherwise is embedded again");
    let swept = now(&world, outdated).await?;
    assert_eq!((swept.get("state").and_then(Value::as_str), number_of(&swept, "passages")), (Some("searchable"), passages), "{swept}");
    assert!(number_of(&swept, "revision") > number_of(&read_outdated, "revision"), "the listener hears of the new passages: {swept}");

    for (document, before) in [(current, &read_current), (unread, &read_unread)] {
        let after = now(&world, document).await?;
        assert_eq!(number_of(&after, "revision"), number_of(before, "revision"), "{after}");
        assert_eq!(world.points(&scope, document).await?, number_of(before, "passages") as u64, "{after}");
    }
    let why: (Option<String>,) = world.row("SELECT recut_skipped_why FROM files.document WHERE id = $1", unread).await?;
    assert_eq!(why.0.as_deref(), Some("kept_reads_missing"));
    let unread_cut: Cuts = world.row(CUTS, unread).await?;
    assert_eq!(unread_cut, (Some(this_cut - 1), Some(this_cut)), "a document without kept reads stays on its cut, counted as skipped under this one");
    world.closed().await
}
