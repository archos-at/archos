use reqwest::{Method, StatusCode};
use serde_json::{Value, json};
use service::Org;
use sha2::{Digest as _, Sha256};
use sqlx::PgPool;
use std::sync::atomic::Ordering;
use uuid::Uuid;

use crate::world::{AGENT, Fallible, ONE_AT_A_TIME, ORG, PAGES, TOKEN, WEB, World, forget_collections, named, number_of, text_of};
use testing::pdf;

#[tokio::test(flavor = "multi_thread")]
async fn flow_a_file_is_kept_found_moved_hidden_and_forgotten() -> Fallible<()> {
    let _turn = ONE_AT_A_TIME.lock().await;
    let world = World::open().await?;
    let run = Uuid::new_v4().simple().to_string();
    let (here, there) = (format!("proj_{run}_a"), format!("proj_{run}_b"));
    let (file, copy, first, second) = (Uuid::new_v4(), Uuid::new_v4(), Uuid::new_v4(), Uuid::new_v4());
    let bytes = pdf::of(&PAGES);
    let size = bytes.len() as i64;

    let (status, stored) = world.upload(file, "project:one", "", bytes.clone()).await?;
    assert_eq!(status, StatusCode::CREATED, "{stored}");
    assert_eq!(number_of(&stored, "size"), size);
    assert_eq!(text_of(&stored, "sha256"), hex::encode(Sha256::digest(&bytes)));
    let (status, again) = world.upload(file, "project:one", "", bytes.clone()).await?;
    assert_eq!((status, text_of(&again, "error").as_str()), (StatusCode::CONFLICT, "already_stored"));
    let (status, refused) = world.upload(Uuid::new_v4(), "project:one", &format!("&limit={}", 2 * size - 1), bytes.clone()).await?;
    assert_eq!((status, text_of(&refused, "error").as_str(), number_of(&refused, "used")), (StatusCode::INSUFFICIENT_STORAGE, "over_limit", size));
    let (_, usage) = world.answer(world.ask(Method::GET, "/v1/usage")).await?;
    assert_eq!(number_of(&usage, "bytes"), size, "a refused upload leaves nothing behind: {usage}");

    let as_document = |scope: &str, name: &str, folder: &str, wanted: &str, round: u32| json!({ "file": file, "scope": scope, "name": name, "folder": folder, "wanted": wanted, "round": round, "reading": { "screening": { "check": "off" } } });
    let declared = as_document(&here, "Brandschutzkonzept.pdf", "Planung/Brandschutz", "searchable", 0);
    world.outside.holding_depictions.store(true, Ordering::SeqCst);
    let asked = world.declare(first, declared.clone()).await?;
    let early = world.found_while_read(first).await?;
    world.outside.release_depictions();
    assert!(number_of(&early, "searchable_passages") >= 4, "the text of a file is found while the models still read it: {early}");
    let found = world.settled(first, "searchable").await?;
    assert!(world.told_drawing_read(first), "the listener heard how far the read had come: a plan read, the summary still to come");
    assert!(world.told_found_while_read(first), "the listener hears that the text is found before the models finish, not with the next look of the teller");
    assert_eq!(number_of(&found, "searchable_passages"), number_of(&early, "searchable_passages") + 1, "the description of the plan comes on top");
    let passages = number_of(&found, "passages");
    assert_eq!(number_of(&found, "pages"), 4);
    assert!(passages >= 4, "{found}");
    assert_eq!(world.points(&here, first).await?, passages as u64);
    assert_eq!(world.drawings(&here, first).await?, 1, "what the model saw on the plan is a passage of its own");
    let learned = |path: &str| found.pointer(&format!("/learned{path}")).cloned().unwrap_or(Value::Null);
    assert_eq!((learned("/coverage/pages"), learned("/coverage/drawings_read"), learned("/coverage/not_read")), (json!(4), json!(1), json!(0)), "{found}");
    assert_eq!(learned("/document/facts/title"), json!("Brandschutzkonzept Neubau Hort"), "{found}");
    let asked_once = (world.outside.decided.load(Ordering::SeqCst), world.outside.answered("depiction"), world.outside.answered("document_facts"));
    assert_eq!(asked_once, (1, 1, 1), "three text pages cost no model call, the plan a look and a description, the document one reading");
    let (_, plan) = world.answer(world.ask(Method::GET, &format!("/v1/files/{file}/pages/4"))).await?;
    assert_eq!(plan.pointer("/read/look/kind"), Some(&json!("drawing")), "{plan}");
    assert!(text_of(&plan, "text").contains("Grundriss des Erdgeschosses"), "{plan}");
    assert_eq!(world.outside.embedded.load(Ordering::SeqCst), passages as usize);
    let (_, page) = world.answer(world.ask(Method::GET, &format!("/v1/files/{file}/pages/2"))).await?;
    assert!(text_of(&page, "text").contains("Aussentreppe"), "{page}");
    let read_back = world.ask(Method::GET, &format!("/v1/files/{file}/bytes")).send().await?.bytes().await?;
    assert_eq!(read_back.as_ref(), bytes.as_slice());

    let into_corpus = world.ask(Method::PUT, &format!("/v1/documents/{}", Uuid::new_v4())).json(&as_document("base_corpus", "Fremd.pdf", "", "searchable", 0));
    assert_eq!(world.answer(into_corpus).await?.0, StatusCode::BAD_REQUEST, "an office declares nothing into the shared corpus");
    let as_agent = |method, path: String| world.answer(world.ask_as(AGENT, method, &path));
    assert_eq!(as_agent(Method::GET, format!("/v1/documents/{first}")).await?.0, StatusCode::OK, "the agent reads a document");
    assert_eq!(as_agent(Method::GET, format!("/v1/files/{file}/pages")).await?.0, StatusCode::OK, "the agent reads its pages");
    let (status, refusal) = as_agent(Method::POST, format!("/v1/files/{file}/link")).await?;
    assert_eq!((status, text_of(&refusal, "error").as_str()), (StatusCode::FORBIDDEN, "not_allowed"), "the agent makes no browser link");
    let adopting = world.ask_as(AGENT, Method::PUT, &format!("/v1/files/{}?home=project:kinds&adopt=objects/elsewhere", Uuid::new_v4()));
    assert_eq!(world.answer(adopting).await?.0, StatusCode::FORBIDDEN, "the agent adopts no object of the store");
    let unsigned = || world.ask_unsigned(Method::GET, &format!("/v1/documents/{first}"));
    for stranger in [unsigned(), unsigned().bearer_auth(TOKEN), unsigned().header("x-internal-token", TOKEN).header("x-organization-id", ORG)] {
        assert_eq!(world.answer(stranger).await?.0, StatusCode::UNAUTHORIZED, "only a token the web app signed is taken");
    }
    let unchanged = world.declare(first, declared).await?;
    assert_eq!(number_of(&unchanged, "revision"), number_of(&found, "revision"), "the same declaration changes nothing");
    assert!(number_of(&asked, "revision") < number_of(&found, "revision"));

    let (renamed, asked_before_renaming) = ("Brandschutz Stand Mai.pdf", world.asked());
    world.declare(first, as_document(&here, renamed, "Archiv", "searchable", 0)).await?;
    world.settled(first, "searchable").await?;
    assert_eq!(world.file_names(&here, first).await?, vec![renamed.to_owned(); passages as usize]);
    let embedded_once = world.outside.embedded.load(Ordering::SeqCst);
    assert_eq!((world.asked(), embedded_once), (asked_before_renaming, 2 * passages as usize), "a rename embeds under the new name and asks no model");

    let read_tags = world.payload(&here, first, "tags").await?;
    assert!(read_tags.as_array().is_some_and(|tags| !tags.is_empty()), "what the reading learned tags the passages: {read_tags}");
    assert_ne!(world.payload(&here, first, "document_type").await?, Value::Null, "the reading's document type is on the passages");
    let mut decided = as_document(&here, renamed, "Archiv", "searchable", 0);
    let reading = decided.pointer_mut("/reading").and_then(Value::as_object_mut).ok_or("a declaration carries a reading")?;
    reading.insert("facts".to_owned(), json!({ "tags": ["Brandschutz"], "type_tag": "Grundriss", "superseded": true }));
    let asked_before_deciding = world.asked();
    world.declare(first, decided).await?;
    world.until("a person's decision reaches the passages", async || Ok(world.payload(&here, first, "superseded").await? == json!(true))).await?;
    assert_eq!(world.payload(&here, first, "tags").await?, json!(["Grundriss", "Brandschutz"]), "the chosen type leads a person's tags");
    assert_eq!((world.asked(), world.outside.embedded.load(Ordering::SeqCst)), (asked_before_deciding, embedded_once), "a decision reads nothing");
    world.declare(first, as_document(&here, renamed, "Archiv", "searchable", 0)).await?;
    world.until("an undone decision leaves the passages", async || Ok(world.payload(&here, first, "superseded").await? == json!(false))).await?;
    assert_eq!(world.payload(&here, first, "tags").await?, read_tags, "without a person's tags the reading's tags are back");

    world
        .declare(second, json!({ "file": file, "scope": there, "name": "Kopie.pdf", "wanted": "searchable", "reading": { "screening": { "check": "off" } } }))
        .await?;
    world.settled(second, "searchable").await?;
    assert_eq!(world.points(&there, second).await?, passages as u64);
    let asked_twice = (world.outside.decided.load(Ordering::SeqCst), world.outside.answered("depiction"), world.outside.answered("document_facts"));
    assert_eq!(asked_twice, (1, 1, 2), "a second document on the same bytes looks at no page again");

    world.declare(first, as_document(&here, renamed, "Archiv", "kept", 0)).await?;
    world.settled(first, "kept").await?;
    assert_eq!((world.points(&here, first).await?, world.points(&there, second).await?), (0, passages as u64));
    world.until("the listener heard kept while it lasted", async || Ok(world.told(first, "kept"))).await?;

    world.declare(first, as_document(&there, renamed, "Archiv", "searchable", 0)).await?;
    world.settled(first, "searchable").await?;
    assert_eq!((world.points(&here, first).await?, world.points(&there, first).await?), (0, passages as u64));
    let asked_before_moving = world.asked();
    world.declare(first, as_document(&here, renamed, "Archiv", "searchable", 0)).await?;
    world.settled(first, "searchable").await?;
    assert_eq!((world.points(&here, first).await?, world.points(&there, first).await?), (passages as u64, 0));
    assert_eq!(world.asked(), asked_before_moving, "a move to another shelf cuts again from the kept page reads and asks no model");

    let ((looked, described, read), embedded) = (world.asked(), world.outside.embedded.load(Ordering::SeqCst));
    world.declare(first, as_document(&here, renamed, "Archiv", "searchable", 1)).await?;
    world.settled(first, "searchable").await?;
    assert_eq!(
        (world.asked(), world.outside.embedded.load(Ordering::SeqCst)),
        ((looked, described, read + 1), embedded),
        "a new round reads the document again, and asks no page nor embeds a passage the current rules and the index already hold"
    );

    let (status, copied) = world.upload(copy, "project:two", &format!("&from={file}"), Vec::new()).await?;
    assert_eq!((status, text_of(&copied, "sha256")), (StatusCode::CREATED, text_of(&stored, "sha256")));
    let looked_before = (world.outside.decided.load(Ordering::SeqCst), world.outside.answered("depiction"));
    let (third, fourth) = (Uuid::new_v4(), Uuid::new_v4());
    let here_too =
        json!({ "id": third, "file": copy, "scope": here, "name": "Abzug.pdf", "wanted": "searchable", "reading": { "screening": { "check": "off" } } });
    let there_too =
        json!({ "id": fourth, "file": copy, "scope": there, "name": "Abzug.pdf", "wanted": "searchable", "reading": { "screening": { "check": "off" } } });
    let declared_twice = json!({ "documents": [here_too.clone(), here_too.clone()] });
    let both = json!({ "documents": [here_too, there_too] });
    let (status, refused) = world.answer(world.ask(Method::PUT, "/v1/documents").json(&declared_twice)).await?;
    assert_eq!(
        (status, text_of(&refused, "error").as_str()),
        (StatusCode::BAD_REQUEST, "bad_request"),
        "a document declared twice in one request breaks a rule its schema cannot state, so it is a 400: {refused}"
    );
    let (status, declared_both) = world.answer(world.ask(Method::PUT, "/v1/documents").json(&both)).await?;
    assert_eq!(status, StatusCode::OK, "{declared_both}");
    world.settled(third, "searchable").await?;
    world.settled(fourth, "searchable").await?;
    let looked_after = (world.outside.decided.load(Ordering::SeqCst), world.outside.answered("depiction"));
    assert_eq!(looked_after, (looked_before.0 + 1, looked_before.1 + 1), "two documents declared on one file at once look at each page once");

    let unreadable = Uuid::new_v4();
    world.upload(unreadable, "project:two", "", b"not a pdf at all".to_vec()).await?;
    let broken = Uuid::new_v4();
    world
        .declare(
            broken,
            json!({ "file": unreadable, "scope": here, "name": "kaputt.pdf", "wanted": "searchable", "reading": { "screening": { "check": "off" } } }),
        )
        .await?;
    let failed = world.settled(broken, "failed").await?;
    assert_eq!((text_of(&failed, "reason"), failed.get("read_again")), ("unreadable".to_owned(), Some(&json!(false))), "{failed}");
    world
        .declare(
            second,
            json!({ "file": unreadable, "scope": there, "name": "Kopie.pdf", "wanted": "searchable", "reading": { "screening": { "check": "off" } } }),
        )
        .await?;
    let no_longer_read = world.settled(second, "failed").await?;
    let still_shown = (number_of(&no_longer_read, "searchable_passages"), world.points(&there, second).await?);
    assert_eq!(still_shown, (0, 0), "a failed document is not found by what it showed before: {no_longer_read}");

    world.until("the listener heard searchable and failed", async || Ok(world.told(first, "searchable") && world.told(broken, "failed"))).await?;

    assert_eq!(world.ask(Method::DELETE, &format!("/v1/files/{file}")).send().await?.status(), StatusCode::NO_CONTENT);
    assert_eq!(world.ask(Method::GET, &format!("/v1/files/{file}")).send().await?.status(), StatusCode::NOT_FOUND);
    assert_eq!(world.ask(Method::GET, &format!("/v1/documents/{first}")).send().await?.status(), StatusCode::NOT_FOUND);
    world.until("the forgotten file leaves search", async || Ok(world.points(&here, first).await? + world.points(&there, second).await? == 0)).await?;
    world.until("the listener heard that the document is forgotten", async || Ok(world.told(first, "forgotten"))).await?;
    assert_eq!(world.rows(first).await?, 0, "a forgotten document leaves no row once it is told");
    let copy_bytes = world.ask(Method::GET, &format!("/v1/files/{copy}/bytes")).send().await?.bytes().await?;
    assert_eq!(copy_bytes.as_ref(), bytes.as_slice(), "a copy outlives its source");

    assert_eq!(world.ask(Method::DELETE, "/v1/homes/project:two").send().await?.status(), StatusCode::NO_CONTENT);
    world.until("nothing is stored any more", async || Ok(number_of(&world.answer(world.ask(Method::GET, "/v1/usage")).await?.1, "bytes") == 0)).await?;
    world.until("the bytes are erased", async || Ok(world.objects_left().await? == 0)).await?;
    world.http.delete(&world.bucket_at).send().await?.error_for_status()?;
    forget_collections(&world.qdrant).await
}

#[tokio::test(flavor = "multi_thread")]
async fn flow_the_service_says_it_is_alive_ready_and_how_its_work_stands_and_names_every_request() -> Fallible<()> {
    let _turn = ONE_AT_A_TIME.lock().await;
    let world = World::open().await?;
    let at = |path: &str| world.http.get(format!("{}{path}", world.base));

    assert_eq!(at("/livez").send().await?.status(), StatusCode::NO_CONTENT);
    assert_eq!(at("/readyz").send().await?.status(), StatusCode::NO_CONTENT);
    world
        .until("the work gauges are sampled", async || {
            let answer = at("/metrics").send().await?;
            Ok(answer.status() == StatusCode::OK && answer.text().await?.contains("files_documents{state=\"queued\"}"))
        })
        .await?;

    let named = world.ask(Method::GET, &format!("/v1/files/{}", Uuid::new_v4())).header("x-request-id", "flow-asked").send().await?;
    assert_eq!(named.headers().get("x-request-id").and_then(|id| id.to_str().ok()), Some("flow-asked"));
    let unnamed = world.ask(Method::GET, &format!("/v1/files/{}", Uuid::new_v4())).send().await?;
    let given = unnamed.headers().get("x-request-id").and_then(|id| id.to_str().ok()).map(Uuid::parse_str);
    assert!(matches!(given, Some(Ok(_))), "a request that brings no id is given one: {given:?}");
    assert!(at("/livez").send().await?.headers().get("x-request-id").is_none(), "the probes stay out of the access log");
    world.closed().await
}

#[tokio::test(flavor = "multi_thread")]
async fn flow_an_object_stored_before_the_service_is_moved_under_a_file_once() -> Fallible<()> {
    let _turn = ONE_AT_A_TIME.lock().await;
    let world = World::open().await?;
    let bytes = pdf::of(&PAGES);
    let office_bucket = world.tenant_buckets.of(&Org::parse(ORG)?);
    let old_at = format!("{}/{office_bucket}", world.endpoint);
    world.http.put(&old_at).send().await?.error_for_status()?;
    let before = format!("{old_at}/org/{ORG}/Plan.pdf");
    world.http.put(&before).body(bytes.clone()).send().await?.error_for_status()?;
    let adopt = async |id: Uuid, more: &str| {
        let query = format!("&adopt=org/{ORG}/Plan.pdf&adopt_bucket={office_bucket}{more}");
        world.upload_as(id, "project:kinds", &query, "application/pdf", Vec::new()).await
    };
    let probed = format!("/v1/adoptable?key=org/{ORG}/Plan.pdf&bucket={office_bucket}");
    let probe = async || world.ask(Method::GET, &probed).send().await.map(|answer| answer.status());
    assert_eq!(probe().await?, StatusCode::NO_CONTENT, "the object waits at its old key");
    assert_eq!(world.http.get(&before).send().await?.status(), StatusCode::OK, "asking whether it is there moves nothing");

    let moved = Uuid::new_v4();
    let (status, file) = adopt(moved, "").await?;
    assert_eq!(
        (status, text_of(&file, "sha256"), number_of(&file, "size")),
        (StatusCode::CREATED, hex::encode(Sha256::digest(&bytes)), bytes.len() as i64),
        "{file}"
    );
    let read = world.ask(Method::GET, &format!("/v1/files/{moved}/bytes")).send().await?.bytes().await?;
    assert_eq!(read.as_ref(), bytes.as_slice(), "the file holds the bytes of the object it moved");
    assert_eq!(world.http.get(&before).send().await?.status(), StatusCode::NOT_FOUND, "the object is gone from its old key");

    world.http.put(&before).body(bytes.clone()).send().await?.error_for_status()?;
    let (status, again) = adopt(moved, "").await?;
    assert_eq!((status, text_of(&again, "error").as_str()), (StatusCode::CONFLICT, "already_stored"), "{again}");
    assert_eq!(world.http.get(&before).send().await?.status(), StatusCode::NOT_FOUND, "asked again, the move deletes what was left at the old key");

    world.http.put(&before).body(b"other bytes".to_vec()).send().await?.error_for_status()?;
    let (status, other) = adopt(moved, "").await?;
    assert_eq!((status, text_of(&other, "error").as_str()), (StatusCode::CONFLICT, "already_stored"), "{other}");
    assert_eq!(world.http.get(&before).send().await?.status(), StatusCode::OK, "an object of other bytes than the stored file's stays");
    world.http.delete(&before).send().await?.error_for_status()?;

    assert_eq!(probe().await?, StatusCode::NOT_FOUND, "a gone object is told before a move is asked for");
    let (status, missing) = adopt(Uuid::new_v4(), "").await?;
    assert_eq!((status, text_of(&missing, "error").as_str()), (StatusCode::NOT_FOUND, "no_such_file"), "{missing}");
    let (status, both) = adopt(Uuid::new_v4(), &format!("&from={moved}")).await?;
    assert_eq!((status, text_of(&both, "error").as_str()), (StatusCode::BAD_REQUEST, "bad_request"), "{both}");

    let other_office = world.tenant_buckets.of(&Org::parse("org_other")?);
    world.http.put(format!("{}/{other_office}", world.endpoint)).send().await?.error_for_status()?;
    let foreign = format!("{}/{other_office}/org/org_other/Plan.pdf", world.endpoint);
    world.http.put(&foreign).body(bytes.clone()).send().await?.error_for_status()?;
    for refused in [
        format!("&adopt=org/org_other/Plan.pdf&adopt_bucket={other_office}"),
        format!("&adopt=org/org_other/Plan.pdf&adopt_bucket={office_bucket}"),
        format!("&adopt=org/{ORG}/Plan.pdf&adopt_bucket={other_office}"),
        format!("&adopt=org/{ORG}/../../org/org_other/Plan.pdf&adopt_bucket={office_bucket}"),
        format!("&adopt=org/{ORG}//Plan.pdf&adopt_bucket={office_bucket}"),
        format!("&adopt=org/{ORG}"),
        "&adopt=base-corpus/Plan.pdf".to_owned(),
        "&adopt=Plan.pdf&adopt_bucket=../Other".to_owned(),
        format!("&adopt_bucket={office_bucket}"),
    ] {
        let (status, refusal) = world.upload_as(Uuid::new_v4(), "project:kinds", &refused, "application/pdf", Vec::new()).await?;
        assert_eq!((status, text_of(&refusal, "error").as_str()), (StatusCode::BAD_REQUEST, "bad_request"), "{refused}: {refusal}");
    }
    assert_eq!(world.http.get(&foreign).send().await?.status(), StatusCode::OK, "another office's object stays where it is");
    world.http.delete(&foreign).send().await?.error_for_status()?;
    world.http.delete(format!("{}/{other_office}", world.endpoint)).send().await?.error_for_status()?;
    world.http.delete(&old_at).send().await?.error_for_status()?;

    let listing = world.http.get(format!("{}?list-type=2", world.bucket_at)).send().await?.error_for_status()?.text().await?;
    let own = named(&listing, "Key").into_iter().find(|key| key.contains(&moved.to_string())).ok_or("the moved file has no object")?.to_owned();
    let taken = world.upload_as(Uuid::new_v4(), "project:kinds", &format!("&adopt={own}"), "application/pdf", Vec::new()).await?;
    assert_eq!(
        (taken.0, text_of(&taken.1, "error").as_str()),
        (StatusCode::BAD_REQUEST, "bad_request"),
        "an object of the service is never moved: {}",
        taken.1
    );
    let still = world.ask(Method::GET, &format!("/v1/files/{moved}/bytes")).send().await?.bytes().await?;
    assert_eq!(still.as_ref(), bytes.as_slice());
    world.closed().await
}

#[tokio::test(flavor = "multi_thread")]
async fn flow_a_row_that_no_longer_decodes_and_bytes_gone_from_the_store_are_answered_as_defects_not_outages() -> Fallible<()> {
    let _turn = ONE_AT_A_TIME.lock().await;
    let world = World::open().await?;
    let scope = format!("proj_{}", Uuid::new_v4().simple());
    let file = world.stored("application/pdf", pdf::of(&PAGES)).await?;
    let (broken, whole) = (Uuid::new_v4(), Uuid::new_v4());
    for document in [broken, whole] {
        world
            .declare(document, json!({ "file": file, "scope": scope, "name": "Plan.pdf", "wanted": "kept", "reading": { "screening": { "check": "off" } } }))
            .await?;
        world.settled(document, "kept").await?;
    }
    let database = PgPool::connect(&world.database).await?;
    sqlx::query("UPDATE files.document SET learned = '{\"coverage\": \"written by no version\"}' WHERE id = $1").bind(broken).execute(&database).await?;
    database.close().await;

    let (status, refusal) = world.answer(world.ask(Method::GET, &format!("/v1/documents/{broken}"))).await?;
    assert_eq!((status, text_of(&refusal, "error").as_str()), (StatusCode::INTERNAL_SERVER_ERROR, "internal"), "{refusal}");
    let (status, states) = world.answer(world.ask(Method::POST, "/v1/documents/states").json(&json!({ "documents": [broken, whole] }))).await?;
    let told: Vec<String> = states.get("documents").and_then(Value::as_array).into_iter().flatten().map(|document| text_of(document, "id")).collect();
    assert_eq!((status, told), (StatusCode::OK, vec![whole.to_string()]), "the states of the other documents are still told");

    let listing = world.http.get(format!("{}?list-type=2", world.bucket_at)).send().await?.error_for_status()?.text().await?;
    for key in named(&listing, "Key").into_iter().filter(|key| key.contains(&file.to_string())) {
        world.http.delete(format!("{}/{key}", world.bucket_at)).send().await?.error_for_status()?;
    }
    let (status, refusal) = world.answer(world.ask(Method::GET, &format!("/v1/files/{file}/bytes"))).await?;
    assert_eq!((status, text_of(&refusal, "error").as_str()), (StatusCode::INTERNAL_SERVER_ERROR, "internal"), "{refusal}");
    world.closed().await
}

#[tokio::test(flavor = "multi_thread")]
async fn flow_another_office_reaches_none_of_an_office_s_files_or_documents_by_their_ids() -> Fallible<()> {
    const OTHER: &str = "org_elsewhere";
    let _turn = ONE_AT_A_TIME.lock().await;
    let world = World::open().await?;
    let scope = format!("proj_{}", Uuid::new_v4().simple());
    let bytes = pdf::of(&PAGES);
    let file = world.stored("application/pdf", bytes.clone()).await?;
    let document = Uuid::new_v4();
    world
        .declare(document, json!({ "file": file, "scope": scope, "name": "Plan.pdf", "wanted": "kept", "reading": { "screening": { "check": "off" } } }))
        .await?;
    world.settled(document, "kept").await?;

    let link = json!({ "name": "Plan.pdf", "seconds": 60 });
    let declared = json!({ "file": file, "scope": "proj_elsewhere", "name": "Plan.pdf", "wanted": "kept", "reading": { "screening": { "check": "off" } } });
    let asked: Vec<(Method, String, Option<Value>)> = vec![
        (Method::GET, format!("/v1/files/{file}"), None),
        (Method::GET, format!("/v1/files/{file}/bytes"), None),
        (Method::GET, format!("/v1/files/{file}/pages"), None),
        (Method::GET, format!("/v1/files/{file}/pages/1"), None),
        (Method::GET, format!("/v1/files/{file}/pages/1/picture"), None),
        (Method::GET, format!("/v1/files/{file}/pages/1/words"), None),
        (Method::GET, format!("/v1/files/{file}/thumbnail"), None),
        (Method::POST, format!("/v1/files/{file}/link"), Some(link)),
        (Method::POST, "/v1/zip".to_owned(), Some(json!({ "entries": [{ "file": file, "path": "Plan.pdf" }] }))),
        (Method::PUT, format!("/v1/files/{}?home=project:kinds&from={file}", Uuid::new_v4()), None),
        (Method::GET, format!("/v1/documents/{document}"), None),
        (Method::PUT, format!("/v1/documents/{}", Uuid::new_v4()), Some(declared)),
        (
            Method::PUT,
            "/v1/documents".to_owned(),
            Some(
                json!({ "documents": [{ "id": Uuid::new_v4(), "file": file, "scope": "proj_elsewhere", "name": "Plan.pdf", "wanted": "kept", "reading": { "screening": { "check": "off" } } }] }),
            ),
        ),
        (
            Method::PUT,
            format!("/v1/documents/{document}"),
            Some(
                json!({ "file": Uuid::new_v4(), "scope": "proj_elsewhere", "name": "Plan.pdf", "wanted": "kept", "reading": { "screening": { "check": "off" } } }),
            ),
        ),
        (Method::DELETE, format!("/v1/documents/{document}"), None),
        (Method::DELETE, format!("/v1/files/{file}"), None),
    ];
    for (method, path, body) in asked {
        let request = world.ask_for(WEB, OTHER, method.clone(), &path);
        let request = match body {
            Some(body) => request.json(&body),
            None => request,
        };
        let (status, answer) = world.answer(request).await?;
        assert!(
            matches!(status, StatusCode::NOT_FOUND | StatusCode::NO_CONTENT | StatusCode::CONFLICT),
            "{method} {path} as another office: {status} {answer}"
        );
        assert_ne!(status, StatusCode::OK, "{method} {path} as another office answers nothing of this office's: {answer}");
    }
    let (status, states) = world.answer(world.ask_for(WEB, OTHER, Method::POST, "/v1/documents/states").json(&json!({ "documents": [document] }))).await?;
    assert_eq!((status, states.get("documents").cloned()), (StatusCode::OK, Some(json!([]))), "{states}");
    let adopt = world.ask_for(WEB, OTHER, Method::PUT, &format!("/v1/files/{}?home=project:kinds&adopt=org/{ORG}/Plan.pdf", Uuid::new_v4()));
    assert_eq!(world.answer(adopt).await?.0, StatusCode::BAD_REQUEST, "another office adopts no object of this office");
    assert_eq!(world.ask_for(WEB, OTHER, Method::DELETE, "/v1/homes/project:kinds").send().await?.status(), StatusCode::NO_CONTENT);

    assert_eq!(
        world.settled(document, "kept").await?.get("id").and_then(Value::as_str),
        Some(document.to_string().as_str()),
        "the document is still the office's"
    );
    let read = world.ask(Method::GET, &format!("/v1/files/{file}/bytes")).send().await?.bytes().await?;
    assert_eq!(read.as_ref(), bytes.as_slice(), "the file still holds its bytes");
    world.closed().await
}
