use std::fs;
use std::path::PathBuf;

const MOUNTED: &str = "/sys/fs/cgroup";
const UNLIMITED: u64 = 1 << 60;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Cgroup {
    root: PathBuf,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Pressure {
    cgroup: Cgroup,
    high_water: u64,
}

impl Cgroup {
    pub fn mounted() -> Self {
        Self::at(MOUNTED)
    }

    pub fn at(root: impl Into<PathBuf>) -> Self {
        Self { root: root.into() }
    }

    pub fn limit(&self) -> Option<u64> {
        let limit = match self.read("memory.max") {
            Some(limit) => bytes(&limit),
            None => self.read("memory/memory.limit_in_bytes").as_deref().and_then(bytes),
        };
        limit.filter(|limit| *limit < UNLIMITED)
    }

    pub fn working_set(&self) -> Option<u64> {
        let (usage, stat, evictable) = match self.read("memory.current") {
            Some(current) => (current, "memory.stat", "inactive_file"),
            None => (self.read("memory/memory.usage_in_bytes")?, "memory/memory.stat", "total_inactive_file"),
        };
        let evicted = self.read(stat).and_then(|stat| field(&stat, evictable)).unwrap_or(0);
        bytes(&usage).map(|usage| usage.saturating_sub(evicted))
    }

    fn read(&self, name: &str) -> Option<String> {
        fs::read_to_string(self.root.join(name)).ok()
    }
}

impl Pressure {
    pub fn new(cgroup: Cgroup, high_water: u64) -> Self {
        Self { cgroup, high_water }
    }

    pub fn high(&self) -> bool {
        self.cgroup.working_set().is_some_and(|working_set| working_set > self.high_water)
    }
}

fn bytes(text: &str) -> Option<u64> {
    text.trim().parse().ok()
}

fn field(stat: &str, name: &str) -> Option<u64> {
    stat.lines().find_map(|line| line.split_once(' ').filter(|(key, _)| *key == name).and_then(|(_, value)| bytes(value)))
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;

    type Outcome = Result<(), Box<dyn std::error::Error>>;

    fn group(files: &[(&str, &str)]) -> Result<(TempDir, Cgroup), std::io::Error> {
        let root = tempfile::tempdir()?;
        for (file, text) in files {
            let path = root.path().join(file);
            if let Some(folder) = path.parent() {
                fs::create_dir_all(folder)?;
            }
            fs::write(path, text)?;
        }
        let cgroup = Cgroup::at(root.path());
        Ok((root, cgroup))
    }

    #[test]
    fn a_group_of_cgroup_v2_shows_its_limit_and_what_it_cannot_drop() -> Outcome {
        let (_root, group) =
            group(&[("memory.max", "2147483648\n"), ("memory.current", "1000000000\n"), ("memory.stat", "anon 1\ninactive_file 300000000\nfile 2\n")])?;
        assert_eq!(group.limit(), Some(2 << 30));
        assert_eq!(group.working_set(), Some(700_000_000), "the file cache the kernel may evict is not counted");
        Ok(())
    }

    #[test]
    fn a_group_without_a_limit_has_none() -> Outcome {
        assert_eq!(group(&[("memory.max", "max\n")])?.1.limit(), None);
        assert_eq!(group(&[("memory/memory.limit_in_bytes", "9223372036854771712\n")])?.1.limit(), None);
        let (_root, none) = group(&[])?;
        assert_eq!((none.limit(), none.working_set()), (None, None));
        Ok(())
    }

    #[test]
    fn a_group_of_cgroup_v1_is_read_from_its_memory_controller() -> Outcome {
        let (_root, group) = group(&[
            ("memory/memory.limit_in_bytes", "1073741824\n"),
            ("memory/memory.usage_in_bytes", "600\n"),
            ("memory/memory.stat", "total_inactive_file 100\n"),
        ])?;
        assert_eq!((group.limit(), group.working_set()), (Some(1 << 30), Some(500)));
        Ok(())
    }

    #[test]
    fn pressure_is_high_only_above_the_mark() -> Outcome {
        let (_root, group) = group(&[("memory.current", "900\n")])?;
        assert!(Pressure::new(group.clone(), 800).high());
        assert!(!Pressure::new(group, 900).high());
        assert!(!Pressure::new(Cgroup::at("/nowhere"), 0).high(), "a process outside any group is never held back");
        Ok(())
    }
}
