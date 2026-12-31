import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function newTotpSecret() {
  const bytes = randomBytes(20);
  let bits = "";
  for (const byte of bytes) bits += byte.toString(2).padStart(8, "0");
  return bits.match(/.{5}/g)!.map((part) => BASE32[parseInt(part, 2)]).join("");
}

export function totp(secret: string, step: number): string {
  if (!/^[A-Z2-7]{32}$/.test(secret)) throw new Error("Invalid TOTP secret");
  const bits = [...secret].map((c) => BASE32.indexOf(c).toString(2).padStart(5, "0")).join("");
  const key = Buffer.from(bits.match(/.{8}/g)!.map((byte) => parseInt(byte, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const hash = createHmac("sha1", key).update(counter).digest();
  const offset = hash[hash.length - 1] & 15;
  return ((hash.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).toString().padStart(6, "0");
}

export function matchTotp(secret: string, code: string, now = Date.now()): number | null {
  if (!/^\d{6}$/.test(code)) return null;
  const current = Math.floor(now / 30_000);
  for (const step of [current, current - 1, current + 1]) {
    if (timingSafeEqual(Buffer.from(totp(secret, step)), Buffer.from(code))) return step;
  }
  return null;
}

function encryptionKey() {
  const key = Buffer.from(process.env.AUTH_SECURITY_ENCRYPTION_KEY ?? "", "base64");
  if (key.length !== 32) throw new Error("AUTH_SECURITY_ENCRYPTION_KEY must contain 32 base64-encoded bytes");
  return key;
}

export function sealSecurityValue(value: string, purpose: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv, { authTagLength: 16 });
  cipher.setAAD(Buffer.from(purpose));
  const data = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), data]).toString("base64url");
}

export function openSecurityValue(value: string, purpose: string) {
  const data = Buffer.from(value, "base64url");
  if (data.length < 28) throw new Error("Invalid encrypted value");
  const decipher = createDecipheriv("aes-256-gcm", encryptionKey(), data.subarray(0, 12), { authTagLength: 16 });
  decipher.setAAD(Buffer.from(purpose));
  decipher.setAuthTag(data.subarray(12, 28));
  return Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]).toString("utf8");
}

export function securityHash(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

export function newRecoveryCodes() {
  return Array.from({ length: 10 }, () => randomBytes(12).toString("hex").match(/.{6}/g)!.join("-"));
}

export function recoveryHash(code: string) {
  return securityHash(code.replace(/[\s-]/g, "").toLowerCase());
}
