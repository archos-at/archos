import * as k8s from "@pulumi/kubernetes";
import * as pulumi from "@pulumi/pulumi";
import { DeployConfig } from "../config";
import { CMS } from "../config/cms";
import { installBasicAuthSecret, installCnpgCluster } from "./cnpg";

export const CMS_PG_HOST = `${CMS.cluster}-rw.${CMS.namespace}.svc`;
export const CMS_PG_CA_SECRET = `${CMS.cluster}-ca`; // pragma: allowlist secret

export interface CmsPostgres {
  cluster: k8s.apiextensions.CustomResource;
  ready: pulumi.Resource[];
}

export function installCmsPostgres(
  cfg: DeployConfig,
  provider: k8s.Provider,
  dependsOn: pulumi.Resource[],
): CmsPostgres {
  const pg = cfg.cms.postgres;
  const namespace = CMS.namespace;
  const owner = installBasicAuthSecret("cms-pg-owner", { name: "cms-pg-owner", namespace }, CMS.owner, pg.password, {
    provider,
    dependsOn,
  });
  return installCnpgCluster(cfg, provider, {
    name: CMS.cluster,
    namespace,
    configPrefix: "cmsPg",
    instances: pg.instances,
    storageSize: pg.storageSize,
    resources: { requests: { cpu: "100m", memory: "512Mi" }, limits: { cpu: "1", memory: "512Mi" } },
    parameters: { max_connections: String(CMS.maxConnections), shared_buffers: "128MB" },
    bootstrap: { database: CMS.database, owner: CMS.owner, secret: owner.metadata.name },
    roles: [{ name: CMS.owner, passwordSecret: owner.metadata.name, connectionLimit: CMS.maxConnections - 10 }],
    backups: pg.backups,
    secrets: [owner],
    dependsOn,
  });
}
