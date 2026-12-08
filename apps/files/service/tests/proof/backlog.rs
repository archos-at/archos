use crate::world::{Fallible, Proof, Settings, World, number_of, sized, text_of};
use std::collections::HashMap;
use std::time::{Duration, Instant};
use uuid::Uuid;

const OFFICE: &str = "office_big";
const NEIGHBOUR: &str = "office_small";
const FULL_FILES: usize = 304;
const UPLOADS_AT_ONCE: usize = 16;
const AT_ONCE: usize = 4;
const LIMIT: Duration = Duration::from_secs(1800);

async fn drained_by(world: &World, round: &'static str, instances: usize) -> Fallible<(f64, HashMap<Uuid, i32>)> {
    let front = world.start(&format!("{round}-front"), Settings { at_once: 0, ..Settings::default() }).await?;
    let before = world.documents().await?.len();
    let mut expected = world.desk(&front, OFFICE).send_all(&world.cycle(sized(FULL_FILES)), UPLOADS_AT_ONCE).await?;
    let late = world.desk(&front, NEIGHBOUR).send_all(&world.copies("raumprogramm-berlin", 5)?, 1).await?;
    let mut workers = Vec::new();
    let started = Instant::now();
    for instance in 0..instances {
        workers.push(world.start(&format!("{round}-worker-{instance}"), Settings { at_once: AT_ONCE, ..Settings::default() }).await?);
    }
    let rows = world.until_settled(before + expected.len() + late.len(), LIMIT).await?;
    let took = started.elapsed().as_secs_f64();
    let settlements = world.settlements()?;
    let mut share: HashMap<&str, usize> = HashMap::new();
    for row in rows.iter().filter(|row| expected.contains_key(&row.id) || late.contains_key(&row.id)) {
        assert_eq!(row.claim, 1, "{} was claimed by one instance only", row.name);
        let by = settlements.get(&row.id).map(Vec::as_slice).unwrap_or_default();
        let [settled] = by else { return Err(format!("{} was settled {} times", row.name, by.len()).into()) };
        *share.entry(settled.split_once(':').map_or("", |(instance, _)| instance)).or_default() += 1;
    }
    assert_eq!(share.len(), instances, "every instance took part: {share:?}");
    for small in rows.iter().filter(|row| late.contains_key(&row.id)) {
        let before_it = rows.iter().filter(|row| expected.contains_key(&row.id) && row.changed < small.changed).count();
        world.note(&format!("{round}_big_office_files_searchable_before_a_small_office_file"), before_it)?;
        let fair = late.len() + 2 * AT_ONCE * instances;
        assert!(before_it <= fair, "{} waited behind {before_it} of the big office's files, more than its turn allows ({fair})", small.name);
    }
    world.until_told(LIMIT).await?;
    expected.extend(late);
    let drained = world.all_searchable(&expected).await?;
    world.note(&format!("{round}_passages_shown_by_the_index"), world.index_shows_exactly(&drained).await?)?;
    world.note(&format!("{round}_files"), expected.len())?;
    world.note(&format!("{round}_seconds"), format!("{took:.2}"))?;
    world.note(&format!("{round}_files_per_second"), format!("{:.1}", expected.len() as f64 / took))?;
    world.note(&format!("{round}_files_by_instance"), format!("{share:?}"))?;
    Ok((took, expected))
}

#[tokio::test(flavor = "multi_thread")]
async fn two_instances_share_a_backlog_without_working_a_document_twice() -> Proof {
    let world = World::open("backlog").await?;
    let (alone, mut expected) = drained_by(&world, "one", 1).await?;
    world.forget_collections().await?;
    let (together, more) = drained_by(&world, "two", 2).await?;
    world.note("two_instances_against_one", format!("{:.2}x", alone / together))?;
    expected.extend(more);
    let rows = world.all_searchable(&expected).await?;
    world.store_holds_exactly_the_files().await?;
    let (mut last, mut newest): (HashMap<String, i64>, HashMap<String, i64>) = (HashMap::new(), HashMap::new());
    let mut backwards = 0;
    for told in world.outside.heard()? {
        let (id, revision) = (text_of(&told, "id"), number_of(&told, "revision"));
        if last.insert(id.clone(), revision).is_some_and(|before| before > revision) {
            backwards += 1;
        }
        let known = newest.entry(id).or_default();
        *known = revision.max(*known);
    }
    world.note("pushes_that_told_an_older_revision_after_a_newer_one", backwards)?;
    for row in &rows {
        assert_eq!(newest.get(&row.id.to_string()), Some(&row.revision), "the newest revision the listener heard of {} is its last", row.name);
    }
    world.close().await
}
