use testing::bulk::Failure;

#[global_allocator]
static ALLOCATOR: tikv_jemallocator::Jemalloc = tikv_jemallocator::Jemalloc;

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn a_bulk_read_stays_inside_the_pod_with_jemalloc() -> Result<(), Failure> {
    testing::resident::bulk_read_within_the_pod("jemalloc").await
}
