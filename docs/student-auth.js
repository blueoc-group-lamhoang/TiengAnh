import { backend, withRequestDeadline, requestTimedOut } from "./backend.js";
import { escapeHtml } from "./ui.js";
import { CLASS_OPTIONS } from "./exercises.js";

const sb = backend.client;

export async function getStudentSession() {
  if (!sb) return null;
  const { data } = await sb.auth.getSession();
  return data?.session?.user || null;
}

export function mountStudentAuth(app, onLoginChange) {
  if (!sb) return;

  checkSession();

  async function checkSession() {
    const user = await getStudentSession();
    if (user) {
      renderLoggedIn(app, user, onLoginChange);
    } else {
      renderAuthForm(app, onLoginChange);
    }
  }

  async function renderAuthForm(container, callback) {
    container.innerHTML = `
      <div style="max-width:400px; margin:40px auto;">
        <div class="hero" style="text-align:center;">
          <h1>Welcome</h1>
          <p>Sign up or sign in to get started</p>
        </div>
        <div class="tabs" style="display:flex; gap:10px; margin-bottom:20px; border-bottom:1px solid var(--border);">
          <button class="tab-btn" data-tab="login" style="padding:12px; border:none; background:none; cursor:pointer; font-weight:600; color:var(--accent); border-bottom:2px solid var(--accent);">Sign in</button>
          <button class="tab-btn" data-tab="signup" style="padding:12px; border:none; background:none; cursor:pointer; font-weight:600; color:var(--ink-soft);">Sign up</button>
        </div>
        <div id="tab-login" class="tab-content"></div>
        <div id="tab-signup" class="tab-content" style="display:none;"></div>
      </div>
    `;

    renderLoginTab(container.querySelector("#tab-login"), checkSession);
    renderSignupTab(container.querySelector("#tab-signup"), checkSession);

    container.querySelectorAll(".tab-btn").forEach(btn => {
      btn.addEventListener("click", () => {
        const tab = btn.dataset.tab;
        container.querySelectorAll(".tab-content").forEach(el => el.style.display = "none");
        container.querySelector(`#tab-${tab}`).style.display = "block";
        container.querySelectorAll(".tab-btn").forEach(b => {
          b.style.color = b === btn ? "var(--accent)" : "var(--ink-soft)";
          b.style.borderBottom = b === btn ? "2px solid var(--accent)" : "none";
        });
      });
    });
  }

  function renderLoginTab(container, callback) {
    container.innerHTML = `
      <form id="login-form" novalidate>
        <div class="field">
          <label for="login-email">Email</label>
          <input id="login-email" type="email" placeholder="you@example.com" required>
        </div>
        <div class="field">
          <label for="login-password">Password</label>
          <input id="login-password" type="password" placeholder="••••••••" required>
        </div>
        <div id="login-error" class="banner bad" style="display:none; margin-bottom:12px;"></div>
        <button type="submit" class="btn block">Sign in</button>
      </form>
    `;

    container.querySelector("#login-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const email = container.querySelector("#login-email").value.trim();
      const password = container.querySelector("#login-password").value;
      const errorEl = container.querySelector("#login-error");
      const btn = e.target.querySelector("button");

      btn.disabled = true;
      btn.textContent = "Signing in…";
      errorEl.style.display = "none";

      try {
        const { error } = await withRequestDeadline(() =>
          sb.auth.signInWithPassword({ email, password })
        );
        if (error) throw error;
        callback();
      } catch (error) {
        errorEl.style.display = "flex";
        errorEl.textContent = requestTimedOut(error) ? "Sign-in timed out" : (error.message || "Could not sign in");
        btn.disabled = false;
        btn.textContent = "Sign in";
      }
    });
  }

  function renderSignupTab(container, callback) {
    container.innerHTML = `
      <form id="signup-form" novalidate>
        <div class="field">
          <label for="signup-email">Email</label>
          <input id="signup-email" type="email" placeholder="you@example.com" required>
        </div>
        <div class="field">
          <label for="signup-password">Password</label>
          <input id="signup-password" type="password" placeholder="••••••••" minlength="6" required>
        </div>
        <div class="field">
          <label for="signup-name">Full name</label>
          <input id="signup-name" type="text" placeholder="Your full name" maxlength="200" required>
        </div>
        <div class="field">
          <label for="signup-class">Class</label>
          <select id="signup-class" required>
            <option value="">Choose your class</option>
            ${CLASS_OPTIONS.map(c => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join("")}
          </select>
        </div>
        <div id="signup-error" class="banner bad" style="display:none; margin-bottom:12px;"></div>
        <button type="submit" class="btn block">Create account</button>
      </form>
    `;

    container.querySelector("#signup-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const email = container.querySelector("#signup-email").value.trim();
      const password = container.querySelector("#signup-password").value;
      const name = container.querySelector("#signup-name").value.trim();
      const cls = container.querySelector("#signup-class").value;
      const errorEl = container.querySelector("#signup-error");
      const btn = e.target.querySelector("button");

      if (!email || !password || !name || !cls) {
        errorEl.style.display = "flex";
        errorEl.textContent = "Please fill all fields";
        return;
      }

      btn.disabled = true;
      btn.textContent = "Creating account…";
      errorEl.style.display = "none";

      try {
        const { data: authData, error: signupError } = await withRequestDeadline(() =>
          sb.auth.signUp({ email, password, options: { data: { full_name: name, class_name: cls } } })
        );
        if (signupError) throw signupError;

        const userId = authData.user.id;
        const { error: profileError } = await withRequestDeadline(() =>
          sb.from("student_profiles").insert({ user_id: userId, full_name: name, class_name: cls }).abortSignal(new AbortSignal())
        );
        if (profileError) throw profileError;

        callback();
      } catch (error) {
        errorEl.style.display = "flex";
        errorEl.textContent = requestTimedOut(error) ? "Sign-up timed out" : (error.message || "Could not create account");
        btn.disabled = false;
        btn.textContent = "Create account";
      }
    });
  }
}

export function renderStudentHeader(app, user) {
  const header = document.createElement("div");
  header.className = "toolbar";
  header.style.marginBottom = "20px";
  header.innerHTML = `
    <span class="muted">Logged in as <strong>${escapeHtml(user.email)}</strong></span>
    <button class="btn ghost small" id="btn-logout">Sign out</button>
  `;
  app.prepend(header);

  header.querySelector("#btn-logout").addEventListener("click", async () => {
    await sb.auth.signOut({ scope: "local" });
    location.reload();
  });
}
