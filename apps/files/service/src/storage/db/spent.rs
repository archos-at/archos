use super::{Db, DbError, TextWithoutNul};
use crate::domain::{DocumentId, Org};
use crate::outside::guard::spend::{Spending, Spent};
use sqlx::{Postgres, Transaction};

impl Db {
    pub(crate) async fn spend(&self, org: &Org, document: DocumentId, spending: &Spending) -> Result<(), DbError> {
        sqlx::query(
            "INSERT INTO files.spent (org, document, role, requested, model, generation, input_tokens, cached_tokens, output_tokens, cost_usd, own_key)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)",
        )
        .bind(org)
        .bind(document)
        .bind(spending.role)
        .bind(TextWithoutNul(&spending.requested))
        .bind(TextWithoutNul(&spending.model))
        .bind(TextWithoutNul(&spending.generation))
        .bind(spending.input_tokens)
        .bind(spending.cached_tokens)
        .bind(spending.output_tokens)
        .bind(spending.cost_usd)
        .bind(spending.own_key)
        .execute(&self.pool)
        .await?;
        Ok(())
    }

    pub(crate) async fn unbooked(&self, most: i64) -> Result<(Booking, Vec<Spent>), DbError> {
        let mut change = self.pool.begin().await?;
        let unbooked = sqlx::query_as::<_, Spent>("SELECT * FROM files.spent ORDER BY id LIMIT $1 FOR UPDATE SKIP LOCKED");
        let spent = unbooked.bind(most).fetch_all(&mut *change).await?;
        Ok((Booking(change), spent))
    }
}

#[derive(Debug)]
pub(crate) struct Booking(Transaction<'static, Postgres>);

impl Booking {
    pub(crate) async fn booked(&mut self, ids: &[i64]) -> Result<(), DbError> {
        sqlx::query("DELETE FROM files.spent WHERE id = ANY($1)").bind(ids).execute(&mut *self.0).await?;
        Ok(())
    }

    pub(crate) async fn done(self) -> Result<(), DbError> {
        Ok(self.0.commit().await?)
    }
}
