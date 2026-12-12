use testing::bulk::Failure;

#[global_allocator]
static ALLOCATOR: mimalloc::MiMalloc = mimalloc::MiMalloc;

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn a_bulk_read_stays_inside_the_pod_with_mimalloc() -> Result<(), Failure> {
    testing::resident::bulk_read_within_the_pod("mimalloc").await
}
