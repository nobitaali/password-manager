const views = {
  setup: document.getElementById("setupView"),
  unlock: document.getElementById("unlockView"),
  importBundled: document.getElementById("importBundledView"),
  main: document.getElementById("mainView"),
  form: document.getElementById("formView"),
};

function show(viewName) {
  for (const [name, el] of Object.entries(views)) {
    el.hidden = name !== viewName;
  }
  document.getElementById("lockBtn").hidden = viewName === "setup" || viewName === "unlock";
}

function send(msg) {
  return new Promise((resolve) => chrome.runtime.sendMessage(msg, resolve));
}

function hostOf(urlStr) {
  try {
    return new URL(urlStr).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

let currentTabHost = "";
let allEntries = [];

async function refreshTabHost() {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    currentTabHost = hostOf(tab?.url || "");
    document.getElementById("currentSiteHint").textContent = currentTabHost
      ? `Current site: ${currentTabHost}`
      : "";
  } catch {
    currentTabHost = "";
  }
}

function renderList(filter = "") {
  const ul = document.getElementById("entryList");
  ul.innerHTML = "";
  const q = filter.toLowerCase();
  const matched = [];
  const others = [];
  for (const e of allEntries) {
    const host = hostOf(e.url);
    const haystack = `${e.title} ${e.url}`.toLowerCase();
    if (q && !haystack.includes(q)) continue;
    if (currentTabHost && host && (host === currentTabHost || currentTabHost.endsWith(host) || host.endsWith(currentTabHost))) {
      matched.push(e);
    } else {
      others.push(e);
    }
  }
  for (const e of [...matched, ...others]) {
    const li = document.createElement("li");
    li.className = "entry" + (matched.includes(e) ? " match" : "");
    li.innerHTML = `
      <div class="title"></div>
      <div class="url"></div>
      <div class="entry-actions">
        <button data-act="copy-email">Copy email</button>
        <button data-act="copy-user">Copy user</button>
        <button data-act="copy-pwd">Copy pwd</button>
        <button data-act="fill">Autofill</button>
        <button data-act="edit" class="secondary">Edit</button>
      </div>
    `;
    li.querySelector(".title").textContent = e.title;
    li.querySelector(".url").textContent = e.url;
    li.querySelectorAll("button").forEach((btn) => {
      btn.addEventListener("click", (ev) => {
        ev.stopPropagation();
        handleEntryAction(btn.dataset.act, e.id);
      });
    });
    ul.appendChild(li);
  }
  if (!ul.children.length) {
    const li = document.createElement("li");
    li.className = "entry";
    li.textContent = allEntries.length ? "No matches." : "No entries yet. Click + Add.";
    ul.appendChild(li);
  }
}

async function copyAndClear(text) {
  await navigator.clipboard.writeText(text);
  await send({ type: "COPY_WITH_CLEAR" });
}

async function handleEntryAction(act, id) {
  const r = await send({ type: "REVEAL", id });
  if (!r.ok) return alert(r.error);
  const entry = r.entry;
  if (act === "copy-user") return copyAndClear(entry.username || "");
  if (act === "copy-email") return copyAndClear(entry.email || "");
  if (act === "copy-pwd") return copyAndClear(entry.password);
  if (act === "fill") {
    const f = await send({ type: "AUTOFILL", id });
    if (!f.ok) alert(f.error);
    return;
  }
  if (act === "edit") openForm(entry);
}

async function openForm(entry) {
  let defaultUrl = "";
  let defaultTitle = "";
  if (!entry) {
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (tab?.url && /^https?:/.test(tab.url)) {
        const u = new URL(tab.url);
        defaultUrl = `${u.protocol}//${u.hostname}`;
        defaultTitle = tab.title || u.hostname.replace(/^www\./, "");
      }
    } catch {}
  }
  document.getElementById("formTitle").textContent = entry ? "Edit entry" : "Add entry";
  document.getElementById("entryId").value = entry?.id || "";
  document.getElementById("fUrl").value = entry?.url ?? defaultUrl;
  document.getElementById("fTitle").value = entry?.title ?? defaultTitle;
  document.getElementById("fEmail").value = entry?.email || "";
  document.getElementById("fUsername").value = entry?.username || "";
  document.getElementById("fPassword").value = entry?.password || "";
  document.getElementById("fNotes").value = entry?.notes || "";
  document.getElementById("fPassword").type = "password";
  document.getElementById("togglePwd").textContent = "Show";
  document.getElementById("deleteBtn").hidden = !entry;
  document.getElementById("formErr").textContent = "";
  show("form");
}

async function loadEntries() {
  const r = await send({ type: "LIST" });
  if (!r.ok) {
    show("unlock");
    return;
  }
  allEntries = r.entries;
  renderList(document.getElementById("search").value);
}

async function start() {
  const s = await send({ type: "STATUS" });
  if (!s.exists) {
    if (s.bundled) return show("importBundled");
    return show("setup");
  }
  if (!s.unlocked) return show("unlock");
  await refreshTabHost();
  await loadEntries();
  show("main");
}

function downloadText(filename, text) {
  const blob = new Blob([text], { type: "text/plain" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function readFileAsText(file) {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(fr.result);
    fr.onerror = () => reject(fr.error);
    fr.readAsText(file);
  });
}

document.getElementById("importBtn").addEventListener("click", async () => {
  const pwd = document.getElementById("importPwd").value;
  const err = document.getElementById("importErr");
  err.textContent = "Restoring...";
  const r = await send({ type: "IMPORT_BUNDLED", masterPassword: pwd });
  if (!r.ok) return (err.textContent = r.error);
  document.getElementById("importPwd").value = "";
  await refreshTabHost();
  await loadEntries();
  show("main");
});

document.getElementById("importPwd").addEventListener("keydown", (e) => {
  if (e.key === "Enter") document.getElementById("importBtn").click();
});

document.getElementById("importSkipBtn").addEventListener("click", () => {
  show("setup");
});

document.getElementById("setupImportFile").addEventListener("change", async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  const err = document.getElementById("setupErr");
  const pwd = prompt("Masukkan master password untuk file ini:");
  if (!pwd) return;
  try {
    const text = await readFileAsText(file);
    const r = await send({ type: "IMPORT_TEXT", text, masterPassword: pwd });
    if (!r.ok) return (err.textContent = r.error);
    await refreshTabHost();
    await loadEntries();
    show("main");
  } catch (ex) {
    err.textContent = ex.message;
  }
});

document.getElementById("exportBtn").addEventListener("click", async () => {
  const r = await send({ type: "EXPORT" });
  if (!r.ok) return alert(r.error);
  downloadText("vault.txt", r.text);
  alert(
    "vault.txt sudah di-download.\n\n" +
    "Pindahkan ke folder extension (~/Documents/chrome-password-manager/) " +
    "lalu commit ke git untuk backup."
  );
});

document.getElementById("setupBtn").addEventListener("click", async () => {
  const p1 = document.getElementById("setupPwd").value;
  const p2 = document.getElementById("setupPwd2").value;
  const err = document.getElementById("setupErr");
  if (p1.length < 8) return (err.textContent = "Master password must be at least 8 chars.");
  if (p1 !== p2) return (err.textContent = "Passwords do not match.");
  const r = await send({ type: "INIT", masterPassword: p1 });
  if (!r.ok) return (err.textContent = r.error);
  await refreshTabHost();
  await loadEntries();
  show("main");
});

document.getElementById("unlockBtn").addEventListener("click", async () => {
  const pwd = document.getElementById("unlockPwd").value;
  const err = document.getElementById("unlockErr");
  const r = await send({ type: "UNLOCK", masterPassword: pwd });
  if (!r.ok) return (err.textContent = r.error);
  document.getElementById("unlockPwd").value = "";
  await refreshTabHost();
  await loadEntries();
  show("main");
});

document.getElementById("unlockPwd").addEventListener("keydown", (e) => {
  if (e.key === "Enter") document.getElementById("unlockBtn").click();
});

document.getElementById("lockBtn").addEventListener("click", async () => {
  await send({ type: "LOCK" });
  show("unlock");
});

document.getElementById("search").addEventListener("input", (e) => {
  renderList(e.target.value);
});

document.getElementById("addBtn").addEventListener("click", () => openForm(null));

document.getElementById("cancelBtn").addEventListener("click", () => show("main"));

document.getElementById("togglePwd").addEventListener("click", () => {
  const f = document.getElementById("fPassword");
  const btn = document.getElementById("togglePwd");
  if (f.type === "password") { f.type = "text"; btn.textContent = "Hide"; }
  else { f.type = "password"; btn.textContent = "Show"; }
});

document.getElementById("genBtn").addEventListener("click", async () => {
  const r = await send({ type: "GENERATE", length: 20, opts: {} });
  if (r.ok) {
    document.getElementById("fPassword").value = r.password;
    document.getElementById("fPassword").type = "text";
    document.getElementById("togglePwd").textContent = "Hide";
  }
});

document.getElementById("saveBtn").addEventListener("click", async () => {
  const id = document.getElementById("entryId").value;
  const entry = {
    url: document.getElementById("fUrl").value.trim(),
    title: document.getElementById("fTitle").value.trim() || document.getElementById("fUrl").value.trim(),
    email: document.getElementById("fEmail").value.trim(),
    username: document.getElementById("fUsername").value,
    password: document.getElementById("fPassword").value,
    notes: document.getElementById("fNotes").value,
  };
  const err = document.getElementById("formErr");
  if (!entry.password) return (err.textContent = "Password required.");
  const r = id
    ? await send({ type: "UPDATE", id, patch: entry })
    : await send({ type: "ADD", entry });
  if (!r.ok) return (err.textContent = r.error);
  await loadEntries();
  show("main");
});

document.getElementById("deleteBtn").addEventListener("click", async () => {
  const id = document.getElementById("entryId").value;
  if (!id) return;
  if (!confirm("Delete this entry?")) return;
  const r = await send({ type: "DELETE", id });
  if (!r.ok) return (document.getElementById("formErr").textContent = r.error);
  await loadEntries();
  show("main");
});

chrome.runtime.onMessage.addListener((msg) => {
  if (msg.type === "CLEAR_CLIPBOARD") {
    navigator.clipboard.writeText("").catch(() => {});
  }
});

start();
