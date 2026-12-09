use reqwest::{ClientBuilder, Url};
use reqwest_ssrf_guard::{Acl, AclError};
use std::error::Error;
use std::net::IpAddr;

pub const SETTING: &str = "BYOK_ALLOW_PRIVATE_BASE_URLS";
const NAMES_ONLY_A_PRIVATE_NETWORK_KNOWS: [&str; 5] = ["localhost", "local", "localdomain", "internal", "svc"];

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum Reach {
    #[default]
    Public,
    Anywhere,
}

#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum Refused {
    #[error("the office's base URL is not a URL")]
    NotAUrl,
    #[error("the office's base URL is not https")]
    NotHttps,
    #[error("the office's base URL carries a user or a password")]
    Credentials,
    #[error("the office's base URL names a host only a private network knows: {0}")]
    PrivateName(String),
    #[error("the office's base URL names a private, loopback, link-local or cluster address: {0}")]
    PrivateAddress(IpAddr),
    #[error("the office's base URL resolves to no public address: {0}")]
    ResolvesPrivate(String),
}

impl From<AclError> for Refused {
    fn from(refused: AclError) -> Self {
        match refused {
            AclError::DeniedIp(address) => Self::PrivateAddress(address),
            AclError::DeniedHost(host) => Self::PrivateName(host),
            other => Self::ResolvesPrivate(other.to_string()),
        }
    }
}

impl Reach {
    pub fn from_setting(value: Option<&str>) -> Self {
        if value.is_some_and(|value| value.eq_ignore_ascii_case("true")) { Self::Anywhere } else { Self::Public }
    }

    pub fn admitted(self, address: &str) -> Result<Url, Refused> {
        let url = Url::parse(address).map_err(|_| Refused::NotAUrl)?;
        if self == Self::Anywhere {
            return Ok(url);
        }
        if url.scheme() != "https" {
            return Err(Refused::NotHttps);
        }
        if !url.username().is_empty() || url.password().is_some() {
            return Err(Refused::Credentials);
        }
        public().validate_url(&url)?;
        Ok(url)
    }

    pub fn client(self, builder: ClientBuilder) -> ClientBuilder {
        match self {
            Self::Anywhere => builder,
            Self::Public => public().configure(builder).no_proxy().https_only(true),
        }
    }
}

pub fn refusal_in(error: &(dyn Error + 'static)) -> Option<Refused> {
    if let Some(refused) = error.downcast_ref::<AclError>() {
        return Some(Refused::from(refused.clone()));
    }
    match error.downcast_ref::<std::io::Error>().and_then(std::io::Error::get_ref) {
        Some(inner) => refusal_in(inner),
        None => error.source().and_then(refusal_in),
    }
}

fn public() -> Acl {
    public_addresses().deny_host_when(only_a_private_network_knows)
}

fn public_addresses() -> Acl {
    Acl::new().deny_local_network().deny_ip_when(|address: IpAddr| address.is_multicast() || address.is_unspecified())
}

fn only_a_private_network_knows(host: &str) -> bool {
    let last_label = host.rsplit('.').next().unwrap_or(host);
    !host.contains('.') || NAMES_ONLY_A_PRIVATE_NETWORK_KNOWS.iter().any(|name| *name == last_label)
}

#[cfg(test)]
mod tests {
    use super::*;
    use reqwest::dns::Resolve;

    #[test]
    fn a_public_https_endpoint_is_admitted() {
        for address in ["https://my-resource.openai.azure.com/openai/v1", "https://openrouter.ai/api/v1", "https://8.8.8.8/v1", "https://[2606:4700::1111]/v1"]
        {
            assert!(Reach::Public.admitted(address).is_ok(), "{address}");
        }
    }

    #[test]
    fn a_private_loopback_link_local_or_cluster_address_is_refused() {
        let refused = |address: &str| Reach::Public.admitted(address).err();
        for address in [
            "https://127.0.0.1/v1",
            "https://10.0.0.5/v1",
            "https://172.16.0.1/v1",
            "https://192.168.1.1/v1",
            "https://100.64.0.1/v1",
            "https://0.0.0.0/v1",
            "https://[::1]/v1",
            "https://[fd00:ec2::254]/v1",
            "https://[fe80::1]/v1",
            "https://[::ffff:10.0.0.1]/v1",
            "https://[64:ff9b::a00:1]/v1",
            "https://2130706433/v1",
            "https://0x7f.1/v1",
        ] {
            assert!(matches!(refused(address), Some(Refused::PrivateAddress(_))), "{address}: {:?}", refused(address));
        }
    }

    #[test]
    fn a_cloud_metadata_endpoint_is_refused() {
        for address in ["https://169.254.169.254/latest/meta-data", "https://100.100.100.200/latest/meta-data", "https://[fd00:ec2::254]/latest"] {
            assert!(matches!(Reach::Public.admitted(address), Err(Refused::PrivateAddress(_))), "{address}");
        }
    }

    #[test]
    fn a_name_only_a_private_network_knows_is_refused() {
        for address in [
            "https://localhost/v1",
            "https://frontend:3000/v1",
            "https://qdrant.grid.svc/v1",
            "https://qdrant.grid.svc.cluster.local/v1",
            "https://llm.corp.internal/v1",
            "https://printer.local/v1",
            "https://LOCALHOST./v1",
        ] {
            assert!(matches!(Reach::Public.admitted(address), Err(Refused::PrivateName(_))), "{address}");
        }
    }

    #[test]
    fn plain_http_credentials_and_no_url_are_refused() {
        assert_eq!(Reach::Public.admitted("http://gateway.example.com/v1"), Err(Refused::NotHttps));
        assert_eq!(Reach::Public.admitted("https://user:pw@gateway.example.com/v1"), Err(Refused::Credentials));
        assert_eq!(Reach::Public.admitted("not a url"), Err(Refused::NotAUrl));
    }

    #[test]
    fn the_operator_may_allow_private_gateways() {
        assert_eq!(Reach::from_setting(Some("true")), Reach::Anywhere);
        assert_eq!(Reach::from_setting(Some("false")), Reach::Public);
        assert_eq!(Reach::from_setting(None), Reach::Public);
        assert!(Reach::Anywhere.admitted("http://127.0.0.1:9/office/v1").is_ok());
    }

    #[tokio::test]
    async fn a_name_that_resolves_to_a_private_address_is_refused_when_connecting() -> Result<(), Box<dyn Error>> {
        let name = "localhost".parse::<reqwest::dns::Name>().map_err(|_| "localhost is no name")?;
        let refused = public_addresses().resolve(name).await.err().and_then(|error| refusal_in(error.as_ref()));
        assert!(matches!(refused, Some(Refused::ResolvesPrivate(_))), "{refused:?}");
        Ok(())
    }
}
