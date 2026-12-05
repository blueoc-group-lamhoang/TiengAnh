import { UNITS, LISTENING_EXERCISES, CLASS_OPTIONS } from "./exercises.js";
import { backend, withRequestDeadline } from "./backend.js";
import { escapeHtml } from "./ui.js";

const sb = backend.client;

export function mountStudentDashboard(app, user, onLogout) {
  if (!sb || !user) return;

  app.innerHTML = `
    <div class="toolbar">
      <span class="muted">Logged in as <strong>${escapeHtml(user.email)}</strong></span>
      <button class="btn ghost small" id="btn-logout">Sign out</button>
    </div>
    <div class="toolbar">
      <select id="filter-type" aria-label="Exercise type">
        <option value="">All Exercises</option>
        <option value="vocabulary">Word to Sentence</option>
        <option value="reading">Reading</option>
        <option value="listening">Listening</option>
      </select>
      <select id="filter-class" aria-label="Filter by class">
        <option value="">My Class: ${escapeHtml((user.user_metadata?.class_name || 'All'))}</option>
      </select>
    </div>
    <div style="display:flex; gap:10px; margin-bottom:20px; border-bottom:1px solid var(--border);">
      <button class="tab-btn" data-tab="exercises" style="padding:12px; border:none; background:none; cursor:pointer; font-weight:600; color:var(--accent); border-bottom:2px solid var(--accent);">Exercises</button>
      <button class="tab-btn" data-tab="history" style="padding:12px; border:none; background:none; cursor:pointer; font-weight:600; color:var(--ink-soft);">My Submissions</button>
    </div>
    <div id="tab-exercises" class="tab-content"></div>
    <div id="tab-history" class="tab-content" style="display:none;"></div>
  `;

  document.getElementById("btn-logout").addEventListener("click", () => {
    sb.auth.signOut({ scope: "local" });
    location.reload();
  });

  renderExercisesTab(app.querySelector("#tab-exercises"), user);
  renderHistoryTab(app.querySelector("#tab-history"), user);

  app.querySelectorAll(".tab-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      const tab = btn.dataset.tab;
      app.querySelectorAll(".tab-content").forEach(el => el.style.display = "none");
      app.querySelector(`#tab-${tab}`).style.display = "block";
      app.querySelectorAll(".tab-btn").forEach(b => {
        b.style.color = b === btn ? "var(--accent)" : "var(--ink-soft)";
        b.style.borderBottom = b === btn ? "2px solid var(--accent)" : "none";
      });
    });
  });
}

function renderExercisesTab(container, user) {
  const vocabCards = UNITS.map(u => `
    <div class="card unit-card" onclick="location.hash='#unit-${u.id}'" style="cursor:pointer;">
      <div class="unit-kicker">Barron's Essential Words</div>
      <h3>Unit ${u.number}: ${escapeHtml(u.theme)}</h3>
      <div class="muted">${u.words.length} words</div>
    </div>
  `).join("");

  const listeningCards = LISTENING_EXERCISES.map(e => `
    <div class="card unit-card" onclick="location.hash='#listening-${e.slug}'" style="cursor:pointer;">
      <div class="unit-kicker">Listening</div>
      <h3>${escapeHtml(e.title)}</h3>
      <div class="muted">${e.type}</div>
    </div>
  `).join("");

  container.innerHTML = `
    <div class="grid">
      ${vocabCards}
      ${listeningCards}
    </div>
  `;
}

function renderHistoryTab(container, user) {
  container.innerHTML = '<div class="banner neutral"><strong>Loading submissions...</strong></div>';
  loadSubmissions(container, user);
}

async function loadSubmissions(container, user) {
  if (!sb) return;
  try {
    const { data, error } = await withRequestDeadline(signal =>
      sb.from("listening_submissions")
        .select("*")
        .eq("user_id", user.id)
        .order("submitted_at", { ascending: false })
        .abortSignal(signal)
    );

    if (error) throw error;

    if (!data || data.length === 0) {
      container.innerHTML = '<div class="banner neutral"><div><strong>No submissions yet</strong>Start an exercise to see your history.</div></div>';
      return;
    }

    const rows = data.map(s => `
      <tr>
        <td>${escapeHtml(s.word || s.exercise_slug)}</td>
        <td><small>${s.score !== null ? (s.score === 1 ? '✓ Correct' : '✗ Incorrect') : '—'}</small></td>
        <td><small>${new Date(s.submitted_at).toLocaleString()}</small></td>
        <td style="font-size:0.85rem;"><button class="btn ghost small" data-view="${s.id}">View</button></td>
      </tr>
    `).join("");

    container.innerHTML = `
      <table style="width:100%; border-collapse:collapse;">
        <thead><tr><th style="text-align:left;padding:8px;border-bottom:1px solid var(--border);">Exercise</th><th style="text-align:left;padding:8px;border-bottom:1px solid var(--border);">Result</th><th style="text-align:left;padding:8px;border-bottom:1px solid var(--border);">Submitted</th><th style="padding:8px;border-bottom:1px solid var(--border);">Action</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    `;

    container.querySelectorAll("[data-view]").forEach(btn => {
      btn.addEventListener("click", () => {
        const id = btn.dataset.view;
        const sub = data.find(s => s.id === id);
        showSubmissionDetail(container, sub);
      });
    });
  } catch (error) {
    container.innerHTML = '<div class="banner bad">Could not load submissions.</div>';
  }
}

function showSubmissionDetail(container, sub) {
  const detail = `
    <div class="card" style="margin-top:20px;">
      <h3>Submission Detail</h3>
      <div style="margin-top:12px;">
        <div><strong>Exercise:</strong> ${escapeHtml(sub.word)}</div>
        <div><strong>Type:</strong> ${escapeHtml(sub.exercise_type)}</div>
        <div><strong>Submitted:</strong> ${new Date(sub.submitted_at).toLocaleString()}</div>
        ${sub.score !== null ? `<div><strong>Result:</strong> ${sub.score === 1 ? '✓ Correct' : '✗ Incorrect'}</div>` : ''}
        <div><strong>Your Answer:</strong></div>
        <div style="padding:10px; background:var(--surface-sunken); border-radius:8px; margin-top:8px; font-family:monospace; white-space:pre-wrap;">${escapeHtml(sub.answer)}</div>
      </div>
      <button class="btn secondary" id="btn-back" style="margin-top:14px;">Back</button>
    </div>
  `;
  container.insertAdjacentHTML("beforeend", detail);
  container.querySelector("#btn-back").addEventListener("click", () => {
    container.querySelector(".card").remove();
  });
}
