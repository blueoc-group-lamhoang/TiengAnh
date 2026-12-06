import { backend, requestTimedOut, withRequestDeadline } from "./backend.js";
import { renderExerciseCards } from "./catalog.js";
import { mountManagedExercise } from "./managed-exercise.js";
import { openTeacherTab } from "./teacher.js";
import { escapeHtml } from "./ui.js";

const kindNames = { reading: "Reading", writing: "Writing", listening: "Listening", vocabulary: "Word to Sentence" };

async function listMine(signal) {
  const { data, error } = await withRequestDeadline(deadline =>
    backend.client.rpc("list_my_exercises").abortSignal(deadline), signal);
  if (error) throw error;
  return data;
}

const problem = (error, fallback) => requestTimedOut(error) ? "The request took too long. Try again." : error?.message || fallback;

/** Home for a signed-in teacher: their own exercises with View, Edit and Delete, then the built-in catalogue. */
export function mountTeacherHome(app, isCurrentView) {
  const controller = new AbortController();
  app.innerHTML = `<header class="hero"><h1>IELTS exercises</h1>
      <p>Signed in as a teacher, exercises open view-only, without a Submit button.</p></header>
    <section class="home-section">
      <div class="section-head"><h2>My exercises</h2>
        <button type="button" class="btn small" id="own-new">+ New exercise</button></div>
      <p class="muted" id="own-status" role="status">Loading your exercises…</p>
      <div class="banner bad" id="own-error" role="alert" hidden></div>
      <div id="own-cards"></div>
    </section>
    <section class="home-section">
      <div class="section-head"><h2>Built-in exercises</h2></div>
      <div id="teacher-home-cards"></div>
    </section>`;
  renderExerciseCards(app.querySelector("#teacher-home-cards"), "");
  const status = app.querySelector("#own-status");
  const errorBox = app.querySelector("#own-error");
  const cards = app.querySelector("#own-cards");
  let exercises = [];
  const active = () => isCurrentView() && !controller.signal.aborted;

  app.querySelector("#own-new").addEventListener("click", () => openTeacherTab("admin"));
  cards.addEventListener("click", async event => {
    const button = event.target.closest("button[data-action]");
    if (!button || button.disabled) return;
    const exercise = exercises.find(item => item.slug === button.closest("[data-slug]").dataset.slug);
    if (button.dataset.action === "edit") { openTeacherTab("admin", exercise.slug); return; }
    if (!window.confirm(`Delete “${exercise.title}”? Its student link will close. Submitted work is kept.`)) return;
    errorBox.hidden = true;
    button.disabled = true;
    try {
      const { error } = await withRequestDeadline(signal => backend.client.rpc("delete_exercise",
        { p_slug: exercise.slug, p_revision: exercise.revision }).abortSignal(signal), controller.signal);
      if (error) throw error;
      if (!active()) return;
      exercises = exercises.filter(item => item !== exercise);
      paint("Exercise deleted.");
    } catch (error) {
      if (!active()) return;
      errorBox.textContent = problem(error, "Could not delete this exercise.");
      errorBox.hidden = false;
      button.disabled = false;
    }
  });
  load();
  return () => controller.abort();

  async function load() {
    try {
      exercises = await listMine(controller.signal);
      if (active()) paint("");
    } catch (error) {
      if (!active()) return;
      status.textContent = problem(error, "Could not load your exercises.");
    }
  }

  function paint(message) {
    status.textContent = message || (exercises.length ? "" : "You have not created an exercise yet. Select New exercise to make one.");
    cards.innerHTML = exercises.length ? '<div class="grid">' + exercises.map(exercise => `
      <div class="card" data-slug="${escapeHtml(exercise.slug)}">
        <div class="unit-kicker">IELTS ${escapeHtml(kindNames[exercise.kind] || exercise.kind)}</div>
        <h3>${escapeHtml(exercise.title)}</h3>
        <div><span class="tag">${exercise.published ? "Published" : "Draft"}</span></div>
        <div class="card-footer own-actions">
          <a class="btn small" href="#exercise-${escapeHtml(exercise.slug)}">View</a>
          <button type="button" class="btn secondary small" data-action="edit">Edit</button>
          <button type="button" class="btn ghost small" data-action="delete">Delete</button>
        </div></div>`).join("") + "</div>" : "";
  }
}

/** A teacher opens one of their own exercises view-only, drafts included. */
export function openOwnExercise(app, slug, isCurrentView) {
  const controller = new AbortController();
  load();
  return () => controller.abort();

  async function load() {
    app.innerHTML = '<div class="banner neutral" role="status">Opening exercise…</div>';
    try {
      const exercise = (await listMine(controller.signal)).find(item => item.slug === slug);
      if (!isCurrentView()) return;
      if (!exercise) {
        app.innerHTML = '<div class="banner neutral"><div><strong>Not one of your exercises</strong>' +
          'Teachers can open only exercises they created. It may also have been deleted. <a href="#home">Back to exercises</a>.</div></div>';
        return;
      }
      app.classList.toggle("reading-layout", exercise.kind === "reading");
      mountManagedExercise(app, exercise, isCurrentView, true);
    } catch (error) {
      if (!isCurrentView()) return;
      app.innerHTML = '<div class="banner bad" role="alert"></div><button type="button" class="btn secondary" id="retry-exercise">Try again</button>';
      app.querySelector("[role=alert]").textContent = problem(error, "Could not open this exercise.");
      app.querySelector("#retry-exercise").addEventListener("click", load);
    }
  }
}
