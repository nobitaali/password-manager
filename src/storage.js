import {
  deriveKey,
  encryptJson,
  decryptJson,
  makeVerifier,
  checkVerifier,
  randomBytes,
  toBase64,
  fromBase64,
} from "./crypto.js";

const KEYS = {
  meta: "vault_meta",
  entries: "vault_entries",
};

export async function getMeta() {
  const { [KEYS.meta]: meta } = await chrome.storage.local.get(KEYS.meta);
  return meta || null;
}

export async function vaultExists() {
  const meta = await getMeta();
  return !!meta;
}

export async function initVault(masterPassword) {
  if (await vaultExists()) throw new Error("Vault already initialized");
  const salt = randomBytes(16);
  const key = await deriveKey(masterPassword, salt);
  const verifier = await makeVerifier(key);
  await chrome.storage.local.set({
    [KEYS.meta]: { salt: toBase64(salt), verifier, createdAt: Date.now() },
    [KEYS.entries]: [],
  });
  return key;
}

export async function unlock(masterPassword) {
  const meta = await getMeta();
  if (!meta) throw new Error("Vault not initialized");
  const salt = fromBase64(meta.salt);
  const key = await deriveKey(masterPassword, salt);
  const ok = await checkVerifier(key, meta.verifier);
  if (!ok) throw new Error("Wrong master password");
  return key;
}

async function getEntriesRaw() {
  const { [KEYS.entries]: entries } = await chrome.storage.local.get(
    KEYS.entries,
  );
  return entries || [];
}

async function setEntriesRaw(entries) {
  await chrome.storage.local.set({ [KEYS.entries]: entries });
}

function newId() {
  return toBase64(randomBytes(9)).replace(/[^A-Za-z0-9]/g, "").slice(0, 12);
}

export async function listEntries() {
  const entries = await getEntriesRaw();
  return entries.map((e) => ({
    id: e.id,
    url: e.url,
    title: e.title,
    updatedAt: e.updatedAt,
  }));
}

export async function addEntry(key, { url, title, email, username, password, notes }) {
  const entries = await getEntriesRaw();
  const payload = await encryptJson(key, {
    email: email || "",
    username: username || "",
    password,
    notes: notes || "",
  });
  entries.push({
    id: newId(),
    url: url || "",
    title: title || url || "(untitled)",
    secret: payload,
    updatedAt: Date.now(),
  });
  await setEntriesRaw(entries);
}

export async function updateEntry(key, id, patch) {
  const entries = await getEntriesRaw();
  const idx = entries.findIndex((e) => e.id === id);
  if (idx === -1) throw new Error("Entry not found");
  const current = entries[idx];
  const currentSecret = await decryptJson(key, current.secret);
  const merged = {
    email: patch.email ?? currentSecret.email ?? "",
    username: patch.username ?? currentSecret.username ?? "",
    password: patch.password ?? currentSecret.password,
    notes: patch.notes ?? currentSecret.notes ?? "",
  };
  const newSecret = await encryptJson(key, merged);
  entries[idx] = {
    ...current,
    url: patch.url ?? current.url,
    title: patch.title ?? current.title,
    secret: newSecret,
    updatedAt: Date.now(),
  };
  await setEntriesRaw(entries);
}

export async function deleteEntry(id) {
  const entries = await getEntriesRaw();
  await setEntriesRaw(entries.filter((e) => e.id !== id));
}

export async function revealEntry(key, id) {
  const entries = await getEntriesRaw();
  const entry = entries.find((e) => e.id === id);
  if (!entry) throw new Error("Entry not found");
  const secret = await decryptJson(key, entry.secret);
  return { id: entry.id, url: entry.url, title: entry.title, ...secret };
}

const EXPORT_VERSION = 1;
const BUNDLED_VAULT_PATH = "vault.txt";

async function decryptAllEntries(key) {
  const entries = await getEntriesRaw();
  const out = [];
  for (const e of entries) {
    const secret = await decryptJson(key, e.secret);
    out.push({
      id: e.id,
      url: e.url,
      title: e.title,
      email: secret.email || "",
      username: secret.username || "",
      password: secret.password,
      notes: secret.notes || "",
      updatedAt: e.updatedAt,
    });
  }
  return out;
}

export async function exportVaultFile(key) {
  const meta = await getMeta();
  if (!meta) throw new Error("Vault not initialized");
  const plainEntries = await decryptAllEntries(key);
  const blob = await encryptJson(key, { entries: plainEntries });
  const payload = {
    version: EXPORT_VERSION,
    exportedAt: Date.now(),
    salt: meta.salt,
    verifier: meta.verifier,
    blob,
  };
  return JSON.stringify(payload, null, 2);
}

export async function bundledVaultExists() {
  try {
    const url = chrome.runtime.getURL(BUNDLED_VAULT_PATH);
    const res = await fetch(url);
    if (!res.ok) return false;
    const text = await res.text();
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
}

export async function readBundledVault() {
  const url = chrome.runtime.getURL(BUNDLED_VAULT_PATH);
  const res = await fetch(url);
  if (!res.ok) throw new Error("vault.txt not found in extension folder");
  return res.text();
}

export async function importVaultFile(text, masterPassword) {
  let payload;
  try {
    payload = JSON.parse(text);
  } catch {
    throw new Error("File rusak / bukan JSON valid");
  }
  if (payload.version !== EXPORT_VERSION) {
    throw new Error(`Versi file ${payload.version} tidak didukung`);
  }
  const salt = fromBase64(payload.salt);
  const key = await deriveKey(masterPassword, salt);
  const ok = await checkVerifier(key, payload.verifier);
  if (!ok) throw new Error("Master password salah");
  const decoded = await decryptJson(key, payload.blob);
  const newEntries = [];
  for (const e of decoded.entries) {
    const secret = await encryptJson(key, {
      email: e.email || "",
      username: e.username || "",
      password: e.password,
      notes: e.notes || "",
    });
    newEntries.push({
      id: e.id || newId(),
      url: e.url || "",
      title: e.title || e.url || "(untitled)",
      secret,
      updatedAt: e.updatedAt || Date.now(),
    });
  }
  await chrome.storage.local.set({
    [KEYS.meta]: {
      salt: payload.salt,
      verifier: payload.verifier,
      createdAt: Date.now(),
    },
    [KEYS.entries]: newEntries,
  });
  return key;
}
