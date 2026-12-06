// Preview replacement for backend.js: serves the real UI with canned data, no Supabase.
// The preview server answers GET /backend.js with this file, so nothing in public/ changes.
// ponytail: filters other than .eq() are ignored; the data is fixed, not a real database.

export const LIMIT_MESSAGES = {
  53400: "You are submitting too fast. Wait a moment and try again.",
  54000: "You have used all attempts for this exercise.",
  54001: "Time is up for this exercise."
};

export async function withRequestDeadline(run) {
  return run(new AbortController().signal);
}

export function requestTimedOut() {
  return false;
}

const daysAgo = days => new Date(Date.now() - days * 86400000).toISOString();
const hoursAgo = hours => new Date(Date.now() - hours * 3600000).toISOString();

const CLASSES = [
  { id: "cls-ielts-a", name: "IELTS A" },
  { id: "cls-ielts-b", name: "IELTS B" },
  { id: "cls-ielts-c", name: "IELTS C" }
];

const USERS = {
  "hocsinh@demo.vn": { id: "u-student-1" },
  "hocsinhmoi@demo.vn": { id: "u-student-2" },
  "giaovien@demo.vn": { id: "u-teacher-1" }
};

const profiles = new Map([
  ["hocsinh@demo.vn", { full_name: "Trần Thị Hồng", class_name: "IELTS A", class_id: "cls-ielts-a" }]
]);

const EXERCISES = [
  {
    slug: "achieve-vocab", title: "Word to Sentence: Achieve", kind: "vocabulary", published: true,
    revision: 3, max_attempts: null, time_limit_minutes: null, attempts_used: 0,
    content: {
      word: "achieve",
      definition: "To successfully finish something or reach a goal after effort.",
      prompts: [
        "Write one sentence with “achieve” about a personal goal.",
        "Write one sentence with “achieve” about your studies this year."
      ]
    }
  },
  {
    slug: "climate-reading", title: "Reading: Working from home", kind: "reading", published: true,
    revision: 5, max_attempts: 2, time_limit_minutes: 20, attempts_used: 0,
    content: {
      paragraphs: [
        "When offices closed in 2020, many companies expected productivity to fall. Managers worried that staff " +
        "working at the kitchen table would be distracted, and that teams would lose the quick conversations that " +
        "happen beside a desk. The first surveys told a more complicated story: output stayed level in most roles, " +
        "while the hours people worked quietly grew longer.",
        "Four years later, the picture depends on the task. Work that one person can finish alone, such as writing a " +
        "report, suits a quiet room at home. Work that depends on reading a colleague's reaction, such as training a " +
        "new employee, is slower over video. Most firms now ask staff to come in two or three days a week, and keep " +
        "the remaining days for focused work."
      ],
      questions: [
        {
          prompt: "What did managers expect when offices closed?",
          options: [
            "That staff would work longer hours",
            "That productivity would fall",
            "That teams would meet more often",
            "That companies would save money"
          ],
          correct: 2
        },
        {
          prompt: "According to the passage, which task suits working at home?",
          options: [
            "Writing a report alone",
            "Training a new employee",
            "Reading a colleague's reaction",
            "Running a team workshop"
          ],
          correct: 1
        }
      ]
    }
  },
  {
    slug: "tech-writing", title: "Writing Task 2: Technology and communication", kind: "writing", published: true,
    revision: 2, max_attempts: null, time_limit_minutes: null, attempts_used: 0,
    content: {
      prompt: "Some people believe that technology has made face-to-face communication less common, and that this " +
        "harms relationships. To what extent do you agree or disagree? Write at least 250 words."
    }
  },
  {
    slug: "job-interview-listening", title: "Listening: Job interview", kind: "listening", published: true,
    revision: 4, max_attempts: null, time_limit_minutes: null, attempts_used: 0,
    content: {
      audioUrl: "./audio/listening/business-01.wav",
      mode: "multiple-choice",
      prompt: "Which department is the company hiring for?",
      options: ["Accounting", "Marketing", "Engineering", "Human resources"],
      correct: "Marketing"
    }
  },
  {
    slug: "chart-writing", title: "Writing Task 1: Sales chart", kind: "writing", published: true,
    revision: 1, max_attempts: 1, time_limit_minutes: null, attempts_used: 1,
    content: { prompt: "The chart shows company sales between 2020 and 2024. Describe the main trends." }
  },
  {
    slug: "survey-vocab-draft", title: "Word to Sentence: Survey", kind: "vocabulary", published: false,
    revision: 1, max_attempts: null, time_limit_minutes: null, attempts_used: 0,
    content: {
      word: "survey",
      definition: "A set of questions used to collect opinions or information from a group of people.",
      prompts: ["Write one sentence with “survey” about your class."]
    }
  }
];

/** The answer key never reaches the student, exactly as the real RPC does it. */
function studentContent(exercise) {
  if (exercise.kind === "reading") {
    return {
      paragraphs: exercise.content.paragraphs,
      questions: exercise.content.questions.map(({ prompt, options }) => ({ prompt, options }))
    };
  }
  if (exercise.kind === "listening") {
    const { correct, ...rest } = exercise.content;
    return rest;
  }
  return exercise.content;
}

const SUBMISSION_HISTORY = [
  {
    title: "Writing Task 2: Technology and communication", kind: "writing", class_name: "IELTS A",
    score: null, total: null, band: 6.5, feedback: "Clear structure and relevant examples. Work on linking words between paragraphs.",
    submitted_at: daysAgo(2), graded_at: hoursAgo(3),
    detail: [{ prompt: "Your answer", answer: "Technology has changed the way people talk to each other. In my view, it has reduced face-to-face contact but has not damaged close relationships…" }]
  },
  {
    title: "Writing Task 1: Sales chart", kind: "writing", class_name: "IELTS A",
    score: null, total: null, band: null, feedback: null,
    submitted_at: daysAgo(5), graded_at: null,
    detail: [{ prompt: "Your answer", answer: "The chart illustrates company sales from 2020 to 2024. Overall, sales rose steadily until 2023 before levelling off…" }]
  },
  {
    title: "Word to Sentence: Achieve", kind: "vocabulary", class_name: "IELTS A",
    score: null, total: null, band: null, feedback: null,
    submitted_at: daysAgo(6), graded_at: null,
    detail: [
      { prompt: "Write one sentence with “achieve” about a personal goal.", answer: "I want to achieve band 7 in IELTS before September." },
      { prompt: "Write one sentence with “achieve” about your studies this year.", answer: "She achieved the highest score in our class last term." }
    ]
  },
  {
    title: "Reading: Working from home", kind: "reading", class_name: "IELTS A",
    score: 2, total: 2, band: null, feedback: null,
    submitted_at: daysAgo(7), graded_at: null, detail: [2, 1]
  },
  {
    title: "Listening: Job interview", kind: "listening", class_name: "IELTS B",
    score: 1, total: 1, band: null, feedback: null,
    submitted_at: daysAgo(9), graded_at: null,
    detail: [{ prompt: "Your answer", answer: "Marketing" }]
  }
];

const EXERCISE_SUBMISSIONS = [
  {
    id: "sub-1", kind: "writing", full_name: "Nguyễn Văn Bình", email: "binh@demo.vn", class_name: "IELTS A",
    exercise_title: "Writing Task 2: Technology and communication", submitted_at: hoursAgo(5),
    score: null, total: null, band: null, feedback: null,
    responses: [{ prompt: "Your answer", answer: "In recent years mobile phones have replaced many conversations. I partly agree that this is harmful, because…" }]
  },
  {
    id: "sub-2", kind: "writing", full_name: "Trần Thị Hồng", email: "hocsinh@demo.vn", class_name: "IELTS A",
    exercise_title: "Writing Task 2: Technology and communication", submitted_at: daysAgo(2),
    score: null, total: null, band: 6.5, feedback: "Clear structure and relevant examples. Work on linking words between paragraphs.",
    responses: [{ prompt: "Your answer", answer: "Technology has changed the way people talk to each other. In my view, it has reduced face-to-face contact…" }]
  },
  {
    id: "sub-3", kind: "vocabulary", full_name: "Trần Thị Hồng", email: "hocsinh@demo.vn", class_name: "IELTS A",
    exercise_title: "Word to Sentence: Achieve", submitted_at: daysAgo(6),
    score: null, total: null, band: null, feedback: null,
    responses: [
      { prompt: "Write one sentence with “achieve” about a personal goal.", answer: "I want to achieve band 7 in IELTS before September." },
      { prompt: "Write one sentence with “achieve” about your studies this year.", answer: "She achieved the highest score in our class last term." }
    ]
  },
  {
    id: "sub-4", kind: "reading", full_name: "Lê Thị Cẩm", email: "cam@demo.vn", class_name: "IELTS B",
    exercise_title: "Reading: Working from home", submitted_at: daysAgo(7),
    score: 1, total: 2, band: null, feedback: null,
    responses: [
      { prompt: "What did managers expect when offices closed?", answer: "That productivity would fall" },
      { prompt: "According to the passage, which task suits working at home?", answer: "Training a new employee" }
    ]
  },
  {
    id: "sub-5", kind: "listening", full_name: "Trần Thị Hồng", email: "hocsinh@demo.vn", class_name: "IELTS B",
    exercise_title: "Listening: Job interview", submitted_at: daysAgo(9),
    score: 1, total: 1, band: null, feedback: null,
    responses: [{ prompt: "Which department is the company hiring for?", answer: "Marketing" }]
  }
];

const READING_SUBMISSIONS = [
  {
    full_name: "Trần Thị Hồng", email: "hocsinh@demo.vn", class_name: "IELTS A",
    lesson_title: "Screen Habits and Shared Viewing", submitted_at: daysAgo(3),
    answers: [2, 4, 1, 3, 2, 4], score: 5, total: 6
  },
  {
    full_name: "Nguyễn Văn Bình", email: "binh@demo.vn", class_name: "IELTS A",
    lesson_title: "Screen Habits and Shared Viewing", submitted_at: daysAgo(4),
    answers: [1, 4, 1, 3, 2, 1], score: 4, total: 6
  }
];

const LISTENING_SUBMISSIONS = [
  {
    full_name: "Trần Thị Hồng", email: "hocsinh@demo.vn", class_name: "IELTS A",
    word: "Business vocabulary: listen and choose", exercise_type: "multiple-choice",
    answer: "profit", score: 1, submitted_at: daysAgo(1)
  },
  {
    full_name: "Lê Thị Cẩm", email: "cam@demo.vn", class_name: "IELTS B",
    word: "Business vocabulary: listen and write", exercise_type: "writing",
    answer: "Our company made a profit of three million dollars last year.", score: null, submitted_at: daysAgo(2)
  }
];

const WORD_SUBMISSIONS = [
  {
    full_name: "Trần Thị Hồng", email: "hocsinh@demo.vn", class_name: "IELTS A",
    unit_number: 1, word: "abandon", submitted_at: daysAgo(8),
    prompts: ["Write one sentence with “abandon”."],
    answers: ["They had to abandon the project when the budget was cut."]
  },
  {
    full_name: "Nguyễn Văn Bình", email: "binh@demo.vn", class_name: "IELTS A",
    unit_number: 2, word: "benefit", submitted_at: daysAgo(10),
    prompts: ["Write one sentence with “benefit”."],
    answers: ["Students benefit from regular speaking practice."]
  }
];

let session = null;
const listeners = new Set();

function buildSession(user, email) {
  return {
    access_token: "preview-token", token_type: "bearer", expires_in: 3600,
    expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: "preview-refresh",
    user: {
      id: user.id, email, aud: "authenticated", role: "authenticated",
      app_metadata: {}, user_metadata: {}, created_at: "2026-01-01T00:00:00Z"
    }
  };
}

const auth = {
  async getSession() {
    return { data: { session }, error: null };
  },
  onAuthStateChange(callback) {
    listeners.add(callback);
    queueMicrotask(() => callback(session ? "SIGNED_IN" : "INITIAL_SESSION", session));
    return { data: { subscription: { unsubscribe: () => listeners.delete(callback) } } };
  },
  async signInWithPassword({ email }) {
    const address = String(email).trim().toLowerCase();
    const user = USERS[address];
    if (!user) return { data: { session: null, user: null }, error: { message: "Invalid login credentials" } };
    session = buildSession(user, address);
    listeners.forEach(callback => callback("SIGNED_IN", session));
    return { data: { session, user: session.user }, error: null };
  },
  async updateUser() {
    return session ? { data: { user: session.user }, error: null } : { data: { user: null }, error: { message: "Auth session missing!" } };
  },
  async signUp({ email }) {
    return { data: { session: null, user: { id: "u-new", email } }, error: null };
  },
  async signOut() {
    session = null;
    listeners.forEach(callback => callback("SIGNED_OUT", null));
    return { error: null };
  }
};

function resolveTable(table, filters, single) {
  const email = session?.user?.email;
  if (table === "student_profiles") return { data: profiles.get(email) ?? null, error: null };
  if (table === "teacher_accounts") {
    return { data: email === "giaovien@demo.vn" ? { user_id: session.user.id } : null, error: null };
  }
  if (table === "exercise_submissions") {
    const rows = filters.kind ? EXERCISE_SUBMISSIONS.filter(row => row.kind === filters.kind) : EXERCISE_SUBMISSIONS;
    return { data: rows, error: null };
  }
  if (table === "reading_submissions") return { data: READING_SUBMISSIONS, error: null };
  if (table === "listening_submissions") return { data: LISTENING_SUBMISSIONS, error: null };
  if (table === "submissions") return { data: WORD_SUBMISSIONS, error: null };
  return { data: single ? null : [], error: null };
}

function resolveRpc(name, args) {
  const exercise = args.p_slug ? EXERCISES.find(item => item.slug === args.p_slug) : null;
  switch (name) {
    case "list_my_notifications":
      return { data: SUBMISSION_HISTORY.filter(row => row.graded_at).map(row => ({ id: row.id, kind: row.kind, title: row.title,
        band: row.band, score: row.score, total: row.total, has_feedback: Boolean(row.feedback), graded_at: row.graded_at })), error: null };
    case "list_my_results": {
      // Latest result per exercise: the sample history (teacher exercises) plus two built-in ones.
      const teacherRows = SUBMISSION_HISTORY.map(row => {
        const item = EXERCISES.find(candidate => candidate.title === row.title);
        return item && { source: "exercise", slug: item.slug, kind: row.kind, title: row.title, submitted_at: row.submitted_at,
          score: row.score, total: row.total, band: row.band, graded_at: row.graded_at, attempts: item.max_attempts || 1,
          max_attempts: item.max_attempts, can_redo: item.published && !item.max_attempts };
      }).filter(Boolean);
      return { data: [...teacherRows,
        { source: "word", slug: "u7-confront", kind: "vocabulary", title: "confront", submitted_at: daysAgo(10),
          score: null, total: null, band: null, graded_at: null, attempts: 1, max_attempts: null, can_redo: true },
        { source: "reading", slug: "screen-habits-v1", kind: "reading", title: "Screen Habits and Shared Viewing", submitted_at: daysAgo(12),
          score: 4, total: 6, band: null, graded_at: null, attempts: 2, max_attempts: null, can_redo: true }
      ], error: null };
    }
    case "list_student_exercises":
      return { data: EXERCISES.filter(item => item.published).map(({ kind, title, slug }) => ({ kind, title, slug })), error: null };
    case "list_my_exercises":
      return { data: EXERCISES.map(({ kind, title, slug, published, revision, max_attempts, time_limit_minutes, content }) =>
        ({ kind, title, slug, published, revision, max_attempts, time_limit_minutes, content })), error: null };
    case "list_my_submissions": {
      const rows = args.p_class ? SUBMISSION_HISTORY.filter(row => row.class_name === args.p_class) : SUBMISSION_HISTORY;
      return { data: { rows, classes: ["IELTS A", "IELTS B"] }, error: null };
    }
    case "open_student_exercise": {
      if (!exercise) return { data: null, error: null };
      const timed = exercise.time_limit_minutes !== null;
      return { data: {
        slug: exercise.slug, title: exercise.title, revision: exercise.revision, kind: exercise.kind,
        content: studentContent(exercise), max_attempts: exercise.max_attempts,
        attempts_used: exercise.attempts_used, time_limit_minutes: exercise.time_limit_minutes,
        ...(timed ? { seconds_left: exercise.time_limit_minutes * 60 } : {})
      }, error: null };
    }
    case "submit_exercise_attempt": {
      if (exercise?.kind === "reading") {
        const correct_answers = exercise.content.questions.map(question => question.correct);
        const score = correct_answers.filter((answer, index) => answer === args.p_answers[index]).length;
        return { data: { score, total: correct_answers.length, correct_answers }, error: null };
      }
      if (exercise?.kind === "listening") {
        return { data: { score: args.p_answers === exercise.content.correct ? 1 : 0 }, error: null };
      }
      if (exercise?.kind === "writing") return { data: { score: null }, error: null };
      return { data: null, error: null };
    }
    case "submit_reading_attempt":
      return { data: { score: args.p_answers.length, total: args.p_answers.length, correct_answers: args.p_answers.slice() }, error: null };
    case "submit_listening_attempt":
      return { data: { score: args.p_exercise_slug.endsWith("writing") ? null : 1 }, error: null };
    case "grade_exercise_submission":
      return { data: { band: args.p_band, feedback: args.p_feedback }, error: null };
    case "save_exercise": { // kept in memory until reload, so CRUD can be tried in the preview
      const saved = { slug: args.p_slug, kind: args.p_kind, title: args.p_title, content: args.p_content,
        published: args.p_published, revision: (args.p_revision ?? 0) + 1, max_attempts: args.p_max_attempts,
        time_limit_minutes: args.p_time_limit_minutes, attempts_used: 0 };
      const index = EXERCISES.findIndex(item => item.slug === args.p_slug);
      if (index >= 0) EXERCISES.splice(index, 1);
      EXERCISES.unshift(saved);
      return { data: saved.revision, error: null };
    }
    case "delete_exercise": {
      const index = EXERCISES.findIndex(item => item.slug === args.p_slug);
      if (index >= 0) EXERCISES.splice(index, 1);
      return { data: null, error: null };
    }
    case "save_class":
      return { data: null, error: null };
    case "save_my_student_class_profile": {
      const classroom = CLASSES.find(item => item.id === args.p_class_id);
      const profile = { full_name: args.p_full_name, class_name: classroom?.name ?? "IELTS A", class_id: args.p_class_id };
      profiles.set(session.user.email, profile);
      return { data: profile, error: null };
    }
    case "list_active_classes":
      return { data: CLASSES, error: null };
    case "grant_teacher":
      return { data: true, error: null };
    case "list_teachers":
      return { data: [{ email: "giaovien@demo.vn" }, { email: "co.mai@demo.vn" }], error: null };
    case "list_teacher_classes":
      return { data: [
        { id: "cls-ielts-a", name: "IELTS A", student_count: 24, archived: false, revision: 1 },
        { id: "cls-ielts-b", name: "IELTS B", student_count: 19, archived: false, revision: 1 },
        { id: "cls-ielts-c", name: "IELTS C", student_count: 0, archived: true, revision: 1 }
      ], error: null };
    case "list_class_students":
      return { data: [
        { full_name: "Trần Thị Hồng", email: "hocsinh@demo.vn" },
        { full_name: "Nguyễn Văn Bình", email: "binh@demo.vn" },
        { full_name: "Lê Thị Cẩm", email: "cam@demo.vn" }
      ], error: null };
    default:
      return { data: null, error: { code: "PGRST202", message: "No preview data for " + name } };
  }
}

function rpcBuilder(name, args = {}) {
  const query = {
    abortSignal: () => query,
    then: (resolve, reject) => Promise.resolve(resolveRpc(name, args)).then(resolve, reject)
  };
  return query;
}

function tableBuilder(table) {
  const filters = {};
  let single = false;
  const query = {
    select: () => query,
    insert: () => query,
    order: () => query,
    range: () => query,
    gte: () => query,
    lt: () => query,
    abortSignal: () => query,
    eq: (column, value) => { filters[column] = value; return query; },
    maybeSingle: () => { single = true; return query; },
    single: () => { single = true; return query; },
    then: (resolve, reject) => Promise.resolve(resolveTable(table, filters, single)).then(resolve, reject)
  };
  return query;
}

export const backend = {
  problem: "",
  client: {
    auth,
    rpc: rpcBuilder,
    from: tableBuilder,
    storage: {
      from: () => ({
        upload: async () => ({ data: { path: "preview" }, error: null }),
        getPublicUrl: () => ({ data: { publicUrl: "./audio/listening/business-01.wav" } })
      })
    }
  }
};
