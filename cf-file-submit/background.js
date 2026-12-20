const DB_NAME = "cf-file-submit";
const STORE_NAME = "kv";
const FILE_HANDLE_KEY = "fileHandle";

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

async function safeOpenPopup() {
  try {
    if (chrome.action && typeof chrome.action.openPopup === "function") {
      await chrome.action.openPopup();
    }
  } catch (err) {
    console.warn("Could not open popup automatically:", err?.message || err);
  }
}

async function handleDirectSubmit(problem) {
  if (!problem || !problem.contestId || !problem.index) {
    return { ok: false, reason: "invalid-problem" };
  }

  let handle = null;
  try {
    handle = await getStoredFileHandle();
  } catch (err) {
    console.error("Failed to read file handle from IndexedDB:", err);
    await safeOpenPopup();
    return { ok: false, reason: "no-file" };
  }

  if (!handle) {
    await safeOpenPopup();
    return { ok: false, reason: "no-file" };
  }

  let permission = "prompt";
  try {
    permission = await handle.queryPermission({ mode: "read" });
  } catch (err) {
    console.error("Failed to query file permission:", err);
    await safeOpenPopup();
    return { ok: false, reason: "permission" };
  }

  if (permission !== "granted") {
    await safeOpenPopup();
    return { ok: false, reason: "permission" };
  }

  let file;
  let source;
  try {
    file = await handle.getFile();
    source = await file.text();
  } catch (err) {
    console.error("Failed to read solution file:", err);
    await safeOpenPopup();
    return { ok: false, reason: "read-error" };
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

  return { ok: true, fileName: file.name || handle.name || "solution" };
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || typeof message !== "object") {
    return false;
  }

  if (message.type === "directSubmit") {
    (async () => {
      try {
        const result = await handleDirectSubmit(message.problem);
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
      await safeOpenPopup();
      sendResponse({ ok: true });
    })();
    return true;
  }

  return false;
});
