use crate::domain::{Failure, File};
use crate::work::Hands;
use bytes::Bytes;

pub async fn pdf_form(_hands: &Hands, _file: &File) -> Result<Bytes, Failure> {
    Err(Failure::Unsupported)
}
