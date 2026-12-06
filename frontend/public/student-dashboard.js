import { backend, withRequestDeadline } from "./backend.js";
import { renderExerciseCards } from "./catalog.js";
import { escapeHtml, formatDateTime, resultText } from "./ui.js";

const skillNames = { vocabulary: "Word to Sentence", reading: "Reading", writing: "Writing", listening: "Listening" };
const pageSize = 20;

// Grades newer than the stored time are new. The time stored is the newest grade's own server time, so the
// device clock does not matter.
const seenKeyFor = userId => "uni-ielts:grades-seen:v1:" + userId;
const isNewer = (gradedAt, seen) => !seen || new Date(gradedAt) > new Date(seen);
let notifications = [];

/** Fetches the student's grade notifications and lights the bell's red dot when one is unseen. */
export async function loadNotifications(userId) {
  try {
    const { data, error } = await withRequestDeadline(signal =>
      backend.client.rpc("list_my_notifications").abortSignal(signal));
    if (error) throw error;
    notifications = data;
    showUnread(userId);
  } catch { /* The bell is optional. */ }
}

/** Fills the bell's dropdown, then counts everything in it as seen. */
export function openNotifications(userId) {
  const seen = readSeen(seenKeyFor(userId));
  document.getElementById("notification-list").innerHTML = notifications.length ? notifications.map(item => `
    <a class="notification-item${isNewer(item.graded_at, seen) ? " unread" : ""}" href="#results">
      <strong>${escapeHtml(item.title)}</strong> was graded: ${escapeHtml(resultText(item))}
      <small>${item.has_feedback ? "Your teacher left feedback · " : ""}${escapeHtml(formatDateTime(item.graded_at))}</small></a>`).join("") :
    '<div class="notification-empty">No notifications yet. You will see one here when a teacher grades your work.</div>';
  if (notifications.length) {
    try { localStorage.setItem(seenKeyFor(userId), notifications[0].graded_at); } catch { /* ignored */ }
  }
  showUnread(userId);
}

export function clearNotifications() {
  notifications = [];
  showUnread(null);
}

function showUnread(userId) {
  const seen = userId && readSeen(seenKeyFor(userId));
  const count = userId ? notifications.filter(item => isNewer(item.graded_at, seen)).length : 0;
  const bell = document.getElementById("site-bell");
  bell.classList.toggle("has-new", count > 0);
  bell.setAttribute("aria-label", count ? `Notifications (${count} new)` : "Notifications");
}

export function mountStudentDashboard(app, profile, isCurrentView, showResults = false) {
  const controller = new AbortController();
  let historyController;
  let sharedExercises = [];
  let results = [];
  let page = 0;
  let className = "";
  const seenKey = seenKeyFor(profile.userId);
  const seenBefore = readSeen(seenKey);
  app.innerHTML = `
    <header class="hero"><h1>${showResults ? "My Results" : "IELTS exercises"}</h1><p>${escapeHtml(profile.full_name)} · ${escapeHtml(profile.class_name)}</p></header>
    <section id="tab-exercises"${showResults ? " hidden" : ""}>
      <div class="toolbar">
        <label for="filter-type">Exercise type</label>
        <select id="filter-type"><option value="">All exercises</option>${Object.entries(skillNames).map(([value, label]) =>
          `<option value="${value}">${label}</option>`).join("")}</select>
      </div>
      <p id="exercise-load-status" class="muted" role="status">Loading shared exercises…</p>
      <button type="button" id="retry-shared" class="btn ghost small student-retry" hidden>Retry shared exercises</button>
      <div id="student-exercises"></div>
    </section>
    <section class="results-section"${showResults ? "" : " hidden"}>
      <h2>Exercises you have done</h2>
      <div id="student-results" aria-live="polite"></div>
    </section>
    <section id="tab-history" class="results-section"${showResults ? "" : " hidden"}>
      <h2>All submissions</h2>
      <div class="toolbar"><label for="filter-class">Class</label>
        <select id="filter-class"><option value="">All classes</option></select>
        <button type="button" class="btn ghost small" id="reload-history">Refresh</button></div>
      <div id="student-history" aria-live="polite"></div>
      <div class="toolbar student-retry">
        <button type="button" class="btn ghost small" id="history-prev" disabled>Previous</button>
        <button type="button" class="btn ghost small" id="history-next" disabled>Next</button>
      </div>
    </section>`;

  const find = id => app.querySelector("#" + id);
  const filterType = find("filter-type");
  const filterClass = find("filter-class");
  const exercises = find("student-exercises");
  const history = find("student-history");
  const resultsBox = find("student-results");
  const shareStatus = find("exercise-load-status");
  const retryShared = find("retry-shared");
  const prev = find("history-prev");
  const next = find("history-next");
  filterType.addEventListener("change", showCards);
  filterClass.addEventListener("change", () => {
    className = filterClass.value;
    page = 0;
    loadHistory();
  });
  find("reload-history").addEventListener("click", loadHistory);
  retryShared.addEventListener("click", loadShared);
  prev.addEventListener("click", () => { page--; loadHistory(); });
  next.addEventListener("click", () => { page++; loadHistory(); });
  if (showResults) { loadResults(); loadHistory(); }
  else { showCards(); loadShared(); loadResults(); }

  return () => {
    controller.abort();
    historyController?.abort();
  };

  function showCards() {
    renderExerciseCards(exercises, filterType.value, sharedExercises,
      new Map(results.map(row => [row.source + "-" + row.slug, row])));
  }

  async function loadResults() {
    if (showResults) resultsBox.innerHTML = '<div class="banner neutral">Loading results…</div>';
    try {
      const { data, error } = await withRequestDeadline(signal =>
        backend.client.rpc("list_my_results").abortSignal(signal), controller.signal);
      if (!isCurrentView()) return;
      if (error) throw error;
      results = data;
      if (showResults) resultsBox.innerHTML = renderResults(results);
      else showCards();
    } catch {
      if (!isCurrentView() || !showResults) return; // on Home the cards just go without their Done tags
      resultsBox.innerHTML = '<div class="banner bad" role="alert">Could not load your results.</div>' +
        '<button type="button" class="btn ghost small student-retry">Try again</button>';
      resultsBox.querySelector("button").addEventListener("click", loadResults);
    }
  }

  async function loadShared() {
    shareStatus.textContent = "Loading shared exercises…";
    retryShared.hidden = true;
    try {
      const { data, error } = await withRequestDeadline(signal =>
        backend.client.rpc("list_student_exercises").abortSignal(signal), controller.signal);
      if (!isCurrentView()) return;
      if (error) throw error;
      sharedExercises = data;
      shareStatus.textContent = sharedExercises.length ? "" : "Open a student link from your teacher to add it here.";
      showCards();
    } catch {
      if (!isCurrentView()) return;
      shareStatus.textContent = "Could not load shared exercises.";
      retryShared.hidden = false;
    }
  }

  async function loadHistory() {
    historyController?.abort();
    const request = new AbortController();
    historyController = request;
    const active = () => isCurrentView() && !request.signal.aborted;
    prev.disabled = next.disabled = true;
    history.innerHTML = '<div class="banner neutral">Loading submissions…</div>';
    try {
      const { data, error } = await withRequestDeadline(signal => backend.client.rpc("list_my_submissions", {
        p_class: className || null, p_offset: page * pageSize
      }).abortSignal(signal), request.signal);
      if (!active()) return;
      if (error) throw error;
      prev.disabled = page === 0;
      next.disabled = data.rows.length <= pageSize;
      filterClass.innerHTML = '<option value="">All classes</option>' +
        data.classes.map(name => `<option value="${escapeHtml(name)}"${name === className ? " selected" : ""}>${escapeHtml(name)}</option>`).join("");
      history.innerHTML = renderHistory(data.rows.slice(0, pageSize), seenBefore);
    } catch {
      if (!active()) return;
      prev.disabled = page === 0;
      history.innerHTML = '<div class="banner bad" role="alert">Could not load submissions. Select Refresh to try again.</div>';
    }
  }
}

function readSeen(key) {
  try { return localStorage.getItem(key); } catch { return null; }
}

function renderResults(rows) {
  if (!rows.length) return '<div class="banner neutral"><div>You have not submitted an exercise yet. <a href="#home">Choose one</a>.</div></div>';
  return `
    <div class="table-wrap"><table class="log-table">
      <thead><tr><th>Exercise</th><th>Latest result</th><th>Attempts</th><th>Last submitted</th><th>Redo</th></tr></thead>
      <tbody>${rows.map(row => `<tr><td>${escapeHtml(row.title)}<br><small>${escapeHtml(skillNames[row.kind] || row.kind)}</small></td>
        <td>${escapeHtml(resultText(row))}</td>
        <td>${row.attempts}${row.max_attempts ? " of " + row.max_attempts : ""}</td>
        <td>${escapeHtml(formatDateTime(row.submitted_at))}</td>
        <td>${row.can_redo ? `<a class="btn small" href="#${escapeHtml(row.source)}-${escapeHtml(row.slug)}">Redo</a>` :
          `<span class="muted">${row.max_attempts && row.attempts >= row.max_attempts ? "No attempts left" : "No longer available"}</span>`}</td></tr>`).join("")}</tbody>
    </table></div>`;
}

function renderHistory(rows, seenBefore) {
  if (!rows.length) return '<div class="banner neutral">No submissions in this view yet.</div>';
  return `
    <div class="table-wrap"><table class="log-table">
      <thead><tr><th>Exercise</th><th>Class</th><th>Result</th><th>Submitted</th><th>Answers</th></tr></thead>
      <tbody>${rows.map(row => {
        const result = resultText(row);
        const isNew = row.graded_at && isNewer(row.graded_at, seenBefore);
        return `<tr><td>${escapeHtml(row.title)}<br><small>${escapeHtml(skillNames[row.kind])}</small></td>
          <td>${escapeHtml(row.class_name)}</td><td>${escapeHtml(result)}${isNew ? ' <strong class="tag">New</strong>' : ""}</td>
          <td>${escapeHtml(formatDateTime(row.submitted_at))}</td>
          <td><details><summary>View</summary>${renderAnswers(row)}${row.feedback ?
            `<div class="answer-item"><div class="q">Teacher feedback</div><div class="a">${escapeHtml(row.feedback)}</div></div>` : ""}</details></td></tr>`;
      }).join("")}</tbody>
    </table></div>`;
}

function renderAnswers(row) {
  let responses = row.detail;
  if (row.kind === "vocabulary" && !Array.isArray(row.detail)) { // legacy rows keep {prompts, answers}
    responses = row.detail.answers.map((answer, index) => ({ prompt: row.detail.prompts[index], answer }));
  }
  return responses.map((response, index) => {
    const answer = response && typeof response === "object" ? response.answer :
      response === null ? null : "ABCD"[response - 1];
    const prompt = response?.prompt || (row.kind === "reading" ? "Question " + (index + 1) : "Your answer");
    return `<div class="answer-item"><div class="q">${escapeHtml(prompt)}</div>
      <div class="a">${escapeHtml(answer ?? "Skipped")}</div></div>`;
  }).join("");
}
