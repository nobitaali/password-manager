const PBKDF2_ITERATIONS = 250_000;
const SALT_LENGTH = 16;
const IV_LENGTH = 12;
const VERIFIER_PLAINTEXT = "vault-verifier-v1";

const enc = new TextEncoder();
const dec = new TextDecoder();

export function randomBytes(length) {
  return crypto.getRandomValues(new Uint8Array(length));
}

export function toBase64(bytes) {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

export function fromBase64(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export async function deriveKey(masterPassword, salt) {
  const baseKey = await crypto.subtle.importKey(
    "raw",
    enc.encode(masterPassword),
    "PBKDF2",
    false,
    ["deriveKey"],
  );
  return crypto.subtle.deriveKey(
    {
      name: "PBKDF2",
      hash: "SHA-256",
      salt,
      iterations: PBKDF2_ITERATIONS,
    },
    baseKey,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

export async function encryptJson(key, obj) {
  const iv = randomBytes(IV_LENGTH);
  const plaintext = enc.encode(JSON.stringify(obj));
  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    plaintext,
  );
  return { iv: toBase64(iv), ct: toBase64(new Uint8Array(ciphertext)) };
}

export async function decryptJson(key, payload) {
  const iv = fromBase64(payload.iv);
  const ct = fromBase64(payload.ct);
  const plaintext = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv },
    key,
    ct,
  );
  return JSON.parse(dec.decode(plaintext));
}

export async function makeVerifier(key) {
  return encryptJson(key, { v: VERIFIER_PLAINTEXT });
}

export async function checkVerifier(key, verifier) {
  try {
    const decrypted = await decryptJson(key, verifier);
    return decrypted.v === VERIFIER_PLAINTEXT;
  } catch {
    return false;
  }
}

export function generatePassword(length = 20, opts = {}) {
  const {
    lowercase = true,
    uppercase = true,
    digits = true,
    symbols = true,
  } = opts;
  let pool = "";
  if (lowercase) pool += "abcdefghijklmnopqrstuvwxyz";
  if (uppercase) pool += "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  if (digits) pool += "0123456789";
  if (symbols) pool += "!@#$%^&*()-_=+[]{};:,.<>?/";
  if (!pool) throw new Error("At least one character class required");

  const bytes = randomBytes(length * 2);
  let out = "";
  let i = 0;
  while (out.length < length && i < bytes.length) {
    const idx = bytes[i] % pool.length;
    out += pool[idx];
    i++;
  }
  if (out.length < length) return generatePassword(length, opts);
  return out;
}
