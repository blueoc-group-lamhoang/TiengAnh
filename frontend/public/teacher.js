import { UNITS } from "./exercises.js";
import { READING_LESSON } from "./reading-lesson.js";
import { backend, requestTimedOut, withRequestDeadline } from "./backend.js";
import { escapeHtml, formatDateTime } from "./ui.js";
import { mountExerciseAdmin } from "./exercise-admin.js";
import { mountClasses, mountTeachers } from "./teacher-directory.js";

const sb = backend.client;
const vietnamOffsetMs = 7 * 60 * 60 * 1000;
const dayMs = 24 * 60 * 60 * 1000;
let pendingTab;
let pendingEdit;

/** Opens a dashboard tab, after sign-in if the dashboard is not showing yet. `editSlug` opens that exercise's editor. */
export function openTeacherTab(name, editSlug){
  const button = document.querySelector('[data-teacher-tab="'+name+'"]');
  if (button) { button.click(); return; }
  pendingTab = name;
  pendingEdit = editSlug;
  location.hash = "teacher";
}

/** @returns {(() => void)|undefined} Cleanup for the session listener and any list request. */
export function mountTeacher(app, isCurrentView){
  if (!sb){
    app.innerHTML =
      '<div class="hero"><h1>Teacher dashboard</h1></div>'+
      '<div class="banner bad"><div><strong>Sign-in is unavailable</strong>'+
      escapeHtml(backend.problem)+'</div></div>';
    return;
  }

  app.innerHTML =
    '<div class="hero"><h1>Teacher dashboard</h1><p>Manage exercises and review student submissions.</p></div>'+
    '<div id="teacher-body"><div class="banner neutral"><div><strong>Checking access&hellip;</strong></div></div></div>';

  const body = document.getElementById("teacher-body");
  let activeUserId;
  let authGeneration = 0;
  let disposeDashboard;
  let sessionReady;
  const initialSession = new Promise(resolve => { sessionReady = resolve; });
  withRequestDeadline(() => initialSession).catch(() => {
    if (!isCurrentView() || activeUserId !== undefined) return;
    body.innerHTML = '<div class="banner bad" role="alert">Could not restore the sign-in session. Reload the page to try again.</div>'+
      '<button class="btn" id="btn-reload" style="margin-top:14px;">Reload page</button>';
    document.getElementById("btn-reload").addEventListener("click", () => location.reload());
  });
  const { data: { subscription } } = sb.auth.onAuthStateChange(function(event, session){
    if (!isCurrentView()) return;
    sessionReady();
    const user = session?.user;
    const userId = user?.id ?? null;
    if (userId === activeUserId) return;
    activeUserId = userId;
    const generation = ++authGeneration;
    disposeDashboard?.();
    disposeDashboard = undefined;

    function isCurrentUser(){ return isCurrentView() && authGeneration === generation; }

    if (!user){ renderLogin(body); return; }
    body.innerHTML = '<div class="banner neutral" role="status"><strong>Checking teacher access…</strong></div>';

    // Make the database request after the Supabase auth callback has returned.
    setTimeout(checkAccess, 0);

    async function checkAccess(){
      if (!isCurrentUser()) return;
      body.innerHTML = '<div class="banner neutral" role="status"><strong>Checking teacher access…</strong></div>';
      try {
        const { data, error } = await withRequestDeadline(signal =>
          sb.from("teacher_accounts").select("user_id").eq("user_id", userId).maybeSingle().abortSignal(signal));
        if (!isCurrentUser()) return;
        if (error) throw error;
        if (data) disposeDashboard = renderDashboard(body, user, isCurrentUser);
        else showAccessMessage(body, "This account has not been approved for the teacher dashboard.", checkAccess);
      } catch (error) {
        if (!isCurrentUser()) return;
        const message = requestTimedOut(error) ? "The access check timed out." : "Could not check teacher access.";
        showAccessMessage(body, message, checkAccess);
      }
    }
  });
  return () => {
    sessionReady();
    disposeDashboard?.();
    subscription.unsubscribe();
  };
}

function showAccessMessage(body, message, retry){
  body.innerHTML = '<div class="banner bad" role="alert">'+escapeHtml(message)+'</div>'+
    '<div class="toolbar" style="margin-top:14px;">'+
      (retry ? '<button class="btn" id="btn-access-retry">Try again</button>' : '')+
      '<button class="btn ghost" id="btn-signout">Sign out</button></div>';
  if (retry) document.getElementById("btn-access-retry").addEventListener("click", retry);
  document.getElementById("btn-signout").addEventListener("click", signOutTeacher);
}

async function signOutTeacher(event){
  const button = event.currentTarget;
  button.disabled = true;
  try {
    const { error } = await withRequestDeadline(() => sb.auth.signOut({ scope: "local" }));
    if (error) throw error;
  } catch {
    button.textContent = "Sign-out failed. Try again";
    button.disabled = false;
  }
}

function renderLogin(body){
  body.innerHTML =
    '<form class="card login-box" id="teacher-login">'+
      '<div class="field"><label for="login-email">Email</label><input id="login-email" type="email" autocomplete="username" placeholder="teacher@example.com" required></div>'+
      '<div class="field"><label for="login-pass">Password</label><input id="login-pass" type="password" autocomplete="current-password" required></div>'+
      '<div id="login-error" role="alert" class="banner bad" style="display:none; margin-bottom:12px;"></div>'+
      '<button class="btn block" type="submit" id="btn-login">Sign in</button>'+
    '</form>';

  const button = document.getElementById("btn-login");
  document.getElementById("teacher-login").addEventListener("submit", async function(event){
    event.preventDefault();
    if (button.disabled) return;
    const email = document.getElementById("login-email").value.trim();
    const password = document.getElementById("login-pass").value;
    const errBox = document.getElementById("login-error");
    errBox.style.display = "none";
    button.disabled = true;
    button.textContent = "Signing in…";
    try {
      const { error } = await withRequestDeadline(() => sb.auth.signInWithPassword({ email, password }));
      if (error) throw error;
    } catch (error) {
      errBox.style.display = "flex";
      errBox.textContent = requestTimedOut(error) ? "Sign-in timed out. Try again." :
        (error.message || "Could not sign in. Try again.");
      button.disabled = false;
      button.textContent = "Sign in";
    }
  });
}

function renderDashboard(body, user, isCurrentUser){
  body.innerHTML =
    '<div class="toolbar">'+
      '<div class="exercise-actions">'+
        '<button class="btn ghost small" id="btn-tab-submissions" data-teacher-tab="teacher" aria-pressed="true">View Submissions</button>'+
        '<button class="btn ghost small" id="btn-tab-admin" data-teacher-tab="admin" aria-pressed="false">Manage Exercises</button>'+
        '<button class="btn ghost small" id="btn-tab-classes" data-teacher-tab="classes" aria-pressed="false">Classes</button>'+
        '<button class="btn ghost small" id="btn-tab-teachers" data-teacher-tab="teachers" aria-pressed="false">Teachers</button>'+
      '</div>'+
    '</div>'+
    '<div id="teacher-view">'+
      '<div class="toolbar">'+
        '<label class="teacher-class" for="filter-exercise">Exercise type</label>'+
        // Reading is the default: it shows scores, while Word to Sentence has none.
        '<select id="filter-exercise"><option value="'+READING_LESSON.id+'" selected>Reading · '+escapeHtml(READING_LESSON.title)+'</option>'+
          '<option value="listening">Listening · Sample exercises</option>'+
          '<option value="">Word to Sentence · Built-in units (no score)</option>'+
          '<optgroup label="Teacher-created exercises">'+
            '<option value="managed-reading">Reading</option><option value="managed-writing">Writing</option>'+
            '<option value="managed-listening">Listening</option><option value="managed-vocabulary">Word to Sentence</option></optgroup></select>'+
        '<select id="filter-unit" aria-label="Filter by unit"><option value="">All units</option>'+
          UNITS.map(function(u){ return '<option value="'+u.id+'">Unit '+u.number+': '+escapeHtml(u.theme)+'</option>'; }).join("")+
        '</select>'+
        '<label class="teacher-class">Class <input type="search" id="filter-class" maxlength="200" placeholder="Exact class name"></label>'+
        '<label class="teacher-date">From date <input type="date" id="filter-date-from" aria-describedby="teacher-timezone"></label>'+
        '<label class="teacher-date">To date <input type="date" id="filter-date-to" aria-describedby="teacher-timezone"></label>'+
        '<button class="btn ghost small" id="btn-refresh">Refresh</button>'+
      '</div>'+
      '<div id="teacher-list"></div>'+
      '<div class="toolbar" style="margin-top:14px;">'+
        '<button class="btn ghost small" id="btn-prev" disabled>Previous</button>'+
        '<button class="btn ghost small" id="btn-next" disabled>Next</button>'+
      '</div>'+
    '</div>'+
    '<div id="admin-view" hidden></div><div id="classes-view" hidden></div><div id="teachers-view" hidden></div>';

  const tabs = Array.from(body.querySelectorAll("[data-teacher-tab]"), button => {
    const name = button.dataset.teacherTab;
    return { name, button, panel: body.querySelector("#" + name + "-view") };
  });
  const mounts = {
    admin: panel => mountExerciseAdmin(panel, user, isCurrentUser, pendingEdit),
    classes: panel => mountClasses(panel, isCurrentUser),
    teachers: panel => mountTeachers(panel, isCurrentUser)
  };
  const panelsMounted = new Map();
  // Shown in the site header, under the nav. The ids stay, so the date fields still describe themselves.
  const headerStatus = document.getElementById("site-status");
  headerStatus.innerHTML = '<span id="teacher-timezone">Vietnam time (UTC+7)</span><span id="result-count" aria-live="polite"></span>';
  const submissionsOnly = [headerStatus.querySelector("#teacher-timezone"), headerStatus.querySelector("#result-count")];
  tabs.forEach(tab => tab.button.addEventListener("click", () => {
    tabs.forEach(item => {
      item.panel.hidden = item !== tab;
      item.button.setAttribute("aria-pressed", String(item === tab));
    });
    submissionsOnly.forEach(element => { element.hidden = tab.name !== "teacher"; });
    if (tab.name === "teacher") loadSubmissions();
    else if (!panelsMounted.has(tab.name)) panelsMounted.set(tab.name, mounts[tab.name](tab.panel));
  }));

  var list = document.getElementById("teacher-list");
  var countEl = document.getElementById("result-count");
  var filterEl = document.getElementById("filter-unit");
  const exerciseFilter = document.getElementById("filter-exercise");
  const classFilter = document.getElementById("filter-class");
  const fromDate = document.getElementById("filter-date-from");
  const toDate = document.getElementById("filter-date-to");
  var prev = document.getElementById("btn-prev");
  var next = document.getElementById("btn-next");
  var pageSize = 50;
  var page = 0;
  let loading;
  body.querySelector("#btn-refresh").addEventListener("click", loadSubmissions);
  [exerciseFilter, filterEl, classFilter, fromDate, toDate].forEach(filter => filter.addEventListener("change", function(){
    page = 0;
    loadSubmissions();
  }));
  prev.addEventListener("click", function(){ page--; loadSubmissions(); });
  next.addEventListener("click", function(){ page++; loadSubmissions(); });

  const startTab = tabs.find(tab => tab.name === pendingTab && tab.name !== "teacher");
  pendingTab = undefined; // pendingEdit is read by the admin mount, so it clears after the click
  if (startTab) startTab.button.click();
  else loadSubmissions();
  pendingEdit = undefined;
  return () => {
    loading?.abort();
    headerStatus.replaceChildren();
    panelsMounted.forEach(dispose => dispose());
  };

  async function loadSubmissions(){
    loading?.abort();
    countEl.textContent = "";
    prev.disabled = next.disabled = true;

    const from = fromDate.valueAsNumber;
    const through = toDate.valueAsNumber;
    const mode = exerciseFilter.value;
    const reading = mode === READING_LESSON.id;
    const listening = mode === "listening";
    const managed = mode.startsWith("managed-");
    filterEl.hidden = reading || listening || managed;
    if (fromDate.validity.badInput || toDate.validity.badInput || from > through) {
      const message = from > through ? "The From date must be on or before the To date." : "Enter a valid date.";
      list.innerHTML = '<div class="banner bad" role="alert">'+message+'</div>';
      return;
    }

    const controller = new AbortController();
    loading = controller;
    const start = page * pageSize;
    list.innerHTML = '<div class="banner neutral" role="status"><strong>Loading submissions…</strong></div>';

    function isCurrentRequest(){
      return !controller.signal.aborted && list.isConnected;
    }

    try {
      let query;
      if (managed) {
        query = sb.from("exercise_submissions").select("id,kind,full_name,email,class_name,exercise_title,submitted_at,score,total,responses,band,feedback")
          .eq("kind", mode.slice("managed-".length));
      } else if (reading) {
        query = sb.from("reading_submissions").select("full_name,email,class_name,lesson_title,submitted_at,answers,score,total").eq("lesson_id", READING_LESSON.id);
      } else if (listening) {
        query = sb.from("listening_submissions").select("full_name,email,class_name,word,exercise_type,answer,score,submitted_at");
      } else {
        query = sb.from("submissions").select("full_name,email,class_name,unit_number,word,submitted_at,prompts,answers");
        if (filterEl.value) query = query.eq("unit_id", filterEl.value);
      }
      if (classFilter.value.trim()) query = query.eq("class_name", classFilter.value.trim());
      // Date inputs give UTC midnight for the selected calendar day. Shift the bounds to Vietnam time.
      if (!Number.isNaN(from)) query = query.gte("submitted_at", new Date(from - vietnamOffsetMs).toISOString());
      // An exclusive bound at the next midnight includes the entire last day, including fractional seconds.
      if (!Number.isNaN(through)) query = query.lt("submitted_at", new Date(through + dayMs - vietnamOffsetMs).toISOString());
      // Request one extra row to find the next page without a count query.
      const { data, error } = await withRequestDeadline(signal =>
        query.order("submitted_at", { ascending:false }).order("id", { ascending:false })
          .range(start, start + pageSize).abortSignal(signal), controller.signal);
      if (!isCurrentRequest()) return;
      if (error) throw error;
      let rows = data || [];
      next.disabled = rows.length <= pageSize;
      prev.disabled = page === 0;
      rows = rows.slice(0, pageSize);
      if (rows.length) countEl.textContent = "Showing " + (start + 1) + "–" + (start + rows.length);
      renderList(rows, mode);
    } catch (error) {
      if (!isCurrentRequest()) return;
      prev.disabled = page === 0;
      const title = requestTimedOut(error) ? "Loading submissions timed out" : "Could not load submissions";
      list.innerHTML = '<div class="banner bad" role="alert"><div><strong>'+title+'</strong>Use Refresh to try again.</div></div>';
    }
  }

  function renderList(rows, mode){
    const reading = mode === READING_LESSON.id;
    const listening = mode === "listening";
    const managed = mode.startsWith("managed-");
    const scored = reading || listening || managed;
    if (!rows.length){
      list.innerHTML = '<div class="banner neutral"><strong>No submissions on this page</strong></div>';
      return;
    }
    var trs = rows.map(function(r, i){
      let exerciseLabel = 'U'+escapeHtml(r.unit_number)+' &middot; '+escapeHtml(r.word||"");
      let score = "";
      if (managed) {
        exerciseLabel = escapeHtml(r.exercise_title);
        score = r.score === null ? (r.kind === "vocabulary" ? "Submitted" : bandLabel(r)) : escapeHtml(r.score)+'/'+escapeHtml(r.total);
      } else if (reading) {
        exerciseLabel = escapeHtml(r.lesson_title);
        score = escapeHtml(r.score)+'/'+escapeHtml(r.total);
      } else if (listening) {
        exerciseLabel = escapeHtml(r.word);
        score = r.score === null ? (r.exercise_type === "writing" ? "Teacher review" : "—") : escapeHtml(r.score)+'/1';
      }
      return (
        '<tr class="data-row" data-i="'+i+'" tabindex="0">'+
          '<td>'+escapeHtml(r.full_name||"")+'</td>'+
          '<td>'+escapeHtml(r.email||"")+'</td>'+
          '<td>'+escapeHtml(r.class_name||"")+'</td>'+
          '<td>'+exerciseLabel+'</td>'+(scored ? '<td>'+score+'</td>' : '')+
          '<td>'+escapeHtml(formatDateTime(r.submitted_at))+'</td>'+
        '</tr>'
      );
    }).join("");
    list.innerHTML =
      '<div class="table-wrap"><table class="log-table">'+
        '<thead><tr><th>Name</th><th>Email</th><th>Class</th>'+(scored ? '<th>Exercise</th><th>Score</th>' : '<th>Word</th>')+'<th>Submitted</th></tr></thead>'+
        '<tbody>'+trs+'</tbody>'+
      '</table></div>';

    list.querySelectorAll(".data-row").forEach(function(tr){
      tr.addEventListener("click", function(){ toggleExpand(tr, rows[Number(tr.getAttribute("data-i"))], mode); });
      tr.addEventListener("keydown", function(e){
        if (e.key==="Enter" || e.key===" "){ e.preventDefault(); toggleExpand(tr, rows[Number(tr.getAttribute("data-i"))], mode); }
      });
    });
  }

  function toggleExpand(tr, data, mode){
    const reading = mode === READING_LESSON.id;
    const listening = mode === "listening";
    var next = tr.nextElementSibling;
    if (next && next.classList.contains("expand-row")){ next.remove(); return; }
    list.querySelectorAll(".expand-row").forEach(function(r){ r.remove(); });
    const managed = mode.startsWith("managed-");
    const responses = managed && Array.isArray(data.responses) ? data.responses : [];
    const prompts = managed ? responses.map(response => response.prompt) :
      listening ? ["Listening response"] : reading ? READING_LESSON.questions.map(question => question.prompt) :
      (Array.isArray(data.prompts) ? data.prompts : []);
    let answers = managed ? responses.map(response => response.answer ?? "Skipped") :
      listening ? [data.answer] : (Array.isArray(data.answers) ? data.answers : []);
    if (reading) answers = READING_LESSON.questions.map((question, i) =>
      question.options[answers[i] - 1] ?? "Skipped");
    var answersHtml = prompts.map(function(p, i){
      return '<div class="answer-item"><div class="q">'+escapeHtml(p)+'</div><div class="a">'+escapeHtml(answers[i]||"")+'</div></div>';
    }).join("");
    var tr2 = document.createElement("tr");
    tr2.className = "expand-row";
    const gradable = managed && data.score === null && mode !== "managed-vocabulary";
    tr2.innerHTML = '<td colspan="'+(reading || listening || managed ? 6 : 5)+'">'+answersHtml+(gradable ? gradeForm(data) : '')+'</td>';
    tr.parentNode.insertBefore(tr2, tr.nextSibling);
    if (gradable) bindGradeForm(tr2.querySelector("form"), tr, data);
  }
}

function bandLabel(row){
  return row.band === null ? "To grade" : "Band " + Number(row.band).toFixed(1);
}

function gradeForm(row){
  const bands = Array.from({ length: 19 }, (_, i) => i / 2).map(b =>
    '<option value="'+b+'"'+(row.band !== null && Number(row.band) === b ? ' selected' : '')+'>'+b.toFixed(1)+'</option>').join("");
  return '<form class="grade-form" style="margin-top:14px;">'+
    '<div class="field"><label>IELTS band <select name="band" required><option value="">Select…</option>'+bands+'</select></label></div>'+
    '<div class="field"><label>Feedback for the student<textarea name="feedback" rows="4" maxlength="2000">'+escapeHtml(row.feedback || "")+'</textarea></label></div>'+
    '<div class="toolbar"><button class="btn small" type="submit">'+(row.band === null ? 'Save grade' : 'Update grade')+'</button>'+
    '<span class="muted" role="status"></span></div></form>';
}

function bindGradeForm(form, tr, row){
  const button = form.querySelector("button");
  const status = form.querySelector("[role=status]");
  form.addEventListener("click", event => event.stopPropagation());
  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (button.disabled) return;
    button.disabled = true;
    status.textContent = "Saving…";
    try {
      const { data, error } = await withRequestDeadline(signal => sb.rpc("grade_exercise_submission", {
        p_id: row.id, p_band: Number(form.elements.band.value), p_feedback: form.elements.feedback.value
      }).abortSignal(signal));
      if (error) throw error;
      row.band = data.band;
      row.feedback = data.feedback;
      tr.children[4].textContent = bandLabel(row);
      status.textContent = "Saved.";
      button.textContent = "Update grade";
    } catch (error) {
      status.textContent = requestTimedOut(error) ? "Timed out. Try again." : "Could not save the grade.";
    }
    button.disabled = false;
  });
}

