import { backend, requestTimedOut, withRequestDeadline } from "./backend.js";
import { escapeHtml } from "./ui.js";

async function request(name, args, parent) {
  const { data, error } = await withRequestDeadline(signal =>
    backend.client.rpc(name, args).abortSignal(signal), parent);
  if (error) throw error;
  return data;
}

function showError(box, error, fallback) {
  box.textContent = requestTimedOut(error) ? "The request took too long. Try again." : error?.message || fallback;
  box.hidden = false;
}

export function mountTeachers(container, isCurrentUser) {
  const controller = new AbortController();
  const active = () => !controller.signal.aborted && isCurrentUser();
  container.innerHTML = `
    <form class="card" id="grant-teacher-form">
      <h2>Teachers</h2>
      <p>Grant the Teacher role to an existing account with a confirmed email.</p>
      <div class="field"><label for="grant-teacher-email">Account email</label>
        <input id="grant-teacher-email" name="email" type="email" maxlength="254" autocomplete="off" required></div>
      <div class="exercise-actions"><button type="submit" class="btn">Grant Teacher access</button></div>
      <p class="banner bad exercise-notice" role="alert" hidden></p>
      <p class="muted" role="status" hidden></p>
    </form>
    <div class="toolbar directory-content"><button type="button" class="btn ghost small" id="refresh-teachers">Refresh list</button></div>
    <div id="teachers-list" aria-live="polite"></div>`;
  const form = container.querySelector("form");
  const panel = container.querySelector("#teachers-list");
  const refresh = container.querySelector("#refresh-teachers");
  const button = form.querySelector("button");
  const errorBox = form.querySelector("[role=alert]");
  const status = form.querySelector("[role=status]");
  let listVersion = 0;
  refresh.addEventListener("click", load);
  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (button.disabled) return;
    const email = form.elements.email.value.trim();
    if (!window.confirm("Grant Teacher access to " + email + "?")) return;
    errorBox.hidden = status.hidden = true;
    button.disabled = form.elements.email.disabled = true;
    try {
      const granted = await request("grant_teacher", { p_email: email }, controller.signal);
      if (!active()) return;
      form.reset();
      status.textContent = granted ? "Teacher access granted." : "This account already has Teacher access.";
      status.hidden = false;
      await load();
    } catch (error) {
      if (active()) showError(errorBox, error, "Could not grant Teacher access.");
    } finally {
      button.disabled = form.elements.email.disabled = false;
    }
  });
  load();
  return () => controller.abort();

  async function load() {
    const version = ++listVersion;
    refresh.disabled = true;
    panel.innerHTML = '<div class="banner neutral">Loading teachers…</div>';
    try {
      const teachers = await request("list_teachers", {}, controller.signal);
      if (!active() || version !== listVersion) return;
      panel.innerHTML = `<div class="table-wrap"><table class="log-table">
        <thead><tr><th>Teacher email</th></tr></thead><tbody>${teachers.map(teacher =>
          `<tr><td>${escapeHtml(teacher.email)}</td></tr>`).join("") ||
          '<tr><td>No teachers found.</td></tr>'}</tbody></table></div>`;
    } catch (error) {
      if (!active() || version !== listVersion) return;
      panel.innerHTML = '<div class="banner bad" role="alert"></div>';
      showError(panel.firstElementChild, error, "Could not load teachers.");
    } finally {
      if (version === listVersion) refresh.disabled = false;
    }
  }
}

export function mountClasses(container, isCurrentUser) {
  const controller = new AbortController();
  const active = () => !controller.signal.aborted && isCurrentUser();
  const pageSize = 50;
  let classes = [];
  load();
  return () => controller.abort();

  async function load(status = "") {
    container.innerHTML = '<div class="banner neutral" role="status">Loading classes…</div>';
    try {
      classes = await request("list_teacher_classes", {}, controller.signal);
      if (active()) showList(status);
    } catch (error) {
      if (!active()) return;
      container.innerHTML = '<div class="banner bad" role="alert"></div><button type="button" class="btn ghost directory-content">Refresh list</button>';
      showError(container.querySelector("[role=alert]"), error, "Could not load classes.");
      container.querySelector("button").addEventListener("click", () => load(status));
    }
  }

  function showList(status = "") {
    container.innerHTML = `
      <div class="toolbar"><h2>Classes</h2>
        <button type="button" class="btn" id="new-class">New class</button>
        <button type="button" class="btn ghost small" id="refresh-classes">Refresh</button></div>
      <p class="muted" role="status" ${status ? "" : "hidden"}>${escapeHtml(status)}</p>
      <p class="banner bad exercise-notice" role="alert" hidden></p>
      <div class="table-wrap"><table class="log-table">
        <thead><tr><th>Class</th><th>Students</th><th>Status</th><th>Actions</th></tr></thead>
        <tbody>${classes.map((classroom, index) => `
          <tr data-row="${index}"><td>${escapeHtml(classroom.name)}</td><td>${classroom.student_count}</td>
            <td>${classroom.archived ? "Archived" : "Active"}</td>
            <td><div class="exercise-actions">
              <button class="btn ghost small" type="button" data-action="roster">View students</button>
              <button class="btn ghost small" type="button" data-action="edit">Rename</button>
              <button class="btn ghost small" type="button" data-action="archive">${classroom.archived ? "Restore" : "Archive"}</button>
            </div></td></tr>`).join("") || '<tr><td colspan="4">No classes yet.</td></tr>'}</tbody>
      </table></div>`;
    container.querySelector("#new-class").addEventListener("click", () => showEditor());
    container.querySelector("#refresh-classes").addEventListener("click", () => load());
    container.querySelector("tbody").addEventListener("click", async event => {
      const button = event.target.closest("button[data-action]");
      if (!button || button.disabled) return;
      const classroom = classes[Number(button.closest("[data-row]").dataset.row)];
      if (button.dataset.action === "roster") {
        showRoster(classroom);
      } else if (button.dataset.action === "edit") {
        showEditor(classroom);
      } else {
        const archived = !classroom.archived;
        if (archived && !window.confirm("Archive " + classroom.name + "? Its roster and submissions will be kept.")) return;
        const controls = [...container.querySelectorAll("button")];
        const box = container.querySelector("[role=alert]");
        box.hidden = true;
        controls.forEach(control => { control.disabled = true; });
        try {
          await save({ ...classroom, archived });
          if (active()) await load(archived ? "Class archived." : "Class restored.");
        } catch (error) {
          if (active()) showError(box, error, "Could not update this class.");
        } finally {
          controls.forEach(control => { control.disabled = false; });
        }
      }
    });
  }

  function showEditor(classroom) {
    const id = classroom?.id ?? crypto.randomUUID();
    container.innerHTML = `
      <form class="card" id="class-form">
        <h2>${classroom ? "Rename class" : "New class"}</h2>
        <div class="field"><label for="class-name">Class name</label>
          <input name="className" id="class-name" type="text" maxlength="200" value="${escapeHtml(classroom?.name)}" required></div>
        <p class="banner bad exercise-notice" role="alert" hidden></p>
        <div class="exercise-actions"><button class="btn" type="submit">Save class</button>
          <button type="button" class="btn ghost">Back to classes</button></div>
      </form>`;
    const form = container.querySelector("form");
    const controls = [...form.querySelectorAll("button, input")];
    const box = form.querySelector("[role=alert]");
    form.querySelector("[type=button]").addEventListener("click", () => showList());
    form.addEventListener("submit", async event => {
      event.preventDefault();
      if (form.querySelector("[type=submit]").disabled) return;
      const name = form.elements.className.value.trim();
      if (!name) {
        showError(box, null, "Enter a class name.");
        form.elements.className.focus();
        return;
      }
      box.hidden = true;
      controls.forEach(control => { control.disabled = true; });
      try {
        await save({ id, name, archived: classroom?.archived ?? false, revision: classroom?.revision ?? null });
        if (active()) await load(classroom ? "Class renamed." : "Class created.");
      } catch (error) {
        if (active()) showError(box, error, "Could not save this class.");
      } finally {
        controls.forEach(control => { control.disabled = false; });
      }
    });
    form.elements.className.focus();
  }

  function save({ id, name, archived, revision }) {
    return request("save_class", { p_id: id, p_name: name, p_archived: archived, p_revision: revision }, controller.signal);
  }

  function showRoster(classroom) {
    let page = 0;
    container.innerHTML = `
      <div class="toolbar"><button type="button" id="roster-back" class="btn ghost">Back to classes</button>
        <h2>${escapeHtml(classroom.name)}</h2></div>
      <div id="class-roster" aria-live="polite"></div>
      <div class="toolbar directory-content">
        <button type="button" class="btn ghost small" id="roster-prev" disabled>Previous</button>
        <button type="button" class="btn ghost small" id="roster-next" disabled>Next</button>
        <button type="button" class="btn ghost small" id="roster-refresh">Refresh</button>
      </div>`;
    const roster = container.querySelector("#class-roster");
    const prev = container.querySelector("#roster-prev");
    const next = container.querySelector("#roster-next");
    const refresh = container.querySelector("#roster-refresh");
    container.querySelector("#roster-back").addEventListener("click", () => load());
    prev.addEventListener("click", () => { page--; loadRoster(); });
    next.addEventListener("click", () => { page++; loadRoster(); });
    refresh.addEventListener("click", loadRoster);
    loadRoster();

    async function loadRoster() {
      if (refresh.disabled) return;
      prev.disabled = next.disabled = refresh.disabled = true;
      roster.innerHTML = '<div class="banner neutral">Loading students…</div>';
      try {
        const students = await request("list_class_students", {
          p_class_id: classroom.id, p_offset: page * pageSize
        }, controller.signal);
        if (!active() || !roster.isConnected) return;
        next.disabled = students.length <= pageSize;
        roster.innerHTML = `<div class="table-wrap"><table class="log-table">
          <thead><tr><th>Student</th><th>Email</th></tr></thead>
          <tbody>${students.slice(0, pageSize).map(student => `
            <tr><td>${escapeHtml(student.full_name)}</td><td>${escapeHtml(student.email)}</td></tr>`).join("") ||
            '<tr><td colspan="2">No students on this page.</td></tr>'}</tbody></table></div>`;
      } catch (error) {
        if (!active() || !roster.isConnected) return;
        roster.innerHTML = '<div class="banner bad" role="alert"></div>';
        showError(roster.firstElementChild, error, "Could not load this roster.");
      } finally {
        prev.disabled = page === 0;
        refresh.disabled = false;
      }
    }
  }
}
