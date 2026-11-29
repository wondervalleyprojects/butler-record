#!/usr/bin/env python3
"""archive_kit.reader — writes archive/index.html: the reader over your archive.

One self-contained static file. It opens straight from disk (file://) with no
server, no framework, no CDN, no network. All the archive's data is embedded
inline (a browser opened from disk can't fetch a sibling file), media is
referenced by relative path, and the ONLY absolute URL anywhere in the document
is the single quiet passage line at the foot of the contact-sheet page.

Views: Timeline · Media · Search · Contact sheet (· Reading, if you invited it).
Every item carries its provenance line — honesty about where memory came from
is the house style even on your own laptop.
"""
from __future__ import annotations

import json
from html import escape

from .core import Archive

# The doorway passage — appears EXACTLY ONCE, at the foot of the contact sheet
# (ruling f). Honest and quiet. Delete this line and you still have the whole
# gift; that's the contract.
PASSAGE_URL = "https://wondervalleyusa.com"
PASSAGE_TEXT = ("A place can keep its memory this same way — consented, "
                "readable, yours to burn. If you ever want to see one that does: ")


def _embed(data) -> str:
    """JSON safe to drop inside a <script> tag."""
    return json.dumps(data, ensure_ascii=False).replace("</", "<\\/")


def build(archive: Archive, life: dict, manifest: dict, *,
          archaeologist: bool = False) -> str:
    docs = archive.load_docs()
    graph = archive.load_graph()
    reading = None
    reading_path = archive.root / "_reading.json"
    if archaeologist and reading_path.exists():
        try:
            reading = json.loads(reading_path.read_text())
        except (json.JSONDecodeError, OSError):
            reading = None

    title = escape(f"{manifest.get('source_platform', 'your').capitalize()} archive")
    # Sentinel-token replacement (not str.format) because the embedded CSS and
    # JS are full of literal { } braces.
    repl = {
        "%TITLE%": title,
        "%CSS%": _CSS,
        "%PASSAGE_HTML%": _passage_html(),
        "%DOCS_JSON%": _embed(docs),
        "%STATS_JSON%": _embed(life),
        # username-only: keep the embedded HTML free of external URLs (the graph
        # hrefs live in graph.json on disk; the reader only needs the names).
        "%GRAPH_JSON%": _embed({
            "following": [{"username": e.get("username")} for e in graph.get("following", [])],
            "followers": [{"username": e.get("username")} for e in graph.get("followers", [])],
            "mutuals": [{"username": e.get("username")} for e in graph.get("mutuals", [])]}),
        "%MANIFEST_JSON%": _embed(manifest),
        "%READING_JSON%": _embed(reading),
        "%JS%": _JS,
    }
    html = _PAGE
    for k, v in repl.items():
        html = html.replace(k, v)
    out = archive.root / "index.html"
    out.write_text(html)
    return str(out)


def _passage_html() -> str:
    # Rendered as an anchor so it's honest about being a link, but it is the
    # ONLY absolute URL anywhere in the document (the href), it appears exactly
    # once, and it is never auto-loaded.
    return (f'<p class="passage">{escape(PASSAGE_TEXT)}'
            f'<a href="{PASSAGE_URL}">wondervalleyusa.com</a></p>')


_CSS = """
:root{--bg:#faf9f6;--fg:#1c1a17;--muted:#6b665e;--card:#fff;--line:#e6e2da;
  --accent:#8a6d3b;--bar:#c9b18a}
@media (prefers-color-scheme:dark){:root{--bg:#14130f;--fg:#ece7dd;
  --muted:#9a938a;--card:#1e1c17;--line:#2c2a24;--accent:#d0b483;--bar:#7a6540}}
*{box-sizing:border-box}
body{margin:0;font:16px/1.55 -apple-system,BlinkMacSystemFont,"Segoe UI",Helvetica,Arial,sans-serif;
  background:var(--bg);color:var(--fg)}
header{padding:28px 20px 10px;max-width:900px;margin:0 auto}
h1{font-size:1.5rem;margin:0 0 4px;font-weight:650}
.sub{color:var(--muted);font-size:.9rem}
nav{position:sticky;top:0;background:var(--bg);border-bottom:1px solid var(--line);
  z-index:5;padding:0 20px}
nav .inner{max-width:900px;margin:0 auto;display:flex;gap:4px;flex-wrap:wrap}
nav button{background:none;border:none;color:var(--muted);font:inherit;font-size:.92rem;
  padding:12px 12px;cursor:pointer;border-bottom:2px solid transparent}
nav button.on{color:var(--fg);border-bottom-color:var(--accent)}
main{max-width:900px;margin:0 auto;padding:20px}
.view{display:none}.view.on{display:block}
.item{background:var(--card);border:1px solid var(--line);border-radius:10px;
  padding:14px 16px;margin:0 0 12px}
.item .when{color:var(--muted);font-size:.82rem}
.item .kind{display:inline-block;font-size:.7rem;letter-spacing:.05em;text-transform:uppercase;
  color:var(--accent);margin-right:8px}
.item .text{margin:6px 0 0;white-space:pre-wrap}
.item .prov{color:var(--muted);font-size:.72rem;margin-top:8px;border-top:1px dotted var(--line);
  padding-top:6px}
.item img{max-width:100%;border-radius:8px;margin-top:8px;display:block}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(140px,1fr));gap:8px}
.grid a{display:block;aspect-ratio:1;overflow:hidden;border-radius:8px;background:var(--card);
  border:1px solid var(--line)}
.grid img{width:100%;height:100%;object-fit:cover}
.year{margin:22px 0 8px;font-weight:650;font-size:1.1rem;border-bottom:1px solid var(--line);
  padding-bottom:4px}
.month{color:var(--muted);font-size:.8rem;margin:14px 0 6px;text-transform:uppercase;letter-spacing:.05em}
input[type=search]{width:100%;padding:12px 14px;font:inherit;border:1px solid var(--line);
  border-radius:10px;background:var(--card);color:var(--fg)}
.tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px;margin:0 0 20px}
.tile{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:16px}
.tile .n{font-size:1.7rem;font-weight:700}
.tile .l{color:var(--muted);font-size:.82rem;margin-top:2px}
.tile .d{color:var(--muted);font-size:.72rem;margin-top:6px}
.spark{display:flex;align-items:flex-end;gap:3px;height:60px;margin-top:8px}
.spark .b{flex:1;background:var(--bar);border-radius:2px 2px 0 0;min-height:2px}
.words{display:flex;flex-wrap:wrap;gap:6px}
.words span{background:var(--card);border:1px solid var(--line);border-radius:999px;
  padding:3px 10px;font-size:.85rem}
.words b{color:var(--accent)}
.note{color:var(--muted);font-size:.78rem;margin:4px 0 0;font-style:italic}
.passage{margin:34px 0 0;padding-top:16px;border-top:1px solid var(--line);
  color:var(--muted);font-size:.85rem}
.passage a{color:var(--accent)}
.reading{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:18px;
  white-space:pre-wrap}
.reading .label{color:var(--accent);font-size:.75rem;text-transform:uppercase;letter-spacing:.06em;
  margin-bottom:10px}
"""

_JS = r"""
const DOCS = window.__DOCS__, LIFE = window.__LIFE__, GRAPH = window.__GRAPH__,
      READING = window.__READING__;
const $ = s => document.querySelector(s);
const el = (t,c,txt)=>{const e=document.createElement(t);if(c)e.className=c;
  if(txt!=null)e.textContent=txt;return e;};
const esc = s => (s==null?'':String(s));

function dtLabel(iso){ if(!iso) return 'undated';
  const d=new Date(iso); if(isNaN(d)) return 'undated';
  return d.toLocaleDateString(undefined,{year:'numeric',month:'long',day:'numeric'}); }

function itemCard(doc){
  const c=el('div','item');
  const h=el('div');
  h.appendChild(el('span','kind',doc.kind));
  h.appendChild(el('span','when', doc.iso? dtLabel(doc.iso):'undated'));
  c.appendChild(h);
  if(doc.text){ c.appendChild(el('p','text',doc.text)); }
  (doc.media||[]).forEach(m=>{
    if(/\.(jpg|jpeg|png|gif|webp|heic)$/i.test(m)){
      const im=el('img'); im.loading='lazy'; im.src=m; im.alt=''; c.appendChild(im);
    }
  });
  if(doc.provenance){ c.appendChild(el('div','prov',doc.provenance)); }
  return c;
}

function renderTimeline(){
  const root=$('#v-timeline'); root.innerHTML='';
  const dated=DOCS.filter(d=>d.iso).slice().reverse();
  const undated=DOCS.filter(d=>!d.iso);
  let curY=null,curM=null,ycont=null;
  dated.forEach(d=>{
    const dt=new Date(d.iso); const y=dt.getFullYear();
    const m=dt.toLocaleDateString(undefined,{month:'long',year:'numeric'});
    if(y!==curY){ curY=y; root.appendChild(el('div','year',String(y))); curM=null; }
    if(m!==curM){ curM=m; root.appendChild(el('div','month',m)); }
    root.appendChild(itemCard(d));
  });
  if(undated.length){ root.appendChild(el('div','year','undated'));
    undated.forEach(d=>root.appendChild(itemCard(d))); }
  if(!DOCS.length) root.appendChild(el('p','note','This archive has no items.'));
}

function renderMedia(){
  const root=$('#v-media'); root.innerHTML='';
  const grid=el('div','grid'); let n=0;
  DOCS.forEach(d=>(d.media||[]).forEach(m=>{
    if(/\.(jpg|jpeg|png|gif|webp|heic)$/i.test(m)){
      const a=el('a'); a.href=m;
      const im=el('img'); im.loading='lazy'; im.src=m; im.alt=''; a.appendChild(im);
      grid.appendChild(a); n++;
    }
  }));
  if(!n) root.appendChild(el('p','note','No images in this archive.'));
  else root.appendChild(grid);
}

function renderSearch(){
  const root=$('#v-search'); root.innerHTML='';
  const box=el('input'); box.type='search';
  box.placeholder='search everything you ever wrote…';
  const out=el('div'); out.style.marginTop='14px';
  root.appendChild(box); root.appendChild(out);
  function run(){
    const q=box.value.trim().toLowerCase(); out.innerHTML='';
    if(!q){ out.appendChild(el('p','note','Type to search your own words.')); return; }
    const hits=DOCS.filter(d=>(d.text||'').toLowerCase().includes(q));
    out.appendChild(el('p','note', hits.length+' match'+(hits.length===1?'':'es')));
    hits.slice(0,300).forEach(d=>out.appendChild(itemCard(d)));
  }
  box.addEventListener('input',run); run();
}

function tile(n,label,detail){ const t=el('div','tile');
  t.appendChild(el('div','n',String(n)));
  t.appendChild(el('div','l',label));
  if(detail) t.appendChild(el('div','d',detail));
  return t; }

function renderContact(){
  const root=$('#v-contact'); root.innerHTML='';
  const L=LIFE;
  const tiles=el('div','tiles');
  tiles.appendChild(tile(L.total_items,'things you shared'));
  if(L.first) tiles.appendChild(tile(dtLabel(L.first),'your first',null));
  if(L.last) tiles.appendChild(tile(dtLabel(L.last),'your most recent',null));
  if(L.longest_streak) tiles.appendChild(tile(L.longest_streak.days+' days',
    'longest daily streak', dtLabel(L.longest_streak.from)+' → '+dtLabel(L.longest_streak.to)));
  if(L.longest_silence) tiles.appendChild(tile(L.longest_silence.days+' days',
    'longest silence', dtLabel(L.longest_silence.from)+' → '+dtLabel(L.longest_silence.to)));
  if(L.people) tiles.appendChild(tile(L.people.mutuals,'people who follow you back',
    L.people.following+' following · '+L.people.followers+' followers'));
  root.appendChild(tiles);

  if(L.per_year && L.per_year.length){
    root.appendChild(el('h3',null,'How much, each year'));
    const max=Math.max(...L.per_year.map(y=>y.count),1);
    const spark=el('div','spark');
    L.per_year.forEach(y=>{ const b=el('div','b');
      b.style.height=Math.round(100*y.count/max)+'%'; b.title=y.year+': '+y.count;
      spark.appendChild(b); });
    root.appendChild(spark);
    const labels=el('div'); labels.className='note';
    labels.textContent=L.per_year[0].year+' – '+L.per_year[L.per_year.length-1].year;
    root.appendChild(labels);
  }

  if(L.top_words && L.top_words.length){
    root.appendChild(el('h3',null,'The words you used most'));
    const w=el('div','words');
    L.top_words.forEach(x=>{ const s=el('span'); s.append(x.word+' ');
      const b=el('b',null,String(x.count)); s.appendChild(b); w.appendChild(s); });
    root.appendChild(w);
  }

  if(L.places_typed && L.places_typed.length){
    root.appendChild(el('h3',null,'Names you typed'));
    const w=el('div','words');
    L.places_typed.forEach(x=>{ const s=el('span'); s.append(x.name+' ');
      s.appendChild(el('b',null,String(x.count))); w.appendChild(s); });
    root.appendChild(w);
    root.appendChild(el('p','note',
      'This is a naive scan for Capitalized Words — it catches places, people, and brands alike. It is counting, not knowing.'));
  }

  // every number above is arithmetic you could redo yourself
  root.appendChild(el('p','note',
    'Every number here is plain counting over your own files. Nothing was inferred.'));

  // the single passage — injected verbatim from the server-rendered node
  const passage=document.getElementById('passage-src');
  if(passage) root.appendChild(passage);
}

function renderReading(){
  const root=$('#v-reading'); if(!root) return; root.innerHTML='';
  if(!READING){ root.appendChild(el('p','note','No reading was generated.')); return; }
  const box=el('div','reading');
  box.appendChild(el('div','label', READING.label||'A machine’s reading, invited by you'));
  box.appendChild(document.createTextNode(READING.text||''));
  root.appendChild(box);
  root.appendChild(el('p','note',
    'Generated by '+(READING.provider||'a model')+' from your stats and manifest only — never your media. It is a reading, not a fact about you.'));
}

const VIEWS={timeline:renderTimeline,media:renderMedia,search:renderSearch,
  contact:renderContact,reading:renderReading};
function show(name){
  document.querySelectorAll('.view').forEach(v=>v.classList.remove('on'));
  document.querySelectorAll('nav button').forEach(b=>b.classList.remove('on'));
  const v=document.getElementById('v-'+name); if(v){v.classList.add('on');}
  const b=document.getElementById('nav-'+name); if(b){b.classList.add('on');}
  (VIEWS[name]||function(){})();
}
window.addEventListener('DOMContentLoaded',()=>{
  document.querySelectorAll('nav button').forEach(b=>{
    b.addEventListener('click',()=>show(b.dataset.view));
  });
  show('timeline');
});
"""

_PAGE = """<!doctype html>
<html lang="en"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>%TITLE%</title>
<style>%CSS%</style>
</head><body>
<header>
  <h1>%TITLE%</h1>
  <div class="sub" id="sub"></div>
</header>
<nav><div class="inner">
  <button id="nav-timeline" data-view="timeline" class="on">Timeline</button>
  <button id="nav-media" data-view="media">Media</button>
  <button id="nav-search" data-view="search">Search</button>
  <button id="nav-contact" data-view="contact">Contact sheet</button>
  <button id="nav-reading" data-view="reading" hidden>Reading</button>
</div></nav>
<main>
  <section id="v-timeline" class="view on"></section>
  <section id="v-media" class="view"></section>
  <section id="v-search" class="view"></section>
  <section id="v-contact" class="view"></section>
  <section id="v-reading" class="view"></section>
</main>
<!-- the passage node lives here, server-rendered exactly once; JS moves it
     into the contact sheet. It is the only absolute URL in this document. -->
<div hidden><div id="passage-src">%PASSAGE_HTML%</div></div>
<script>
window.__DOCS__ = %DOCS_JSON%;
window.__LIFE__ = %STATS_JSON%;
window.__GRAPH__ = %GRAPH_JSON%;
window.__MANIFEST__ = %MANIFEST_JSON%;
window.__READING__ = %READING_JSON%;
</script>
<script>
document.getElementById('sub').textContent =
  (window.__MANIFEST__.provenance || '');
if(window.__READING__){ var rb=document.getElementById('nav-reading'); if(rb) rb.hidden=false; }
%JS%
</script>
</body></html>
"""
