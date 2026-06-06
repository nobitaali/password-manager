(() => {
  if (window.__pwdVaultListener) return;
  window.__pwdVaultListener = true;

  function setValue(el, value) {
    const desc = Object.getOwnPropertyDescriptor(el.__proto__, "value");
    desc?.set?.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  }

  function findIdentityField() {
    const selectors = [
      'input[autocomplete*="username"]',
      'input[autocomplete*="email"]',
      'input[type="email"]',
      'input[name*="email" i]',
      'input[id*="email" i]',
      'input[name*="user" i]',
      'input[id*="user" i]',
    ];
    for (const sel of selectors) {
      const el = document.querySelector(sel);
      if (el && el.offsetParent !== null) return el;
    }
    return null;
  }

  function isEmailField(el) {
    if (!el) return false;
    if (el.type === "email") return true;
    const hay = `${el.name || ""} ${el.id || ""} ${el.autocomplete || ""}`.toLowerCase();
    return hay.includes("email");
  }

  function findPasswordField() {
    const all = Array.from(document.querySelectorAll('input[type="password"]'));
    return all.find((el) => el.offsetParent !== null) || all[0] || null;
  }

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg.type !== "FILL") return;
    const id = findIdentityField();
    const p = findPasswordField();
    if (id) {
      const preferEmail = isEmailField(id);
      const value = preferEmail
        ? (msg.email || msg.username)
        : (msg.username || msg.email);
      if (value) setValue(id, value);
    }
    if (p && msg.password) setValue(p, msg.password);
  });
})();
