import { backend, requestTimedOut, withRequestDeadline } from "./backend.js";
import { CLASS_OPTIONS } from "./exercises.js";
import { escapeHtml } from "./ui.js";

const letters = "ABCD";

export function mountReading(app, lesson, isCurrentView, preview = false, profile) {
  const draftKey = "uni-ielts:reading-draft:v1:" + lesson.id + (lesson.revision ? ":" + lesson.revision : "") +
    (profile ? ":" + profile.userId : "");
  const total = lesson.questions.length;
  let attempt = preview ? { answers: Array(total).fill(null) } : readDraft();
  if (profile) {
    attempt ??= { answers: Array(total).fill(null), id: null };
    Object.assign(attempt, { fullName: profile.full_name, email: profile.email, className: profile.class_name });
  }
  let hasDraft = Boolean(attempt);

  if (attempt) showExercise();
  else showRegistration();

  function readDraft() {
    try {
      const draft = JSON.parse(sessionStorage.getItem(draftKey));
      if (draft && [draft.fullName, draft.email, draft.className].every(value => typeof value === "string" && value) &&
          Array.isArray(draft.answers) && draft.answers.length === total &&
          draft.answers.every(value => value === null || (Number.isInteger(value) && value >= 1 && value <= 4))) return draft;
    } catch { /* Storage may be unavailable. */ }
    return null;
  }

  function keepDraft() {
    if (preview) return;
    try {
      sessionStorage.setItem(draftKey, JSON.stringify(attempt));
      hasDraft = true;
    } catch {
      hasDraft = false;
    }
  }

  function showRegistration() {
    const classes = CLASS_OPTIONS.map(name => `<option value="${escapeHtml(name)}">${escapeHtml(name)}</option>`).join("");
    app.innerHTML = `
      <section class="reading-entry card">
        <a href="#home">All exercises</a>
        <header class="hero"><h1>${escapeHtml(lesson.title)}</h1><p>IELTS Reading · ${total} questions</p></header>
        <form id="reading-registration">
          <div class="field"><label for="reading-name">Full name</label>
            <input id="reading-name" name="fullName" autocomplete="name" required maxlength="200"></div>
          <div class="field"><label for="reading-email">Email</label>
            <input id="reading-email" name="email" type="email" autocomplete="email" required maxlength="200"></div>
          <div class="field"><label for="reading-class">Class</label>
            <select id="reading-class" name="className" required><option value="">Choose your class</option>${classes}<option value="__other__">Other</option></select></div>
          <div class="field" id="reading-custom-field" hidden><label for="reading-custom">Class name or code</label>
            <input id="reading-custom" name="customClass" maxlength="200" disabled></div>
          <button class="btn block" type="submit">Start</button>
        </form>
      </section>`;
    const form = app.querySelector("#reading-registration");
    const classesInput = form.elements.className;
    const customInput = form.elements.customClass;
    classesInput.addEventListener("change", () => {
      const other = classesInput.value === "__other__";
      app.querySelector("#reading-custom-field").hidden = !other;
      customInput.disabled = !other;
      customInput.required = other;
    });
    form.addEventListener("submit", event => {
      event.preventDefault();
      const classInput = classesInput.value === "__other__" ? customInput : classesInput;
      for (const field of [form.elements.fullName, classInput]) {
        if (field.value.trim()) continue;
        field.value = "";
        field.reportValidity();
        return;
      }
      attempt = { fullName: form.elements.fullName.value.trim(), email: form.elements.email.value.trim(),
        className: classInput.value.trim(), answers: Array(total).fill(null), id: null };
      keepDraft();
      showExercise();
    });
  }

  function showExercise() {
    const passage = lesson.paragraphs.map((paragraph, i) => `<p><strong>${String.fromCharCode(65 + i)}.</strong> ${escapeHtml(paragraph)}</p>`).join("");
    const questions = lesson.questions.map((question, i) => `
      <fieldset class="reading-question" id="reading-question-${i + 1}" data-question="${i}">
        <legend>${i + 1}. ${escapeHtml(question.prompt)}</legend>
        ${question.options.map((option, j) => `<label class="reading-choice"><input type="radio" name="reading-${i}" value="${j + 1}"${attempt.answers[i] === j + 1 ? " checked" : ""}> <span>${letters[j]}. ${escapeHtml(option)}</span></label>`).join("")}
      </fieldset>`).join("");
    const jumps = lesson.questions.map((_, i) => `<button type="button" class="btn ghost small" data-jump="${i}" aria-label="Question ${i + 1}">${i + 1}</button>`).join("");
    app.innerHTML = `
      <header class="reading-header"><h1>${escapeHtml(lesson.title)}</h1>${preview ? "" : '<a href="#home">All exercises</a>'}</header>
      <div class="reading-tabs" aria-label="Reading panels">
        <button type="button" class="btn secondary" data-panel="passage" aria-pressed="true">Passage</button>
        <button type="button" class="btn secondary" data-panel="questions" aria-pressed="false">Questions</button>
      </div>
      <div class="reading-grid" data-active="passage">
        <section class="reading-pane" data-pane="passage" aria-label="Reading passage" tabindex="0"><h2>Passage</h2>${passage}</section>
        <section class="reading-pane" data-pane="questions" aria-label="Reading questions" tabindex="0"><h2>Questions</h2>${questions}</section>
      </div>
      <div class="reading-footer">
        <div id="reading-error" class="banner bad" role="alert" hidden></div>
        <div class="reading-actions"><span id="reading-progress" role="status"></span><nav class="reading-jumps" aria-label="Jump to a question">${jumps}</nav>
          ${preview ? "" : '<button type="button" class="btn" id="reading-submit">Submit</button>'}</div>
      </div>`;

    const grid = app.querySelector(".reading-grid");
    const tabs = app.querySelectorAll("[data-panel]");
    const jumpButtons = app.querySelectorAll("[data-jump]");
    const controls = grid.querySelectorAll("fieldset");
    const submit = app.querySelector("#reading-submit");
    const errorBox = app.querySelector("#reading-error");
    const progress = app.querySelector("#reading-progress");

    function showPanel(panel) {
      grid.dataset.active = panel;
      tabs.forEach(tab => tab.setAttribute("aria-pressed", String(tab.dataset.panel === panel)));
    }

    function updateProgress() {
      const answered = attempt.answers.filter(choice => choice !== null).length;
      progress.textContent = `${answered}/${total} answered` + (hasDraft || preview ? "" : " · Draft unavailable");
      jumpButtons.forEach((button, i) => {
        const complete = attempt.answers[i] !== null;
        button.classList.toggle("is-answered", complete);
        button.setAttribute("aria-label", `Question ${i + 1}${complete ? ", answered" : ""}`);
      });
    }

    tabs.forEach(tab => tab.addEventListener("click", () => showPanel(tab.dataset.panel)));
    jumpButtons.forEach((button, i) => button.addEventListener("click", () => {
      showPanel("questions");
      controls[i].scrollIntoView({ block: "nearest" });
      controls[i].querySelector("input:checked, input").focus({ preventScroll: true });
    }));
    grid.addEventListener("change", event => {
      const question = event.target.closest("[data-question]");
      if (!question) return;
      attempt.answers[Number(question.dataset.question)] = Number(event.target.value);
      attempt.id = null;
      keepDraft();
      updateProgress();
    });
    updateProgress();

    submit?.addEventListener("click", async () => {
      if (submit.disabled) return;
      errorBox.hidden = true;
      if (!backend.client) {
        errorBox.textContent = backend.problem;
        errorBox.hidden = false;
        return;
      }
      attempt.id ||= crypto.randomUUID();
      keepDraft();
      submit.disabled = true;
      submit.textContent = "Submitting…";
      controls.forEach(group => { group.disabled = true; });
      const payload = { p_id: attempt.id, p_lesson_id: lesson.id, p_full_name: attempt.fullName,
        p_email: attempt.email, p_class_name: attempt.className, p_answers: attempt.answers.slice() };
      try {
        const { p_lesson_id, ...student } = payload;
        const { data, error } = await withRequestDeadline(signal =>
          (lesson.revision
            ? backend.client.rpc("submit_exercise_attempt", { ...student, p_slug: p_lesson_id, p_revision: lesson.revision })
            : backend.client.rpc("submit_reading_attempt", payload)).abortSignal(signal));
        if (error) throw error;
        if (!data || !Number.isInteger(data.score) || data.total !== total ||
            !Array.isArray(data.correct_answers) || data.correct_answers.length !== total) throw new Error("Invalid reading result");
        try {
          if (readDraft()?.id === payload.p_id) sessionStorage.removeItem(draftKey);
        } catch { /* The submitted attempt is stored on the server. */ }
        if (isCurrentView()) showResult(data, payload.p_answers);
      } catch (error) {
        if (!isCurrentView()) return;
        errorBox.textContent = error?.code === "P0002" ?
          "This exercise has changed. Reopen the exercise link for the current version." : requestTimedOut(error) ?
          "The server took too long. Select Try again to confirm your submission." :
          "Could not submit. Your answers are still here. Please try again.";
        errorBox.hidden = false;
        submit.textContent = "Try again";
        submit.disabled = false;
        controls.forEach(group => { group.disabled = false; });
      }
    });
  }

  function showResult(result, selected) {
    const review = lesson.questions.map((question, i) => {
      const correct = result.correct_answers[i];
      const answer = selected[i];
      const describe = choice => `${letters[choice - 1]}. ${question.options[choice - 1]}`;
      return `<li><strong>${escapeHtml(question.prompt)}</strong>
        <div>Your answer: ${answer === null ? "Skipped" : escapeHtml(describe(answer))}</div>
        <div>Correct answer: ${escapeHtml(describe(correct))}</div></li>`;
    }).join("");
    app.innerHTML = `<section class="reading-review"><h1>${escapeHtml(lesson.title)}</h1>
      <div class="banner good" role="status"><strong>${result.score}/${result.total} correct</strong></div>
      <h2>Review your answers</h2><ol>${review}</ol><a href="#home" class="btn secondary">All exercises</a></section>`;
    window.scrollTo(0, 0);
  }
}
