import { backend, requestTimedOut, withRequestDeadline } from "./backend.js";
import { resolveListeningMedia } from "./listening.js";
import { mountManagedExercise } from "./managed-exercise.js";
import { escapeHtml } from "./ui.js";

const names = { reading: "Reading", writing: "Writing", listening: "Listening", vocabulary: "Word to Sentence" };
const letters = "ABCD";
const audioBucket = "exercise-audio";
const maxAudioBytes = 6 * 1024 * 1024;

export function mountExerciseAdmin(container, user, isCurrentView, editSlug) {
  const client = backend.client;
  const controller = new AbortController();
  let kind = "reading";
  let exercises = [];
  let objectUrl;
  const active = () => !controller.signal.aborted && isCurrentView() && container.isConnected;

  load();
  return () => {
    controller.abort();
    clearObjectUrl();
  };

  async function call(name, args) {
    const { data, error } = await withRequestDeadline(signal =>
      client.rpc(name, args).abortSignal(signal), controller.signal);
    if (error) throw error;
    return data;
  }

  function report(box, error, fallback) {
    box.textContent = requestTimedOut(error) ? "The request took too long. Try again." :
      error?.message || fallback;
    box.hidden = false;
  }

  async function load() {
    container.innerHTML = '<div class="banner neutral" role="status">Loading exercises…</div>';
    try {
      exercises = await call("list_my_exercises");
      if (!active()) return;
      const requested = exercises.find(exercise => exercise.slug === editSlug);
      editSlug = undefined;
      if (requested) {
        kind = requested.kind;
        showEditor(requested);
      } else showList();
    } catch (error) {
      if (!active()) return;
      container.innerHTML = '<div class="banner bad" role="alert"></div><button class="btn secondary" type="button">Try again</button>';
      report(container.querySelector("[role=alert]"), error, "Could not load exercises.");
      container.querySelector("button").addEventListener("click", load);
    }
  }

  function showList(status = "") {
    const rows = exercises.filter(exercise => exercise.kind === kind);
    container.innerHTML = `
      <div class="toolbar">
        <label for="exercise-kind">Type</label>
        <select id="exercise-kind">${Object.entries(names).map(([value, label]) =>
          `<option value="${value}"${value === kind ? " selected" : ""}>${label}</option>`).join("")}</select>
        <button type="button" class="btn" id="exercise-new">New ${names[kind]} exercise</button>
        <button type="button" class="btn ghost" id="exercise-refresh">Refresh</button>
      </div>
      <p role="status" class="muted" id="exercise-status">${escapeHtml(status)}</p>
      <div class="banner bad exercise-notice" role="alert" hidden></div>
      <div class="table-wrap"><table class="log-table">
        <thead><tr><th>Title</th><th>Status</th><th>Actions</th></tr></thead>
        <tbody>${rows.map((exercise, index) => `
          <tr data-row="${index}"><td>${escapeHtml(exercise.title)}</td>
            <td>${exercise.published ? "Published" : "Draft"}</td>
            <td><div class="exercise-actions">
              <button type="button" class="btn ghost small" data-action="edit">Edit</button>
              <a class="btn ghost small" href="#exercise-${escapeHtml(exercise.slug)}">View</a>
              ${exercise.published ? '<button type="button" class="btn ghost small" data-action="copy">Copy link</button>' : ""}
              <button type="button" class="btn ghost small" data-action="delete">Delete</button>
            </div></td></tr>`).join("") || '<tr><td colspan="3">No exercises yet.</td></tr>'}</tbody>
      </table></div>`;

    container.querySelector("#exercise-kind").addEventListener("change", event => {
      kind = event.target.value;
      showList();
      container.querySelector("#exercise-kind").focus();
    });
    container.querySelector("#exercise-new").addEventListener("click", () => showEditor());
    container.querySelector("#exercise-refresh").addEventListener("click", load);
    container.querySelector("tbody").addEventListener("click", async event => {
      const button = event.target.closest("button[data-action]");
      if (!button || button.disabled) return;
      const exercise = rows[Number(button.closest("tr").dataset.row)];
      const statusBox = container.querySelector("#exercise-status");
      const errorBox = container.querySelector("[role=alert]");
      errorBox.hidden = true;
      if (button.dataset.action === "edit") {
        showEditor(exercise);
        return;
      }
      if (button.dataset.action === "copy") {
        const url = new URL("#exercise-" + exercise.slug, location.href).href;
        try {
          await navigator.clipboard.writeText(url);
          statusBox.textContent = "Student link copied.";
        } catch {
          statusBox.textContent = url;
        }
        return;
      }
      if (!window.confirm("Delete this exercise? Its student link will close. Submitted work is kept.")) return;
      const listControls = container.querySelectorAll("button, select");
      listControls.forEach(control => { control.disabled = true; });
      try {
        await call("delete_exercise", { p_slug: exercise.slug, p_revision: exercise.revision });
        if (!active()) return;
        exercises = exercises.filter(item => item !== exercise);
        showList("Exercise deleted.");
      } catch (error) {
        if (!active()) return;
        report(errorBox, error, "Could not delete this exercise.");
        listControls.forEach(control => { control.disabled = false; });
      }
    });
  }

  function showEditor(exercise) {
    const content = exercise?.content ?? {};
    container.innerHTML = `
      <form id="exercise-editor" class="card">
        <h2>${exercise ? "Edit" : "New"} ${names[kind]} exercise</h2>
        <fieldset class="exercise-fields">
          <div class="field"><label for="edit-title">Title</label>
            <input id="edit-title" name="title" value="${escapeHtml(exercise?.title)}" maxlength="200" required></div>
          <div class="field"><label for="edit-slug">Link ID</label>
            <input id="edit-slug" name="slug" value="${escapeHtml(exercise?.slug)}" maxlength="100" required ${exercise ? "readonly" : ""}
              placeholder="e.g. business-listening-01" aria-describedby="edit-slug-hint">
            <span class="hint" id="edit-slug-hint">Lowercase letters, numbers and hyphens.</span></div>
          <div class="field"><label for="edit-attempts">Maximum attempts (blank for unlimited)</label>
            <input id="edit-attempts" name="maxAttempts" type="number" min="1" max="10" value="${escapeHtml(exercise?.max_attempts)}"></div>
          <div class="field"><label for="edit-time">Time limit in minutes (blank for none)</label>
            <input id="edit-time" name="timeLimit" type="number" min="1" max="180" value="${escapeHtml(exercise?.time_limit_minutes)}"></div>
          ${kind === "reading" ? readingFields(content) : kind === "vocabulary" ? vocabularyFields(content) : responseFields(kind, content)}
          <label class="exercise-choice"><input name="published" type="checkbox"${exercise?.published ? " checked" : ""}> Publish student link</label>
        </fieldset>
        <div class="banner bad exercise-notice" role="alert" hidden></div>
        <div class="exercise-actions">
          <button type="submit" class="btn">Save exercise</button>
          <button type="button" class="btn secondary" id="exercise-preview">Preview as student</button>
          <button type="button" class="btn ghost" id="exercise-back">Back to list</button>
        </div>
      </form>
      <dialog class="exercise-preview"><button type="button" class="btn ghost small" autofocus>Close preview</button>
        <div class="exercise-preview-body"></div></dialog>`;
    const form = container.querySelector("form");
    const fields = form.elements;
    const errorBox = form.querySelector("[role=alert]");
    const dialog = container.querySelector("dialog");
    const previewBody = dialog.querySelector(".exercise-preview-body");
    let pendingAudio;
    dialog.addEventListener("close", () => {
      previewBody.replaceChildren();
      clearObjectUrl();
    });
    dialog.querySelector("button").addEventListener("click", () => dialog.close());
    form.querySelector("#exercise-back").addEventListener("click", () => showList());

    if (kind === "reading") {
      const questions = form.querySelector("#edit-questions");
      let nextId = 0;
      function addQuestion(question) {
        questions.insertAdjacentHTML("beforeend", questionFields(question, ++nextId));
        updateQuestions();
      }
      function updateQuestions() {
        const items = [...questions.children];
        items.forEach((item, index) => {
          item.querySelector("legend").textContent = "Question " + (index + 1);
          item.querySelector("[data-remove-question]").disabled = items.length === 1;
        });
        form.querySelector("#add-question").disabled = items.length >= 40;
      }
      (content.questions?.length ? content.questions : [{}]).forEach(addQuestion);
      form.querySelector("#add-question").addEventListener("click", () => {
        addQuestion({});
        questions.lastElementChild.querySelector("input").focus();
      });
      questions.addEventListener("click", event => {
        if (!event.target.closest("[data-remove-question]")) return;
        event.target.closest(".exercise-question").remove();
        updateQuestions();
        form.querySelector("#add-question").focus();
      });
    }
    if (kind === "listening") {
      function updateMode() {
        const mode = fields.mode.value;
        for (const field of form.querySelectorAll("[data-mode]")) {
          field.hidden = field.dataset.mode !== mode;
          field.disabled = field.hidden;
        }
      }
      fields.mode.addEventListener("change", updateMode);
      fields.audioFile.addEventListener("change", () => { pendingAudio = undefined; });
      updateMode();
    }

    function editorData() {
      const title = fields.title.value.trim();
      const slug = fields.slug.value.trim();
      if (!title) throw new Error("Enter an exercise title.");
      if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || slug.length > 100) throw new Error("Check the link ID.");
      const data = { slug, title, kind, published: fields.published.checked, content: {},
        max_attempts: limitField(fields.maxAttempts, 10, "Maximum attempts must be a whole number from 1 to 10."),
        time_limit_minutes: limitField(fields.timeLimit, 180, "The time limit must be a whole number of minutes from 1 to 180.") };
      if (kind === "reading") {
        const paragraphs = fields.passage.value.trim().split(/\r?\n\s*\r?\n/).map(text => text.trim()).filter(Boolean);
        if (paragraphs.length < 1 || paragraphs.length > 20 || paragraphs.some(text => text.length > 5000)) {
          throw new Error("Enter 1–20 paragraphs, each under 5,000 characters. Separate them with a blank line.");
        }
        const questions = [...form.querySelectorAll(".exercise-question")].map((item, index) => {
          const prompt = item.querySelector("[data-prompt]").value.trim();
          const options = [...item.querySelectorAll("[data-option]")].map(input => input.value.trim());
          if (!prompt || options.some(option => !option) || new Set(options).size !== 4) {
            throw new Error("Question " + (index + 1) + " needs a prompt and four different choices.");
          }
          return { prompt, options, correct: Number(item.querySelector("select").value) };
        });
        data.content = { paragraphs, questions };
        return data;
      }
      if (kind === "vocabulary") {
        const word = fields.word.value.trim();
        const definition = fields.definition.value.trim();
        const prompts = fields.prompts.value.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
        if (!word || !definition) throw new Error("Enter the word and its definition.");
        if (prompts.length < 1 || prompts.length > 5 || prompts.some(line => line.length > 1000)) {
          throw new Error("Enter 1–5 sentence prompts, one per line.");
        }
        data.content = { word, definition, prompts };
        return data;
      }
      const prompt = fields.prompt.value.trim();
      if (!prompt) throw new Error("Enter a prompt for the exercise.");
      data.content = { prompt };
      if (kind === "writing") return data;

      const file = fields.audioFile.files[0];
      const audioUrl = fields.audioUrl.value.trim();
      if (file && (!/\.mp3$/i.test(file.name) || !file.size || file.size > maxAudioBytes)) {
        throw new Error("Choose an MP3 file up to 6 MB.");
      }
      if (!file && (resolveListeningMedia(audioUrl).error ||
          !/^(https:\/\/\S+|\.\/audio\/[a-zA-Z0-9/_-]+\.(mp3|wav))$/.test(audioUrl))) {
        throw new Error("Choose an MP3 file, enter a direct HTTPS audio link, or paste a link to one YouTube video.");
      }
      const mode = fields.mode.value;
      Object.assign(data.content, { audioUrl, mode });
      if (mode === "multiple-choice") {
        const options = fields.options.value.split(/\r?\n/).map(option => option.trim()).filter(Boolean);
        const correct = Number(fields.correctChoice.value);
        if (options.length < 2 || options.length > 6 || new Set(options).size !== options.length || !options[correct - 1]) {
          throw new Error("Enter 2–6 different choices, one per line, and select the correct choice number.");
        }
        Object.assign(data.content, { options, correct: options[correct - 1] });
      }
      if (mode === "dictation") {
        const correct = fields.correctText.value.trim();
        if (!/[\p{L}\p{N}]/u.test(correct)) throw new Error("Enter the expected transcription.");
        data.content.correct = correct;
      }
      return data;
    }

    async function checkMp3(file) {
      const [one, two, three] = new Uint8Array(await file.slice(0, 3).arrayBuffer());
      if (!((one === 73 && two === 68 && three === 51) || (one === 255 && (two & 224) === 224))) {
        throw new Error("This file does not appear to contain MP3 audio.");
      }
    }

    async function uploadAudio(file) {
      await checkMp3(file);
      if (!active()) throw new Error("Editor closed.");
      const bucket = client.storage.from(audioBucket);
      pendingAudio ??= { path: user.id + "/" + crypto.randomUUID() + ".mp3", uploaded: false };
      const { path } = pendingAudio;
      const publicUrl = bucket.getPublicUrl(path).data.publicUrl;
      if (!pendingAudio.uploaded) {
        const { error } = await withRequestDeadline(() =>
          bucket.upload(path, file, { contentType: "audio/mpeg", upsert: false }), controller.signal);
        if (error) {
          const uploaded = await withRequestDeadline(signal => fetch(publicUrl, { method: "HEAD", signal }), controller.signal);
          if (!uploaded.ok) throw error;
        }
        pendingAudio.uploaded = true;
      }
      return publicUrl;
    }

    form.querySelector("#exercise-preview").addEventListener("click", async event => {
      const previewButton = event.currentTarget;
      if (!form.reportValidity()) return;
      previewButton.disabled = true;
      errorBox.hidden = true;
      try {
        const data = editorData();
        const file = fields.audioFile?.files[0];
        if (file) {
          await checkMp3(file);
          if (!active() || !form.isConnected) return;
          clearObjectUrl();
          objectUrl = URL.createObjectURL(file);
          data.content.audioUrl = objectUrl;
        }
        dialog.showModal();
        mountManagedExercise(previewBody, data, () => active() && dialog.open, true);
      } catch (error) {
        if (active() && form.isConnected) report(errorBox, error, "Could not open the preview.");
      } finally {
        previewButton.disabled = false;
      }
    });

    form.addEventListener("submit", async event => {
      event.preventDefault();
      const submit = form.querySelector("[type=submit]");
      if (submit.disabled) return;
      errorBox.hidden = true;
      const controls = form.querySelector(".exercise-fields");
      const buttons = [...form.querySelector(".exercise-actions").querySelectorAll("button")];
      try {
        const data = editorData();
        const file = fields.audioFile?.files[0];
        controls.disabled = true;
        buttons.forEach(button => { button.disabled = true; });
        submit.textContent = "Saving…";
        if (file) data.content.audioUrl = await uploadAudio(file);
        if (!active() || !form.isConnected) return;
        const revision = await call("save_exercise", { p_slug: data.slug, p_kind: data.kind, p_title: data.title,
          p_content: data.content, p_published: data.published, p_revision: exercise?.revision ?? null,
          p_max_attempts: data.max_attempts, p_time_limit_minutes: data.time_limit_minutes });
        if (!active() || !form.isConnected) return;
        exercises = [{ ...data, revision }, ...exercises.filter(item => item.slug !== data.slug)];
        showList(data.published ? "Exercise published." : "Draft saved.");
      } catch (error) {
        if (!active() || !form.isConnected) return;
        report(errorBox, error, "Could not save this exercise.");
        controls.disabled = false;
        buttons.forEach(button => { button.disabled = false; });
        submit.textContent = "Save exercise";
      }
    });
  }

  function clearObjectUrl() {
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    objectUrl = undefined;
  }
}

function readingFields(content) {
  return `<div class="field"><label for="edit-passage">Passage</label>
    <textarea name="passage" id="edit-passage" rows="9" maxlength="100040" required
      placeholder="Separate paragraphs with a blank line.">${escapeHtml(content.paragraphs?.join("\n\n"))}</textarea></div>
    <div id="edit-questions"></div><button id="add-question" type="button" class="btn secondary">Add question</button>`;
}

function questionFields(question, id) {
  return `<fieldset class="exercise-question">
    <legend>Question</legend>
    <div class="field"><label for="question-${id}">Prompt</label>
      <input id="question-${id}" data-prompt required maxlength="500" value="${escapeHtml(question.prompt)}"></div>
    <div class="exercise-options">${[...letters].map((letter, index) => `
      <div class="field"><label for="choice-${id}-${letter}">Choice ${letter}</label>
        <input id="choice-${id}-${letter}" data-option required maxlength="500" value="${escapeHtml(question.options?.[index])}"></div>`).join("")}</div>
    <div class="field"><label for="correct-${id}">Correct choice</label>
      <select id="correct-${id}" required><option value="">Select choice</option>${[...letters].map((letter, index) =>
        `<option value="${index + 1}"${question.correct === index + 1 ? " selected" : ""}>${letter}</option>`).join("")}</select></div>
    <button type="button" class="btn ghost small" data-remove-question>Remove question</button>
  </fieldset>`;
}

function responseFields(kind, content) {
  const writing = kind === "writing";
  const correctChoice = (content.options?.indexOf(content.correct) ?? -1) + 1;
  return `<div class="field"><label for="edit-prompt">Prompt</label>
      <textarea id="edit-prompt" name="prompt" maxlength="${writing ? 5000 : 500}" rows="${writing ? 7 : 3}" required>${escapeHtml(content.prompt)}</textarea></div>
    ${writing ? "" : `
      <div class="field"><label for="edit-audio-url">MP3 or YouTube link</label>
        <input id="edit-audio-url" name="audioUrl" maxlength="1000" value="${escapeHtml(content.audioUrl)}" placeholder="https://…"></div>
      <div class="field"><label for="edit-audio-file">Upload MP3 from your device</label>
        <input id="edit-audio-file" name="audioFile" type="file" accept=".mp3,audio/mpeg">
        <span class="hint">Up to 6 MB. A selected file takes precedence over the link.</span></div>
      <div class="field"><label for="edit-mode">Listening response</label>
        <select id="edit-mode" name="mode">${Object.entries({ "multiple-choice": "Multiple choice", dictation: "Dictation",
          writing: "Listen and write" }).map(([value, label]) =>
          `<option value="${value}"${content.mode === value ? " selected" : ""}>${label}</option>`).join("")}</select></div>
      <fieldset class="exercise-fields" data-mode="multiple-choice">
        <div class="field"><label for="edit-options">Choices, one per line</label>
          <textarea id="edit-options" name="options" maxlength="3005">${escapeHtml(content.options?.join("\n"))}</textarea></div>
        <div class="field"><label for="edit-correct-choice">Correct choice number</label>
          <input id="edit-correct-choice" name="correctChoice" type="number" min="1" max="6" required value="${correctChoice || ""}"></div>
      </fieldset>
      <fieldset class="exercise-fields" data-mode="dictation">
        <div class="field"><label for="edit-correct-text">Expected transcription</label>
          <textarea id="edit-correct-text" name="correctText" maxlength="500" required>${escapeHtml(content.mode === "dictation" ? content.correct : "")}</textarea></div>
      </fieldset>`}`;
}

function vocabularyFields(content) {
  return `<div class="field"><label for="edit-word">Word</label>
      <input id="edit-word" name="word" maxlength="120" required value="${escapeHtml(content.word)}"></div>
    <div class="field"><label for="edit-definition">Definition</label>
      <textarea id="edit-definition" name="definition" maxlength="500" rows="2" required>${escapeHtml(content.definition)}</textarea></div>
    <div class="field"><label for="edit-prompts">Sentence prompts, one per line (1–5)</label>
      <textarea id="edit-prompts" name="prompts" rows="4" required
        placeholder="Write a sentence using the word about your own work or study.">${escapeHtml(content.prompts?.join("\n"))}</textarea></div>`;
}

/** Blank means no limit; otherwise a whole number from 1 to max. */
function limitField(field, max, message) {
  const text = field.value.trim();
  if (!text) return null;
  const value = Number(text);
  if (!Number.isInteger(value) || value < 1 || value > max) throw new Error(message);
  return value;
}
