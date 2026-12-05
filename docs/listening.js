import { LISTENING_EXERCISES, CLASS_OPTIONS } from "./exercises.js";
import { backend, requestTimedOut, withRequestDeadline } from "./backend.js";
import { escapeHtml } from "./ui.js";

const YOUTUBE_HOSTS = new Set([
  "youtube.com", "www.youtube.com", "m.youtube.com", "youtu.be",
  "youtube-nocookie.com", "www.youtube-nocookie.com"
]);

/** Resolves a direct audio file or a single YouTube video. Preview can also play a chosen file. */
export function resolveListeningMedia(audioUrl, preview = false) {
  let url;
  if (typeof audioUrl === "string" && audioUrl.trim()) {
    try { url = new URL(audioUrl, document.baseURI); } catch { /* Invalid URL */ }
  }

  if (!url || url.username || url.password ||
      (url.protocol !== "https:" && !(url.origin === location.origin &&
        (url.protocol === "http:" || (preview && url.protocol === "blob:"))))) {
    return { error: "No valid audio source is configured for this exercise." };
  }
  if (!YOUTUBE_HOSTS.has(url.hostname)) return { url };

  let videoId;
  if (url.hostname === "youtu.be") {
    videoId = url.pathname.match(/^\/([\w-]{11})\/?$/)?.[1];
  } else if (url.pathname === "/watch") {
    videoId = url.searchParams.get("v");
  } else {
    videoId = url.pathname.match(/^\/(?:embed|shorts|live)\/([\w-]{11})\/?$/)?.[1];
  }
  return videoId && /^[\w-]{11}$/.test(videoId) && !url.port ? { url, videoId } :
    { error: "This exercise needs a link to a single YouTube video." };
}

function renderListeningMedia(audioUrl, preview) {
  const { url, videoId, error } = resolveListeningMedia(audioUrl, preview);
  if (error) return '<p class="muted" role="alert">' + escapeHtml(error) + '</p>';
  if (videoId) {
    return '<iframe class="listening-video" title="Listening video on YouTube" ' +
      'src="https://www.youtube-nocookie.com/embed/' + videoId + '" ' +
      'referrerpolicy="strict-origin-when-cross-origin" allow="encrypted-media; picture-in-picture; fullscreen" allowfullscreen></iframe>' +
      '<a class="listening-video-link" href="https://www.youtube.com/watch?v=' + videoId + '" target="_blank" rel="noopener noreferrer">Open on YouTube (new tab)</a>';
  }

  return '<audio id="listening-audio" controls preload="metadata" aria-label="Listening audio" src="' + escapeHtml(url.href) + '">Your browser does not support the audio element.</audio>' +
    '<p class="muted" id="listening-audio-error" role="alert" hidden>The audio could not load. Check your connection and reload to try again.</p>';
}

export function mountListening(app, exerciseSlug, isCurrentView, profile) {
  const exercise = LISTENING_EXERCISES.find(e => e.slug === exerciseSlug);
  if (exercise) mountResponseExercise(app, exercise, isCurrentView, false, profile);
}

export function mountResponseExercise(app, exercise, isCurrentView, preview = false, profile) {
  const standaloneWriting = exercise.kind === "writing";
  const section = standaloneWriting ? "Writing" : "Listening";
  const draftKey = "uni-ielts:listening-draft:v1:" + exercise.slug +
    (exercise.revision ? ":" + exercise.revision : "") + (profile ? ":" + profile.userId : "");
  let canSaveDraft = true;

  const state = {
    step: preview ? "exercise" : "register",
    fullName: "",
    email: "",
    className: "",
    customClass: "",
    answer: "",
    errors: {},
    submissionId: null,
    result: null
  };

  const draft = preview ? null : readDraft();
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
  if (profile) {
    state.fullName = profile.full_name;
    state.email = profile.email;
    state.resolvedClass = profile.class_name;
    state.step = "exercise";
  }

  function readDraft() {
    try { return JSON.parse(sessionStorage.getItem(draftKey)); }
    catch (e) { return null; }
  }

  function saveDraft() {
    if (preview) return;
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
      '<div class="crumbs"><a href="#home">All exercises</a><span>&rsaquo;</span><b>' + section + '</b></div>' +
      '<div class="hero"><h1>' + escapeHtml(exercise.title) + '</h1><p>Enter your details to start.</p></div>' +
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
      '<button type="submit" class="btn block">Start ' + section + '</button></form>' +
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
      contentHtml = '<fieldset class="field listening-options" id="f-answer"><legend>' + escapeHtml(exercise.prompt) + '</legend>' +
        exercise.options.map(opt => '<label><input type="radio" name="answer" value="' + escapeHtml(opt) + '" ' + (state.answer === opt ? 'checked' : '') + '> ' + escapeHtml(opt) + '</label>').join("") +
        '<div class="error-msg" role="alert">Please select an answer.</div></fieldset>';
    } else if (isDictation) {
      contentHtml = '<div class="field" id="f-answer"><label for="in-answer">' + escapeHtml(exercise.prompt) + '</label>' +
        '<textarea id="in-answer" maxlength="500" placeholder="Write exactly what you hear..." style="min-height:100px;">' + escapeHtml(state.answer) + '</textarea>' +
        '<div class="error-msg" role="alert">Please write what you hear.</div></div>';
    } else if (isWriting) {
      contentHtml = '<div class="field" id="f-answer"><label class="exercise-text" for="in-answer">' + escapeHtml(exercise.prompt) + '</label>' +
        '<textarea id="in-answer" rows="' + (standaloneWriting ? '12' : '4') + '" maxlength="' + (standaloneWriting ? '5000' : '500') +
        '" placeholder="Write your response here…">' + escapeHtml(state.answer) + '</textarea>' +
        '<div class="error-msg" role="alert">Please write a response.</div></div>';
    }

    app.innerHTML =
      (preview ? "" : '<div class="crumbs"><a href="#home">All exercises</a><span>&rsaquo;</span><b>' + section + '</b></div>') +
      '<div class="hero"><h1>' + escapeHtml(exercise.title) + '</h1></div>' +
      (standaloneWriting ? "" : '<div class="card listening-audio">' + renderListeningMedia(exercise.audioUrl, preview) + '</div>') +
      contentHtml + (preview ? "" :
      '<div class="banner bad listening-submit-error" id="listening-submit-error" role="alert" hidden></div>' +
      '<button type="button" class="btn block" id="btn-submit">Submit answer</button>' +
      '<p class="muted" id="draft-status" style="margin-top:14px; font-size:0.85rem;">' + draftStatus() + '</p>');

    const audio = app.querySelector("#listening-audio");
    if (audio) {
      const audioError = app.querySelector("#listening-audio-error");
      audio.addEventListener("error", () => { audioError.hidden = false; });
      if (audio.error) audioError.hidden = false;
    }
    if (preview) return;

    function changeAnswer(value) {
      state.answer = value;
      state.submissionId = null;
      app.querySelector("#f-answer").classList.remove("has-error");
      app.querySelector("#listening-submit-error").hidden = true;
      app.querySelector("#btn-submit").textContent = "Submit answer";
      saveDraft();
    }

    const answerInput = document.getElementById("in-answer");
    if (answerInput) {
      answerInput.addEventListener("input", e => changeAnswer(e.target.value));
    } else if (isMultiChoice) {
      app.querySelectorAll('input[name="answer"]').forEach(radio => {
        radio.addEventListener("change", e => changeAnswer(e.target.value));
      });
    }

    document.getElementById("btn-submit").addEventListener("click", handleSubmit);
  }

  async function handleSubmit() {
    const btn = document.getElementById("btn-submit");
    if (btn.disabled) return;
    const answerGroup = app.querySelector("#f-answer");
    const controls = answerGroup.querySelectorAll("input, textarea");
    const errorBox = app.querySelector("#listening-submit-error");
    errorBox.hidden = true;

    const answer = state.answer.trim();
    if (!answer) {
      answerGroup.classList.add("has-error");
      controls[0].focus();
      return;
    }
    answerGroup.classList.remove("has-error");

    if (!backend.client) {
      errorBox.textContent = backend.problem + " You can copy your answer before reloading.";
      errorBox.hidden = false;
      return;
    }

    if (!state.submissionId) state.submissionId = crypto.randomUUID();
    saveDraft();
    btn.disabled = true;
    btn.textContent = "Submitting…";
    controls.forEach(control => { control.disabled = true; });

    const payload = {
      p_id: state.submissionId,
      p_full_name: state.fullName.trim(),
      p_email: state.email.trim(),
      p_class_name: state.resolvedClass,
      p_exercise_slug: exercise.slug,
      p_answer: answer
    };

    try {
      const { p_exercise_slug, p_answer, ...student } = payload;
      const { data, error } = await withRequestDeadline(signal =>
        (exercise.revision ? backend.client.rpc("submit_exercise_attempt", {
          ...student, p_slug: p_exercise_slug, p_revision: exercise.revision, p_answers: p_answer
        }) : backend.client.rpc("submit_listening_attempt", payload)).abortSignal(signal));
      if (error) throw error;
      if (!data || (exercise.type === "writing" ? data.score !== null : ![0, 1].includes(data.score))) {
        throw new Error("Invalid Listening result");
      }
      state.answer = payload.p_answer;
      state.result = data;
      state.step = "done";
      clearSubmittedDraft(payload.p_id);
      paint();
    } catch (error) {
      if (!isCurrentView()) return;
      errorBox.textContent = error?.code === "P0002" ?
        "This exercise has changed. Copy your response before reopening the exercise link." : requestTimedOut(error) ?
        "The server took too long. Try again." :
        "Check your connection and try again.";
      errorBox.hidden = false;
      btn.textContent = "Try again";
      btn.disabled = false;
      controls.forEach(control => { control.disabled = false; });
    }
  }

  function paintDone() {
    app.innerHTML =
      '<div class="crumbs"><a href="#home">All exercises</a><span>&rsaquo;</span><b>' + section + '</b></div>' +
      '<div class="hero"><h1>' + escapeHtml(exercise.title) + '</h1></div>' +
      '<div class="banner good" role="status"><div><strong>Answer submitted</strong>' +
        (state.result.score === null ? 'Sent to your teacher for review.' : 'Score: ' + state.result.score + '/1') + '</div></div>' +
      '<div class="card" style="margin-top:18px;"><div class="muted" style="font-size:0.85rem;">' + escapeHtml(state.fullName) + ' &middot; ' + escapeHtml(state.email) + ' &middot; ' + escapeHtml(state.resolvedClass) + '</div>' +
      '<div style="margin-top:12px;"><strong>Your answer:</strong></div><div class="exercise-text" style="margin-top:8px; padding:10px; background:var(--surface-sunken); border-radius:8px;">' + escapeHtml(state.answer) + '</div>' +
      (state.result.correct_answer ? '<p><strong>Correct answer:</strong> ' + escapeHtml(state.result.correct_answer) + '</p>' : '') + '</div>' +
      '<div style="margin-top:22px; display:flex; gap:10px; flex-wrap:wrap;"><a class="btn secondary" href="#home">All exercises</a></div>';
  }

  paint();
}
