(() => {
  const CONTAINER_ID = "cf-file-submit-bar";
  const BUTTON_ID = "cf-file-submit-btn";
  const PENDING_TTL_MS = 2 * 60 * 1000;
  const SUBMIT_DELAY_MS = 400;
  const MESSAGE_RESET_MS = 3500;

  const ERROR_LABELS = {
    "no-file": "No file selected — pick one in the popup",
    "permission-prompt": "Permission expired — click “Allow & Submit” in the popup",
    "permission-denied": "File access denied — re-select file in the popup",
    "file-not-found": "File moved or deleted — re-select it in the popup",
    permission: "Permission expired — click “Allow & Submit” in the popup",
    empty: "File is empty",
    "read-error": "Could not read file — re-select it in the popup",
    "invalid-problem": "Could not detect problem",
    error: "Submit failed — try extension popup"
  };

  const PERSISTENT_REASONS = new Set([
    "no-file",
    "permission-prompt",
    "permission-denied",
    "file-not-found",
    "permission"
  ]);

  function parseProblemUrl(pathname) {
    let match;

    // /problemset/problem/{contestId}/{index}
    match = pathname.match(/^\/problemset\/problem\/(\d+)\/([A-Za-z0-9]+)\/?$/);
    if (match) {
      return { kind: "problemset", contestId: match[1], index: match[2].toUpperCase() };
    }

    // /group/{groupId}/contest/{contestId}/problem/{index}
    match = pathname.match(/^\/group\/[^/]+\/contest\/(\d+)\/problem\/([A-Za-z0-9]+)\/?$/);
    if (match) {
      return { kind: "contest", contestId: match[1], index: match[2].toUpperCase() };
    }

    // /contest/{contestId}/problem/{index}
    match = pathname.match(/^\/contest\/(\d+)\/problem\/([A-Za-z0-9]+)\/?$/);
    if (match) {
      return { kind: "contest", contestId: match[1], index: match[2].toUpperCase() };
    }

    // /gym/{contestId}/problem/{index}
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

  function isSubmitPage(pathname) {
    return /(problemset\/submit|contest\/\d+\/submit|gym\/\d+\/submit)/.test(pathname);
  }

  function dispatchInputEvents(el) {
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  }

  function createSubmitBar(problem) {
    const bar = document.createElement("div");
    bar.id = CONTAINER_ID;
    Object.assign(bar.style, {
      display: "flex",
      alignItems: "center",
      justifyContent: "space-between",
      gap: "12px",
      margin: "16px 0 8px 0",
      padding: "10px 14px",
      border: "1px solid #e2e8f0",
      borderRadius: "8px",
      backgroundColor: "#f8fafc",
      boxSizing: "border-box",
      fontFamily: "system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif"
    });

    const meta = document.createElement("div");
    Object.assign(meta.style, {
      display: "flex",
      alignItems: "center",
      gap: "8px",
      minWidth: "0",
      fontSize: "12.5px",
      color: "#475569",
      lineHeight: "1.3"
    });

    const dot = document.createElement("span");
    Object.assign(dot.style, {
      width: "7px",
      height: "7px",
      borderRadius: "50%",
      backgroundColor: "#22c55e",
      flexShrink: "0",
      transition: "background-color 0.15s ease"
    });

    const statusText = document.createElement("span");
    statusText.textContent = `${problem.contestId}${problem.index} · Ready to submit local file`;
    Object.assign(statusText.style, {
      overflow: "hidden",
      textOverflow: "ellipsis",
      whiteSpace: "nowrap"
    });

    meta.appendChild(dot);
    meta.appendChild(statusText);

    const button = document.createElement("button");
    button.id = BUTTON_ID;
    button.type = "button";
    button.textContent = "⬆ Submit file";

    Object.assign(button.style, {
      display: "inline-flex",
      alignItems: "center",
      justifyContent: "center",
      gap: "6px",
      flexShrink: "0",
      padding: "7px 14px",
      fontSize: "12.5px",
      fontWeight: "600",
      lineHeight: "1.2",
      color: "#ffffff",
      backgroundColor: "#2563eb",
      border: "1px solid #1d4ed8",
      borderRadius: "6px",
      cursor: "pointer",
      boxShadow: "0 1px 2px rgba(15, 23, 42, 0.08)",
      fontFamily: "system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
      transition: "background-color 0.15s ease, transform 0.08s ease, opacity 0.15s ease"
    });

    button.addEventListener("mouseenter", () => {
      if (!button.disabled) {
        button.style.backgroundColor = "#1d4ed8";
      }
    });

    button.addEventListener("mouseleave", () => {
      if (!button.disabled) {
        button.style.backgroundColor = "#2563eb";
        button.style.transform = "translateY(0)";
      }
    });

    button.addEventListener("mousedown", () => {
      if (!button.disabled) {
        button.style.transform = "translateY(1px)";
      }
    });

    button.addEventListener("mouseup", () => {
      button.style.transform = "translateY(0)";
    });

    bar.appendChild(meta);
    bar.appendChild(button);

    return { bar, button, dot, statusText };
  }

  function initProblemPage(problem) {
    if (document.getElementById(CONTAINER_ID) || document.getElementById(BUTTON_ID)) {
      return;
    }

    const defaultStatus = `${problem.contestId}${problem.index} · Ready to submit local file`;
    const { bar, button, dot, statusText } = createSubmitBar(problem);
    let resetTimer = null;

    function showStatus(text, tone, options = {}) {
      if (resetTimer) {
        window.clearTimeout(resetTimer);
        resetTimer = null;
      }

      statusText.textContent = text;
      if (tone === "error") {
        dot.style.backgroundColor = "#ef4444";
        statusText.style.color = "#b91c1c";
        bar.style.borderColor = "#fecaca";
        bar.style.backgroundColor = "#fef2f2";
        if (!options.persist) {
          resetTimer = window.setTimeout(() => {
            statusText.textContent = defaultStatus;
            dot.style.backgroundColor = "#22c55e";
            statusText.style.color = "#475569";
            bar.style.borderColor = "#e2e8f0";
            bar.style.backgroundColor = "#f8fafc";
          }, MESSAGE_RESET_MS);
        }
      } else if (tone === "warning") {
        dot.style.backgroundColor = "#f59e0b";
        statusText.style.color = "#92400e";
        bar.style.borderColor = "#fde68a";
        bar.style.backgroundColor = "#fffbeb";
      } else if (tone === "busy") {
        dot.style.backgroundColor = "#2563eb";
        statusText.style.color = "#1e40af";
        bar.style.borderColor = "#bfdbfe";
        bar.style.backgroundColor = "#eff6ff";
      } else {
        dot.style.backgroundColor = "#22c55e";
        statusText.style.color = "#475569";
        bar.style.borderColor = "#e2e8f0";
        bar.style.backgroundColor = "#f8fafc";
      }
    }

    button.addEventListener("click", async () => {
      if (button.disabled) {
        return;
      }

      button.disabled = true;
      button.textContent = "⬆ Submitting…";
      button.style.opacity = "0.75";
      button.style.cursor = "wait";
      button.style.transform = "translateY(0)";
      showStatus("Reading file from disk…", "busy");

      try {
        const response = await chrome.runtime.sendMessage({
          type: "directSubmit",
          problem
        });

        if (response && response.ok) {
          showStatus(`Submitting ${response.fileName || "solution"}…`, "busy");
          window.location.href = getSubmitUrl(problem);
          return;
        }

        const reason = response?.reason || "error";
        let message = ERROR_LABELS[reason] || ERROR_LABELS.error;
        if (reason === "permission-prompt" && response?.openedUi === false) {
          message = "Permission expired — click the extension icon to allow & submit";
        }
        button.disabled = false;
        button.textContent = "⬆ Submit file";
        button.style.opacity = "1";
        button.style.cursor = "pointer";
        button.style.backgroundColor = "#2563eb";
        const tone = reason === "permission-prompt" ? "warning" : "error";
        showStatus(message, tone, { persist: PERSISTENT_REASONS.has(reason) });
      } catch (err) {
        console.error("CF File Submit error:", err);
        button.disabled = false;
        button.textContent = "⬆ Submit file";
        button.style.opacity = "1";
        button.style.cursor = "pointer";
        button.style.backgroundColor = "#2563eb";
        showStatus(ERROR_LABELS.error, "error");
      }
    });

    // Place right below the Examples section so it's handy while reading/testing samples.
    const sampleTests = document.querySelector(".problem-statement .sample-tests");
    if (sampleTests && sampleTests.parentNode) {
      sampleTests.insertAdjacentElement("afterend", bar);
      return;
    }

    const problemStatement = document.querySelector(".problem-statement");
    if (problemStatement) {
      problemStatement.appendChild(bar);
      return;
    }

    const pageContent = document.getElementById("pageContent");
    if (pageContent) {
      pageContent.appendChild(bar);
    }
  }

  function selectLanguageOption(selectEl, languageHints) {
    if (!selectEl || !Array.isArray(languageHints) || languageHints.length === 0) {
      return false;
    }

    const options = Array.from(selectEl.options);
    for (const hint of languageHints) {
      const needle = String(hint).toLowerCase();
      const found = options.find((opt) => (opt.textContent || "").toLowerCase().includes(needle));
      if (found) {
        selectEl.value = found.value;
        dispatchInputEvents(selectEl);
        return true;
      }
    }

    return false;
  }

  async function initSubmitPage() {
    let pending = null;
    try {
      const data = await chrome.storage.local.get("pendingSubmission");
      pending = data.pendingSubmission || null;
      // Delete immediately so submission is strictly one-shot.
      await chrome.storage.local.remove("pendingSubmission");
    } catch (err) {
      console.error("CF File Submit: failed to read pending submission:", err);
      return;
    }

    if (!pending) {
      return;
    }

    if (!pending.createdAt || Date.now() - pending.createdAt > PENDING_TTL_MS) {
      return;
    }

    const form =
      document.querySelector("form.submit-form") ||
      document.querySelector('form[action*="submit"]');

    if (!form) {
      // User may be redirected to login or page structure changed.
      return;
    }

    const problemIndexInput = form.querySelector('[name="submittedProblemIndex"]');
    if (problemIndexInput) {
      problemIndexInput.value = String(pending.index || "").toUpperCase();
      dispatchInputEvents(problemIndexInput);
    }

    const problemCodeInput = form.querySelector('[name="submittedProblemCode"]');
    if (problemCodeInput) {
      problemCodeInput.value = `${pending.contestId}${String(pending.index || "").toUpperCase()}`;
      dispatchInputEvents(problemCodeInput);
    }

    const langSelect = form.querySelector('select[name="programTypeId"]');
    if (langSelect) {
      selectLanguageOption(langSelect, pending.languageHints);
    }

    const sourceTextarea =
      document.getElementById("sourceCodeTextarea") ||
      form.querySelector('textarea[name="source"]');

    if (!sourceTextarea) {
      return;
    }

    sourceTextarea.value = pending.source;
    dispatchInputEvents(sourceTextarea);

    const submitBtn = form.querySelector('input[type="submit"], button[type="submit"]');
    if (submitBtn) {
      window.setTimeout(() => {
        submitBtn.click();
      }, SUBMIT_DELAY_MS);
    }
  }

  const pathname = window.location.pathname;
  const problem = parseProblemUrl(pathname);

  if (problem) {
    initProblemPage(problem);
  } else if (isSubmitPage(pathname)) {
    void initSubmitPage();
  }
})();
