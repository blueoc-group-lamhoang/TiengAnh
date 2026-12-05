import { backend, withRequestDeadline, requestTimedOut } from "./backend.js";
import { escapeHtml } from "./ui.js";
import { CLASS_OPTIONS } from "./exercises.js";

const client = backend.client;

export async function getStudentSession() {
  if (!client) throw new Error(backend.problem);
  const { data, error } = await withRequestDeadline(() => client.auth.getSession());
  if (error) throw error;
  return data.session?.user ?? null;
}

export async function loadStudentProfile(user) {
  const { data, error } = await withRequestDeadline(signal =>
    client.from("student_profiles").select("full_name,class_name").eq("user_id", user.id).maybeSingle().abortSignal(signal));
  if (error) throw error;
  if (data) return { ...data, userId: user.id, email: user.email };
  const metadata = user.user_metadata;
  if (!validProfileText(metadata?.full_name) || !validProfileText(metadata?.class_name)) return null;
  const profile = await saveProfile(user.id, metadata.full_name.trim(), metadata.class_name.trim());
  return { ...profile, userId: user.id, email: user.email };
}

function validProfileText(value) {
  return typeof value === "string" && value.trim().length > 0 && value.trim().length <= 200;
}

async function saveProfile(userId, fullName, className) {
  const { data, error } = await withRequestDeadline(signal =>
    client.rpc("save_my_student_profile", { p_user_id: userId, p_full_name: fullName, p_class_name: className }).abortSignal(signal));
  if (error) throw error;
  return data;
}

function classOptions(current = "") {
  const values = CLASS_OPTIONS.includes(current) || !current ? CLASS_OPTIONS : [...CLASS_OPTIONS, current];
  return '<option value="">Choose your class</option>' + values.map(value =>
    `<option value="${escapeHtml(value)}"${value === current ? " selected" : ""}>${escapeHtml(value)}</option>`).join("");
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
        <div class="field"><label for="signup-class">Class</label>
          <select id="signup-class" name="className" required>${classOptions()}</select></div>
        <p class="banner bad exercise-notice" role="alert" hidden></p>
        <button class="btn block" type="submit">Create account</button>
      </form>
    </section>`;

  const tabs = [...app.querySelectorAll("[data-tab]")];
  const login = app.querySelector("#login-form");
  const signup = app.querySelector("#signup-form");
  const status = app.querySelector("#student-auth-status");
  let pending = false;
  tabs.forEach(tab => tab.addEventListener("click", () => showTab(tab.dataset.tab)));
  login.addEventListener("submit", event => submit(event, false));
  signup.addEventListener("submit", event => submit(event, true));

  function showTab(tab) {
    login.hidden = tab !== "login";
    signup.hidden = tab !== "signup";
    tabs.forEach(button => button.setAttribute("aria-pressed", String(button.dataset.tab === tab)));
  }

  async function submit(event, signingUp) {
    event.preventDefault();
    if (pending) return;
    const form = event.currentTarget;
    const box = form.querySelector("[role=alert]");
    const button = form.querySelector("[type=submit]");
    const label = button.textContent;
    const { email, password, fullName, className } = form.elements;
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
        ...credentials, options: { data: { full_name: fullName.value.trim(), class_name: className.value },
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
          <input id="profile-name" name="fullName" autocomplete="name" maxlength="200" value="${escapeHtml(profile?.full_name)}" required></div>
        <div class="field"><label for="profile-class">Class</label>
          <select id="profile-class" name="className" required>${classOptions(profile?.class_name)}</select></div>
        <p class="banner bad exercise-notice" role="alert" hidden></p>
        <div class="exercise-actions">
          <button class="btn" type="submit">Save profile</button>
          ${profile ? '<a class="btn ghost" href="#home">Back</a>' : '<button class="btn ghost" type="button" id="profile-signout">Sign out</button>'}
        </div>
      </form>
    </section>`;
  const form = app.querySelector("form");
  const errorBox = form.querySelector("[role=alert]");
  form.addEventListener("submit", async event => {
    event.preventDefault();
    const button = form.querySelector("[type=submit]");
    if (button.disabled) return;
    button.disabled = true;
    errorBox.hidden = true;
    try {
      await saveProfile(user.id, form.elements.fullName.value.trim(), form.elements.className.value);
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
