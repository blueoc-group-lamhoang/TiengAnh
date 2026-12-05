import { escapeHtml } from "./ui.js";
import { UNITS } from "./exercises.js";
import { backend } from "./backend.js";

export function renderHome(app){
  var unitCards = UNITS.map(function(u){
    var tags = u.words.slice(0,5).map(function(w){ return '<span class="tag">'+escapeHtml(w.word)+'</span>'; }).join("");
    return (
      '<div class="card unit-card">'+
        '<div class="unit-kicker">Barron’s Essential Words for the IELTS</div>'+
        '<h3>Unit '+u.number+': '+escapeHtml(u.theme)+'</h3>'+
        '<div class="muted">'+u.words.length+' words &middot; Word to Sentence</div>'+
        '<div class="word-tags">'+tags+'</div>'+
        '<div class="card-footer"><a class="btn block" href="#unit-'+u.id+'">Open unit</a></div>'+
      '</div>'
    );
  }).join("");

  app.innerHTML =
    (backend.problem ? '<div class="banner bad" role="status" style="margin-bottom:22px;"><div><strong>Online submissions are unavailable</strong>'+escapeHtml(backend.problem)+'</div></div>' : '')+
    '<div class="hero">'+
      '<h1>Word to Sentence exercises</h1>'+
      '<p>Pick a unit from Barron’s Essential Words for the IELTS, choose a word, read the passage it appears in, then write your own sentences for your teacher’s log.</p>'+
    '</div>'+
    '<div class="grid">'+unitCards+'</div>';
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

export function renderNotFound(app){
  app.innerHTML =
    '<div class="banner neutral"><div><strong>Page not found</strong>That link doesn’t match an exercise. <a href="#home">Go back home</a>.</div></div>';
}
