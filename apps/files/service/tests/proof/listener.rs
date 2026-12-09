use crate::world::{Desk, Proof, Row, Sent, Settings, Trouble, World, lasting, searchable, seconds, sized};
use futures::{StreamExt, TryStreamExt};
use reqwest::StatusCode;
use std::time::{Duration, Instant};

const OFFICE: &str = "office_listener";
const FULL_DOCUMENTS: usize = 57;
const AT_ONCE: usize = 8;
const RENAMES_WHILE_HEARD: usize = 3;
const LONG_ENOUGH_TO_TELL: Duration = Duration::from_secs(15);
const LIMIT: Duration = Duration::from_secs(600);

fn untold(rows: &[Row]) -> usize {
    rows.iter().filter(|row| row.told < row.revision).count()
}

async fn rename(desk: &Desk, sent: &[Sent], to: &str) -> Proof {
    let renaming = sent.iter().map(|sent| async move {
        let (status, answer) = desk.declare(sent.document, &searchable(sent.file, &desk.scope(), &format!("{}-{to}.pdf", sent.sample.name))).await?;
        if status == StatusCode::OK { Ok(()) } else { Err(format!("renaming answered {status}: {answer}").into()) }
    });
    futures::stream::iter(renaming).buffer_unordered(AT_ONCE).try_collect().await
}

async fn until_refused_again(world: &World) -> Proof {
    let (before, asked) = (world.outside.pushes_refused(), Instant::now());
    while world.outside.pushes_refused() == before {
        assert!(asked.elapsed() < LIMIT, "the service stopped pushing to a listener that refuses");
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    Ok(())
}

#[tokio::test(flavor = "multi_thread")]
async fn the_listener_hears_every_last_revision_in_order() -> Proof {
    let world = World::deaf("listener").await?;
    let mut service = world.start("only", Settings::default()).await?;
    let documents = sized(FULL_DOCUMENTS);
    let desk = world.desk(&service, OFFICE);
    let sent = world.cycle(documents);
    desk.send_all(&sent, AT_ONCE).await?;
    world.until_settled(documents, LIMIT).await?;
    tokio::time::sleep(lasting(LONG_ENOUGH_TO_TELL)).await;
    let down = world.documents().await?;
    assert_eq!((world.outside.heard()?.len(), untold(&down)), (0, documents), "nothing counts as told while the listener is down");
    world.note("documents_settled_while_the_listener_was_down", untold(&down))?;

    world.outside.listener(Trouble::Broken);
    world.hear().await?;
    until_refused_again(&world).await?;
    rename(&desk, &sent, "renamed").await?;
    let refused = world.until_settled(documents, LIMIT).await?;
    until_refused_again(&world).await?;
    assert_eq!((world.outside.heard()?.len(), untold(&refused)), (0, documents), "nothing counts as told while the listener answers 500");

    service.kill().await?;
    let killed = world.documents().await?;
    world.note("documents_settled_and_not_yet_told_when_the_service_was_killed", untold(&killed))?;
    world.note("revisions_not_yet_told_when_the_service_was_killed", killed.iter().map(|row| row.revision - row.told).sum::<i64>())?;
    service.revive(&world.http).await?;
    until_refused_again(&world).await?;
    world.note("pushes_the_listener_refused", world.outside.pushes_refused())?;

    world.outside.listener(Trouble::None);
    let up = Instant::now();
    let rows = world.until_told(LIMIT).await?;
    world.note("seconds_from_the_listener_answering_until_every_last_revision_was_heard", seconds(up))?;
    assert_eq!(
        rows.iter().map(|row| row.revision).collect::<Vec<_>>(),
        killed.iter().map(|row| row.revision).collect::<Vec<_>>(),
        "telling changes no revision"
    );
    world.heard_every_last_revision(&rows)?;

    for round in 0..RENAMES_WHILE_HEARD {
        rename(&desk, &sent, &format!("round-{round}")).await?;
    }
    world.until_settled(documents, LIMIT).await?;
    let rows = world.until_told(LIMIT).await?;
    world.heard_every_last_revision(&rows)?;
    world.note("documents", rows.len())?;
    world.note("states_heard", world.outside.heard()?.len())?;
    world.note("last_revisions_heard", rows.len())?;
    world.note("revisions_heard_out_of_order", 0)?;
    world.close().await
}
