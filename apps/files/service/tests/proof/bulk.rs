use crate::world::{Proof, Row, Settings, World, seconds, share, sized, sorted};
use std::time::{Duration, Instant};

const OFFICE: &str = "office_big";
const NEIGHBOUR: &str = "office_small";
const UPLOADS_AT_ONCE: usize = 16;
const HEAD_START: Duration = Duration::from_secs(2);
const LIMIT: Duration = Duration::from_secs(1800);

fn waits(rows: &[Row], org: &str) -> Vec<f64> {
    sorted(rows.iter().filter(|row| row.org == org).map(Row::waited).collect())
}

#[tokio::test(flavor = "multi_thread")]
async fn a_big_offices_day_of_uploads_does_not_make_a_small_office_wait() -> Proof {
    let world = World::open("bulk").await?;
    let settings = Settings::default();
    let service = world.start("only", settings).await?;
    let (big, small) = (world.desk(&service, OFFICE), world.desk(&service, NEIGHBOUR));
    let (bulk, few) = (world.cycle(sized(556)), world.cycle(5));
    let started = Instant::now();
    let a_moment_later = async {
        tokio::time::sleep(HEAD_START).await;
        small.send_all(&few, few.len()).await
    };
    let (mut expected, neighbours) = tokio::try_join!(big.send_all(&bulk, UPLOADS_AT_ONCE), a_moment_later)?;
    world.note("all_uploads_answered_after_seconds", seconds(started))?;
    expected.extend(neighbours);
    world.until_settled(expected.len(), LIMIT).await?;
    let total = started.elapsed().as_secs_f64();
    let rows = world.all_searchable(&expected).await?;
    world.store_holds_exactly_the_files().await?;
    let points = world.index_shows_exactly(&rows).await?;
    let settlements = world.settlements()?;
    for row in &rows {
        assert_eq!(row.claim, 1, "{} was claimed once", row.name);
        assert_eq!(settlements.get(&row.id).map(Vec::len), Some(1), "{} was settled once", row.name);
        let desk = if row.org == OFFICE { &big } else { &small };
        let (_, seen) = desk.seen(row.id).await?;
        assert_eq!((seen.pointer("/state"), seen.pointer("/pages")), (Some(&"searchable".into()), Some(&row.pages.into())), "{} as a reader sees it", row.name);
    }
    let ahead_of = |late: &Row, done_by: time::OffsetDateTime| {
        rows.iter().filter(|row| row.org == OFFICE && row.uploaded < late.uploaded && row.changed > done_by).count()
    };
    for late in rows.iter().filter(|row| row.org == NEIGHBOUR) {
        let (backlog, overtaken) = (ahead_of(late, late.uploaded), ahead_of(late, late.changed));
        world.note("big_office_files_waiting_when_the_small_office_uploaded", backlog)?;
        world.note("of_those_still_waiting_when_the_small_office_file_was_searchable", overtaken)?;
        assert!(backlog > 4 * settings.at_once && 2 * overtaken >= backlog, "{} waited behind the backlog: {backlog} ahead, {overtaken} overtaken", late.name);
    }
    let told = world.until_told(LIMIT).await?;
    world.heard_every_last_revision(&told)?;
    let (big_waits, small_waits) = (waits(&rows, OFFICE), waits(&rows, NEIGHBOUR));
    let pages: i64 = rows.iter().map(|row| i64::from(row.pages.unwrap_or(0))).sum();
    world.note("files", rows.len())?;
    world.note("megabytes", rows.iter().map(|row| row.size).sum::<i64>() >> 20)?;
    world.note("pages", pages)?;
    world.note("passages_embedded_and_shown_by_the_index", points)?;
    world.note("total_seconds", format!("{total:.2}"))?;
    world.note("files_per_second", format!("{:.1}", rows.len() as f64 / total))?;
    world.note("pages_per_second", format!("{:.0}", pages as f64 / total))?;
    world.note("big_office_seconds_from_upload_to_searchable_middle", format!("{:.2}", share(&big_waits, 0.5)))?;
    world.note("big_office_seconds_from_upload_to_searchable_95th", format!("{:.2}", share(&big_waits, 0.95)))?;
    world.note("big_office_seconds_from_upload_to_searchable_longest", format!("{:.2}", share(&big_waits, 1.0)))?;
    world.note("small_office_seconds_from_upload_to_searchable_middle", format!("{:.2}", share(&small_waits, 0.5)))?;
    world.note("small_office_seconds_from_upload_to_searchable_longest", format!("{:.2}", share(&small_waits, 1.0)))?;
    world.note("service_peak_memory_megabytes", service.peak_megabytes()?)?;
    world.close().await
}
