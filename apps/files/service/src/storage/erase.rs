use crate::storage::db::Db;
use crate::storage::outbox::Outbox;
use crate::storage::store::Store;
use tokio::sync::watch;

const ERASED_AT_ONCE: i64 = 100;
const EVERY_LAYOUT_EVER_KEPT: [&str; 4] = ["", ".sheets", ".whole-sheets", ".upright"];
const EVERY_FORM: [&str; 2] = [".pdf", ".thumb.jpg"];

pub(crate) async fn forgotten(db: Db, store: Store, stop: watch::Receiver<bool>) {
    let outbox = Outbox { name: "forgotten files", at_once: ERASED_AT_ONCE as usize, news: None, patience: db.patience() };
    outbox.drain(stop, || erased(&db, &store, ERASED_AT_ONCE)).await;
}

async fn erased(db: &Db, store: &Store, most: i64) -> Result<usize, Box<dyn std::error::Error + Send + Sync>> {
    let forgotten = db.forgotten_files(most).await?;
    for (file, key) in &forgotten {
        store.discard(key).await?;
        for made in made_from(key) {
            store.discard(&made).await?;
        }
        db.erase(*file).await?;
    }
    Ok(forgotten.len())
}

fn made_from(original: &str) -> impl Iterator<Item = String> {
    EVERY_LAYOUT_EVER_KEPT.into_iter().flat_map(move |layout| EVERY_FORM.map(|form| format!("{original}{layout}{form}")))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::read::form::{Kind, pdf_key};
    use crate::read::picture::thumbnail_key;

    #[test]
    fn a_file_is_erased_with_every_form_made_from_it_now_or_before() {
        let made: Vec<String> = made_from("org/a").collect();
        for kind in [Kind::Pdf, Kind::Office("xlsx"), Kind::Office("docx"), Kind::Drawing, Kind::Picture] {
            assert!(made.contains(&pdf_key("org/a", kind)) && made.contains(&thumbnail_key("org/a", kind)), "{kind:?}");
        }
        assert!(["org/a.thumb.jpg", "org/a.sheets.pdf", "org/a.sheets.thumb.jpg"].iter().all(|before| made.iter().any(|key| key == before)));
    }
}
