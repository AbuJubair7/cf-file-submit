const DB_NAME = "cf-file-submit";
const STORE_NAME = "kv";
const FILE_HANDLE_KEY = "fileHandle";
const PENDING_AUTO_SUBMIT_KEY = "pendingAutoSubmit";
const AUTO_SUBMIT_TTL_MS = 2 * 60 * 1000;

const LANGUAGE_HINTS = {
  cpp23: ["GNU G++23", "G++23"],
  cpp20: ["GNU G++20", "G++20"],
  cpp17: ["GNU G++17", "G++17"],
  pypy3: ["PyPy 3", "PyPy"],
  python3: ["Python 3", "CPython"],
  java: ["Java 21", "Java 17", "Java"],
  kotlin: ["Kotlin 1.9", "Kotlin 1.7", "Kotlin"],
  rust: ["Rust 2021", "Rust"],
  go: ["Go"]
};

const EXT_TO_LANGUAGE = {
  ".cpp": "cpp23",
  ".cc": "cpp23",
  ".cxx": "cpp23",
  ".c": "cpp23",
  ".py": "pypy3",
  ".java": "java",
  ".kt": "kotlin",
  ".rs": "rust",
  ".go": "go"
};

function openDb() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function getStoredFileHandle() {
  const db = await openDb();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(FILE_HANDLE_KEY);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  } finally {
    db.close();
  }
}

function getExtension(fileName) {
  const idx = fileName.lastIndexOf(".");
  return idx >= 0 ? fileName.slice(idx).toLowerCase() : "";
}

function resolveLanguageHints(storedLanguage, fileName) {
  let langKey = storedLanguage && storedLanguage !== "auto" ? storedLanguage : null;
  if (!langKey) {
    const ext = getExtension(fileName);
    langKey = EXT_TO_LANGUAGE[ext] || "cpp23";
  }
  return LANGUAGE_HINTS[langKey] || LANGUAGE_HINTS.cpp23;
}

function getSubmitUrl(problem) {
  if (problem.kind === "problemset") {
    return "https://codeforces.com/problemset/submit";
  }
  if (problem.kind === "gym") {
    return `https://codeforces.com/gym/${problem.contestId}/submit`;
  }
  return `https://codeforces.com/contest/${problem.contestId}/submit`;
}

async function savePendingAutoSubmit(problem, tabId) {
  const pendingAutoSubmit = {
    problem: {
      kind: problem.kind || "contest",
      contestId: String(problem.contestId),
      index: String(problem.index).toUpperCase()
    },
    submitUrl: getSubmitUrl(problem),
    tabId: typeof tabId === "number" ? tabId : null,
    createdAt: Date.now(),
    expiresAt: Date.now() + AUTO_SUBMIT_TTL_MS
  };
  await chrome.storage.local.set({ [PENDING_AUTO_SUBMIT_KEY]: pendingAutoSubmit });
}

async function openPermissionUi() {
  // Try the toolbar popup first (cleanest UX when Chrome allows it).
  try {
    if (chrome.action && typeof chrome.action.openPopup === "function") {
      await chrome.action.openPopup();
      return true;
    }
  } catch (err) {
    console.warn("chrome.action.openPopup failed, falling back to popup window:", err?.message || err);
  }

  // Fallback: open popup.html in a compact extension popup window so the user
  // can click "Allow & Submit" once with a real extension-origin user gesture.
  try {
    const url = chrome.runtime.getURL("popup.html?continue=1");
    await chrome.windows.create({
      url,
      type: "popup",
      width: 350,
      height: 410,
      focused: true
    });
    return true;
  } catch (err) {
    console.warn("Could not open permission popup window:", err?.message || err);
    return false;
  }
}

async function handleDirectSubmit(problem, sender) {
  if (!problem || !problem.contestId || !problem.index) {
    return { ok: false, reason: "invalid-problem" };
  }

  const tabId = sender?.tab?.id ?? null;

  let handle = null;
  try {
    handle = await getStoredFileHandle();
  } catch (err) {
    console.error("Failed to read file handle from IndexedDB:", err);
    await savePendingAutoSubmit(problem, tabId);
    const openedUi = await openPermissionUi();
    return { ok: false, reason: "no-file", openedUi };
  }

  if (!handle) {
    await savePendingAutoSubmit(problem, tabId);
    const openedUi = await openPermissionUi();
    return { ok: false, reason: "no-file", openedUi };
  }

  // Always check queryPermission first; never call requestPermission from the
  // service worker because it has no window context or user gesture.
  let permission = "prompt";
  try {
    permission = await handle.queryPermission({ mode: "read" });
  } catch (err) {
    console.error("Failed to query file permission:", err);
    await savePendingAutoSubmit(problem, tabId);
    const openedUi = await openPermissionUi();
    return { ok: false, reason: "permission-prompt", openedUi };
  }

  if (permission === "denied") {
    await chrome.storage.local.remove(PENDING_AUTO_SUBMIT_KEY);
    const openedUi = await openPermissionUi();
    return { ok: false, reason: "permission-denied", openedUi };
  }

  if (permission !== "granted") {
    await savePendingAutoSubmit(problem, tabId);
    const openedUi = await openPermissionUi();
    return { ok: false, reason: "permission-prompt", openedUi };
  }

  let file;
  let source;
  try {
    file = await handle.getFile();
    source = await file.text();
  } catch (err) {
    console.error("Failed to read solution file:", err);
    if (err && (err.name === "NotAllowedError" || err.name === "SecurityError")) {
      await savePendingAutoSubmit(problem, tabId);
      const openedUi = await openPermissionUi();
      return { ok: false, reason: "permission-prompt", openedUi };
    }
    if (err && err.name === "NotFoundError") {
      await chrome.storage.local.remove(PENDING_AUTO_SUBMIT_KEY);
      const openedUi = await openPermissionUi();
      return { ok: false, reason: "file-not-found", openedUi };
    }
    const openedUi = await openPermissionUi();
    return { ok: false, reason: "read-error", openedUi };
  }

  if (!source || !source.trim()) {
    return { ok: false, reason: "empty" };
  }

  const { language = "auto" } = await chrome.storage.local.get("language");
  const languageHints = resolveLanguageHints(language, file.name || handle.name || "");

  const pendingSubmission = {
    contestId: String(problem.contestId),
    index: String(problem.index).toUpperCase(),
    source,
    languageHints,
    createdAt: Date.now()
  };

  await chrome.storage.local.set({ pendingSubmission });
  await chrome.storage.local.remove(PENDING_AUTO_SUBMIT_KEY);

  return { ok: true, fileName: file.name || handle.name || "solution" };
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || typeof message !== "object") {
    return false;
  }

  if (message.type === "directSubmit") {
    (async () => {
      try {
        const result = await handleDirectSubmit(message.problem, sender);
        sendResponse(result);
      } catch (err) {
        console.error("Unexpected error during directSubmit:", err);
        sendResponse({ ok: false, reason: "error" });
      }
    })();
    return true;
  }

  if (message.type === "openPopup") {
    (async () => {
      const openedUi = await openPermissionUi();
      sendResponse({ ok: openedUi });
    })();
    return true;
  }

  return false;
});
