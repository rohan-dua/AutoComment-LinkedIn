const statusEl = document.getElementById("status");
const toneEl = document.getElementById("tone");
const maxPostsEl = document.getElementById("maxPosts");
const saveBtn = document.getElementById("saveBtn");
const scanBtn = document.getElementById("scanBtn");
const resultsEl = document.getElementById("results");
const debugLogEl = document.getElementById("debugLog");
let staleContextNotified = false;

const INVALID_CONTEXT_PATTERNS = ["Extension context invalidated", "chrome-extension://invalid/"];

const logDebug = (...args) => {
  console.log("[AICommentGenerator][popup]", ...args);

  if (!debugLogEl) {
    return;
  }

  const serialized = args
    .map((item) => {
      if (typeof item === "string") {
        return item;
      }

      try {
        return JSON.stringify(item);
      } catch {
        return String(item);
      }
    })
    .join(" ");

  const timestamp = new Date().toLocaleTimeString();
  debugLogEl.textContent += `[${timestamp}] ${serialized}\n`;
  debugLogEl.scrollTop = debugLogEl.scrollHeight;
};

const setStatus = (text) => {
  statusEl.textContent = text;
};

const isStaleContextError = (error) => {
  const message = error?.message || String(error || "");
  return INVALID_CONTEXT_PATTERNS.some((pattern) => message.includes(pattern));
};

const setStaleContextState = () => {
  if (staleContextNotified) {
    return;
  }

  staleContextNotified = true;
  setStatus("Extension was reloaded. Reopen popup and retry.");

  if (saveBtn) {
    saveBtn.disabled = true;
  }

  if (scanBtn) {
    scanBtn.disabled = true;
  }
};

const ensureRuntimeHealthy = async () => {
  logDebug("ensureRuntimeHealthy:start", { hasRuntimeId: Boolean(chrome?.runtime?.id) });

  if (!chrome?.runtime?.id) {
    logDebug("ensureRuntimeHealthy:missing-runtime-id");
    setStaleContextState();
    return false;
  }

  try {
    await chrome.runtime.sendMessage({ type: "PING_RUNTIME" });
    logDebug("ensureRuntimeHealthy:ok");
    return true;
  } catch (error) {
    logDebug("ensureRuntimeHealthy:error", error);
    if (isStaleContextError(error)) {
      setStaleContextState();
      return false;
    }

    throw error;
  }
};

const formatRuntimeError = (error) => {
  const message = error?.message || "Unexpected error.";
  if (isStaleContextError(error)) {
    setStaleContextState();
    return "Extension was reloaded. Reopen popup and retry.";
  }

  return message;
};

const saveSettings = async () => {
  if (!(await ensureRuntimeHealthy())) {
    return null;
  }

  const payload = {
    tone: toneEl.value,
    maxPostsToProcess: Math.max(1, Math.min(8, Number(maxPostsEl.value) || 3))
  };

  await chrome.storage.local.set(payload);
  return payload;
};

const copyToClipboard = async (text) => {
  await navigator.clipboard.writeText(text);
};

const getActiveTab = async () => {
  const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  logDebug("getActiveTab", { count: tabs?.length || 0, tabId: tabs?.[0]?.id, url: tabs?.[0]?.url });
  return tabs?.[0] || null;
};

const ensureLinkedInFeedTab = async () => {
  const tab = await getActiveTab();
  const url = tab?.url || "";
  logDebug("ensureLinkedInFeedTab", { url });

  if (!url.includes("linkedin.com")) {
    setStatus("Open LinkedIn in the active tab, then retry.");
    return false;
  }

  if (!url.includes("/feed")) {
    setStatus("Open LinkedIn Feed (/feed) in the active tab, then retry.");
    return false;
  }

  return true;
};

const insertDraft = async (text) => {
  logDebug("insertDraft:start", { textLength: text?.length || 0 });

  if (!(await ensureRuntimeHealthy())) {
    logDebug("insertDraft:runtime-not-healthy");
    return { ok: false, reason: "Extension was reloaded. Reopen popup and retry." };
  }

  const response = await chrome.runtime.sendMessage({
    type: "INSERT_DRAFT_ACTIVE",
    payload: { text }
  });

  logDebug("insertDraft:response", response);

  return response;
};

const renderResults = (items) => {
  resultsEl.innerHTML = "";

  if (!items?.length) {
    const empty = document.createElement("p");
    empty.className = "meta";
    empty.textContent = "No visible LinkedIn posts found on screen.";
    resultsEl.appendChild(empty);
    return;
  }

  for (const item of items) {
    const card = document.createElement("article");
    card.className = "card";

    const meta = document.createElement("p");
    meta.className = "meta";
    meta.textContent = `Author: ${item.author || "Unknown"}`;

    const preview = document.createElement("p");
    preview.className = "meta";
    preview.textContent = `Post: ${item.postPreview || ""}`;

    const details = document.createElement("p");
    details.className = "meta";
    details.textContent = `Details: Comments seen ${item.featuredCommentsCount || 0}${item.postUrl ? ` • URL: ${item.postUrl}` : ""}`;

    const draft = document.createElement("p");
    draft.className = "draft";
    draft.textContent = item.draft;

    const actions = document.createElement("div");
    actions.className = "card-actions";

    const copyBtn = document.createElement("button");
    copyBtn.type = "button";
    copyBtn.textContent = "Copy";
    copyBtn.addEventListener("click", async () => {
      await copyToClipboard(item.draft);
      setStatus("Draft copied to clipboard.");
    });

    const insertBtn = document.createElement("button");
    insertBtn.type = "button";
    insertBtn.textContent = "Insert in focused box";
    insertBtn.addEventListener("click", async () => {
      const res = await insertDraft(item.draft);
      if (res?.ok) {
        setStatus("Draft inserted in focused composer.");
      } else {
        setStatus(res?.reason || res?.error || "Could not insert draft.");
      }
    });

    actions.append(copyBtn, insertBtn);
    card.append(meta, preview, details, draft, actions);
    resultsEl.appendChild(card);
  }
};

saveBtn?.addEventListener("click", async () => {
  logDebug("saveBtn:click");
  const saved = await saveSettings();
  if (!saved) {
    logDebug("saveBtn:saveSettings-returned-null");
    return;
  }

  logDebug("saveBtn:settings-saved", saved);
  setStatus("Settings saved.");
});

scanBtn?.addEventListener("click", async () => {
  logDebug("scanBtn:click");

  try {
    logDebug("scanBtn:before-runtime-check");
    if (!(await ensureRuntimeHealthy())) {
      logDebug("scanBtn:runtime-not-healthy");
      renderResults([]);
      return;
    }

    logDebug("scanBtn:before-linkedin-check");
    if (!(await ensureLinkedInFeedTab())) {
      logDebug("scanBtn:not-linkedin-feed");
      renderResults([]);
      return;
    }

    setStatus("Saving settings...");
    logDebug("scanBtn:before-save-settings");
    const saved = await saveSettings();
    if (!saved) {
      logDebug("scanBtn:saveSettings-returned-null");
      renderResults([]);
      return;
    }

    logDebug("scanBtn:settings-saved", saved);
    setStatus("Scanning visible LinkedIn posts and generating drafts...");
    logDebug("scanBtn:before-sendMessage", { type: "GENERATE_FOR_LINKEDIN_VISIBLE" });
    const response = await chrome.runtime.sendMessage({ type: "GENERATE_FOR_LINKEDIN_VISIBLE" });
    logDebug("scanBtn:response", response);

    if (!response?.ok) {
      logDebug("scanBtn:response-not-ok", response);
      setStatus(response?.error || "Generation failed.");
      renderResults([]);
      return;
    }

    const generated = response.generated || [];
    renderResults(generated);

    if (!generated.length) {
      logDebug("scanBtn:generated-empty");
      setStatus("No visible posts detected. Scroll the feed a bit and retry.");
      return;
    }

    logDebug("scanBtn:generated-count", generated.length);
    setStatus(`Generated ${generated.length} draft(s).`);
  } catch (error) {
    logDebug("scanBtn:catch", error);
    setStatus(formatRuntimeError(error));
  }
});

(async () => {
  logDebug("popup:init:start");
  const data = await chrome.storage.local.get(["tone", "maxPostsToProcess"]);
  logDebug("popup:init:storage", data);

  toneEl.value = data.tone || "professional";
  maxPostsEl.value = String(data.maxPostsToProcess || 3);
  logDebug("popup:init:done", { tone: toneEl.value, maxPosts: maxPostsEl.value });
})();
