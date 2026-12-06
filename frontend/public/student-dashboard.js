import { backend, withRequestDeadline } from "./backend.js";
import { renderExerciseCards } from "./catalog.js";
import { escapeHtml, formatDateTime } from "./ui.js";

const skillNames = { vocabulary: "Word to Sentence", reading: "Reading", writing: "Writing", listening: "Listening" };
const pageSize = 20;

export function mountStudentDashboard(app, profile, onSignOut, isCurrentView) {
  const controller = new AbortController();
  let historyController;
  let sharedExercises = [];
  let page = 0;
  let className = "";
  let gradesSeen = false;
  // Grades newer than this are shown as new. Client clock, so it can be off by the clock skew.
  const seenKey = "uni-ielts:grades-seen:v1:" + profile.userId;
  const seenBefore = readSeen(seenKey);
  app.innerHTML = `
    <header class="hero"><h1>IELTS exercises</h1><p>${escapeHtml(profile.full_name)} · ${escapeHtml(profile.class_name)}</p></header>
    <div class="toolbar exercise-actions">
      <button type="button" class="btn ghost small" data-panel="exercises" aria-pressed="true">Exercises</button>
      <button type="button" class="btn ghost small" data-panel="history" aria-pressed="false">My Submissions</button>
      <a href="#profile" class="btn ghost small">Edit profile</a>
      <button type="button" class="btn ghost small" id="btn-logout">Sign out</button>
    </div>
    <div class="banner bad exercise-notice" id="signout-error" role="alert" hidden></div>
    <section id="tab-exercises">
      <div class="toolbar">
        <label for="filter-type">Exercise type</label>
        <select id="filter-type"><option value="">All exercises</option>${Object.entries(skillNames).map(([value, label]) =>
          `<option value="${value}">${label}</option>`).join("")}</select>
      </div>
      <p id="exercise-load-status" class="muted" role="status">Loading shared exercises…</p>
      <button type="button" id="retry-shared" class="btn ghost small student-retry" hidden>Retry shared exercises</button>
      <div id="student-exercises"></div>
    </section>
    <section id="tab-history" hidden>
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
  const shareStatus = find("exercise-load-status");
  const retryShared = find("retry-shared");
  const prev = find("history-prev");
  const next = find("history-next");
  const panels = app.querySelectorAll("[data-panel]");

  find("btn-logout").addEventListener("click", event => onSignOut(event.currentTarget, find("signout-error")));
  panels.forEach(button => button.addEventListener("click", () => {
    const showHistory = button.dataset.panel === "history";
    find("tab-exercises").hidden = showHistory;
    find("tab-history").hidden = !showHistory;
    panels.forEach(panel => panel.setAttribute("aria-pressed", String(panel === button)));
    if (showHistory) loadHistory();
  }));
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
  showCards();
  loadShared();
  loadNewGradeCount();

  return () => {
    controller.abort();
    historyController?.abort();
  };

  function showCards() {
    renderExerciseCards(exercises, filterType.value, sharedExercises);
  }

  function showNewCount(count) {
    app.querySelector('[data-panel="history"]').textContent = count ? `My Submissions (${count} new)` : "My Submissions";
  }

  async function loadNewGradeCount() {
    try {
      const { data, error } = await withRequestDeadline(signal =>
        backend.client.rpc("count_new_grades", { p_since: seenBefore }).abortSignal(signal), controller.signal);
      if (error) throw error;
      if (isCurrentView() && !gradesSeen) showNewCount(data);
    } catch { /* The badge is optional. */ }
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
      // The first page of the unfiltered list is where fresh grades appear; viewing it clears the badge.
      if (page === 0 && !className) {
        try { localStorage.setItem(seenKey, new Date().toISOString()); } catch { /* ignored */ }
        gradesSeen = true;
        showNewCount(0);
      }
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

function renderHistory(rows, seenBefore) {
  if (!rows.length) return '<div class="banner neutral">No submissions in this view yet.</div>';
  return `
    <div class="table-wrap"><table class="log-table">
      <thead><tr><th>Exercise</th><th>Class</th><th>Result</th><th>Submitted</th><th>Answers</th></tr></thead>
      <tbody>${rows.map(row => {
        const result = row.score !== null ? row.score + "/" + row.total : row.band !== null ? "Band " + Number(row.band).toFixed(1) :
          row.kind === "vocabulary" ? "Submitted" : "Awaiting teacher review";
        const isNew = row.graded_at && (!seenBefore || new Date(row.graded_at) > new Date(seenBefore));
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
