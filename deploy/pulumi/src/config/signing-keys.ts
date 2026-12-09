import * as pulumi from "@pulumi/pulumi";
import { createHmac, createPrivateKey, createPublicKey } from "node:crypto";

const ED25519_PKCS8_PREFIX = Buffer.from("302e020100300506032b657004220420", "hex");

export interface SigningKeyPair {
  privateKey: pulumi.Output<string>;
  publicKey: pulumi.Output<string>;
}

export function ed25519KeyPair(pkcs8Base64: pulumi.Output<string>): SigningKeyPair {
  const publicKey = pkcs8Base64.apply((der) => {
    const key = createPrivateKey({ key: Buffer.from(der, "base64"), format: "der", type: "pkcs8" });
    const { x } = createPublicKey(key).export({ format: "jwk" });
    if (key.asymmetricKeyType !== "ed25519" || !x) throw new Error("filesSigningKey is not an Ed25519 private key in PKCS#8 DER, base64");
    return x;
  });
  return { privateKey: pulumi.secret(pkcs8Base64), publicKey: pulumi.unsecret(publicKey) };
}

export function derivedEd25519Key(appPassword: pulumi.Output<string>, label: string): pulumi.Output<string> {
  return pulumi.secret(
    appPassword.apply((password) =>
      Buffer.concat([ED25519_PKCS8_PREFIX, createHmac("sha256", password).update(label).digest()]).toString("base64"),
    ),
  );
}
