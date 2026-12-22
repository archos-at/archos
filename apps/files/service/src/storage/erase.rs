use crate::read::form::{Kind, pdf_key};
use crate::read::picture::thumbnail_key;
use crate::storage::db::Db;
use crate::storage::outbox::Outbox;
use crate::storage::store::Store;
use tokio::sync::watch;

const ERASED_AT_ONCE: i64 = 100;
const EITHER_LAYOUT: [Kind; 2] = [Kind::Pdf, Kind::Office("xlsx")];

pub(crate) async fn forgotten(db: Db, store: Store, stop: watch::Receiver<bool>) {
    let outbox = Outbox { name: "forgotten files", at_once: ERASED_AT_ONCE as usize, news: None, patience: db.patience() };
    outbox.drain(stop, || erased(&db, &store, ERASED_AT_ONCE)).await;
}

async fn erased(db: &Db, store: &Store, most: i64) -> Result<usize, Box<dyn std::error::Error + Send + Sync>> {
    let forgotten = db.forgotten_files(most).await?;
    for (file, key) in &forgotten {
        store.discard(key).await?;
        for kind in EITHER_LAYOUT {
            store.discard(&pdf_key(key, kind)).await?;
            store.discard(&thumbnail_key(key, kind)).await?;
        }
        db.erase(*file).await?;
    }
    Ok(forgotten.len())
}
