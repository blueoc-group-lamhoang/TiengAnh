import { findUnit, findWord, LISTENING_EXERCISES } from "./exercises.js";
import { renderUnit, renderNotFound, renderWordPreview } from "./catalog.js";
import { mountTeacherHome, openOwnExercise } from "./teacher-home.js";
import { mountStudent } from "./student.js";
import { mountTeacher, openTeacherTab } from "./teacher.js";
import { mountPasswordChange } from "./password.js";
import { mountReading } from "./reading.js";
import { mountListening, mountResponseExercise } from "./listening.js";
import { READING_LESSON } from "./reading-lesson.js";
import { openPublishedExercise } from "./managed-exercise.js";
import { getStudentSession, loadStudentProfile, mountStudentAuth, mountStudentProfile } from "./student-auth.js";
import { mountStudentDashboard, loadNotifications, openNotifications, clearNotifications } from "./student-dashboard.js";
import { backend, withRequestDeadline } from "./backend.js";

const app = document.getElementById("app");
const navLinks = document.querySelectorAll("#siteNav a");
let viewVersion = 0;
let disposeView;
let studentUserId = null;

async function route() {
  const currentView = ++viewVersion;
  const isCurrentView = () => currentView === viewVersion;
  disposeView?.();
  disposeView = undefined;

  const hash = location.hash.slice(1);
  const navRoute = hash === "teacher" || hash === "results" || hash === "password" ? hash : "home";
  app.classList.toggle("reading-layout", hash === "reading-" + READING_LESSON.id);
  navLinks.forEach(link => link.classList.toggle("active", link.dataset.route === navRoute));
  window.scrollTo(0, 0);

  if (hash === "teacher") {
    disposeView = mountTeacher(app, isCurrentView);
    return;
  }
  if (hash === "password") {
    mountPasswordChange(app, isCurrentView);
    return;
  }

  const home = !hash || hash === "home";
  const editingProfile = hash === "profile";
  const results = hash === "results";
  const unit = hash.startsWith("unit-") ? findUnit(hash.slice(5)) : null;
  const word = hash.startsWith("word-") ? findWord(hash.slice(5)) : null;
  const reading = hash === "reading-" + READING_LESSON.id;
  const listening = LISTENING_EXERCISES.find(exercise => hash === "listening-" + exercise.slug);
  const published = hash.startsWith("exercise-");
  if (!home && !editingProfile && !results && !unit && !word && !reading && !listening && !published) {
    renderNotFound(app);
    return;
  }

  app.innerHTML = '<div class="banner neutral" role="status">Checking student session…</div>';
  try {
    const user = await getStudentSession();
    if (!isCurrentView()) return;
    studentUserId = user?.id ?? null;
    if (!user) {
      mountStudentAuth(app, route, isCurrentView);
      return;
    }

    // Checked before the profile, so a teacher never gets a student profile made from their sign-up data.
    if (await isTeacher(user.id)) {
      if (!isCurrentView()) return;
      if (home || editingProfile || results) disposeView = mountTeacherHome(app, isCurrentView);
      else if (unit) renderUnit(app, unit);
      else if (reading) mountReading(app, READING_LESSON, isCurrentView, true);
      else if (listening) mountResponseExercise(app, listening, isCurrentView, true);
      else if (word) renderWordPreview(app, word);
      else disposeView = openOwnExercise(app, hash.slice("exercise-".length), isCurrentView);
      return;
    }

    loadNotifications(user.id); // on every page, so a grade given meanwhile lights the bell
    const profile = await loadStudentProfile(user);
    if (!isCurrentView()) return;
    if (profile) setAccount({ userId: user.id, email: user.email || "", name: profile.full_name, className: profile.class_name });
    if (editingProfile || !profile) {
      mountStudentProfile(app, profile, user, () => {
        if (editingProfile) location.hash = "home";
        else route();
      }, signOut, isCurrentView);
    } else if (home || results) {
      disposeView = mountStudentDashboard(app, profile, isCurrentView, results);
    } else if (unit) {
      renderUnit(app, unit);
    } else if (word) {
      mountStudent(app, hash.slice(5), word, isCurrentView, profile);
    } else if (reading) {
      mountReading(app, READING_LESSON, isCurrentView, false, profile);
    } else if (listening) {
      mountListening(app, listening.slug, isCurrentView, profile);
    } else {
      disposeView = openPublishedExercise(app, hash.slice("exercise-".length), isCurrentView, profile);
    }
  } catch {
    if (!isCurrentView()) return;
    app.innerHTML = '<div class="banner bad" role="alert">Could not load your student session or profile.</div>' +
      '<button class="btn secondary" type="button">Try again</button>';
    app.querySelector("button").addEventListener("click", route);
  }

  async function signOut(button, errorBox) {
    if (button.disabled) return;
    button.disabled = true;
    errorBox.hidden = true;
    try {
      const { error } = await withRequestDeadline(() => backend.client.auth.signOut({ scope: "local" }));
      if (error) throw error;
      studentUserId = null;
      if (isCurrentView()) route();
    } catch {
      if (!isCurrentView()) return;
      errorBox.textContent = "Could not sign out. Try again.";
      errorBox.hidden = false;
      button.disabled = false;
    }
  }
}

backend.client?.auth.onAuthStateChange((event, session) => {
  const changedAccount = event === "SIGNED_IN" && session?.user?.id !== studentUserId;
  if ((event !== "SIGNED_OUT" && !changedAccount) || !studentUserId || location.hash === "#teacher") return;
  const currentUserId = studentUserId;
  setTimeout(() => {
    if (studentUserId === currentUserId && location.hash !== "#teacher") route();
  }, 0);
});
const homeLink = document.querySelector('#siteNav a[data-route="home"]');
const teacherLink = document.querySelector('#siteNav a[data-route="teacher"]');
const signOutButton = document.getElementById("site-signout");
const bell = document.getElementById("site-bell");
const resultsLink = document.getElementById("site-results");
const notificationMenu = document.getElementById("notification-menu");
const accountButton = document.getElementById("account-button");
const accountMenu = document.getElementById("account-menu");
const themeKey = "uni-ielts:theme:v1";
let account = { userId: null, email: "", name: "", className: "", teacher: null };
let navCheck = 0;
let teacherCache = { userId: null, teacher: false };

// ponytail: cached for the session, so a role granted meanwhile shows after a reload.
async function isTeacher(userId) {
  if (teacherCache.userId === userId) return teacherCache.teacher;
  const { data, error } = await withRequestDeadline(signal => backend.client.from("teacher_accounts")
    .select("user_id").eq("user_id", userId).maybeSingle().abortSignal(signal));
  if (error) throw error;
  teacherCache = { userId, teacher: Boolean(data) };
  return teacherCache.teacher;
}

// Signed out: Student and Teacher, one per sign-in page. Teacher: Home, Teacher, avatar. Student: Home, Results, bell, avatar.
async function updateNav(session) {
  const check = ++navCheck;
  const user = session?.user;
  homeLink.textContent = user ? "Home" : "Student";
  signOutButton.hidden = !user;
  teacherLink.hidden = Boolean(user);
  accountButton.hidden = !user;
  bell.hidden = resultsLink.hidden = true;
  if (!user) {
    if (accountMenu.matches(":popover-open")) accountMenu.hidePopover();
    if (notificationMenu.matches(":popover-open")) notificationMenu.hidePopover();
    clearNotifications();
    if (location.hash === "#password") route(); // swap the form for the sign-in hint
    return;
  }
  if (user.id !== account.userId) setAccount({ userId: user.id, email: user.email || "", name: "", className: "", teacher: null });
  try {
    const teacher = await isTeacher(user.id);
    if (check === navCheck) { teacherLink.hidden = !teacher; bell.hidden = resultsLink.hidden = teacher; setAccount({ teacher }); }
  } catch {
    // The dashboard checks access itself, so showing the link after a failed check is harmless.
    if (check === navCheck) teacherLink.hidden = false;
  }
}

function setAccount(changes) {
  account = { ...account, ...changes };
  const big = document.getElementById("account-avatar");
  accountButton.textContent = big.textContent = initials(account.name || account.email);
  // The same email always gets the same colour.
  const hue = [...account.email].reduce((sum, letter) => (sum * 31 + letter.charCodeAt(0)) % 360, 0);
  for (const avatar of [accountButton, big]) avatar.style.setProperty("--avatar", `hsl(${hue} 42% 38%)`);
  document.getElementById("account-name").textContent = account.name || account.email;
  document.getElementById("account-email").textContent = account.name ? account.email : "";
  document.getElementById("account-role").textContent = account.teacher ? "Teacher" :
    account.className ? "Class " + account.className : "";
  document.getElementById("account-student").hidden = account.teacher !== false;
  document.getElementById("account-teacher").hidden = account.teacher !== true;
}

function initials(text) {
  const words = (text.includes("@") ? text.split("@")[0].split(/[._-]+/) : text.trim().split(/\s+/)).filter(Boolean);
  if (!words.length) return "?";
  return (words.length > 1 ? words[0][0] + words.at(-1)[0] : words[0].slice(0, 2)).toUpperCase();
}

function applyTheme(choice) {
  if (choice === "light" || choice === "dark") document.documentElement.dataset.theme = choice;
  else delete document.documentElement.dataset.theme;
  accountMenu.querySelectorAll("[data-theme-choice]").forEach(button =>
    button.setAttribute("aria-pressed", String(button.dataset.themeChoice === (choice || "auto"))));
}

let savedTheme = null;
try { savedTheme = localStorage.getItem(themeKey); } catch { /* storage blocked: follow the device */ }
applyTheme(savedTheme);

// Popovers sit in the top layer, so each is placed under the header button that opens it.
function placeUnder(menu, button) {
  const box = button.getBoundingClientRect();
  menu.style.top = box.bottom + 8 + "px";
  menu.style.right = Math.max(8, innerWidth - box.right) + "px";
  // Once laid out (still before paint), pull a wide menu back inside a narrow screen.
  requestAnimationFrame(() => {
    const overflow = 8 - menu.getBoundingClientRect().left;
    if (overflow > 0) menu.style.right = Math.max(8, parseFloat(menu.style.right) - overflow) + "px";
  });
}
accountMenu.addEventListener("beforetoggle", event => {
  if (event.newState === "open") placeUnder(accountMenu, accountButton);
});
notificationMenu.addEventListener("beforetoggle", event => {
  if (event.newState !== "open") return;
  placeUnder(notificationMenu, bell);
  openNotifications(account.userId);
});
notificationMenu.addEventListener("click", event => {
  if (event.target.closest("a")) notificationMenu.hidePopover();
});
accountMenu.addEventListener("click", event => {
  const theme = event.target.closest("[data-theme-choice]");
  if (theme) {
    applyTheme(theme.dataset.themeChoice);
    try { localStorage.setItem(themeKey, theme.dataset.themeChoice); } catch { /* applies to this visit only */ }
    return;
  }
  const tab = event.target.closest("[data-open-tab]");
  if (tab) openTeacherTab(tab.dataset.openTab);
  if (tab || event.target.closest("a")) accountMenu.hidePopover();
});

backend.client?.auth.onAuthStateChange((event, session) => {
  setTimeout(() => updateNav(session), 0); // query after the auth callback returns, as teacher.js does
});

signOutButton.addEventListener("click", async () => {
  if (signOutButton.disabled) return;
  signOutButton.disabled = true;
  try {
    const { error } = await withRequestDeadline(() => backend.client.auth.signOut({ scope: "local" }));
    if (error) throw error;
    signOutButton.textContent = "Sign out";
  } catch {
    signOutButton.textContent = "Sign-out failed. Try again";
  }
  signOutButton.disabled = false;
});

window.addEventListener("hashchange", route);
route();
