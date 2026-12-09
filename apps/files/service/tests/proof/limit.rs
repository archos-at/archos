use crate::world::{Fallible, Proof, Settings, World, number_of, text_of};
use futures::{StreamExt, TryStreamExt};
use reqwest::StatusCode;
use serde_json::Value;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;
use uuid::Uuid;

const OFFICE: &str = "office_limit";
const UPLOADS: usize = 190;
const AT_ONCE: usize = 32;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Answered {
    Accepted,
    Refused,
    CutOff,
}

#[tokio::test(flavor = "multi_thread")]
async fn the_byte_limit_holds_while_many_upload_at_once() -> Proof {
    let world = World::open("limit").await?;
    let idle = Settings { at_once: 0, ..Settings::default() };
    let (one, other) = (world.start("one", idle).await?, world.start("other", idle).await?);
    let desks = [world.desk(&one, OFFICE), world.desk(&other, OFFICE)];
    let files = world.cycle(UPLOADS);
    let offered: i64 = files.iter().map(|sent| sent.sample.bytes.len() as i64).sum();
    let limit = offered * 2 / 5;
    let uploading = AtomicBool::new(true);
    let watching = async {
        let mut most = 0;
        while uploading.load(Ordering::SeqCst) {
            most = most.max(world.stored().await?.iter().filter(|file| !file.gone).map(|file| file.size).sum::<i64>());
            tokio::time::sleep(Duration::from_millis(2)).await;
        }
        Ok::<_, Box<dyn std::error::Error + Send + Sync>>(most)
    };
    let sending = async {
        let sending = files.iter().zip(desks.iter().cycle()).map(|(sent, desk)| async move {
            let size = sent.sample.bytes.len() as i64;
            let Ok(answer) = desk.upload(sent.file, &format!("&limit={limit}"), sent.sample.bytes.clone()).await else {
                return Ok((Answered::CutOff, sent.file, size));
            };
            let (status, said) = (answer.status(), answer.json::<Value>().await?);
            match (status, text_of(&said, "error").as_str()) {
                (StatusCode::CREATED, _) => Ok((Answered::Accepted, sent.file, size)),
                (StatusCode::INSUFFICIENT_STORAGE, "over_limit") => {
                    assert!(number_of(&said, "used") <= limit && number_of(&said, "limit") == limit, "a refusal says what is used: {said}");
                    Ok((Answered::Refused, sent.file, size))
                }
                _ => Err(format!("an upload answered {status}: {said}").into()),
            }
        });
        let answers: Fallible<Vec<(Answered, Uuid, i64)>> = futures::stream::iter(sending).buffer_unordered(AT_ONCE).try_collect().await;
        uploading.store(false, Ordering::SeqCst);
        answers
    };
    let (most, answers) = tokio::try_join!(watching, sending)?;
    let stored: i64 = world.stored().await?.iter().map(|file| file.size).sum();
    let sized = |how: Answered| answers.iter().filter(move |(answered, _, _)| *answered == how).map(|(_, _, size)| *size);
    let accepted: i64 = sized(Answered::Accepted).sum();
    assert_eq!(stored, accepted, "what is stored is what was accepted");
    assert!(stored <= limit && most <= limit, "the stored sum passed the limit of {limit}: {stored} at the end, {most} at most");
    let would_have_fitted = sized(Answered::Refused).chain(sized(Answered::CutOff)).filter(|size| stored + size <= limit).count();
    assert_eq!(would_have_fitted, 0, "no upload was refused that fits under the limit even now");
    assert!(sized(Answered::Refused).count() > 0 && accepted > 0, "the limit must refuse some uploads and accept others");
    for (_, file, _) in answers.iter().filter(|(answered, _, _)| *answered != Answered::Accepted) {
        assert_eq!(desks.first().ok_or("no desk")?.file(*file).await?.0, StatusCode::NOT_FOUND, "a refused upload has no row");
    }
    for desk in &desks {
        assert_eq!(desk.usage().await?, stored, "usage as a reader sees it");
    }
    world.store_holds_exactly_the_files().await?;
    world.note("uploads_at_once", AT_ONCE)?;
    world.note("uploads", answers.len())?;
    world.note("accepted", sized(Answered::Accepted).count())?;
    world.note("refused_with_over_limit", sized(Answered::Refused).count())?;
    world.note("refused_before_the_body_was_read_so_the_client_saw_a_broken_connection", sized(Answered::CutOff).count())?;
    world.note("bytes_offered", offered)?;
    world.note("limit_bytes", limit)?;
    world.note("bytes_stored_at_the_end", stored)?;
    world.note("most_bytes_stored_at_any_look", most)?;
    world.note("objects_left_by_refused_uploads", 0)?;
    world.close().await
}
