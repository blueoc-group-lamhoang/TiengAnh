import { findUnit, findWord, LISTENING_EXERCISES } from "./exercises.js";
import { renderUnit, renderNotFound } from "./catalog.js";
import { mountStudent } from "./student.js";
import { mountTeacher } from "./teacher.js";
import { mountReading } from "./reading.js";
import { mountListening } from "./listening.js";
import { READING_LESSON } from "./reading-lesson.js";
import { openPublishedExercise } from "./managed-exercise.js";
import { getStudentSession, loadStudentProfile, mountStudentAuth, mountStudentProfile } from "./student-auth.js";
import { mountStudentDashboard } from "./student-dashboard.js";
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
  const navRoute = hash === "teacher" ? "teacher" : "home";
  app.classList.toggle("reading-layout", hash === "reading-" + READING_LESSON.id);
  navLinks.forEach(link => link.classList.toggle("active", link.dataset.route === navRoute));
  window.scrollTo(0, 0);

  if (hash === "teacher") {
    disposeView = mountTeacher(app, isCurrentView);
    return;
  }

  const home = !hash || hash === "home";
  const editingProfile = hash === "profile";
  const unit = hash.startsWith("unit-") ? findUnit(hash.slice(5)) : null;
  const word = hash.startsWith("word-") ? findWord(hash.slice(5)) : null;
  const reading = hash === "reading-" + READING_LESSON.id;
  const listening = LISTENING_EXERCISES.find(exercise => hash === "listening-" + exercise.slug);
  const published = hash.startsWith("exercise-");
  if (!home && !editingProfile && !unit && !word && !reading && !listening && !published) {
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

    const profile = await loadStudentProfile(user);
    if (!isCurrentView()) return;
    if (editingProfile || !profile) {
      mountStudentProfile(app, profile, user, () => {
        if (editingProfile) location.hash = "home";
        else route();
      }, signOut, isCurrentView);
    } else if (home) {
      disposeView = mountStudentDashboard(app, profile, signOut, isCurrentView);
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
window.addEventListener("hashchange", route);
route();
