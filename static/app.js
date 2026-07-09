const repoListEl = document.getElementById("repo-list");
const repoSearchEl = document.getElementById("repo-search");
const selectedCountEl = document.getElementById("selected-count");
const selectAllBtn = document.getElementById("select-all-btn");
const clearSelectionBtn = document.getElementById("clear-selection-btn");

const querySection = document.getElementById("query-section");
const answerSection = document.getElementById("answer-section");
const questionInput = document.getElementById("question");
const askBtn = document.getElementById("ask-btn");
const statusEl = document.getElementById("status");
const statsBarEl = document.getElementById("stats-bar");
const answerEl = document.getElementById("answer");
const copyBtn = document.getElementById("copy-btn");

let allRepos = [];
const selectedRepos = new Set();

function renderRepoList(filterText) {
  const filter = (filterText || "").toLowerCase();
  const visible = allRepos.filter((r) => r.name.toLowerCase().includes(filter));

  if (allRepos.length === 0) {
    repoListEl.innerHTML = '<p class="empty-hint">No repositories found.</p>';
    return;
  }
  if (visible.length === 0) {
    repoListEl.innerHTML = '<p class="empty-hint">No repositories match your filter.</p>';
    return;
  }

  repoListEl.innerHTML = "";
  for (const repo of visible) {
    const chip = document.createElement("label");
    chip.className = "repo-chip" + (selectedRepos.has(repo.name) ? " selected" : "");
    chip.innerHTML =
      '<input type="checkbox" value="' + repo.name + '"' +
      (selectedRepos.has(repo.name) ? " checked" : "") + '>' +
      '<span class="repo-chip-name">' + repo.name + "</span>";
    chip.querySelector("input").addEventListener("change", (e) => {
      if (e.target.checked) {
        selectedRepos.add(repo.name);
      } else {
        selectedRepos.delete(repo.name);
      }
      chip.classList.toggle("selected", e.target.checked);
      updateSelectionState();
    });
    repoListEl.appendChild(chip);
  }
}

function updateSelectionState() {
  const count = selectedRepos.size;
  selectedCountEl.textContent = count + (count === 1 ? " selected" : " selected");
  selectedCountEl.classList.toggle("pill-active", count > 0);
  querySection.classList.toggle("hidden", count === 0);
  if (count === 0) {
    answerSection.classList.add("hidden");
    statusEl.textContent = "";
  }
}

async function loadRepos() {
  try {
    const res = await fetch("/api/repos");
    allRepos = await res.json();
    renderRepoList("");
  } catch (err) {
    repoListEl.innerHTML = '<p class="empty-hint">Failed to load repositories: ' + err.message + "</p>";
  }
}

repoSearchEl.addEventListener("input", () => renderRepoList(repoSearchEl.value));

selectAllBtn.addEventListener("click", () => {
  const filter = repoSearchEl.value.toLowerCase();
  for (const repo of allRepos) {
    if (repo.name.toLowerCase().includes(filter)) selectedRepos.add(repo.name);
  }
  renderRepoList(repoSearchEl.value);
  updateSelectionState();
});

clearSelectionBtn.addEventListener("click", () => {
  selectedRepos.clear();
  renderRepoList(repoSearchEl.value);
  updateSelectionState();
});

const WIZARD_PHRASES = [
  "Consulting ancient scrolls…",
  "Brewing a potion of insight…",
  "Peering into the code crystal ball…",
  "Summoning the spirits of the repository…",
  "Deciphering arcane runes…",
  "Weaving code and magic together…",
];

let thinkingInterval = null;

function startWizardThinking() {
  let i = 0;
  const render = () => {
    statusEl.innerHTML =
      '<span class="wizard-thinking">' +
      '<span class="wand-spin">🪄</span>' +
      "<span>" + WIZARD_PHRASES[i % WIZARD_PHRASES.length] + "</span>" +
      '<span class="thinking-sparkle">✨</span>' +
      '<span class="thinking-sparkle">💫</span>' +
      "</span>";
    i++;
  };
  render();
  thinkingInterval = setInterval(render, 1800);
}

function stopWizardThinking() {
  if (thinkingInterval) {
    clearInterval(thinkingInterval);
    thinkingInterval = null;
  }
}

askBtn.addEventListener("click", async () => {
  const repos = Array.from(selectedRepos);
  const question = questionInput.value.trim();
  if (repos.length === 0 || !question) {
    statusEl.textContent = "Please select at least one repo and enter a question.";
    return;
  }

  askBtn.disabled = true;
  answerSection.classList.add("hidden");
  startWizardThinking();

  try {
    const res = await fetch("/api/query", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ repos, question }),
    });
    const data = await res.json();
    stopWizardThinking();
    if (!res.ok) {
      statusEl.textContent = "💢 The spell fizzled: " + (data.error || res.statusText);
      return;
    }

    statusEl.textContent = "";
    renderStats(data);
    answerEl.innerHTML = renderMarkdown(data.answer);
    revealAnswerWithFlair();
  } catch (err) {
    stopWizardThinking();
    statusEl.textContent = "💢 The spell fizzled: " + err.message;
  } finally {
    askBtn.disabled = false;
  }
});

function revealAnswerWithFlair() {
  answerSection.classList.remove("hidden");

  // Restart the reveal animation even if it already ran once before.
  answerSection.classList.remove("reveal");
  void answerSection.offsetWidth; // force reflow
  answerSection.classList.add("reveal");

  spawnEphemeral("magic-flash", 700);
  spawnSparkleBurst();
}

function spawnEphemeral(className, lifetimeMs) {
  const el = document.createElement("div");
  el.className = className;
  answerSection.appendChild(el);
  setTimeout(() => el.remove(), lifetimeMs);
}

function spawnSparkleBurst() {
  const container = document.createElement("div");
  container.className = "sparkle-burst";
  const glyphs = ["✨", "⭐", "💫", "🌟"];

  const count = 14;
  for (let i = 0; i < count; i++) {
    const particle = document.createElement("span");
    particle.className = "particle";
    particle.textContent = glyphs[i % glyphs.length];
    const angle = (i / count) * 360 + Math.random() * 20;
    const distance = 60 + Math.random() * 90;
    const tx = Math.cos((angle * Math.PI) / 180) * distance;
    const ty = Math.sin((angle * Math.PI) / 180) * distance;
    particle.style.setProperty("--tx", tx.toFixed(0) + "px");
    particle.style.setProperty("--ty", ty.toFixed(0) + "px");
    particle.style.setProperty("--rot", Math.round(Math.random() * 360) + "deg");
    particle.style.setProperty("--delay", (Math.random() * 0.15).toFixed(2) + "s");
    container.appendChild(particle);
  }

  answerSection.appendChild(container);
  setTimeout(() => container.remove(), 1200);
}

function renderStats(data) {
  const parts = [];
  parts.push('<span class="stat">⏱ ' + data.elapsed_seconds + "s</span>");
  for (const r of data.repos) {
    const warn = r.truncated ? " ⚠️ truncated" : "";
    parts.push('<span class="stat">📁 ' + r.repo + ": " + r.files_included + " files" + warn + "</span>");
  }
  statsBarEl.innerHTML = parts.join("");
}

copyBtn.addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(answerEl.innerText);
    const original = copyBtn.textContent;
    copyBtn.textContent = "Copied!";
    setTimeout(() => (copyBtn.textContent = original), 1500);
  } catch (err) {
    copyBtn.textContent = "Copy failed";
  }
});

loadRepos();
