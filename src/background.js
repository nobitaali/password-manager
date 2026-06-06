import {
  vaultExists,
  initVault,
  unlock,
  listEntries,
  addEntry,
  updateEntry,
  deleteEntry,
  revealEntry,
  exportVaultFile,
  importVaultFile,
  bundledVaultExists,
  readBundledVault,
} from "./storage.js";
import { generatePassword } from "./crypto.js";

const IDLE_LOCK_MINUTES = 5;
const CLIPBOARD_CLEAR_MS = 30_000;
const ALARM_NAME = "auto-lock";

let cryptoKey = null;
let lastActivity = 0;

function touch() {
  lastActivity = Date.now();
  chrome.alarms.create(ALARM_NAME, { delayInMinutes: IDLE_LOCK_MINUTES });
}

function lock() {
  cryptoKey = null;
  chrome.alarms.clear(ALARM_NAME);
}

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === ALARM_NAME) lock();
});

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  (async () => {
    try {
      switch (msg.type) {
        case "STATUS": {
          const exists = await vaultExists();
          const bundled = exists ? false : await bundledVaultExists();
          sendResponse({ ok: true, exists, unlocked: !!cryptoKey, bundled });
          return;
        }
        case "EXPORT": {
          if (!cryptoKey) throw new Error("Locked");
          const text = await exportVaultFile(cryptoKey);
          touch();
          sendResponse({ ok: true, text });
          return;
        }
        case "IMPORT_BUNDLED": {
          const text = await readBundledVault();
          cryptoKey = await importVaultFile(text, msg.masterPassword);
          touch();
          sendResponse({ ok: true });
          return;
        }
        case "IMPORT_TEXT": {
          cryptoKey = await importVaultFile(msg.text, msg.masterPassword);
          touch();
          sendResponse({ ok: true });
          return;
        }
        case "INIT": {
          cryptoKey = await initVault(msg.masterPassword);
          touch();
          sendResponse({ ok: true });
          return;
        }
        case "UNLOCK": {
          cryptoKey = await unlock(msg.masterPassword);
          touch();
          sendResponse({ ok: true });
          return;
        }
        case "LOCK": {
          lock();
          sendResponse({ ok: true });
          return;
        }
        case "LIST": {
          if (!cryptoKey) throw new Error("Locked");
          touch();
          sendResponse({ ok: true, entries: await listEntries() });
          return;
        }
        case "ADD": {
          if (!cryptoKey) throw new Error("Locked");
          await addEntry(cryptoKey, msg.entry);
          touch();
          sendResponse({ ok: true });
          return;
        }
        case "UPDATE": {
          if (!cryptoKey) throw new Error("Locked");
          await updateEntry(cryptoKey, msg.id, msg.patch);
          touch();
          sendResponse({ ok: true });
          return;
        }
        case "DELETE": {
          if (!cryptoKey) throw new Error("Locked");
          await deleteEntry(msg.id);
          touch();
          sendResponse({ ok: true });
          return;
        }
        case "REVEAL": {
          if (!cryptoKey) throw new Error("Locked");
          touch();
          const entry = await revealEntry(cryptoKey, msg.id);
          sendResponse({ ok: true, entry });
          return;
        }
        case "GENERATE": {
          sendResponse({ ok: true, password: generatePassword(msg.length, msg.opts) });
          return;
        }
        case "COPY_WITH_CLEAR": {
          // Popup is in charge of the actual clipboard write (DOM context).
          // We just schedule the clear via an alarm so it survives popup close.
          chrome.alarms.create("clipboard-clear", {
            when: Date.now() + CLIPBOARD_CLEAR_MS,
          });
          sendResponse({ ok: true });
          return;
        }
        case "AUTOFILL": {
          if (!cryptoKey) throw new Error("Locked");
          const entry = await revealEntry(cryptoKey, msg.id);
          const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
          if (!tab?.id) throw new Error("No active tab");
          await chrome.scripting.executeScript({
            target: { tabId: tab.id },
            files: ["src/content/autofill.js"],
          });
          await chrome.tabs.sendMessage(tab.id, {
            type: "FILL",
            email: entry.email || "",
            username: entry.username || "",
            password: entry.password,
          });
          touch();
          sendResponse({ ok: true });
          return;
        }
        default:
          sendResponse({ ok: false, error: "Unknown message" });
      }
    } catch (err) {
      sendResponse({ ok: false, error: err.message || String(err) });
    }
  })();
  return true;
});

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name === "clipboard-clear") {
    // Best-effort: try to clear via offscreen-less approach.
    // Service workers cannot access navigator.clipboard reliably,
    // so we send a message to any open popup; otherwise it stays until next paste.
    try {
      await chrome.runtime.sendMessage({ type: "CLEAR_CLIPBOARD" });
    } catch {
      // popup closed; user will overwrite naturally
    }
  }
});
