import * as pulumi from "@pulumi/pulumi";
import { createHmac, createPrivateKey, createPublicKey } from "node:crypto";

const ED25519_PKCS8_PREFIX = Buffer.from("302e020100300506032b657004220420", "hex");

export interface SigningKeyPair {
  privateKey: pulumi.Output<string>;
  publicKey: pulumi.Output<string>;
  acceptedPublicKeys: pulumi.Output<string>;
}

function ed25519PublicKey(pkcs8Base64: pulumi.Output<string>): pulumi.Output<string> {
  return pkcs8Base64.apply((der) => {
    const key = createPrivateKey({ key: Buffer.from(der, "base64"), format: "der", type: "pkcs8" });
    const { x } = createPublicKey(key).export({ format: "jwk" });
    if (key.asymmetricKeyType !== "ed25519" || !x) throw new Error("a files signing key is not an Ed25519 private key in PKCS#8 DER, base64");
    return x;
  });
}

export function ed25519KeyPair(pkcs8Base64: pulumi.Output<string>, alsoAccepted?: pulumi.Output<string>): SigningKeyPair {
  const publicKey = pulumi.unsecret(ed25519PublicKey(pkcs8Base64));
  const accepted = alsoAccepted ? pulumi.all([publicKey, ed25519PublicKey(alsoAccepted)]).apply((keys) => [...new Set(keys)].join(",")) : publicKey;
  return { privateKey: pulumi.secret(pkcs8Base64), publicKey, acceptedPublicKeys: pulumi.unsecret(accepted) };
}

export function derivedEd25519Key(appPassword: pulumi.Output<string>, label: string): pulumi.Output<string> {
  return pulumi.secret(
    appPassword.apply((password) =>
      Buffer.concat([ED25519_PKCS8_PREFIX, createHmac("sha256", password).update(label).digest()]).toString("base64"),
    ),
  );
}
