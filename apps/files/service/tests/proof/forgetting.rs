use crate::world::{Desk, Fallible, Proof, Sample, Settings, World, number_of, searchable, seconds};
use bytes::Bytes;
use futures::{StreamExt, TryStreamExt};
use reqwest::{Method, StatusCode};
use serde_json::{Value, json};
use std::collections::HashMap;
use std::time::{Duration, Instant};
use uuid::Uuid;

const OFFICE: &str = "office_forgetting";
const ALONE: &str = "project:alone";
const DOOMED: &str = "project:doomed";
const KEPT: &str = "project:kept";
const SCOPES: [&str; 2] = ["proj_forgetting_a", "proj_forgetting_b"];
const KEPT_SCOPE: &str = "proj_forgetting_kept";
const DOOMED_FILES: usize = 38;
const COPIED_EVERY: usize = 6;
const IN_FLIGHT_BEFORE_THE_HOME_GOES: usize = 4;
const TRIES: usize = 8;
const RACES: usize = 400;
const RACES_AT_ONCE: usize = 16;
const LIMIT: Duration = Duration::from_secs(600);

#[derive(Debug, Default)]
struct Survivors {
    pages: HashMap<Uuid, i32>,
    bytes: Vec<(Uuid, Sample)>,
}

async fn copied(desk: &Desk, source: Uuid, sample: &Sample, survivors: &mut Survivors) -> Proof {
    let (copy, document) = (Uuid::new_v4(), Uuid::new_v4());
    let made = desk.keep(copy, KEPT, &format!("&from={source}"), Vec::new().into()).await?;
    assert_eq!(made.status(), StatusCode::CREATED, "a copy of {}", sample.name);
    assert_eq!(desk.declare(document, &searchable(copy, KEPT_SCOPE, sample.name)).await?.0, StatusCode::OK);
    survivors.pages.insert(document, sample.pages);
    survivors.bytes.push((copy, sample.clone()));
    Ok(())
}

async fn a_file_forgotten_while_read(world: &World, desk: &Desk, survivors: &mut Survivors) -> Fallible<usize> {
    let sample = world.sample("brandschutz-bund")?;
    for _ in 0..TRIES {
        let file = Uuid::new_v4();
        assert_eq!(desk.keep(file, ALONE, "", sample.bytes.clone()).await?.status(), StatusCode::CREATED);
        copied(desk, file, sample, survivors).await?;
        let documents = [Uuid::new_v4(), Uuid::new_v4()];
        for (document, scope) in documents.iter().zip(SCOPES) {
            assert_eq!(desk.declare(*document, &searchable(file, scope, sample.name)).await?.0, StatusCode::OK);
        }
        let started = Instant::now();
        let mut read_too_soon = false;
        while !world.in_flight().await?.iter().any(|id| documents.contains(id)) {
            read_too_soon = world.all_done(&documents).await?;
            if read_too_soon {
                break;
            }
            assert!(started.elapsed() < LIMIT, "neither document of the file was ever read");
        }
        if read_too_soon {
            continue;
        }
        assert_eq!(desk.forget(file).await?, StatusCode::NO_CONTENT);
        let mut caught = 0;
        for document in documents {
            caught += usize::from(world.forgotten_in_flight(document).await?);
        }
        if caught > 0 {
            return Ok(caught);
        }
    }
    Err(format!("the file was never caught while it was being read in {TRIES} tries").into())
}

async fn declared_while_forgotten(desk: &Desk) -> Fallible<usize> {
    let racing = (0..RACES).map(|race| async move {
        let (file, document, home) = (Uuid::new_v4(), Uuid::new_v4(), format!("project:raced-{race}"));
        assert_eq!(desk.keep(file, &home, "", Bytes::from_static(b"%PDF-1.7 raced")).await?.status(), StatusCode::CREATED);
        let wanted = searchable(file, KEPT_SCOPE, "raced.pdf");
        let forgetting = async { if race % 2 == 0 { desk.forget(file).await } else { desk.forget_home(&home).await } };
        let (forgotten, declared) = tokio::join!(forgetting, desk.declare(document, &wanted));
        assert_eq!(forgotten?, StatusCode::NO_CONTENT);
        match declared?.0 {
            StatusCode::OK => Ok(1),
            StatusCode::NOT_FOUND => Ok(0),
            other => Err::<usize, Box<dyn std::error::Error + Send + Sync>>(format!("a declaration that raced a forget answered {other}").into()),
        }
    });
    let answered: Vec<usize> = futures::stream::iter(racing).buffer_unordered(RACES_AT_ONCE).try_collect().await?;
    Ok(answered.into_iter().sum())
}

#[tokio::test(flavor = "multi_thread")]
async fn files_forgotten_while_read_leave_nothing_and_their_copies_survive() -> Proof {
    let world = World::open("forgetting").await?;
    let service = world.start("only", Settings::default()).await?;
    let desk = world.desk(&service, OFFICE);
    let mut survivors = Survivors::default();
    world.note("documents_being_read_when_their_file_was_forgotten", a_file_forgotten_while_read(&world, &desk, &mut survivors).await?)?;

    world.note("declarations_racing_a_forget_of_their_file_or_home", RACES)?;
    world.note("of_those_answered_200", declared_while_forgotten(&desk).await?)?;

    let doomed = world.cycle(DOOMED_FILES);
    let mut declared = Vec::new();
    for (at, sent) in doomed.iter().enumerate() {
        assert_eq!(desk.keep(sent.file, DOOMED, "", sent.sample.bytes.clone()).await?.status(), StatusCode::CREATED);
        if at % COPIED_EVERY == 0 {
            copied(&desk, sent.file, &sent.sample, &mut survivors).await?;
        }
        let scope = SCOPES.get(at % SCOPES.len()).copied().unwrap_or_default();
        declared.push(json!({ "id": sent.document, "file": sent.file, "scope": scope, "name": sent.sample.name, "wanted": "searchable", "reading": { "screening": { "check": "off" } } }));
    }
    let many = desk.ask(Method::PUT, "/v1/documents").json(&json!({ "documents": declared })).send().await?;
    assert_eq!(many.status(), StatusCode::OK, "declaring the home's documents in one request");
    assert_eq!(many.json::<Value>().await?.pointer("/documents").and_then(Value::as_array).map(Vec::len), Some(DOOMED_FILES));
    let started = Instant::now();
    while world.in_flight().await?.iter().filter(|id| doomed.iter().any(|sent| sent.document == **id)).count() < IN_FLIGHT_BEFORE_THE_HOME_GOES {
        assert!(started.elapsed() < LIMIT, "the home's documents were never being read");
    }
    assert_eq!(desk.forget_home(DOOMED).await?, StatusCode::NO_CONTENT);
    let forgotten = Instant::now();
    let caught = world.count("files.document WHERE gone AND lease_until > now()").await?;
    let not_begun = world.count("files.document WHERE gone AND claim = 0").await?;
    assert!(caught > 0, "the home was forgotten while none of its documents was being read");
    world.note("documents_being_read_when_their_home_was_forgotten", caught)?;
    world.note("documents_not_yet_begun_when_their_home_was_forgotten", not_begun)?;
    let usage = desk.ask(Method::GET, "/v1/usage").send().await?.json::<Value>().await?;
    let homes: Vec<&str> = usage
        .pointer("/homes")
        .and_then(Value::as_array)
        .map(|homes| homes.iter().filter_map(|home| home.get("home").and_then(Value::as_str)).collect())
        .unwrap_or_default();
    assert_eq!(homes, vec![KEPT], "only the home of the copies counts as stored at once: {usage}");

    world.until("only the documents of the copies are left", LIMIT, |rows| rows.len() == survivors.pages.len() && rows.iter().all(|row| row.settled())).await?;
    while world.stored().await?.len() > survivors.bytes.len() {
        assert!(forgotten.elapsed() < LIMIT, "forgotten files were not erased");
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    world.note("seconds_from_forgetting_the_home_until_no_row_no_point_and_no_object_is_left", seconds(forgotten))?;
    let rows = world.all_searchable(&survivors.pages).await?;
    world.store_holds_exactly_the_files().await?;
    let points = world.index_shows_exactly(&rows).await?;
    assert_eq!(world.count("files.file WHERE home <> 'project:kept'").await?, 0, "no file of a forgotten home has a row");
    for (copy, sample) in &survivors.bytes {
        assert_eq!(desk.bytes(*copy).await?, sample.bytes, "the copy of {} holds the bytes of its source", sample.name);
    }
    world.note("copies_that_survived_with_their_bytes", survivors.bytes.len())?;
    world.note("passages_shown_by_the_index_all_of_copies", points)?;
    world.note("bytes_stored_at_the_end", number_of(&usage, "bytes"))?;
    world.close().await
}
