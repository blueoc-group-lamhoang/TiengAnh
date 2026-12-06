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
  load();
  return () => controller.abort();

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
      app.classList.toggle("reading-layout", data.kind === "reading");
      mountManagedExercise(app, data, isCurrentView, false, profile);
    } catch {
      if (!isCurrentView()) return;
      app.innerHTML = '<div class="banner bad" role="alert">Could not open this exercise.</div>' +
        '<button type="button" class="btn secondary" id="retry-exercise">Try again</button>';
      app.querySelector("#retry-exercise").addEventListener("click", load);
    }
  }
}
