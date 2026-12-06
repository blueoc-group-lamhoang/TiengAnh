import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { launchBrowser, startServer, openPage, student, teacher, profile } from "./harness.mjs";

let browser, server;
before(async () => { [browser, server] = await Promise.all([launchBrowser(), startServer()]); });
after(async () => { await browser.close(); server.close(); });

const base = { list_student_exercises: [], list_my_notifications: [], list_my_results: [], list_my_submissions: { classes: [], rows: [] } };
const studentTables = { student_profiles: [profile] };
const open = (options) => openPage(browser, server.url, { user: student, tables: studentTables, ...options,
  rpc: { ...base, ...options.rpc } });
const vocabulary = (extra = {}) => ({ slug: "vocab-1", kind: "vocabulary", title: "Merger", revision: 1,
  content: { word: "merger", definition: "two companies becoming one", prompts: ["Use merger once.", "Use merger again."] }, ...extra });
const fillAnswers = async page => {
  await page.fill("#vocab-0", "The merger changed everything.");
  await page.fill("#vocab-1", "A merger was announced today.");
};

test("the CSP check can see a violation (guards the other tests)", async () => {
  const { page, problems } = await open({});
  await page.getByText("IELTS exercises").waitFor();
  await page.evaluate(() => { const s = document.createElement("script"); s.textContent = "1"; document.body.append(s); });
  await page.waitForTimeout(200);
  assert.ok(problems.some(p => /inline/i.test(p)), "an inline script should be reported");
  await page.context().close();
});

test("a new grade lights the bell; opening the list shows it and clears the dot", async () => {
  const graded = { id: "r1", kind: "writing", title: "Essay", band: 6.5, score: null, total: null,
    has_feedback: true, graded_at: "2026-12-02T10:00:00Z" };
  const { page, problems } = await open({ rpc: { list_my_notifications: [graded] } });
  const bell = page.locator("#site-bell");
  await page.getByRole("button", { name: "Notifications (1 new)" }).click();
  await page.locator("#notification-list").getByText("Band 6.5").waitFor();
  await page.locator("#notification-list").getByText("Your teacher left feedback").waitFor();
  assert.equal(await bell.getAttribute("aria-label"), "Notifications", "the dot should clear once the list is open");
  assert.equal(await bell.evaluate(el => el.classList.contains("has-new")), false);
  await page.reload(); // the newest grade time is remembered, so the dot stays away
  await page.getByText("IELTS exercises").waitFor();
  await page.waitForTimeout(300);
  assert.equal(await bell.evaluate(el => el.classList.contains("has-new")), false);
  assert.deepEqual(problems, []);
  await page.context().close();
});

test("Results lists the latest result per exercise with Redo, and Home cards show Done", async () => {
  const results = [
    { source: "exercise", slug: "vocab-1", kind: "vocabulary", title: "Merger", submitted_at: "2026-12-03T10:00:00Z",
      score: null, total: null, band: null, graded_at: null, attempts: 2, max_attempts: null, can_redo: true },
    { source: "exercise", slug: "limited-1", kind: "writing", title: "Limited essay", submitted_at: "2026-12-02T10:00:00Z",
      score: null, total: null, band: 6, graded_at: "2026-12-02T12:00:00Z", attempts: 2, max_attempts: 2, can_redo: false },
    { source: "reading", slug: "screen-habits-v1", kind: "reading", title: "Screen Habits", submitted_at: "2026-12-01T10:00:00Z",
      score: 4, total: 6, band: null, graded_at: null, attempts: 1, max_attempts: null, can_redo: true }
  ];
  const { page, problems } = await open({ route: "results",
    rpc: { list_my_results: results, list_student_exercises: [vocabulary()] } });
  const row = title => page.locator("#student-results tr", { hasText: title });
  await row("Screen Habits").getByText("4/6").waitFor();
  assert.equal(await row("Merger").getByRole("link", { name: "Redo" }).getAttribute("href"), "#exercise-vocab-1");
  assert.equal(await row("Screen Habits").getByRole("link", { name: "Redo" }).getAttribute("href"), "#reading-screen-habits-v1");
  await row("Limited essay").getByText("No attempts left").waitFor();
  assert.equal(await row("Limited essay").getByText("2 of 2").count(), 1);

  await page.getByRole("link", { name: "Home" }).click();
  const card = title => page.locator(".card", { has: page.getByRole("heading", { name: title }) });
  await card("Merger").getByText("Done · Submitted").waitFor();
  assert.equal(await card("Merger").getByRole("link", { name: "Redo" }).getAttribute("href"), "#exercise-vocab-1");
  await card("Screen Habits and Shared Viewing").getByText("Done · 4/6").waitFor();
  assert.deepEqual(problems, []);
  await page.context().close();
});

test("a Word to Sentence exercise validates, submits and confirms", async () => {
  const { page, calls, problems } = await open({ route: "exercise-vocab-1",
    rpc: { open_student_exercise: vocabulary(), submit_exercise_attempt: { score: null } } });
  await page.getByText("two companies becoming one").waitFor();
  await page.fill("#vocab-0", "too short");
  await page.getByRole("button", { name: "Submit answers" }).click();
  await page.getByText("at least 10 characters").waitFor();
  assert.equal(calls.filter(c => c.name === "submit_exercise_attempt").length, 0);
  await fillAnswers(page);
  await page.getByRole("button", { name: "Submit answers" }).click();
  await page.getByText("Answers submitted").waitFor();
  const sent = calls.find(c => c.name === "submit_exercise_attempt").args;
  assert.deepEqual(sent.p_answers, ["The merger changed everything.", "A merger was announced today."]);
  assert.equal(sent.p_slug, "vocab-1");
  assert.equal(sent.p_class_name, "IELTS A");
  assert.deepEqual(problems, []);
  await page.context().close();
});

test("rate-limit, attempt and time errors from the server are explained", async () => {
  let code = "53400";
  const { page } = await open({ route: "exercise-vocab-1", rpc: { open_student_exercise: vocabulary(),
    submit_exercise_attempt: () => ({ status: 400, body: { code, message: "refused" } }) } });
  await fillAnswers(page);
  for (const [errorCode, text] of [["53400", "too fast"], ["54000", "used all attempts"], ["54001", "Time is up"]]) {
    code = errorCode;
    await page.getByRole("button", { name: /Submit answers|Try again/ }).click();
    await page.getByRole("alert").filter({ hasText: text }).waitFor();
  }
  await page.context().close();
});

test("an exercise with no attempts left cannot be started", async () => {
  const { page } = await open({ route: "exercise-vocab-1",
    rpc: { open_student_exercise: vocabulary({ max_attempts: 1, attempts_used: 1 }) } });
  await page.getByText("No attempts left").waitFor();
  assert.equal(await page.locator("textarea").count(), 0);
  await page.context().close();
});

test("the countdown shows the attempt and submits what is written when time runs out", async () => {
  const { page, calls } = await open({ route: "exercise-vocab-1", rpc: {
    open_student_exercise: vocabulary({ max_attempts: 2, attempts_used: 0, seconds_left: 5 }),
    submit_exercise_attempt: { score: null } } });
  await page.getByText("Attempt 1 of 2").waitFor();
  await fillAnswers(page);
  await page.getByText("Answers submitted").waitFor({ timeout: 10000 });
  assert.equal(calls.filter(c => c.name === "submit_exercise_attempt").length, 1);
  assert.equal(await page.locator("#exercise-timer").isHidden() || /Time is up/.test(await page.locator("#exercise-timer").innerText()), true);
  await page.context().close();
});

test("a teacher grades a Writing submission", async () => {
  const submission = { id: "w1", kind: "writing", full_name: "S One", email: "s1@example.com", class_name: "IELTS A",
    exercise_title: "Essay", submitted_at: "2026-12-01T10:00:00Z", score: null, total: null, band: null, feedback: null,
    responses: [{ prompt: "Discuss both views.", answer: "My essay text." }] };
  const { page, calls, problems } = await openPage(browser, server.url, { user: teacher, route: "teacher",
    tables: { teacher_accounts: [{ user_id: teacher.id }], exercise_submissions: [submission] },
    rpc: { grade_exercise_submission: { band: 6.5, feedback: "Nice work.", graded_at: "2026-12-06T00:00:00Z" } } });
  await page.locator("#filter-exercise").selectOption("managed-writing");
  await page.getByText("To grade").waitFor();
  await page.getByRole("cell", { name: "S One" }).click();
  await page.getByLabel("IELTS band").selectOption("6.5");
  await page.getByLabel("Feedback for the student").fill("Nice work.");
  await page.getByRole("button", { name: "Save grade" }).click();
  await page.getByText("Saved.").waitFor();
  assert.deepEqual(calls.find(c => c.name === "grade_exercise_submission").args,
    { p_id: "w1", p_band: 6.5, p_feedback: "Nice work." });
  assert.equal(await page.getByRole("cell", { name: "Band 6.5", exact: true }).count(), 1);
  assert.deepEqual(problems, []);
  await page.context().close();
});

test("Listening audio and a YouTube video load under the CSP", async () => {
  const listening = audioUrl => ({ slug: "listen-1", kind: "listening", title: "Listening", revision: 1,
    content: { mode: "writing", prompt: "Write what you heard.", audioUrl } });
  for (const [audioUrl, selector] of [["https://www.youtube.com/watch?v=dQw4w9WgXcQ", "iframe.listening-video"],
      ["https://example.com/clip.mp3", "audio#listening-audio"]]) {
    const { page, problems } = await open({ route: "exercise-listen-1", rpc: { open_student_exercise: listening(audioUrl) } });
    await page.locator(selector).waitFor();
    await page.waitForTimeout(300);
    assert.deepEqual(problems, [], audioUrl);
    await page.context().close();
  }
});

test("change password checks the current one before saving the new one", async () => {
  const authUser = { id: student.id, aud: "authenticated", role: "authenticated", email: student.email,
    app_metadata: {}, user_metadata: {}, created_at: "2026-01-01T00:00:00Z" };
  const token = args => args.password === "old-pass" ?
    { access_token: "t2", token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600,
      refresh_token: "r2", user: authUser } :
    { status: 400, body: { error: "invalid_grant", error_description: "Invalid login credentials" } };
  const { page, calls, problems } = await open({ route: "password", auth: { token, user: authUser } });
  const fill = async (current, next, confirm = next) => {
    await page.fill("#password-current", current);
    await page.fill("#password-new", next);
    await page.fill("#password-confirm", confirm);
    await page.click("#password-save");
  };
  await page.getByRole("heading", { name: "Change password" }).waitFor();
  await fill("old-pass", "new-pass-1", "new-pass-2");
  await page.getByText("do not match").waitFor();
  await fill("wrong", "new-pass-1");
  await page.getByText("current password is wrong").waitFor();
  assert.equal(calls.filter(c => c.name === "auth/user").length, 0, "nothing saved after a wrong current password");
  await fill("old-pass", "new-pass-1");
  await page.getByText("Password changed").waitFor();
  assert.deepEqual(calls.find(c => c.name === "auth/user").args.password, "new-pass-1");
  assert.deepEqual(problems, []);
  await page.context().close();
});

test("a teacher sees their own exercises on Home, views one and deletes one", async () => {
  const mine = [vocabulary({ published: true }), vocabulary({ slug: "draft-1", title: "Draft essay word", published: false })];
  const { page, calls, problems } = await openPage(browser, server.url, { user: teacher, route: "home",
    tables: { teacher_accounts: [{ user_id: teacher.id }] },
    rpc: { list_my_exercises: () => mine, delete_exercise: null } });
  const card = title => page.locator(".card", { has: page.getByRole("heading", { name: title }) });
  await card("Draft essay word").getByText("Draft", { exact: true }).waitFor();
  await card("Merger").getByRole("link", { name: "View" }).click();
  await page.getByText("two companies becoming one").waitFor();
  assert.equal(await page.getByRole("button", { name: "Submit answers" }).count(), 0, "teachers view without Submit");
  await page.goBack();
  page.once("dialog", dialog => dialog.accept());
  await card("Draft essay word").getByRole("button", { name: "Delete" }).click();
  await page.getByText("Exercise deleted.").waitFor();
  assert.deepEqual(calls.find(c => c.name === "delete_exercise").args, { p_slug: "draft-1", p_revision: 1 });
  assert.equal(await card("Draft essay word").count(), 0);
  assert.deepEqual(problems, []);
  await page.context().close();
});

test("a teacher sees Reading and Listening scores without changing the filter", async () => {
  const reading = { full_name: "S One", email: "s1@example.com", class_name: "IELTS A", lesson_title: "Screen Habits",
    submitted_at: "2026-12-01T10:00:00Z", answers: [1, 2, 3, 4, 1, 2], score: 4, total: 6 };
  const listening = { full_name: "S Two", email: "s2@example.com", class_name: "IELTS A", word: "Job interview",
    exercise_type: "choice", answer: "B", score: 1, submitted_at: "2026-12-02T10:00:00Z" };
  const { page, problems } = await openPage(browser, server.url, { user: teacher, route: "teacher",
    tables: { teacher_accounts: [{ user_id: teacher.id }], reading_submissions: [reading], listening_submissions: [listening] } });
  await page.getByRole("columnheader", { name: "Score" }).waitFor();
  await page.getByRole("cell", { name: "4/6" }).waitFor();
  assert.equal(await page.locator("#filter-exercise").inputValue(), "screen-habits-v1");
  await page.getByLabel("Exercise type").selectOption("listening");
  await page.getByRole("cell", { name: "1/1" }).waitFor();
  assert.deepEqual(problems, []);
  await page.context().close();
});

test("a saved theme is applied before the app runs, under the CSP", async () => {
  const { page, problems } = await open({});
  await page.getByText("IELTS exercises").waitFor();
  await page.evaluate(() => localStorage.setItem("uni-ielts:theme:v1", "dark"));
  await page.addInitScript(() => { window.__themeAtStart = null; });
  const early = await page.evaluate(async () => {
    const html = await (await fetch("./")).text();
    return /<script src="\.\/theme\.js"><\/script>/.test(html) && html.indexOf("theme.js") < html.indexOf("app.js");
  });
  assert.equal(early, true, "theme.js loads in <head>, before app.js");
  await page.reload();
  await page.getByText("IELTS exercises").waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), "dark");
  assert.deepEqual(problems, []);
  await page.context().close();
});
