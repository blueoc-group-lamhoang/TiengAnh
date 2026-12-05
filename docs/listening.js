import { LISTENING_EXERCISES, CLASS_OPTIONS } from "./exercises.js";
import { backend, requestTimedOut, withRequestDeadline } from "./backend.js";
import { escapeHtml } from "./ui.js";

export function mountListening(app, exerciseSlug, isCurrentView) {
  const exercise = LISTENING_EXERCISES.find(e => e.slug === exerciseSlug);
  if (!exercise) return;

  const draftKey = "uni-ielts:listening-draft:v1:" + exerciseSlug;
  let canSaveDraft = true;

  const state = {
    step: "register",
    fullName: "",
    email: "",
    className: "",
    customClass: "",
    answer: "",
    errors: {},
    submissionId: null,
    saveError: ""
  };

  const draft = readDraft();
  if (draft && typeof draft.fullName === "string" && typeof draft.answer === "string") {
    state.fullName = draft.fullName;
    state.email = draft.email;
    state.className = draft.className;
    state.customClass = draft.customClass;
    state.resolvedClass = draft.resolvedClass;
    state.answer = draft.answer;
    state.submissionId = typeof draft.submissionId === "string" ? draft.submissionId : null;
    state.step = "exercise";
  }

  function readDraft() {
    try { return JSON.parse(sessionStorage.getItem(draftKey)); }
    catch (e) { return null; }
  }

  function saveDraft() {
    try {
      sessionStorage.setItem(draftKey, JSON.stringify({
        fullName: state.fullName, email: state.email, className: state.className,
        customClass: state.customClass, resolvedClass: state.resolvedClass,
        answer: state.answer, submissionId: state.submissionId
      }));
      canSaveDraft = true;
    } catch {
      canSaveDraft = false;
    }
    const status = app.querySelector("#draft-status");
    if (status) status.textContent = draftStatus();
  }

  function draftStatus() {
    return canSaveDraft ? "Your draft stays in this tab if you reload the page." :
      "This browser could not save your draft. Keep this tab open until you submit.";
  }

  function clearSubmittedDraft(id) {
    try {
      const saved = readDraft();
      if (saved && saved.submissionId === id) sessionStorage.removeItem(draftKey);
    } catch (e) { /* ignored */ }
  }

  function paint() {
    if (!isCurrentView()) return;
    if (state.step === "register") paintRegister();
    else if (state.step === "exercise") paintExercise();
    else paintDone();
  }

  function paintRegister() {
    app.innerHTML =
      '<div class="crumbs"><a href="#home">Barron\'s</a><span>&rsaquo;</span><b>Listening Exercise</b></div>' +
      '<div class="hero"><h1>Listening Practice</h1><p>Register to begin the listening exercise.</p></div>' +
      '<form id="registration" novalidate>' +
      '<div class="field" id="f-name"><label for="in-name">Full name</label>' +
      '<input id="in-name" type="text" maxlength="200" autocomplete="name" placeholder="Your full name" value="' + escapeHtml(state.fullName) + '">' +
      '<div class="error-msg">Please enter your full name.</div></div>' +
      '<div class="field" id="f-email"><label for="in-email">Email</label>' +
      '<input id="in-email" type="email" maxlength="200" autocomplete="email" placeholder="email@example.com" value="' + escapeHtml(state.email) + '">' +
      '<div class="error-msg">Please enter a valid email address.</div></div>' +
      '<div class="field" id="f-class"><label for="in-class">Class</label>' +
      '<select id="in-class"><option value="">Choose your class</option>' +
      CLASS_OPTIONS.map(c => '<option value="' + escapeHtml(c) + '"' + (state.className === c ? ' selected' : '') + '>' + escapeHtml(c) + '</option>').join("") +
      '<option value="__other__"' + (state.className === "__other__" ? ' selected' : '') + '>Other (type your class)</option>' +
      '</select>' +
      (state.className === "__other__" ? '<input id="in-class-custom" type="text" maxlength="200" placeholder="Your class name" value="' + escapeHtml(state.customClass) + '" style="margin-top:8px;">' : '') +
      '<div class="error-msg">Please choose or enter your class.</div></div>' +
      '<button type="submit" class="btn block">Start Listening</button></form>' +
      '<p class="muted" style="margin-top:14px; font-size:0.85rem;">Your response will be sent to your teacher when you finish.</p>';

    const nameInput = document.getElementById("in-name");
    const emailInput = document.getElementById("in-email");
    const classInput = document.getElementById("in-class");
    const customInput = document.getElementById("in-class-custom");

    classInput.addEventListener("change", () => {
      const hadCustom = state.className === "__other__";
      state.fullName = nameInput.value;
      state.email = emailInput.value;
      state.className = classInput.value;
      if (customInput) state.customClass = customInput.value;
      const needsCustom = state.className === "__other__";
      if (hadCustom !== needsCustom) {
        paint();
        document.getElementById(needsCustom ? "in-class-custom" : "in-class").focus();
      }
    });

    document.getElementById("registration").addEventListener("submit", (e) => {
      e.preventDefault();
      state.fullName = nameInput.value;
      state.email = emailInput.value;
      state.className = classInput.value;
      if (customInput) state.customClass = customInput.value;
      let ok = true;
      state.errors = {};
      if (!state.fullName.trim()) { state.errors.name = true; ok = false; }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(state.email.trim())) { state.errors.email = true; ok = false; }
      const finalClass = state.className === "__other__" ? state.customClass.trim() : state.className;
      if (!finalClass) { state.errors.klass = true; ok = false; }
      document.getElementById("f-name").classList.toggle("has-error", !!state.errors.name);
      document.getElementById("f-email").classList.toggle("has-error", !!state.errors.email);
      document.getElementById("f-class").classList.toggle("has-error", !!state.errors.klass);
      if (!ok) return;
      state.resolvedClass = finalClass;
      state.step = "exercise";
      saveDraft();
      paint();
    });
  }

  function paintExercise() {
    const isMultiChoice = exercise.type === "multiple-choice";
    const isDictation = exercise.type === "dictation";
    const isWriting = exercise.type === "writing";

    let contentHtml = '';

    if (isMultiChoice) {
      contentHtml = '<div class="field"><label>Question: ' + escapeHtml(exercise.question) + '</label>' +
        '<div style="display:flex; gap:10px; flex-direction:column; margin-top:10px;">' +
        exercise.options.map((opt, i) => '<label style="display:flex; align-items:center; gap:8px;"><input type="radio" name="answer" value="' + escapeHtml(opt) + '" ' + (state.answer === opt ? 'checked' : '') + '> ' + escapeHtml(opt) + '</label>').join("") +
        '</div><div class="error-msg" id="f-answer-error">Please select an answer.</div></div>';
    } else if (isDictation) {
      contentHtml = '<div class="field" id="f-answer"><label for="in-answer">' + escapeHtml(exercise.prompt) + '</label>' +
        '<textarea id="in-answer" maxlength="500" placeholder="Write exactly what you hear..." style="min-height:100px;">' + escapeHtml(state.answer) + '</textarea>' +
        '<div class="error-msg">Please write what you hear.</div></div>';
    } else if (isWriting) {
      contentHtml = '<div class="field" id="f-answer"><label for="in-answer">' + escapeHtml(exercise.prompt) + '</label>' +
        '<textarea id="in-answer" maxlength="500" placeholder="Write your sentence here..." style="min-height:100px;">' + escapeHtml(state.answer) + '</textarea>' +
        '<div class="error-msg">Please write a sentence.</div></div>';
    }

    app.innerHTML =
      '<div class="crumbs"><a href="#home">Barron\'s</a><span>&rsaquo;</span><b>Listening: ' + escapeHtml(exercise.word) + '</b></div>' +
      '<div class="hero"><h1>Listening Exercise</h1><p>Listen to the audio, then answer the question below.</p></div>' +
      '<div class="card" style="margin-bottom:20px;"><audio controls style="width:100%;"><source src="' + escapeHtml(exercise.audioUrl) + '" type="audio/mpeg">Your browser does not support the audio element.</audio></div>' +
      contentHtml +
      (state.saveError ? '<div class="banner bad" style="margin-bottom:14px;"><div><strong>Could not submit</strong>' + escapeHtml(state.saveError) + '</div></div>' : '') +
      '<button class="btn block" id="btn-submit">' + (state.saveError ? 'Try again' : 'Submit answer') + '</button>' +
      '<p class="muted" id="draft-status" style="margin-top:14px; font-size:0.85rem;">' + draftStatus() + '</p>';

    const answerInput = document.getElementById("in-answer");
    if (answerInput) {
      answerInput.addEventListener("input", (e) => {
        state.answer = e.target.value;
        state.submissionId = null;
        saveDraft();
      });
    } else if (isMultiChoice) {
      document.querySelectorAll('input[name="answer"]').forEach(radio => {
        radio.addEventListener("change", (e) => {
          state.answer = e.target.value;
          state.submissionId = null;
          saveDraft();
        });
      });
    }

    document.getElementById("btn-submit").addEventListener("click", handleSubmit);
  }

  async function handleSubmit() {
    const btn = document.getElementById("btn-submit");
    if (btn.disabled) return;

    if (!state.answer.trim()) {
      app.querySelector("#f-answer-error, .error-msg").classList.add("has-error");
      return;
    }

    if (!backend.client) {
      state.saveError = backend.problem + " You can copy your answer before reloading.";
      paint();
      return;
    }

    if (!state.submissionId) state.submissionId = crypto.randomUUID();
    saveDraft();
    btn.disabled = true;
    btn.textContent = "Submitting…";

    const payload = {
      id: state.submissionId,
      full_name: state.fullName.trim(),
      email: state.email.trim(),
      class_name: state.resolvedClass,
      exercise_type: exercise.type,
      exercise_slug: exercise.slug,
      word: exercise.word,
      answer: state.answer.trim(),
      submitted_at: new Date().toISOString()
    };

    try {
      const { error } = await withRequestDeadline(signal =>
        backend.client.from("listening_submissions").insert(payload).abortSignal(signal));
      if (error && error.code !== "23505") throw error;
      state.step = "done";
      clearSubmittedDraft(payload.id);
    } catch (error) {
      state.saveError = requestTimedOut(error) ?
        "The server took too long. Try again." :
        "Check your connection and try again.";
    }
    paint();
  }

  function paintDone() {
    app.innerHTML =
      '<div class="crumbs"><a href="#home">Barron\'s</a><span>&rsaquo;</span><b>Listening: ' + escapeHtml(exercise.word) + '</b></div>' +
      '<div class="hero"><h1>' + escapeHtml(exercise.word) + ' — submitted</h1></div>' +
      '<div class="banner good"><div><strong>Answer submitted</strong>Your teacher can review this in their dashboard.</div></div>' +
      '<div class="card" style="margin-top:18px;"><div class="muted" style="font-size:0.85rem;">' + escapeHtml(state.fullName) + ' &middot; ' + escapeHtml(state.email) + ' &middot; ' + escapeHtml(state.resolvedClass) + '</div>' +
      '<div style="margin-top:12px;"><strong>Your answer:</strong></div><div style="margin-top:8px; padding:10px; background:var(--surface-sunken); border-radius:8px;">' + escapeHtml(state.answer) + '</div></div>' +
      '<div style="margin-top:22px; display:flex; gap:10px; flex-wrap:wrap;"><a class="btn secondary" href="#home">All exercises</a></div>';
  }

  paint();
}
