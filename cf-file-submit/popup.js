const DB_NAME = "cf-file-submit";
const STORE_NAME = "kv";
const FILE_HANDLE_KEY = "fileHandle";
const PENDING_AUTO_SUBMIT_KEY = "pendingAutoSubmit";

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

const problemInfoEl = document.getElementById("problemInfo");
const fileInfoEl = document.getElementById("fileInfo");
const permNoteEl = document.getElementById("permNote");
const selectFileBtn = document.getElementById("selectFileBtn");
const grantAccessBtn = document.getElementById("grantAccessBtn");
const languageSelect = document.getElementById("languageSelect");
const submitBtn = document.getElementById("submitBtn");
const statusEl = document.getElementById("status");

let currentTabId = null;
let currentProblem = null;
let currentHandle = null;
let pendingAutoSubmit = null;
let currentPermission = "prompt";

function setStatus(text, kind = "") {
  statusEl.textContent = text;
  statusEl.className = kind ? `status ${kind}` : "status";
}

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
      const req = tx.objectStore(STORE_NAME).get(FILE_HANDLE_KEY);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  } finally {
    db.close();
  }
}

async function saveFileHandle(handle) {
  const db = await openDb();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      const req = tx.objectStore(STORE_NAME).put(handle, FILE_HANDLE_KEY);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  } finally {
    db.close();
  }
}

function parseProblemUrl(urlString) {
  if (!urlString) {
    return null;
  }

  let parsed;
  try {
    parsed = new URL(urlString);
  } catch {
    return null;
  }

  if (parsed.hostname !== "codeforces.com") {
    return null;
  }

  const pathname = parsed.pathname;
  let match;

  match = pathname.match(/^\/problemset\/problem\/(\d+)\/([A-Za-z0-9]+)\/?$/);
  if (match) {
    return { kind: "problemset", contestId: match[1], index: match[2].toUpperCase() };
  }

  match = pathname.match(/^\/group\/[^/]+\/contest\/(\d+)\/problem\/([A-Za-z0-9]+)\/?$/);
  if (match) {
    return { kind: "contest", contestId: match[1], index: match[2].toUpperCase() };
  }

  match = pathname.match(/^\/contest\/(\d+)\/problem\/([A-Za-z0-9]+)\/?$/);
  if (match) {
    return { kind: "contest", contestId: match[1], index: match[2].toUpperCase() };
  }

  match = pathname.match(/^\/gym\/(\d+)\/problem\/([A-Za-z0-9]+)\/?$/);
  if (match) {
    return { kind: "gym", contestId: match[1], index: match[2].toUpperCase() };
  }

  return null;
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

function getExtension(fileName) {
  const idx = fileName.lastIndexOf(".");
  return idx >= 0 ? fileName.slice(idx).toLowerCase() : "";
}

function resolveLanguageHints(storedLanguage, fileName) {
  let langKey = storedLanguage && storedLanguage !== "auto" ? storedLanguage : null;
  if (!langKey) {
    langKey = EXT_TO_LANGUAGE[getExtension(fileName)] || "cpp23";
  }
  return LANGUAGE_HINTS[langKey] || LANGUAGE_HINTS.cpp23;
}

function updateSubmitButtonLabel() {
  if (pendingAutoSubmit && currentHandle && currentPermission === "prompt") {
    submitBtn.textContent = "⬆ Allow & Submit";
  } else {
    submitBtn.textContent = "⬆ Submit";
  }
}

async function refreshFileUi() {
  if (!currentHandle) {
    currentPermission = "prompt";
    fileInfoEl.textContent = "No file selected";
    fileInfoEl.classList.add("muted");
    permNoteEl.classList.add("hidden");
    permNoteEl.classList.remove("error");
    grantAccessBtn.classList.add("hidden");
    updateSubmitButtonLabel();
    return;
  }

  fileInfoEl.textContent = currentHandle.name || "Selected file";
  fileInfoEl.classList.remove("muted");

  let permission = "prompt";
  try {
    permission = await currentHandle.queryPermission({ mode: "read" });
  } catch (err) {
    console.error("Permission check failed:", err);
  }
  currentPermission = permission;

  if (permission === "granted") {
    permNoteEl.classList.add("hidden");
    permNoteEl.classList.remove("error");
    grantAccessBtn.classList.add("hidden");
  } else if (permission === "denied") {
    permNoteEl.textContent =
      "File access is denied by Chrome. Re-select the file below (or reset file access in chrome://extensions).";
    permNoteEl.classList.remove("hidden");
    permNoteEl.classList.add("error");
    grantAccessBtn.classList.add("hidden");
  } else {
    permNoteEl.textContent = pendingAutoSubmit
      ? "Read permission expired. Click “Allow & Submit” once (choose “Allow on every visit” if Chrome asks)."
      : "Read permission expired. Click “Allow access” (choose “Allow on every visit” if Chrome asks).";
    permNoteEl.classList.remove("hidden");
    permNoteEl.classList.remove("error");
    grantAccessBtn.classList.remove("hidden");
    grantAccessBtn.textContent = pendingAutoSubmit ? "Allow & Submit" : "Allow access";
  }

  updateSubmitButtonLabel();
}

async function loadPendingAutoSubmit() {
  try {
    const data = await chrome.storage.local.get(PENDING_AUTO_SUBMIT_KEY);
    const pending = data[PENDING_AUTO_SUBMIT_KEY] || null;
    if (!pending) {
      return null;
    }
    if (!pending.expiresAt || Date.now() > pending.expiresAt) {
      await chrome.storage.local.remove(PENDING_AUTO_SUBMIT_KEY);
      return null;
    }
    return pending;
  } catch (err) {
    console.error("Could not load pendingAutoSubmit:", err);
    return null;
  }
}

async function loadInitialState() {
  pendingAutoSubmit = await loadPendingAutoSubmit();

  if (pendingAutoSubmit?.problem && pendingAutoSubmit?.tabId !== null) {
    currentProblem = pendingAutoSubmit.problem;
    currentTabId = pendingAutoSubmit.tabId;
  } else {
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      currentTabId = tab?.id ?? null;
      currentProblem = parseProblemUrl(tab?.url);
    } catch (err) {
      console.error("Could not query active tab:", err);
      currentProblem = null;
    }
  }

  if (currentProblem) {
    const kindLabel = currentProblem.kind === "gym" ? "Gym" : "Contest";
    problemInfoEl.textContent = `${kindLabel} ${currentProblem.contestId} — Problem ${currentProblem.index}`;
    problemInfoEl.classList.remove("muted");
    submitBtn.disabled = false;
  } else {
    problemInfoEl.textContent = "Open a Codeforces problem page first";
    problemInfoEl.classList.add("muted");
    submitBtn.disabled = true;
  }

  try {
    const { language = "auto" } = await chrome.storage.local.get("language");
    languageSelect.value = language;
  } catch (err) {
    console.error("Could not load language setting:", err);
  }

  try {
    currentHandle = await getStoredFileHandle();
  } catch (err) {
    console.error("Could not load file handle:", err);
    currentHandle = null;
  }

  await refreshFileUi();
}

async function ensureReadPermission() {
  // Always check queryPermission first; only call requestPermission when state is "prompt".
  let permission = await currentHandle.queryPermission({ mode: "read" });
  if (permission === "granted") {
    currentPermission = "granted";
    return "granted";
  }
  if (permission === "denied") {
    currentPermission = "denied";
    return "denied";
  }

  permission = await currentHandle.requestPermission({ mode: "read" });
  currentPermission = permission;
  return permission;
}

async function submitWithCurrentHandle() {
  if (!currentProblem || currentTabId === null) {
    setStatus("Open a Codeforces problem page first.", "error");
    return;
  }

  if (!currentHandle) {
    setStatus("Select a solution file first.", "error");
    return;
  }

  if (submitBtn.disabled) {
    return;
  }

  submitBtn.disabled = true;
  grantAccessBtn.disabled = true;
  setStatus("Checking permission…");

  try {
    let permission = "prompt";
    try {
      permission = await ensureReadPermission();
    } catch (err) {
      console.error("Permission error:", err);
      await refreshFileUi();
      setStatus("Could not grant access. Try re-selecting the file.", "error");
      submitBtn.disabled = false;
      grantAccessBtn.disabled = false;
      return;
    }

    if (permission === "denied") {
      await refreshFileUi();
      setStatus("File access denied. Re-select the file or check chrome://extensions.", "error");
      submitBtn.disabled = false;
      grantAccessBtn.disabled = false;
      return;
    }

    if (permission !== "granted") {
      await refreshFileUi();
      setStatus("File read permission is required.", "error");
      submitBtn.disabled = false;
      grantAccessBtn.disabled = false;
      return;
    }

    setStatus("Reading file…");

    let file;
    let source;
    try {
      file = await currentHandle.getFile();
      source = await file.text();
    } catch (err) {
      console.error("Read error:", err);
      if (err && err.name === "NotFoundError") {
        setStatus("File was moved or deleted — re-select it.", "error");
      } else if (err && (err.name === "NotAllowedError" || err.name === "SecurityError")) {
        await refreshFileUi();
        setStatus("File access expired. Click Allow & Submit again.", "error");
      } else {
        setStatus("Could not read file. Re-select it and try again.", "error");
      }
      submitBtn.disabled = false;
      grantAccessBtn.disabled = false;
      return;
    }

    if (!source || !source.trim()) {
      setStatus("Selected file is empty.", "error");
      submitBtn.disabled = false;
      grantAccessBtn.disabled = false;
      return;
    }

    const { language = "auto" } = await chrome.storage.local.get("language");
    const languageHints = resolveLanguageHints(language, file.name || currentHandle.name || "");

    const pendingSubmission = {
      contestId: String(currentProblem.contestId),
      index: String(currentProblem.index).toUpperCase(),
      source,
      languageHints,
      createdAt: Date.now()
    };

    await chrome.storage.local.set({ pendingSubmission });
    await chrome.storage.local.remove(PENDING_AUTO_SUBMIT_KEY);
    pendingAutoSubmit = null;

    await chrome.tabs.update(currentTabId, {
      url: getSubmitUrl(currentProblem)
    });
    window.close();
  } catch (err) {
    console.error("Popup submit error:", err);
    setStatus("Failed to submit. Please try again.", "error");
    submitBtn.disabled = false;
    grantAccessBtn.disabled = false;
  }
}

selectFileBtn.addEventListener("click", async () => {
  if (typeof window.showOpenFilePicker !== "function") {
    setStatus("File System Access API is not supported in this browser.", "error");
    return;
  }

  try {
    const [handle] = await window.showOpenFilePicker({
      multiple: false,
      types: [
        {
          description: "Solution files",
          accept: {
            "text/plain": [".cpp", ".cc", ".cxx", ".c", ".py", ".java", ".kt", ".rs", ".go", ".txt"]
          }
        }
      ]
    });

    if (!handle) {
      return;
    }

    await saveFileHandle(handle);
    currentHandle = handle;
    await refreshFileUi();
    setStatus(`Selected ${handle.name}`, "success");
  } catch (err) {
    if (err && err.name === "AbortError") {
      return;
    }
    console.error("File picker error:", err);
    setStatus("Could not select file.", "error");
  }
});

grantAccessBtn.addEventListener("click", async () => {
  if (!currentHandle || grantAccessBtn.disabled) {
    return;
  }

  // If opened from the in-page Submit button, one click grants AND continues submission.
  if (pendingAutoSubmit && currentProblem && currentTabId !== null) {
    await submitWithCurrentHandle();
    return;
  }

  grantAccessBtn.disabled = true;
  try {
    const permission = await ensureReadPermission();
    await refreshFileUi();
    if (permission === "granted") {
      setStatus("File access granted. Click the on-page button or Submit.", "success");
    } else if (permission === "denied") {
      setStatus("File access was denied. Re-select the file to reset.", "error");
    } else {
      setStatus("Permission prompt dismissed.", "error");
    }
  } catch (err) {
    console.error("requestPermission error:", err);
    setStatus("Could not grant access. Try re-selecting the file.", "error");
  } finally {
    grantAccessBtn.disabled = false;
  }
});

languageSelect.addEventListener("change", async () => {
  try {
    await chrome.storage.local.set({ language: languageSelect.value });
    setStatus("Language saved.", "success");
  } catch (err) {
    console.error("Failed to save language:", err);
    setStatus("Could not save language.", "error");
  }
});

submitBtn.addEventListener("click", async () => {
  await submitWithCurrentHandle();
});

void loadInitialState();
