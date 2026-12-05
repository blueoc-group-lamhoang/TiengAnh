import { backend, withRequestDeadline, requestTimedOut } from "./backend.js";
import { escapeHtml } from "./ui.js";

const client = backend.client;

export async function getStudentSession() {
  if (!client) throw new Error(backend.problem);
  const { data, error } = await withRequestDeadline(() => client.auth.getSession());
  if (error) throw error;
  return data.session?.user ?? null;
}

export async function loadStudentProfile(user) {
  const { data, error } = await withRequestDeadline(signal =>
    client.from("student_profiles").select("full_name,class_name,class_id").eq("user_id", user.id).maybeSingle().abortSignal(signal));
  if (error) throw error;
  if (data?.class_id) return { ...data, userId: user.id, email: user.email };
  const metadata = user.user_metadata;
  if (!validProfileText(metadata?.full_name)) return null;
  let classId = metadata.class_id;
  if (typeof classId !== "string" || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(classId)) {
    if (!validProfileText(metadata.class_name)) return null;
    const classes = await getActiveClasses();
    classId = classes.find(classroom => classroom.name.toLowerCase() === metadata.class_name.trim().toLowerCase())?.id;
    if (!classId) return null;
  }
  try {
    const profile = await saveProfile(user.id, metadata.full_name.trim(), classId);
    return { ...profile, userId: user.id, email: user.email };
  } catch (error) {
    if (error.code === "P0002") return null;
    throw error;
  }
}

function validProfileText(value) {
  return typeof value === "string" && value.trim().length > 0 && value.trim().length <= 200;
}

async function saveProfile(userId, fullName, classId) {
  const { data, error } = await withRequestDeadline(signal =>
    client.rpc("save_my_student_class_profile", { p_user_id: userId, p_full_name: fullName, p_class_id: classId }).abortSignal(signal));
  if (error) throw error;
  return data;
}

async function getActiveClasses() {
  const { data, error } = await withRequestDeadline(signal => client.rpc("list_active_classes").abortSignal(signal));
  if (error) throw error;
  return data;
}

function classField(id) {
  return `<div class="field"><label for="${id}">Class</label>
    <select id="${id}" name="classId" aria-describedby="${id}-status" disabled required></select>
    <span class="hint" id="${id}-status" data-class-status role="status"></span>
    <button type="button" class="btn ghost small" data-class-retry hidden>Refresh classes</button></div>`;
}

function setupClassField(form, profile, isCurrentView) {
  const select = form.elements.classId;
  const status = form.querySelector("[data-class-status]");
  const retry = form.querySelector("[data-class-retry]");
  const button = form.querySelector("[type=submit]");
  let loaded = false;
  retry.addEventListener("click", load);
  return () => { if (!loaded) load(); };

  async function load() {
    loaded = true;
    select.disabled = button.disabled = true;
    retry.hidden = true;
    status.textContent = "Loading classes…";
    try {
      const classes = await getActiveClasses();
      if (!isCurrentView()) return;
      const current = profile?.class_id;
      if (current && !classes.some(classroom => classroom.id === current)) {
        classes.push({ id: current, name: profile.class_name + " (archived)" });
      }
      select.innerHTML = '<option value="">Choose your class</option>' + classes.map(({ id, name }) =>
        `<option value="${escapeHtml(id)}"${id === current ? " selected" : ""}>${escapeHtml(name)}</option>`).join("");
      select.disabled = button.disabled = classes.length === 0;
      status.textContent = classes.length ? "" : "Ask your teacher to open a class, then refresh this list.";
      retry.hidden = classes.length > 0;
    } catch {
      if (!isCurrentView()) return;
      status.textContent = "Could not load classes.";
      retry.hidden = false;
    }
  }
}

function setError(box, error, fallback) {
  const confirmationBlocked = error?.code === "email_address_not_authorized";
  box.textContent = confirmationBlocked ? "The confirmation email could not be sent to this address. Ask your teacher for help." :
    requestTimedOut(error) ? "The request took too long. Try again." : error?.message || fallback;
  box.hidden = false;
}

export function mountStudentAuth(app, onSignIn, isCurrentView) {
  app.innerHTML = `
    <section class="card student-account">
      <header><h1>Student sign-in</h1><p>Sign in to open exercises and see your submissions.</p></header>
      <div class="exercise-actions">
        <button type="button" class="btn ghost small" data-tab="login" aria-pressed="true">Sign in</button>
        <button type="button" class="btn ghost small" data-tab="signup" aria-pressed="false">Sign up</button>
      </div>
      <p id="student-auth-status" role="status" hidden></p>
      <form id="login-form">
        ${accountFields("login")}
        <p class="banner bad exercise-notice" role="alert" hidden></p>
        <button class="btn block" type="submit">Sign in</button>
      </form>
      <form id="signup-form" hidden>
        ${accountFields("signup")}
        <div class="field"><label for="signup-name">Full name</label>
          <input id="signup-name" name="fullName" autocomplete="name" maxlength="200" required></div>
        ${classField("signup-class")}
        <p class="banner bad exercise-notice" role="alert" hidden></p>
        <button class="btn block" type="submit">Create account</button>
      </form>
    </section>`;

  const tabs = [...app.querySelectorAll("[data-tab]")];
  const login = app.querySelector("#login-form");
  const signup = app.querySelector("#signup-form");
  const status = app.querySelector("#student-auth-status");
  const loadSignupClasses = setupClassField(signup, null, isCurrentView);
  let pending = false;
  tabs.forEach(tab => tab.addEventListener("click", () => showTab(tab.dataset.tab)));
  login.addEventListener("submit", event => submit(event, false));
  signup.addEventListener("submit", event => submit(event, true));

  function showTab(tab) {
    login.hidden = tab !== "login";
    signup.hidden = tab !== "signup";
    if (tab === "signup") loadSignupClasses();
    tabs.forEach(button => button.setAttribute("aria-pressed", String(button.dataset.tab === tab)));
  }

  async function submit(event, signingUp) {
    event.preventDefault();
    const form = event.currentTarget;
    const box = form.querySelector("[role=alert]");
    const button = form.querySelector("[type=submit]");
    if (pending || button.disabled) return;
    const label = button.textContent;
    const { email, password, fullName, classId } = form.elements;
    box.hidden = true;
    status.hidden = true;
    pending = true;
    button.disabled = true;
    tabs.forEach(tab => { tab.disabled = true; });
    button.textContent = signingUp ? "Creating account…" : "Signing in…";
    try {
      const credentials = { email: email.value.trim(), password: password.value };
      if (signingUp && !validProfileText(fullName.value)) throw new Error("Enter your full name.");
      const { data, error } = await withRequestDeadline(() => signingUp ? client.auth.signUp({
        ...credentials, options: { data: { full_name: fullName.value.trim(), class_id: classId.value },
          emailRedirectTo: location.origin + location.pathname }
      }) : client.auth.signInWithPassword(credentials));
      if (!isCurrentView()) return;
      if (error) throw error;
      if (data.session) {
        onSignIn();
        return;
      }
      if (!signingUp) throw new Error("Sign-in did not start a session. Please try again.");
      signup.reset();
      login.elements.email.value = credentials.email;
      showTab("login");
      status.textContent = "Check your email to confirm your account, then sign in.";
      status.hidden = false;
      login.elements.password.focus();
    } catch (error) {
      if (isCurrentView()) setError(box, error, "Could not finish signing in.");
    } finally {
      pending = false;
      button.disabled = false;
      tabs.forEach(tab => { tab.disabled = false; });
      button.textContent = label;
    }
  }
}

function accountFields(mode) {
  return `<div class="field"><label for="${mode}-email">Email</label>
      <input id="${mode}-email" name="email" type="email" maxlength="200" autocomplete="username" required></div>
    <div class="field"><label for="${mode}-password">Password</label>
      <input id="${mode}-password" name="password" type="password" autocomplete="${mode === "signup" ? "new-password" : "current-password"}"
        ${mode === "signup" ? 'minlength="6"' : ""} required></div>`;
}

export function mountStudentProfile(app, profile, user, onSave, onSignOut, isCurrentView) {
  app.innerHTML = `
    <section class="card student-account">
      <h1>${profile ? "Edit profile" : "Complete your student profile"}</h1>
      <p>${escapeHtml(user.email)}</p>
      <form id="student-profile-form">
        <div class="field"><label for="profile-name">Full name</label>
          <input id="profile-name" name="fullName" autocomplete="name" maxlength="200" value="${escapeHtml(profile?.full_name ?? user.user_metadata?.full_name)}" required></div>
        ${classField("profile-class")}
        <p class="banner bad exercise-notice" role="alert" hidden></p>
        <div class="exercise-actions">
          <button class="btn" type="submit">Save profile</button>
          ${profile ? '<a class="btn ghost" href="#home">Back</a>' : '<button class="btn ghost" type="button" id="profile-signout">Sign out</button>'}
        </div>
      </form>
    </section>`;
  const form = app.querySelector("form");
  const errorBox = form.querySelector("[role=alert]");
  setupClassField(form, profile, isCurrentView)();
  form.addEventListener("submit", async event => {
    event.preventDefault();
    const button = form.querySelector("[type=submit]");
    if (button.disabled) return;
    button.disabled = true;
    errorBox.hidden = true;
    try {
      await saveProfile(user.id, form.elements.fullName.value.trim(), form.elements.classId.value);
      if (isCurrentView()) onSave();
    } catch (error) {
      if (isCurrentView()) setError(errorBox, error, "Could not save your profile.");
    } finally {
      button.disabled = false;
    }
  });
  form.querySelector("#profile-signout")?.addEventListener("click", event =>
    onSignOut(event.currentTarget, errorBox));
}
