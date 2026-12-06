import { escapeHtml, resultText } from "./ui.js";
import { UNITS, LISTENING_EXERCISES } from "./exercises.js";
import { READING_LESSON } from "./reading-lesson.js";

/** Footer for a card: a Done tag and Redo once the student has done it. `results` maps a route to its latest result. */
function cardAction(route, label, results){
  const done = results.get(route);
  if (!done) return '<div class="card-footer"><a class="btn block" href="#'+escapeHtml(route)+'">'+label+'</a></div>';
  return '<div><span class="tag done">Done &middot; '+escapeHtml(resultText(done))+'</span></div>'+
    '<div class="card-footer">'+(done.can_redo ? '<a class="btn block" href="#'+escapeHtml(route)+'">Redo</a>' :
      '<a class="btn secondary block" href="#results">See result</a>')+'</div>';
}

export function renderExerciseCards(app, kind, shared = [], results = new Map()){
  const unitProgress = u => {
    const done = u.words.filter(w => results.has("word-" + u.id + "-" + w.slug)).length;
    return done ? '<div><span class="tag done">'+done+' of '+u.words.length+' words done</span></div>' : "";
  };
  var unitCards = !kind || kind === "vocabulary" ? UNITS.map(function(u){
    var tags = u.words.slice(0,5).map(function(w){ return '<span class="tag">'+escapeHtml(w.word)+'</span>'; }).join("");
    return (
      '<div class="card unit-card">'+
        '<div class="unit-kicker">Barron&#8217;s Essential Words for the IELTS</div>'+
        '<h3>Unit '+u.number+': '+escapeHtml(u.theme)+'</h3>'+
        '<div class="muted">'+u.words.length+' words &middot; Word to Sentence</div>'+
        '<div class="word-tags">'+tags+'</div>'+
        unitProgress(u)+
        '<div class="card-footer"><a class="btn block" href="#unit-'+u.id+'">Open unit</a></div>'+
      '</div>'
    );
  }).join("") : "";

  var listeningCards = !kind || kind === "listening" ? LISTENING_EXERCISES.map(function(e){
    return (
      '<div class="card listening-card">'+
        '<div class="unit-kicker">IELTS Listening</div>'+
        '<h3>'+escapeHtml(e.title)+'</h3>'+
        '<div class="muted">1 question</div>'+
        cardAction("listening-"+e.slug, "Start Exercise", results)+
      '</div>'
    );
  }).join("") : "";

  const readingCard = !kind || kind === "reading" ?
      '<div class="card reading-card">'+
        '<div class="unit-kicker">IELTS Reading</div><h3>'+escapeHtml(READING_LESSON.title)+'</h3>'+
        '<div class="muted">1 passage &middot; '+READING_LESSON.questions.length+' multiple-choice questions</div>'+
        cardAction("reading-"+READING_LESSON.id, "Open Reading", results)+
      '</div>' : "";
  const sharedCards = shared.filter(exercise => !kind || exercise.kind === kind).map(exercise =>
    '<div class="card"><div class="unit-kicker">IELTS '+escapeHtml(exercise.kind)+'</div>'+
      '<h3>'+escapeHtml(exercise.title)+'</h3>'+
      cardAction("exercise-"+exercise.slug, "Open exercise", results)+'</div>'
  ).join("");

  const cards = sharedCards + unitCards + readingCard + listeningCards;
  app.innerHTML = cards ? '<div class="grid">'+cards+'</div>' :
    '<div class="banner neutral">Open an exercise link from your teacher to see it here.</div>';
}

export function renderUnit(app, unit){
  var wordCards = unit.words.map(function(w){
    return (
      '<div class="card word-card" data-word="'+unit.id+'-'+w.slug+'" tabindex="0" role="button" '+
           'aria-label="Practice '+escapeHtml(w.word)+'">'+
        '<div class="headword">'+escapeHtml(w.word)+'</div>'+
        '<div class="pos">'+escapeHtml(w.pos)+'</div>'+
        '<div class="def">'+escapeHtml(w.def)+'</div>'+
        '<div class="card-footer"><span class="btn secondary small">Practice &rarr;</span></div>'+
      '</div>'
    );
  }).join("");

  app.innerHTML =
    '<div class="crumbs"><a href="#home">Barron’s</a><span>&rsaquo;</span><b>Unit '+unit.number+' · '+escapeHtml(unit.theme)+'</b></div>'+
    '<div class="hero">'+
      '<h1>Unit '+unit.number+': '+escapeHtml(unit.theme)+'</h1>'+
      '<p>Choose a word below to start its Word to Sentence exercise.</p>'+
    '</div>'+
    '<div class="grid">'+wordCards+'</div>';

  app.querySelectorAll(".word-card").forEach(function(card){
    function go(){ location.hash = "#word-"+card.getAttribute("data-word"); }
    card.addEventListener("click", go);
    card.addEventListener("keydown", function(e){ if (e.key==="Enter" || e.key===" "){ e.preventDefault(); go(); } });
  });
}

/** Word practice for a teacher: the passage and prompts, without answer boxes or Submit. */
export function renderWordPreview(app, { unit, word }){
  const passage = word.sentences.map((sentence, index) =>
    index === word.mark ? "<mark>" + escapeHtml(sentence) + "</mark>" : escapeHtml(sentence)).join(" ");
  app.innerHTML =
    '<div class="crumbs"><a href="#home">Barron’s</a><span>&rsaquo;</span><a href="#unit-'+unit.id+'">Unit '+unit.number+'</a>'+
      '<span>&rsaquo;</span><b>'+escapeHtml(unit.theme)+'</b></div>'+
    '<div class="banner neutral" role="note" style="margin-bottom:22px;"><div><strong>Teacher view</strong>Students write one sentence for each prompt and submit their log.</div></div>'+
    '<div class="hero"><h1>Word to Sentence</h1><p>The marked sentence shows how <b>'+escapeHtml(word.word)+'</b> is used.</p></div>'+
    '<div class="pill" style="margin-bottom:18px;">'+escapeHtml(word.word)+' <span class="muted">&middot; '+escapeHtml(word.pos)+'</span></div>'+
    '<div class="passage">'+passage+'</div>'+
    '<h2 class="word-prompts-title">Prompts</h2>'+
    '<ol class="word-prompts">'+word.prompts.map(prompt => '<li>'+escapeHtml(prompt)+'</li>').join("")+'</ol>';
}

export function renderNotFound(app){
  app.innerHTML =
    '<div class="banner neutral"><div><strong>Page not found</strong>That link doesn’t match an exercise. <a href="#home">Go back home</a>.</div></div>';
}
