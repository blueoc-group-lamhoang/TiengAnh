import { CLASS_OPTIONS } from "./exercises.js";
import { backend, requestTimedOut, withRequestDeadline } from "./backend.js";
import { escapeHtml } from "./ui.js";

/** @typedef {{id: string, full_name: string, email: string, class_name: string, unit_id: string,
 * unit_number: number, unit_theme: string, word_slug: string, word: string, prompts: string[],
 * answers: string[]}} Submission */

export function mountStudent(app, wordId, { unit, word }, isCurrentView, profile){
  const draftKey = "uni-ielts:word-draft:v1:" + wordId + (profile ? ":" + profile.userId : "");
  let canSaveDraft = true;

  var state = {
    step: "register",
    fullName: "",
    email: "",
    className: "",
    customClass: "",
    answers: word.prompts.map(function(){ return ""; }),
    errors: {},
    submissionId: null,
    saveError: ""
  };

  const draft = readDraft();
  if (draft && Array.isArray(draft.answers) && draft.answers.length === word.prompts.length &&
      draft.answers.every(answer => typeof answer === "string") &&
      [draft.fullName, draft.email, draft.resolvedClass].every(field => typeof field === "string" && field)) {
    state.fullName = draft.fullName;
    state.email = draft.email;
    state.className = draft.className;
    state.customClass = draft.customClass;
    state.resolvedClass = draft.resolvedClass;
    state.answers = draft.answers;
    state.submissionId = typeof draft.submissionId === "string" ? draft.submissionId : null;
    state.step = "exercise";
  }
  if (profile) {
    state.fullName = profile.full_name;
    state.email = profile.email;
    state.resolvedClass = profile.class_name;
    state.step = "exercise";
  }

  function readDraft(){
    try { return JSON.parse(sessionStorage.getItem(draftKey)); }
    catch(e){ return null; }
  }

  function saveDraft(){
    try {
      sessionStorage.setItem(draftKey, JSON.stringify({
        fullName:state.fullName, email:state.email, className:state.className,
        customClass:state.customClass, resolvedClass:state.resolvedClass,
        answers:state.answers, submissionId:state.submissionId
      }));
      canSaveDraft = true;
    } catch {
      canSaveDraft = false;
    }
    const status = app.querySelector("#draft-status");
    if (status) status.textContent = draftStatus();
  }

  function draftStatus(){
    return canSaveDraft ? "Your draft stays in this tab if you reload the page." :
      "This browser could not save your draft. Keep this tab open until you submit.";
  }

  function clearSubmittedDraft(id){
    try {
      var saved = readDraft();
      if (saved && saved.submissionId === id) sessionStorage.removeItem(draftKey);
    } catch(e) { /* A storage failure does not affect a submitted log. */ }
  }

  function crumbs(){
    return '<div class="crumbs"><a href="#home">Barron’s</a><span>&rsaquo;</span>'+
      '<a href="#unit-'+unit.id+'">Unit '+unit.number+'</a><span>&rsaquo;</span>'+
      '<b>'+escapeHtml(unit.theme)+'</b></div>';
  }

  function paint(){
    if (!isCurrentView()) return;
    if (state.step === "register") paintRegister();
    else if (state.step === "exercise") paintExercise();
    else paintDone();
  }

  function paintRegister(){
    app.innerHTML =
      crumbs()+
      '<div class="hero">'+
        '<h1>Word to Sentence</h1>'+
        '<p>Read the passage. The sentence that carries the word is marked for you — fill in the rest of your log.</p>'+
      '</div>'+
      '<div class="section-title" style="font-weight:700; font-size:0.85rem; text-transform:uppercase; letter-spacing:0.03em; color:var(--ink-soft);">Your exercise</div>'+
      '<div class="pill" style="margin-bottom:22px;">Barron’s Essential Words for the IELTS &mdash; Unit '+unit.number+': '+escapeHtml(unit.theme)+' &middot; <b>'+escapeHtml(word.word)+'</b></div>'+
      '<form id="registration" novalidate>'+
      '<div class="field" id="f-name"><label for="in-name">Full name</label>'+
        '<input id="in-name" type="text" maxlength="200" autocomplete="name" placeholder="Your full name" value="'+escapeHtml(state.fullName)+'">'+
        '<div class="error-msg">Please enter your full name.</div></div>'+
      '<div class="field" id="f-email"><label for="in-email">Email</label>'+
        '<input id="in-email" type="email" maxlength="200" autocomplete="email" placeholder="email@example.com" value="'+escapeHtml(state.email)+'">'+
        '<div class="error-msg">Please enter a valid email address.</div></div>'+
      '<div class="field" id="f-class"><label for="in-class">Class</label>'+
        '<select id="in-class"><option value="">Choose your class</option>'+
          CLASS_OPTIONS.map(function(c){ return '<option value="'+escapeHtml(c)+'"'+(state.className===c?' selected':'')+'>'+escapeHtml(c)+'</option>'; }).join("")+
          '<option value="__other__"'+(state.className==="__other__"?' selected':'')+'>Other (type your class)</option>'+
        '</select>'+
        (state.className==="__other__" ? '<input id="in-class-custom" type="text" maxlength="200" aria-label="Class name" placeholder="Your class name" value="'+escapeHtml(state.customClass)+'" style="margin-top:8px;">' : '')+
        '<div class="error-msg">Please choose or enter your class.</div></div>'+
      '<button type="submit" class="btn block" id="btn-start">Start</button></form>'+
      '<p class="muted" style="margin-top:14px; font-size:0.85rem;">Your log is sent to your teacher when you finish.</p>';

    const nameInput = document.getElementById("in-name");
    const emailInput = document.getElementById("in-email");
    const classInput = document.getElementById("in-class");
    const customInput = document.getElementById("in-class-custom");

    function readRegistrationFields(){
      state.fullName = nameInput.value;
      state.email = emailInput.value;
      state.className = classInput.value;
      if (customInput) state.customClass = customInput.value;
    }

    classInput.addEventListener("change", function(){
      // Read autofilled values from the form before replacing the class control.
      const hadCustomInput = state.className === "__other__";
      readRegistrationFields();
      const needsCustomInput = state.className === "__other__";
      if (hadCustomInput === needsCustomInput) return;
      paint();
      document.getElementById(needsCustomInput ? "in-class-custom" : "in-class").focus();
    });

    document.getElementById("registration").addEventListener("submit", function(event){
      event.preventDefault();
      readRegistrationFields();
      var ok = true;
      state.errors = {};
      if (!state.fullName.trim()){ state.errors.name = true; ok = false; }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(state.email.trim())){ state.errors.email = true; ok = false; }
      var finalClass = state.className === "__other__" ? state.customClass.trim() : state.className;
      if (!finalClass){ state.errors.klass = true; ok = false; }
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

  function paintExercise(){
    var sentencesHtml = word.sentences.map(function(s, i){
      return i===word.mark ? ("<mark>"+escapeHtml(s)+"</mark>") : escapeHtml(s);
    }).join(" ");

    var promptsHtml = word.prompts.map(function(p, i){
      return (
        '<div class="field" id="f-log-'+i+'"><label for="log-'+i+'">'+(i+1)+'. '+escapeHtml(p)+'</label>'+
          '<textarea id="log-'+i+'" maxlength="2000" placeholder="Write your sentence here...">'+escapeHtml(state.answers[i])+'</textarea>'+
          '<div class="error-msg">Write at least one full sentence (10+ characters) using ‘'+escapeHtml(word.word)+'’.</div></div>'
      );
    }).join("");

    app.innerHTML =
      crumbs()+
      '<div class="hero"><h1>Word to Sentence</h1><p>Read the passage below. The marked sentence shows how <b>'+escapeHtml(word.word)+'</b> is used — then write your own.</p></div>'+
      '<div class="pill" style="margin-bottom:18px;">'+escapeHtml(word.word)+' <span class="muted">&middot; '+escapeHtml(word.pos)+'</span></div>'+
      '<div class="passage">'+sentencesHtml+'</div>'+
      '<h2 style="margin:26px 0 14px; font-size:1.2rem;">Your log</h2>'+
      promptsHtml+
      (state.saveError ? '<div class="banner bad" role="alert" style="margin-bottom:14px;"><div><strong>Could not submit your log</strong>'+escapeHtml(state.saveError)+'</div></div>' : '')+
      '<button class="btn block" id="btn-submit">'+(state.saveError ? 'Try again' : 'Submit log')+'</button>'+
      (state.saveError ? '<button class="btn secondary" id="btn-copy" style="margin-top:10px;">Copy my log</button>' : '')+
      '<p class="muted" id="draft-status" style="margin-top:14px; font-size:0.85rem;">'+draftStatus()+'</p>';

    document.getElementById("btn-submit").addEventListener("click", handleSubmit);
    var copyBtn = document.getElementById("btn-copy");
    if (copyBtn) copyBtn.addEventListener("click", function(){ copyLog(copyBtn); });
    word.prompts.forEach(function(p, i){
      document.getElementById("log-"+i).addEventListener("input", function(e){
        state.answers[i] = e.target.value;
        state.submissionId = null;
        saveDraft();
      });
    });
  }

  async function handleSubmit(){
    const btn = document.getElementById("btn-submit");
    if (btn.disabled) return;
    var ok = true;
    word.prompts.forEach(function(p, i){
      var el = document.getElementById("log-"+i);
      var val = el.value;
      state.answers[i] = val;
      var fieldEl = document.getElementById("f-log-"+i);
      const length = [...val.trim()].length;
      const invalid = length < 10 || length > 2000;
      fieldEl.classList.toggle("has-error", invalid);
      if (invalid) ok = false;
    });
    if (!ok) return;

    if (!backend.client){
      state.saveError = backend.problem + " You can copy your log before reloading.";
      paint();
      return;
    }
    // Keep the same ID on a retry until the answer changes. A timed-out insert may already have committed.
    if (!state.submissionId) state.submissionId = crypto.randomUUID();
    saveDraft();
    btn.disabled = true;
    btn.textContent = "Submitting…";
    word.prompts.forEach(function(p, i){ document.getElementById("log-"+i).readOnly = true; });

    /** @type {Submission} */
    const payload = {
      id: state.submissionId,
      full_name: state.fullName.trim(),
      email: state.email.trim(),
      class_name: state.resolvedClass,
      unit_id: unit.id,
      unit_number: unit.number,
      unit_theme: unit.theme,
      word_slug: word.slug,
      word: word.word,
      prompts: word.prompts,
      answers: state.answers.slice()
    };

    try {
      const { error } = await withRequestDeadline(signal =>
        backend.client.from("submissions").insert(payload).abortSignal(signal));
      if (error && error.code !== "23505") throw error;
      state.step = "done";
      clearSubmittedDraft(payload.id);
    } catch (error) {
      state.saveError = requestTimedOut(error) ?
        "The server took too long to respond. Your answers are still here. Select Try again to confirm your submission." :
        "Your answers are still here. Check your connection and try again, or copy your log to share it with your teacher.";
    }
    paint();
  }

  function paintDone(){
    var summaryRows = word.prompts.map(function(p, i){
      return '<div class="answer-item"><div class="q">'+escapeHtml(p)+'</div><div class="a">'+escapeHtml(state.answers[i])+'</div></div>';
    }).join("");

    app.innerHTML =
      crumbs()+
      '<div class="hero"><h1>'+escapeHtml(word.word)+' — done</h1></div>'+
      '<div class="banner good" role="status"><div><strong>Log submitted</strong>Your teacher can review this in their dashboard.</div></div>'+
      '<div class="card" style="margin-top:18px;">'+
        '<div class="muted" style="font-size:0.85rem;">'+escapeHtml(state.fullName)+' &middot; '+escapeHtml(state.email)+' &middot; '+escapeHtml(state.resolvedClass)+'</div>'+
        summaryRows+
      '</div>'+
      '<div style="margin-top:22px; display:flex; gap:10px; flex-wrap:wrap;">'+
        '<a class="btn secondary" href="#unit-'+unit.id+'">Back to Unit '+unit.number+'</a>'+
        '<a class="btn ghost" href="#home">All units</a>'+
      '</div>';

  }

  function copyLog(button){
    var lines = ["Word: " + word.word + " (Unit " + unit.number + ": " + unit.theme + ")",
      "Name: " + state.fullName, "Email: " + state.email, "Class: " + state.resolvedClass, ""];
    word.prompts.forEach(function(p, i){ lines.push((i+1)+". "+p, "   "+state.answers[i]); });
    if (!navigator.clipboard){
      button.textContent = "Select and copy your answers";
      return;
    }
    navigator.clipboard.writeText(lines.join("\n")).then(function(){
      button.textContent = "Copied!";
    }).catch(function(){ button.textContent = "Select and copy your answers"; });
  }

  paint();
}
