import { backend, requestTimedOut, withRequestDeadline } from "./backend.js";
import { escapeHtml } from "./ui.js";

/** Change password for whoever is signed in, student or teacher. */
export async function mountPasswordChange(app, isCurrentView) {
  const client = backend.client;
  app.innerHTML = '<div class="banner neutral" role="status">Checking your session…</div>';
  let user;
  try {
    const { data, error } = await withRequestDeadline(() => client.auth.getSession());
    if (error) throw error;
    user = data.session?.user;
  } catch {
    if (isCurrentView()) app.innerHTML = '<div class="banner bad" role="alert">Could not check your session. Reload the page to try again.</div>';
    return;
  }
  if (!isCurrentView()) return;
  if (!user) {
    app.innerHTML = '<div class="banner neutral"><div><strong>Sign in first</strong>' +
      'Sign in as a <a href="#home">student</a> or a <a href="#teacher">teacher</a>, then open Change password from the account menu.</div></div>';
    return;
  }

  app.innerHTML = `
    <header class="hero"><h1>Change password</h1><p>${escapeHtml(user.email)}</p></header>
    <form class="card login-box" id="password-form">
      <input name="username" autocomplete="username" value="${escapeHtml(user.email)}" hidden readonly>
      <div class="field"><label for="password-current">Current password</label>
        <input id="password-current" name="current" type="password" autocomplete="current-password" required></div>
      <div class="field"><label for="password-new">New password</label>
        <input id="password-new" name="next" type="password" autocomplete="new-password" minlength="6" required></div>
      <div class="field"><label for="password-confirm">Confirm new password</label>
        <input id="password-confirm" name="confirm" type="password" autocomplete="new-password" minlength="6" required></div>
      <div id="password-message" class="banner" role="alert" hidden></div>
      <button class="btn block" type="submit" id="password-save">Save new password</button>
    </form>`;

  const form = app.querySelector("#password-form");
  const message = app.querySelector("#password-message");
  const save = app.querySelector("#password-save");
  const show = (text, good) => {
    message.textContent = text;
    message.className = "banner " + (good ? "good" : "bad");
    message.hidden = false;
  };

  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (save.disabled) return;
    const { current, next, confirm } = form.elements;
    if (next.value !== confirm.value) return show("The new passwords do not match.");
    if (next.value === current.value) return show("Choose a new password that differs from the current one.");
    message.hidden = true;
    save.disabled = true;
    save.textContent = "Saving…";
    try {
      // Signing in again proves the current password, so an unattended session cannot change it.
      const check = await withRequestDeadline(() => client.auth.signInWithPassword({ email: user.email, password: current.value }));
      if (!isCurrentView()) return;
      if (check.error) { show("The current password is wrong."); current.focus(); return; }
      const { error } = await withRequestDeadline(() => client.auth.updateUser({ password: next.value }));
      if (!isCurrentView()) return;
      if (error) throw error;
      form.reset();
      show("Password changed. Use the new password next time you sign in.", true);
    } catch (error) {
      if (!isCurrentView()) return;
      show(requestTimedOut(error) ? "Saving timed out. Try again." : error.message || "Could not change the password. Try again.");
    } finally {
      save.disabled = false;
      save.textContent = "Save new password";
    }
  });
}
