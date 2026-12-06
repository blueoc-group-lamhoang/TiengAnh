import { backend, withRequestDeadline } from "./backend.js";
import { mountReading } from "./reading.js";
import { mountResponseExercise } from "./listening.js";
import { mountVocabularyExercise } from "./vocabulary-exercise.js";
import { renderNotFound } from "./catalog.js";
import { escapeHtml } from "./ui.js";

export function mountManagedExercise(app, exercise, isCurrentView, preview = false, profile) {
  const { content, slug, title, revision, kind } = exercise;
  if (kind === "reading") {
    mountReading(app, { id: slug, title, revision, paragraphs: content.paragraphs, questions: content.questions },
      isCurrentView, preview, profile);
    return;
  }
  if (kind === "vocabulary") {
    mountVocabularyExercise(app, exercise, isCurrentView, preview, profile);
    return;
  }
  mountResponseExercise(app, {
    kind, slug, title, revision, type: kind === "writing" ? "writing" : content.mode,
    audioUrl: content.audioUrl, prompt: content.prompt, options: content.options
  }, isCurrentView, preview, profile);
}

export function openPublishedExercise(app, slug, isCurrentView, profile) {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || slug.length > 100) {
    renderNotFound(app);
    return;
  }
  if (!backend.client) {
    app.innerHTML = '<div class="banner bad" role="alert">' + escapeHtml(backend.problem) + '</div>';
    return;
  }
  const controller = new AbortController();
  let stopLimits = () => {};
  load();
  return () => {
    controller.abort();
    stopLimits();
  };

  async function load() {
    app.innerHTML = '<div class="banner neutral" role="status">Opening exercise…</div>';
    try {
      const { data, error } = await withRequestDeadline(signal =>
        backend.client.rpc("open_student_exercise", { p_slug: slug }).abortSignal(signal), controller.signal);
      if (!isCurrentView()) return;
      if (error) throw error;
      if (!data) {
        renderNotFound(app);
        return;
      }
      stopLimits();
      if (data.max_attempts && data.attempts_used >= data.max_attempts) {
        app.innerHTML = '<div class="banner bad" role="alert"><div><strong>No attempts left</strong>You have used all ' +
          data.max_attempts + ' attempts for this exercise.</div></div><p><a class="btn secondary" href="#home">All exercises</a></p>';
        return;
      }
      app.classList.toggle("reading-layout", data.kind === "reading");
      mountManagedExercise(app, data, isCurrentView, false, profile);
      stopLimits = showLimits(app, data);
    } catch {
      if (!isCurrentView()) return;
      app.innerHTML = '<div class="banner bad" role="alert">Could not open this exercise.</div>' +
        '<button type="button" class="btn secondary" id="retry-exercise">Try again</button>';
      app.querySelector("#retry-exercise").addEventListener("click", load);
    }
  }
}

/** Shows the attempt number and a countdown in the sticky bar. Returns a function that stops it. */
function showLimits(app, data) {
  const timed = data.seconds_left !== undefined;
  const attempt = data.max_attempts ? `Attempt ${data.attempts_used + 1} of ${data.max_attempts}` : "";
  if (!attempt && !timed) return () => {};
  const bar = document.getElementById("exercise-timer");
  const endsAt = Date.now() + (data.seconds_left ?? 0) * 1000; // server seconds, so no clock skew
  let timer;
  const tick = () => {
    const left = Math.max(0, Math.ceil((endsAt - Date.now()) / 1000));
    const clock = !timed ? "" : left ? `Time left ${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}` : "Time is up";
    bar.textContent = [attempt, clock].filter(Boolean).join(" · ");
    if (timed && !left) {
      clearInterval(timer);
      app.querySelector("#btn-submit, #reading-submit, #vocab-submit")?.click(); // send whatever is written
    }
  };
  bar.hidden = false;
  tick();
  if (timed) timer = setInterval(tick, 1000);
  return () => {
    clearInterval(timer);
    bar.hidden = true;
  };
}
