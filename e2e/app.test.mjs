import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { launchBrowser, startServer, openPage, student, teacher, profile } from "./harness.mjs";

let browser, server;
before(async () => { [browser, server] = await Promise.all([launchBrowser(), startServer()]); });
after(async () => { await browser.close(); server.close(); });

const base = { list_student_exercises: [], count_new_grades: 0, list_my_submissions: { classes: [], rows: [] } };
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

test("a new grade shows a badge, a New tag and the feedback, then clears", async () => {
  const graded = { id: "r1", kind: "writing", title: "Essay", class_name: "IELTS A", submitted_at: "2026-12-01T10:00:00Z",
    score: null, total: null, detail: [{ prompt: "Discuss.", answer: "My essay." }], band: 6.5,
    feedback: "Good structure.", graded_at: "2026-12-02T10:00:00Z" };
  const rpc = { count_new_grades: args => (args.p_since ? 0 : 1), list_my_submissions: { classes: ["IELTS A"], rows: [graded] } };
  const { page, problems } = await open({ rpc });
  await page.getByRole("button", { name: "My Submissions (1 new)" }).click();
  await page.getByText("Band 6.5").waitFor();
  assert.equal(await page.locator("strong.tag", { hasText: "New" }).count(), 1);
  await page.locator("summary", { hasText: "View" }).click();
  await page.getByText("Good structure.").waitFor();
  assert.equal(await page.getByRole("button", { name: "My Submissions", exact: true }).count(), 1, "badge should clear");
  await page.reload(); // the seen time is remembered, so the badge stays away
  await page.getByRole("button", { name: "My Submissions", exact: true }).waitFor();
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
