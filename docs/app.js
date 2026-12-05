import { findUnit, findWord, LISTENING_EXERCISES } from "./exercises.js";
import { renderHome, renderUnit, renderNotFound } from "./catalog.js";
import { mountStudent } from "./student.js";
import { mountTeacher } from "./teacher.js";
import { mountReading } from "./reading.js";
import { mountListening } from "./listening.js";
import { READING_LESSON } from "./reading-lesson.js";
import { openPublishedExercise } from "./managed-exercise.js";
import { getStudentSession, mountStudentAuth } from "./student-auth.js";
import { mountStudentDashboard } from "./student-dashboard.js";

const app = document.getElementById("app");
const navLinks = document.querySelectorAll("#siteNav a");
let viewVersion = 0;
let disposeView;

async function route() {
  const currentView = ++viewVersion;
  const isCurrentView = () => currentView === viewVersion;
  disposeView?.();
  disposeView = undefined;

  const hash = location.hash.slice(1);
  const navRoute = hash === "teacher" ? "teacher" : "home";
  app.classList.toggle("reading-layout", hash === "reading-" + READING_LESSON.id);
  navLinks.forEach(link => link.classList.toggle("active", link.dataset.route === navRoute));

  if (!hash || hash === "home") {
    const user = await getStudentSession();
    if (user) {
      mountStudentDashboard(app, user);
    } else {
      mountStudentAuth(app, route);
    }
  } else if (hash.startsWith("unit-")) {
    const user = await getStudentSession();
    if (!user) {
      mountStudentAuth(app, route);
      return;
    }
    const unit = findUnit(hash.slice(5));
    if (unit) renderUnit(app, unit);
    else renderNotFound(app);
  } else if (hash.startsWith("word-")) {
    const user = await getStudentSession();
    if (!user) {
      mountStudentAuth(app, route);
      return;
    }
    const wordId = hash.slice(5);
    const exercise = findWord(wordId);
    if (exercise) mountStudent(app, wordId, exercise, isCurrentView);
    else renderNotFound(app);
  } else if (hash === "reading-" + READING_LESSON.id) {
    const user = await getStudentSession();
    if (!user) {
      mountStudentAuth(app, route);
      return;
    }
    mountReading(app, READING_LESSON, isCurrentView);
  } else if (hash.startsWith("listening-")) {
    const user = await getStudentSession();
    if (!user) {
      mountStudentAuth(app, route);
      return;
    }
    const slug = hash.slice(10);
    if (LISTENING_EXERCISES.some(e => e.slug === slug)) {
      mountListening(app, slug, isCurrentView);
    } else {
      renderNotFound(app);
    }
  } else if (hash.startsWith("exercise-")) {
    const user = await getStudentSession();
    if (!user) {
      mountStudentAuth(app, route);
      return;
    }
    disposeView = openPublishedExercise(app, hash.slice("exercise-".length), isCurrentView);
  } else if (hash === "teacher") {
    disposeView = mountTeacher(app, isCurrentView);
  } else {
    renderNotFound(app);
  }

  window.scrollTo(0, 0);
}

window.addEventListener("hashchange", route);
route();
