use reqwest::{Method, StatusCode};
use serde_json::{Value, json};
use sha2::{Digest as _, Sha256};
use sqlx::PgPool;
use std::sync::atomic::Ordering;
use uuid::Uuid;

use crate::world::{Fallible, ONE_AT_A_TIME, Outside, PAGES, World, XLSX, forget_collections, number_of, photo, plans, policy, searchable, text_of, workbook};
use testing::pdf;

#[tokio::test(flavor = "multi_thread")]
async fn flow_every_kind_an_office_stores_becomes_passages() -> Fallible<()> {
    let _turn = ONE_AT_A_TIME.lock().await;
    let world = World::open().await?;
    let scope = format!("proj_{}", Uuid::new_v4().simple());
    let thread =
        "# Re: Brandschutz\n\n**Von:** Planer\n\nDie Brandschutztür im Keller wird als T30 ausgeführt.\n\n| Bauteil | Klasse |\n| --- | --- |\n| Tür | T30 |\n";
    let kinds = [
        ("Mail.md", "text/markdown", thread.as_bytes().to_vec(), "Brandschutztür"),
        ("Notiz.txt", "text/plain", "Statik:\u{c}Die Decke spannt sechs Meter.".as_bytes().to_vec(), "sechs Meter"),
        ("Räume.csv", "text/csv", "Raum;Fläche\r\nBüro;12,5\r\nFlur;4\r\n".as_bytes().to_vec(), "| Büro | 12,5 |"),
        ("Kosten.xlsx", XLSX, workbook(&[&["Gewerk", "Betrag"], &["Rohbau", "125000"], &["Dach", "18250"]])?, "| Rohbau | 125000 |"),
    ];
    for (name, media, bytes, said) in kinds {
        let (file, document) = (world.stored(media, bytes).await?, Uuid::new_v4());
        world.declare(document, searchable(file, &scope, name, json!({ "check": "off" }))).await?;
        let found = world.settled(document, "searchable").await?;
        let passages = number_of(&found, "passages");
        assert!(passages > 0 && number_of(&found, "pages") > 0, "{name}: {found}");
        assert_eq!(world.points(&scope, document).await?, passages as u64, "{name}");
        let (_, pages) = world.answer(world.ask(Method::GET, &format!("/v1/files/{file}/pages"))).await?;
        let texts: Vec<String> = pages.get("pages").and_then(Value::as_array).into_iter().flatten().map(|page| text_of(page, "text")).collect();
        assert!(texts.iter().any(|text| text.contains(said)), "{name}: {texts:?}");
        let (_, stored) = world.answer(world.ask(Method::GET, &format!("/v1/files/{file}"))).await?;
        assert_eq!(number_of(&stored, "pages"), texts.len() as i64, "{name}: {stored}");
        assert_eq!(number_of(&pages, "count"), texts.len() as i64, "{name}: the pages answer counts the whole file: {pages}");
    }
    assert_eq!(world.asked(), (0, 0, 4), "text and tables cost no look at a page, only the reading of the document");

    let (file, document) = (world.stored("image/jpeg", photo()?).await?, Uuid::new_v4());
    world.declare(document, searchable(file, &scope, "Baustelle.jpg", json!({ "check": "off" }))).await?;
    let found = world.settled(document, "searchable").await?;
    assert_eq!((number_of(&found, "pages"), world.drawings(&scope, document).await?), (1, 1), "{found}");
    assert_eq!(world.asked(), (1, 1, 5), "a picture is looked at and described once");
    let (_, page) = world.answer(world.ask(Method::GET, &format!("/v1/files/{file}/pages/1"))).await?;
    assert!(text_of(&page, "text").contains("Mensa"), "the words of a picture exist once the model answered: {page}");

    let (unknown, document) = (world.stored("application/octet-stream", b"ISO-10303-21;".to_vec()).await?, Uuid::new_v4());
    world.declare(document, searchable(unknown, &scope, "Modell.ifc", json!({ "check": "off" }))).await?;
    assert_eq!(text_of(&world.settled(document, "failed").await?, "reason"), "unsupported");
    world.closed().await
}

#[tokio::test(flavor = "multi_thread")]
async fn flow_screening_holds_before_any_model_is_asked_and_releases_by_the_bytes() -> Fallible<()> {
    let _turn = ONE_AT_A_TIME.lock().await;
    let world = World::open().await?;
    let scope = format!("proj_{}", Uuid::new_v4().simple());
    let text = pdf::of(&PAGES[..3]);
    let sha256 = hex::encode(Sha256::digest(&text));
    let (letter, plan) = (world.stored("application/pdf", text).await?, world.stored("application/pdf", pdf::of(&PAGES)).await?);

    let shown = Uuid::new_v4();
    world.declare(shown, searchable(letter, &scope, "Brandschutz.pdf", json!({ "check": "off" }))).await?;
    let unchecked = world.settled(shown, "searchable").await?;
    assert_eq!(text_of(&unchecked, "screened"), "unchecked");
    assert!(world.points(&scope, shown).await? > 0);
    let before = world.asked();
    world.declare(shown, searchable(letter, &scope, "Brandschutz.pdf", policy(&["Treppenraum"], &[]))).await?;
    let held = world.settled(shown, "held").await?;
    assert_eq!(held.pointer("/verdict/sha256"), Some(&json!(sha256)), "{held}");
    assert_eq!(held.pointer("/verdict/reasons/0/term"), Some(&json!("Treppenraum")), "{held}");
    assert_eq!(held.pointer("/verdict/reasons/0/pages"), Some(&json!([1])), "{held}");
    assert_eq!(held.pointer("/verdict/checked"), Some(&json!("full")), "{held}");
    assert_eq!((world.points(&scope, shown).await?, number_of(&held, "searchable_passages")), (0, 0), "a held document leaves search where it was shown");
    assert_eq!(world.asked(), before, "a held document asks no model");

    let unseen = Uuid::new_v4();
    world.declare(unseen, searchable(plan, &scope, "Plan.pdf", policy(&["Rettungsweg"], &["iban"]))).await?;
    let held = world.settled(unseen, "held").await?;
    assert_eq!(held.pointer("/verdict/checked"), Some(&json!("partial")), "the plan page was not checked before a model looked: {held}");
    assert_eq!(held.pointer("/verdict/after_transcription"), Some(&json!(false)), "{held}");
    assert_eq!((world.asked(), world.points(&scope, unseen).await?), (before, 0), "nothing of the plan left for a provider, nothing is found");
    let (_, pages) = world.answer(world.ask(Method::GET, &format!("/v1/files/{plan}/pages"))).await?;
    assert_eq!(pages.get("pages"), Some(&json!([])), "no text of a held file is kept to be read");

    let described = Uuid::new_v4();
    world.declare(described, searchable(plan, &scope, "Plan.pdf", policy(&["Mensa"], &[]))).await?;
    let held = world.settled(described, "held").await?;
    assert_eq!(held.pointer("/verdict/after_transcription"), Some(&json!(true)), "the description of the plan said it: {held}");
    assert_eq!(held.pointer("/verdict/reasons/0/pages"), Some(&json!([4])), "{held}");
    assert_eq!((world.asked().1, world.points(&scope, described).await?), (before.1 + 1, 0), "what the first pass made searchable is withdrawn");

    let clean = Uuid::new_v4();
    world.declare(clean, searchable(plan, &format!("{scope}_b"), "Plan.pdf", policy(&["Lohnzettel"], &["iban", "at_svnr", "credit_card"]))).await?;
    assert_eq!(text_of(&world.settled(clean, "searchable").await?, "screened"), "partial", "the description was checked after the model wrote it");
    let letter_clean = Uuid::new_v4();
    world.declare(letter_clean, searchable(letter, &format!("{scope}_b"), "Brief.pdf", policy(&["Lohnzettel"], &["iban"]))).await?;
    assert_eq!(text_of(&world.settled(letter_clean, "searchable").await?, "screened"), "clean");

    world.refused(shown, searchable(letter, &scope, "Brandschutz.pdf", json!({ "check": "released", "sha256": "ab".repeat(32) }))).await?;
    let long = "x".repeat(81);
    let many: Vec<String> = (0..201).map(|at| format!("Begriff {at}")).collect();
    for unusable in [policy(&[long.as_str()], &[]), policy(&["  "], &[]), json!({ "check": "policy", "content_terms": many, "detectors": [] })] {
        world.refused(shown, searchable(letter, &scope, "Brandschutz.pdf", unusable)).await?;
    }
    assert_eq!(text_of(&world.settled(shown, "held").await?, "state"), "held", "a refused declaration changes nothing");

    let before = world.asked();
    world.declare(shown, searchable(letter, &scope, "Brandschutz.pdf", json!({ "check": "released", "sha256": sha256.to_uppercase() }))).await?;
    let released = world.settled(shown, "searchable").await?;
    assert_eq!(text_of(&released, "screened"), "released", "{released}");
    assert_eq!(world.points(&scope, shown).await?, number_of(&released, "passages") as u64);
    assert_eq!(world.asked().0, before.0, "a released file is read like any other");
    world.closed().await
}

#[tokio::test(flavor = "multi_thread")]
async fn flow_a_read_shows_nothing_once_its_document_is_kept_or_forgotten() -> Fallible<()> {
    let _turn = ONE_AT_A_TIME.lock().await;
    let world = World::open().await?;
    let scope = format!("proj_{}", Uuid::new_v4().simple());
    let plan = world.stored("application/pdf", pdf::of(&PAGES)).await?;

    let kept = Uuid::new_v4();
    world.declare(kept, searchable(plan, &scope, "Plan.pdf", json!({ "check": "off" }))).await?;
    world.found_while_read(kept).await?;
    world.declare(kept, json!({ "file": plan, "scope": scope, "name": "Plan.pdf", "wanted": "kept", "reading": { "screening": { "check": "off" } } })).await?;
    world.settled(kept, "kept").await?;
    assert_eq!(world.points(&scope, kept).await?, 0, "the passages the running read placed are gone");

    let forgotten = Uuid::new_v4();
    world.declare(forgotten, searchable(plan, &scope, "Kopie.pdf", json!({ "check": "off" }))).await?;
    world.found_while_read(forgotten).await?;
    assert_eq!(world.ask(Method::DELETE, &format!("/v1/documents/{forgotten}")).send().await?.status(), StatusCode::NO_CONTENT);
    world.until("the forgotten document is dropped", async || Ok(world.rows(forgotten).await? == 0)).await?;
    assert_eq!(world.points(&scope, forgotten).await?, 0, "the passages the running read placed are gone");
    world.closed().await
}

#[tokio::test(flavor = "multi_thread")]
async fn flow_declaring_again_a_document_whose_reading_no_longer_decodes_reads_it_again() -> Fallible<()> {
    let _turn = ONE_AT_A_TIME.lock().await;
    let world = World::open().await?;
    let scope = format!("proj_{}", Uuid::new_v4().simple());
    let file = world.stored("application/pdf", pdf::of(&PAGES)).await?;
    let document = Uuid::new_v4();
    let declared = json!({ "file": file, "scope": scope, "name": "Plan.pdf", "wanted": "kept", "reading": { "screening": { "check": "off" } } });
    world.declare(document, declared.clone()).await?;
    world.settled(document, "kept").await?;
    let database = PgPool::connect(&world.database).await?;
    sqlx::query("UPDATE files.document SET learned = '{\"coverage\": \"written by no version\"}' WHERE id = $1").bind(document).execute(&database).await?;
    database.close().await;

    world.declare(document, declared).await?;
    world.settled(document, "kept").await?;
    let (status, read) = world.answer(world.ask(Method::GET, &format!("/v1/documents/{document}"))).await?;
    assert_eq!(status, StatusCode::OK, "{read}");
    world.closed().await
}

#[tokio::test(flavor = "multi_thread")]
async fn flow_reading_again_asks_only_what_older_rules_answered_and_embeds_only_what_changed() -> Fallible<()> {
    let _turn = ONE_AT_A_TIME.lock().await;
    let world = World::open().await?;
    let scope = format!("proj_{}", Uuid::new_v4().simple());
    let (file, document) = (world.stored("application/pdf", plans(2, "Grundriss")).await?, Uuid::new_v4());
    let in_round = |round: u32| json!({ "file": file, "scope": scope, "name": "Plaene.pdf", "wanted": "searchable", "round": round, "reading": { "screening": { "check": "off" } } });
    world.declare(document, in_round(0)).await?;
    let first = world.settled(document, "searchable").await?;
    let (passages, embedded) = (number_of(&first, "passages"), world.outside.embedded.load(Ordering::SeqCst));
    assert_eq!(world.asked(), (2, 2, 1), "each plan is looked at and described, the document read once");

    let database = PgPool::connect(&world.database).await?;
    let stored_before_versions = "UPDATE files.page SET read = read - 'versions' WHERE file = (SELECT file FROM files.document WHERE id = $1) AND number = 1";
    sqlx::query(stored_before_versions).bind(document).execute(&database).await?;
    database.close().await;
    world.declare(document, in_round(1)).await?;
    let again = world.settled(document, "searchable").await?;
    assert_eq!(
        world.asked(),
        (3, 2, 2),
        "the plan stored before looks had a version is looked at again; its description is current, the other plan asks nothing"
    );
    assert_eq!(world.outside.embedded.load(Ordering::SeqCst), embedded, "no passage changed, so none is embedded again");
    assert_eq!((number_of(&again, "passages"), world.points(&scope, document).await?), (passages, passages as u64), "{again}");

    world.declare(document, in_round(2)).await?;
    world.settled(document, "searchable").await?;
    assert_eq!(world.asked(), (3, 2, 3), "pages answered under the current rules ask nothing again");
    world.closed().await
}

#[tokio::test(flavor = "multi_thread")]
async fn flow_a_stopped_service_keeps_each_page_a_model_answered_and_gives_back_the_read() -> Fallible<()> {
    let _turn = ONE_AT_A_TIME.lock().await;
    let outside = Outside::default();
    outside.described_before_stalling.store(2, Ordering::SeqCst);
    let mut world = World::open_with(outside, &[]).await?;
    let scope = format!("proj_{}", Uuid::new_v4().simple());
    let (file, document) = (world.stored("application/pdf", plans(3, "Grundriss")).await?, Uuid::new_v4());
    world.declare(document, searchable(file, &scope, "Plaene.pdf", json!({ "check": "off" }))).await?;

    let described =
        "SELECT count(*) FROM files.page WHERE file = (SELECT file FROM files.document WHERE id = $1) AND read ? 'depiction' AND read->'depiction' <> 'null'";
    world.until("two of three plans are kept while the third is still asked", async || Ok(world.row::<(i64,)>(described, document).await?.0 == 2)).await?;
    assert_eq!(text_of(&world.answer(world.ask(Method::GET, &format!("/v1/documents/{document}"))).await?.1, "state"), "reading");

    let stopped_after = world.asked_to_stop().await?;
    let (leased, attempts, done, asked): (bool, i16, i64, i64) =
        world.row("SELECT lease_until IS NOT NULL, attempts, done, asked FROM files.document WHERE id = $1", document).await?;
    assert_eq!((leased, attempts), (false, 0), "the read is given back at once and costs no attempt (stopped after {stopped_after:?})");
    assert!(done < asked, "the document is still to be read");
    assert_eq!(world.row::<(i64,)>(described, document).await?.0, 2, "what was paid for is still there for the next read");
    forget_collections(&world.qdrant).await
}

#[tokio::test(flavor = "multi_thread")]
async fn flow_an_outage_one_read_found_spares_the_others_their_download() -> Fallible<()> {
    let _turn = ONE_AT_A_TIME.lock().await;
    let outside = Outside::default();
    outside.down.store(true, Ordering::SeqCst);
    let world = World::open_with(outside, &[("FILES_AT_ONCE", "1")]).await?;
    let scope = format!("proj_{}", Uuid::new_v4().simple());
    let mut documents = Vec::new();
    for at in 0..6 {
        let (file, document) = (world.stored("application/pdf", plans(1, &format!("Ansicht {at}"))).await?, Uuid::new_v4());
        world.declare(document, searchable(file, &scope, &format!("Ansicht {at}.pdf"), json!({ "check": "off" }))).await?;
        documents.push(document);
    }
    let first = world.settled(*documents.first().ok_or("no document was declared")?, "waiting").await?;
    assert_eq!(text_of(&first, "reason"), "provider_busy");
    let asked_by_one = world.outside.decided.load(Ordering::SeqCst);
    for document in &documents {
        assert_eq!(text_of(&world.settled(*document, "waiting").await?, "reason"), "provider_busy");
    }
    assert_eq!(world.outside.decided.load(Ordering::SeqCst), asked_by_one, "the other documents wait without asking the provider again");
    world.closed().await
}

#[tokio::test(flavor = "multi_thread")]
async fn flow_a_document_that_waited_longer_than_a_day_fails_as_given_up() -> Fallible<()> {
    let _turn = ONE_AT_A_TIME.lock().await;
    let outside = Outside::default();
    outside.down.store(true, Ordering::SeqCst);
    let world = World::open_with(outside, &[]).await?;
    let scope = format!("proj_{}", Uuid::new_v4().simple());
    let (file, document) = (world.stored("application/pdf", plans(1, "Schnitt")).await?, Uuid::new_v4());
    world.declare(document, searchable(file, &scope, "Schnitt.pdf", json!({ "check": "off" }))).await?;
    world.settled(document, "waiting").await?;
    let (since,): (bool,) = world.row("SELECT waiting_since IS NOT NULL FROM files.document WHERE id = $1", document).await?;
    assert!(since, "the first wait is remembered");
    let database = PgPool::connect(&world.database).await?;
    sqlx::query("UPDATE files.document SET waiting_since = now() - interval '25 hours', due = now() WHERE id = $1").bind(document).execute(&database).await?;
    database.close().await;
    let given_up = world.settled(document, "failed").await?;
    assert_eq!(text_of(&given_up, "reason"), "gave_up", "{given_up}");
    assert_eq!(world.points(&scope, document).await?, 0, "a document given up is not found");
    world.closed().await
}
