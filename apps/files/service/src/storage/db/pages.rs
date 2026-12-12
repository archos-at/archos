use super::{Db, DbError, JsonWithoutNul, TextWithoutNul};
use crate::domain::{FileId, Org, PageText};
use crate::read::understanding::PageRead;
use sqlx::types::Json;

impl Db {
    pub(crate) async fn keep_pages(&self, file: FileId, pages: &[PageText]) -> Result<(), DbError> {
        let numbers: Vec<i32> = pages.iter().map(|page| page.number).collect();
        let widths: Vec<f32> = pages.iter().map(|page| page.width).collect();
        let heights: Vec<f32> = pages.iter().map(|page| page.height).collect();
        let texts: Vec<TextWithoutNul<'_>> = pages.iter().map(|page| TextWithoutNul(&page.text)).collect();
        let reads: Vec<Option<JsonWithoutNul<&PageRead>>> = pages.iter().map(|page| page.read.as_ref().map(|read| JsonWithoutNul(&read.0))).collect();
        let mut change = self.pool.begin().await?;
        sqlx::query("DELETE FROM files.page WHERE file = $1").bind(file).execute(&mut *change).await?;
        sqlx::query(
            "INSERT INTO files.page (file, number, width, height, text, read)
             SELECT $1, * FROM unnest($2::integer[], $3::real[], $4::real[], $5::text[], $6::jsonb[])",
        )
        .bind(file)
        .bind(numbers)
        .bind(widths)
        .bind(heights)
        .bind(texts)
        .bind(reads)
        .execute(&mut *change)
        .await?;
        sqlx::query("UPDATE files.file SET pages = $2 WHERE id = $1").bind(file).bind(pages.len() as i32).execute(&mut *change).await?;
        Ok(change.commit().await?)
    }

    pub(crate) async fn keep_page(&self, file: FileId, page: &PageText) -> Result<(), DbError> {
        sqlx::query(
            "INSERT INTO files.page (file, number, width, height, text, read) VALUES ($1, $2, $3, $4, $5, $6)
             ON CONFLICT (file, number) DO UPDATE SET width = EXCLUDED.width, height = EXCLUDED.height, text = EXCLUDED.text, read = EXCLUDED.read",
        )
        .bind(file)
        .bind(page.number)
        .bind(page.width)
        .bind(page.height)
        .bind(TextWithoutNul(&page.text))
        .bind(page.read.as_ref().map(|read| JsonWithoutNul(&read.0)))
        .execute(&self.pool)
        .await?;
        Ok(())
    }

    pub(crate) async fn forget_pages(&self, file: FileId) -> Result<(), DbError> {
        sqlx::query("DELETE FROM files.page WHERE file = $1").bind(file).execute(&self.pool).await?;
        Ok(())
    }

    pub(crate) async fn pages_read(&self, file: FileId) -> Result<Vec<PageRead>, DbError> {
        let read = sqlx::query_scalar::<_, Json<PageRead>>("SELECT read FROM files.page WHERE file = $1 AND read IS NOT NULL ORDER BY number");
        Ok(read.bind(file).fetch_all(&self.pool).await?.into_iter().map(|read| read.0).collect())
    }

    pub(crate) async fn page(&self, org: &Org, id: FileId, number: i32) -> Result<Option<PageText>, DbError> {
        let page = sqlx::query_as::<_, PageText>(
            "SELECT p.number, p.width, p.height, p.text, p.read FROM files.page p JOIN files.file f ON f.id = p.file
             WHERE f.id = $1 AND f.org = $2 AND NOT f.gone AND p.number = $3",
        )
        .bind(id)
        .bind(org)
        .bind(number)
        .fetch_optional(&self.pool)
        .await?;
        Ok(page)
    }

    pub(crate) async fn pages(&self, id: FileId, from: i32, limit: i32) -> Result<Vec<PageText>, DbError> {
        let pages =
            sqlx::query_as::<_, PageText>("SELECT number, width, height, text, read FROM files.page WHERE file = $1 AND number >= $2 ORDER BY number LIMIT $3")
                .bind(id)
                .bind(from)
                .bind(limit)
                .fetch_all(&self.pool)
                .await?;
        Ok(pages)
    }
}
