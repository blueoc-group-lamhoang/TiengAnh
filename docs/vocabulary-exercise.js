import { backend, requestRateLimited, RATE_LIMIT_MESSAGE, requestTimedOut, withRequestDeadline } from "./backend.js";
import { escapeHtml } from "./ui.js";

const MIN_LENGTH = 10; // keep in step with submit_exercise_attempt

/** Student view of a teacher-created Word to Sentence exercise. Needs a signed-in profile to submit. */
export function mountVocabularyExercise(app, exercise, isCurrentView, preview = false, profile) {
  const { content, slug, title, revision } = exercise;
  const draftKey = "uni-ielts:vocab-draft:v1:" + slug + ":" + (profile?.userId ?? "");
  let answers = content.prompts.map(() => "");
  let submissionId = null;
  try {
    const draft = JSON.parse(sessionStorage.getItem(draftKey));
    if (Array.isArray(draft?.answers) && draft.answers.length === answers.length) {
      answers = draft.answers.map(String);
      submissionId = typeof draft.submissionId === "string" ? draft.submissionId : null;
    }
  } catch { /* no draft */ }

  const saveDraft = () => {
    try { sessionStorage.setItem(draftKey, JSON.stringify({ answers, submissionId })); } catch { /* keep the tab open */ }
  };
  const crumbs = preview ? "" :
    '<div class="crumbs"><a href="#home">All exercises</a><span>&rsaquo;</span><b>Word to Sentence</b></div>';
  const header = crumbs + `<div class="hero"><h1>${escapeHtml(title)}</h1></div>
    <div class="card"><div class="headword">${escapeHtml(content.word)}</div>
      <div class="def">${escapeHtml(content.definition)}</div></div>`;

  app.innerHTML = header + content.prompts.map((prompt, index) => `
    <div class="field" style="margin-top:16px;"><label for="vocab-${index}">${escapeHtml(prompt)}</label>
      <textarea id="vocab-${index}" rows="3" maxlength="2000">${escapeHtml(answers[index])}</textarea></div>`).join("") +
    (preview ? "" : `<div class="banner bad" id="vocab-error" role="alert" hidden></div>
      <button type="button" class="btn block" id="vocab-submit">Submit answers</button>`);
  if (preview) return;

  const button = app.querySelector("#vocab-submit");
  const errorBox = app.querySelector("#vocab-error");
  const boxes = [...app.querySelectorAll("textarea")];
  boxes.forEach((box, index) => box.addEventListener("input", () => {
    answers[index] = box.value;
    submissionId = null; // changed answers need a new submission id
    errorBox.hidden = true;
    saveDraft();
  }));
  button.addEventListener("click", submit);

  async function submit() {
    if (button.disabled) return;
    const short = answers.findIndex(answer => answer.trim().length < MIN_LENGTH);
    if (short >= 0) {
      errorBox.textContent = `Write at least ${MIN_LENGTH} characters for each sentence.`;
      errorBox.hidden = false;
      boxes[short].focus();
      return;
    }
    if (!backend.client) {
      errorBox.textContent = backend.problem;
      errorBox.hidden = false;
      return;
    }
    submissionId ??= crypto.randomUUID();
    saveDraft();
    button.disabled = true;
    button.textContent = "Submitting…";
    boxes.forEach(box => { box.disabled = true; });
    try {
      const { error } = await withRequestDeadline(signal => backend.client.rpc("submit_exercise_attempt", {
        p_id: submissionId, p_slug: slug, p_revision: revision, p_full_name: profile.full_name,
        p_email: profile.email, p_class_name: profile.class_name, p_answers: answers.map(answer => answer.trim())
      }).abortSignal(signal));
      if (error) throw error;
      try { sessionStorage.removeItem(draftKey); } catch { /* ignored */ }
      if (isCurrentView()) done();
    } catch (error) {
      if (!isCurrentView()) return;
      errorBox.textContent = error?.code === "P0002" ?
        "This exercise has changed. Copy your answers before reopening the exercise link." :
        requestRateLimited(error) ? RATE_LIMIT_MESSAGE : requestTimedOut(error) ? "The server took too long. Try again." : "Check your connection and try again.";
      errorBox.hidden = false;
      button.textContent = "Try again";
      button.disabled = false;
      boxes.forEach(box => { box.disabled = false; });
    }
  }

  function done() {
    app.innerHTML = header + '<div class="banner good" role="status"><div><strong>Answers submitted</strong>Sent to your teacher.</div></div>' +
      content.prompts.map((prompt, index) => `<div class="answer-item"><div class="q">${escapeHtml(prompt)}</div>
        <div class="a">${escapeHtml(answers[index].trim())}</div></div>`).join("") +
      '<div style="margin-top:22px;"><a class="btn secondary" href="#home">All exercises</a></div>';
  }
}
