use crate::world::{Fallible, HOME, Proof, Service, Settings, WEB, World, searchable};
use reqwest::StatusCode;
use serde_json::Value;
use std::time::{Duration, Instant};
use tokio::io::AsyncWriteExt;
use tokio::net::TcpStream;
use uuid::Uuid;

const OFFICE: &str = "office_edges";
const STRANGER: &str = "office_stranger";
const SMALL_LIMIT: u64 = 1 << 20;
const CUT_AFTER: usize = 16 << 20;
const CUT_OFF_LENGTH: usize = 24 << 20;
const LIMIT: Duration = Duration::from_secs(20);

fn upload_path(file: Uuid) -> String {
    format!("/v1/files/{file}?home={HOME}")
}

async fn refused(world: &World, service: &Service, headers: &[(&str, &str)]) -> Fallible<(StatusCode, Option<String>)> {
    let mut request = world.http.put(format!("{}{}", service.base, upload_path(Uuid::new_v4()))).body("%PDF-1.7");
    for (name, value) in headers {
        request = request.header(*name, *value);
    }
    let answer = request.send().await?;
    let status = answer.status();
    let code = answer.json::<Value>().await?.pointer("/error").and_then(Value::as_str).map(str::to_owned);
    Ok((status, code))
}

async fn nothing_kept(world: &World, why: &str) -> Proof {
    let started = Instant::now();
    while world.open_uploads().await? > 0 || world.keys().await?.len() > 1 {
        assert!(started.elapsed() < LIMIT, "{why}: left behind {:?} and {} open uploads", world.keys().await?, world.open_uploads().await?);
        tokio::time::sleep(Duration::from_millis(100)).await;
    }
    assert_eq!(world.stored().await?.len(), 1, "{why}: no row was added");
    Ok(())
}

#[tokio::test(flavor = "multi_thread")]
async fn uploads_that_must_not_be_kept_leave_nothing_behind() -> Proof {
    let world = World::open("edges").await?;
    let service = world.start("usual", Settings::default()).await?;
    let strict = world.start("strict", Settings { max_bytes: SMALL_LIMIT, ..Settings::default() }).await?;
    let desk = world.desk(&service, OFFICE);
    let (first, second) = (world.sample("geg")?, world.sample("hoai")?);

    let id = Uuid::new_v4();
    assert_eq!(desk.upload(id, "", first.bytes.clone()).await?.status(), StatusCode::CREATED);
    let again = desk.upload(id, "", second.bytes.clone()).await?;
    assert_eq!(again.status(), StatusCode::CONFLICT, "the same id twice");
    let shown: Value = again.json().await?;
    let kept = (shown.pointer("/error"), shown.pointer("/file/home"), shown.pointer("/file/size"));
    assert_eq!(kept, (Some(&"already_stored".into()), Some(&HOME.into()), Some(&first.bytes.len().into())), "the answer shows what is stored");
    nothing_kept(&world, "the same id twice").await?;

    let too_large = world.desk(&strict, OFFICE).upload(Uuid::new_v4(), "", vec![0; SMALL_LIMIT as usize + (SMALL_LIMIT as usize >> 1)].into()).await?;
    assert_eq!(too_large.status(), StatusCode::PAYLOAD_TOO_LARGE, "a body over the limit");
    assert_eq!(too_large.json::<Value>().await?.pointer("/error"), Some(&"too_large".into()));
    nothing_kept(&world, "a body over the limit").await?;

    let mut wire = TcpStream::connect(service.base.trim_start_matches("http://")).await?;
    let head = format!(
        "PUT {} HTTP/1.1\r\nhost: proof\r\nx-internal-token: {WEB}\r\nx-organization-id: {OFFICE}\r\ncontent-length: {CUT_OFF_LENGTH}\r\n\r\n",
        upload_path(Uuid::new_v4())
    );
    wire.write_all(head.as_bytes()).await?;
    wire.write_all(&vec![0; CUT_AFTER]).await?;
    wire.flush().await?;
    tokio::time::sleep(Duration::from_millis(500)).await;
    assert_eq!(world.open_uploads().await?, 1, "the cut-off upload had reached the store");
    drop(wire);
    nothing_kept(&world, "a client that disconnects mid-body").await?;

    let missing = desk.declare(Uuid::new_v4(), &searchable(Uuid::new_v4(), &desk.scope(), "nothing.pdf")).await?;
    assert_eq!((missing.0, missing.1.pointer("/error")), (StatusCode::NOT_FOUND, Some(&"no_such_file".into())), "a document of a file that is not stored");
    let unnamed = desk.declare(Uuid::new_v4(), &searchable(id, &desk.scope(), "")).await?;
    assert_eq!(unnamed.0, StatusCode::UNPROCESSABLE_ENTITY, "a document without a name breaks its schema");
    assert_eq!(world.documents().await?.len(), 0, "a refused declaration leaves no row");

    let both = [("x-internal-token", WEB), ("x-organization-id", OFFICE)];
    assert_eq!(
        refused(&world, &service, &[("x-internal-token", "wrong"), ("x-organization-id", OFFICE)]).await?,
        (StatusCode::UNAUTHORIZED, Some("not_allowed".to_owned()))
    );
    assert_eq!(refused(&world, &service, &[("x-organization-id", OFFICE)]).await?, (StatusCode::UNAUTHORIZED, Some("not_allowed".to_owned())));
    assert_eq!(refused(&world, &service, &[("x-internal-token", WEB)]).await?, (StatusCode::BAD_REQUEST, Some("bad_request".to_owned())));
    assert_eq!(refused(&world, &service, &both).await?.0, StatusCode::CREATED, "the same request with both headers is accepted");
    let stranger = world.desk(&service, STRANGER);
    assert_eq!(stranger.file(id).await?.0, StatusCode::NOT_FOUND, "another organisation does not see the file");
    assert_eq!(stranger.forget(id).await?, StatusCode::NOT_FOUND, "another organisation cannot remove the file");
    let theirs = stranger.declare(Uuid::new_v4(), &searchable(id, &stranger.scope(), "theirs.pdf")).await?;
    assert_eq!(theirs.0, StatusCode::NOT_FOUND, "another organisation cannot declare a document of the file");
    assert_eq!(desk.file(id).await?.0, StatusCode::OK);
    world.close().await
}
