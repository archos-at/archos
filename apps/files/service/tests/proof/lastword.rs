use crate::world::{Desk, Fallible, Proof, Row, Settings, World, searchable, seconds, text_of};
use bytes::Bytes;
use reqwest::StatusCode;
use serde_json::{Value, json};
use std::time::{Duration, Instant};
use uuid::Uuid;

const OFFICE: &str = "office_lastword";
const DOCUMENTS: usize = 38;
const CALLERS: usize = 6;
const WORDS_EACH: usize = 80;
const BETWEEN_WORDS: Duration = Duration::from_millis(40);
const SCOPES: [&str; 3] = ["proj_lastword_a", "proj_lastword_b", "proj_lastword_c"];
const FOLDERS: [&str; 3] = ["", "Archiv", "Planung/Brandschutz"];
const NOT_A_PDF_MEGABYTES: usize = 96;
const TRIES: usize = 8;
const LIMIT: Duration = Duration::from_secs(900);

#[derive(Debug)]
struct Word {
    document: Uuid,
    declared: Value,
    asked: Instant,
    answered: Instant,
}

fn any(state: &mut u64, of: usize) -> usize {
    *state ^= *state << 13;
    *state ^= *state >> 7;
    *state ^= *state << 17;
    (*state >> 16) as usize % of.max(1)
}

async fn caller(desk: &Desk, number: usize, documents: &[(Uuid, Uuid)]) -> Fallible<(Vec<Word>, usize)> {
    let mut state = 0x9e37_79b9_7f4a_7c15 ^ (number as u64 + 1).wrapping_mul(0x2545_f491_4f6c_dd1d);
    let (mut words, mut while_reading) = (Vec::new(), 0);
    for word in 0..WORDS_EACH {
        let Some((document, file)) = documents.get(any(&mut state, documents.len())) else { continue };
        let scope = SCOPES.get(any(&mut state, SCOPES.len())).copied().unwrap_or_default();
        let folder = FOLDERS.get(any(&mut state, FOLDERS.len())).copied().unwrap_or_default();
        let wanted = if any(&mut state, 4) == 0 { "kept" } else { "searchable" };
        let declared = json!({ "file": file, "scope": scope, "name": format!("caller-{number}-word-{word}.pdf"), "folder": folder, "wanted": wanted, "round": any(&mut state, 3), "reading": { "screening": { "check": "off" } } });
        let asked = Instant::now();
        let (status, answer) = desk.declare(*document, &declared).await?;
        assert_eq!(status, StatusCode::OK, "declaring {document}: {answer}");
        while_reading += usize::from(text_of(&answer, "state") == "reading");
        words.push(Word { document: *document, declared, asked, answered: Instant::now() });
        tokio::time::sleep(BETWEEN_WORDS).await;
    }
    Ok((words, while_reading))
}

fn says(word: &Word, row: &Row) -> bool {
    let said = |name: &str| text_of(&word.declared, name);
    (said("scope"), said("name"), said("folder"), said("wanted")) == (row.scope.clone(), row.name.clone(), row.folder.clone(), row.wanted.clone())
        && word.declared.get("round").and_then(Value::as_i64) == Some(i64::from(row.round))
}

async fn a_failure_of_what_was_declared_before_does_not_stick(world: &World, desk: &Desk) -> Fallible<Uuid> {
    let (bad, good) = (Uuid::new_v4(), Uuid::new_v4());
    assert_eq!(desk.upload(bad, "", Bytes::from(vec![7; NOT_A_PDF_MEGABYTES << 20])).await?.status(), StatusCode::CREATED);
    assert_eq!(desk.upload(good, "", world.sample("geg")?.bytes.clone()).await?.status(), StatusCode::CREATED);
    for _ in 0..TRIES {
        let document = Uuid::new_v4();
        assert_eq!(desk.declare(document, &searchable(bad, &desk.scope(), "first.bin")).await?.0, StatusCode::OK);
        let started = Instant::now();
        while world.claim_in_flight(document).await?.is_none() && started.elapsed() < LIMIT {}
        let (status, answer) = desk.declare(document, &searchable(good, &desk.scope(), "second.pdf")).await?;
        assert_eq!(status, StatusCode::OK, "{answer}");
        if text_of(&answer, "state") == "reading" {
            return Ok(document);
        }
    }
    Err(format!("the unreadable file was never caught while it was being read in {TRIES} tries").into())
}

#[tokio::test(flavor = "multi_thread")]
async fn the_last_declaration_of_a_document_wins() -> Proof {
    let world = World::open("lastword").await?;
    let service = world.start("only", Settings::default()).await?;
    let desk = world.desk(&service, OFFICE);
    let sent = world.cycle(DOCUMENTS);
    desk.send_all(&sent, 8).await?;
    let documents: Vec<(Uuid, Uuid)> = sent.iter().map(|sent| (sent.document, sent.file)).collect();
    let started = Instant::now();
    let said = futures::future::try_join_all((0..CALLERS).map(|number| caller(&desk, number, &documents))).await?;
    let silent = Instant::now();
    let while_reading: usize = said.iter().map(|(_, while_reading)| while_reading).sum();
    let words: Vec<Word> = said.into_iter().flat_map(|(words, _)| words).collect();
    world.note("declarations", words.len())?;
    world.note("declarations_per_second", format!("{:.0}", words.len() as f64 / started.elapsed().as_secs_f64()))?;
    world.note("declarations_that_met_their_document_being_read", while_reading)?;
    assert!(while_reading > 0, "no declaration met a document that was being read");

    world.until_settled(DOCUMENTS, LIMIT).await?;
    world.note("seconds_from_the_last_declaration_until_everything_is_settled", seconds(silent))?;
    let rows = world.until_told(LIMIT).await?;
    let mut overtaken = 0;
    for row in &rows {
        let about: Vec<&Word> = words.iter().filter(|word| word.document == row.id).collect();
        let Some(last) = about.iter().find(|word| says(word, row)) else {
            assert!(about.is_empty(), "{} holds none of the {} declarations made of it: {row:?}", row.id, about.len());
            continue;
        };
        let later = about.iter().filter(|word| word.asked > last.answered).count();
        assert_eq!(later, 0, "{} holds a declaration that {later} later ones should have replaced: {row:?}", row.id);
        overtaken += about.len() - 1;
        assert!(row.failed.is_none() && row.waiting.is_none() && !row.active, "{} is not at rest: {row:?}", row.id);
    }
    world.note("declarations_replaced_by_a_later_one", overtaken)?;
    world.note("documents_wanted_kept_at_the_end", rows.iter().filter(|row| row.wanted == "kept").count())?;
    world.note("passages_shown_in_the_scope_of_the_last_declaration", world.index_shows_exactly(&rows).await?)?;
    world.note("points_left_in_a_scope_a_document_has_left", 0)?;
    world.heard_every_last_revision(&rows)?;
    for row in &rows {
        let (_, seen) = desk.seen(row.id).await?;
        assert_eq!(
            (text_of(&seen, "name"), text_of(&seen, "scope"), text_of(&seen, "state")),
            (row.name.clone(), row.scope.clone(), if row.wanted == "kept" { "kept" } else { "searchable" }.to_owned())
        );
    }
    world.note("passages_embedded_for_all_of_it", world.outside.embedded())?;

    let healed = a_failure_of_what_was_declared_before_does_not_stick(&world, &desk).await?;
    let rows = world.until_settled(DOCUMENTS + 1, LIMIT).await?;
    let row = rows.iter().find(|row| row.id == healed).ok_or("the declared document lost its row")?;
    assert!(row.searchable() && row.name == "second.pdf", "a document declared for readable bytes while its unreadable ones were read is searchable: {row:?}");
    world.index_shows_exactly(&rows).await?;
    world.close().await
}
