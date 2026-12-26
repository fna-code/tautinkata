import { keepBest, longDate, pickAnother, shareText, statistics, streak } from "./catatan.js";
import { drawPicture } from "./gambar.js";
import { Board, Graph, HARD_GUESSES, HINT_AFTER, MOST_GUESSES, dailyNumber, unpack } from "./graf.js";
import { count, signals } from "./hitung.js";
import { arrange, bend, drag, poolHeight } from "./tata.js";

const $ = (id) => document.getElementById(id);
const STORE = "tautan:v1"; // from before the game was renamed, kept so nobody loses their progress
const saved = (() => {
  let old = null;
  try {
    old = JSON.parse(localStorage.getItem(STORE));
  } catch {
    // Damaged or blocked storage: start afresh.
  }
  // practice.number is from when practice puzzles came in order; a game that was going on then can still be finished.
  return { daily: old?.daily ?? {}, practice: old?.practice?.play ? { puzzle: old.practice.puzzle ?? old.practice.number, play: old.practice.play } : {}, history: { ...old?.history }, results: { daily: { ...old?.results?.daily } }, seenHelp: old?.seenHelp ?? false, counted: old?.counted ?? false, settings: { theme: "light", hard: false, ...old?.settings } };
})();
if (!["light", "dark", "device"].includes(saved.settings.theme)) saved.settings.theme = "light";
const save = () => {
  try {
    localStorage.setItem(STORE, JSON.stringify(saved));
  } catch {
    // Private browsing: the game still works, it just isn't remembered.
  }
};

let puzzles, graph, board, play, current, mode = "daily";
let selected = null;

// What the pool shows: each word's button, size and present position, and the lines between them.
const shown = new Map(); // id: { node, w, h, x, y, pinned }
let paths = [];
let pool = { width: 0, least: 0, used: 0 };
let frame = 0;

const element = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};
const bold = (text) => element("b", { textContent: text });
const strength = (score) => (score >= 75 ? "sangat kuat" : score >= 60 ? "kuat" : score >= 48 ? "cukup kuat" : "tipis");
const calm = () => document.hidden || matchMedia("(prefers-reduced-motion: reduce)").matches;
const most = () => (play.hard ? HARD_GUESSES : MOST_GUESSES);
const out = () => play.guesses >= most();
const label = (id) => board.words.find((w) => w.id === id).label;

function say(...parts) {
  $("pesan").replaceChildren(...parts);
}

// "a, b, dan c"
function list(items) {
  return items.flatMap((item, i) => {
    if (i === 0) return [item];
    if (i < items.length - 1) return [", ", item];
    return [items.length > 2 ? ", dan " : " dan ", item];
  });
}

const today = () => {
  const d = new Date();
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, "0")).join("-");
};

/* Puzzles */

function pickPuzzle() {
  if (mode === "daily") {
    const number = dailyNumber(puzzles.mulai, new Date());
    return { puzzle: puzzles.harian[number % puzzles.harian.length], name: `Harian ${number + 1}` };
  }
  // Only the puzzle being played is remembered, so it survives a reload. Which ones came before isn't.
  if (!puzzles.latihan[saved.practice.puzzle]) saved.practice = { puzzle: pickAnother(puzzles.latihan.length) };
  return { puzzle: puzzles.latihan[saved.practice.puzzle], name: "Latihan" };
}

function open(next) {
  mode = next;
  $("harian").setAttribute("aria-pressed", mode === "daily");
  $("latihan").setAttribute("aria-pressed", mode === "practice");
  current = pickPuzzle(); // kept, so a game that runs past midnight stays the same
  const { puzzle, name } = current;
  const [start, goal, fewest] = puzzle;

  const fresh = { pair: `${start} ${goal}`, words: [], guesses: 0, hints: 0, hinted: [] };
  if (mode === "daily") {
    const day = today();
    if (saved.daily[day]?.pair !== fresh.pair) saved.daily = { [day]: fresh };
    play = saved.daily[day];
  } else {
    if (saved.practice.play?.pair !== fresh.pair) saved.practice.play = fresh;
    play = saved.practice.play;
  }
  if (!Array.isArray(play.words)) Object.assign(play, fresh);
  play.hard = play.guesses ? !!play.hard : saved.settings.hard; // a game keeps the mode it began with
  play.words = play.words.slice(0, most());
  play.guesses = Math.min(most(), Math.max(Number(play.guesses) || 0, play.words.length));

  const day = new Intl.DateTimeFormat("id", { weekday: "long", day: "numeric", month: "long" }).format(new Date());
  $("judul").textContent = `${name}${mode === "daily" ? `, ${day}` : ""}. Bisa selesai dengan ${fewest} kata.`;

  board = new Board(graph, graph.find(start), graph.find(goal));
  for (const word of play.words) board.add(word);
  recordResult(); // of a game finished before results were kept
  save();
  selected = null;
  for (const { node } of shown.values()) node.remove();
  shown.clear();
  pool.used = 0;
  $("kata").value = "";
  if (board.route()) say("Teka-teki ini sudah tersambung.");
  else if (out()) say("Tebakan habis.");
  else if (play.words.length) say("Lanjutkan dari kata terakhirmu.");
  else say("Kata apa yang berhubungan dengan ", bold(start), " atau ", bold(goal), "?");
  draw();
}

/* Playing */

function add(text) {
  if (!text.trim() || out()) return;
  if (/\s/.test(text.trim())) return say("Satu kata saja, tanpa spasi.");
  const wasJoined = Boolean(board.route());
  const result = board.add(text);
  const typed = text.trim().toLowerCase();
  if (result.type === "unknown") return say(bold(typed), " tidak ada di daftar kata. Coba bentuk bakunya atau kata lain.");
  $("kata").value = "";
  if (result.type === "repeated") return say(bold(result.word.label), " sudah ada di kotak.");
  if (result.type === "root") {
    return say(bold(result.word.label), " satu akar dengan ", ...list(result.family.map((w) => bold(w.label))), ". Paling banyak dua kata dari satu akar.");
  }

  play.guesses++;
  const joined = board.route();
  count(signals(saved, play, mode, wasJoined, Boolean(joined)));
  recordResult();
  remember();
  selected = null;
  if (joined && !wasJoined) say("Tersambung!");
  else if (result.links.length) {
    const shown = result.links.slice(0, 3).flatMap((l, i) => [i ? "; " : "", bold(l.word.label), ` (${strength(l.score)})`]);
    const more = result.links.length > 3 ? ` dan ${result.links.length - 3} kata lain` : "";
    say(bold(result.word.label), " bertaut dengan ", ...shown, more, ".");
  } else if (result.near) {
    say(bold(result.word.label), " belum bertaut, tapi hampir kena ", bold(result.near.word.label), ".");
  } else say(bold(result.word.label), " tidak bertaut dengan kata mana pun di kotak.");
  if (play.guesses === HINT_AFTER && !play.hard && !joined) $("pesan").append(" Petunjuk sudah terbuka.");
  if (out() && !joined) $("pesan").append(" Tebakan habis.");
  draw();
  if (out() || (joined && !wasJoined)) showResult();
  else {
    const { node } = shown.get(result.word.id);
    node.style.scrollMarginBlock = `16px ${$("dok").offsetHeight + 16}px`; // clear of the typing area
    node.scrollIntoView({ block: "nearest", behavior: calm() ? "auto" : "smooth" });
  }
}

// The day a daily puzzle was opened is the day it counts for, even past midnight.
function recordResult() {
  const route = board.route();
  if (mode === "practice" || (!route && !out())) return;
  const result = { used: route ? route.length - 2 : 0, fewest: current.puzzle[2], guesses: play.guesses, hints: play.hints, hard: play.hard };
  const day = Object.keys(saved.daily)[0];
  keepBest(saved.results.daily, day, result);
  if (route) saved.history[day] = Math.min(result.used, saved.history[day] ?? Infinity);
}

/* Sharing */

const outcome = () => {
  const route = board.route();
  return { name: current.name, day: mode === "daily" ? Object.keys(saved.daily)[0] : null, used: route ? route.length - 2 : 0, fewest: current.puzzle[2], guesses: play.guesses, hints: play.hints, hard: play.hard };
};
const address = document.querySelector('meta[property="og:url"]')?.content ?? location.origin + location.pathname;
let logo; // read once, the first time something is shared
let picture = null; // a PNG file, made before a button is pressed, since browsers only allow sharing right after a press
const sharesFiles = () => matchMedia("(pointer: coarse)").matches && Boolean(navigator.canShare?.({ files: [picture] }));

async function makePicture() {
  const { name, day, used, fewest, guesses, hints, hard } = outcome();
  const hide = $("bagi-tutup").checked;
  const top = board.strongest(board.links());
  logo ??= fetch("logo.svg").then((r) => r.text()).then((text) => new DOMParser().parseFromString(text, "image/svg+xml"));
  const canvas = document.createElement("canvas");
  drawPicture(canvas, {
    logo: await logo, name, hide, width: pool.width, height: pool.used,
    date: day ? longDate(day) : "",
    words: [...shown].map(([id, { node, goal, w, h, t }]) => ({ id, label: label(id), ...goal, w, h, t, size: parseFloat(getComputedStyle(node).fontSize), end: node.classList.contains("end"), route: node.classList.contains("route") })),
    lines: paths,
    title: used ? `Tersambung dengan ${used} kata` : "Belum tersambung",
    notes: [
      `${used && used <= fewest ? "Jalur terpendek. " : ""}${guesses} tebakan${hints ? `, ${hints} petunjuk` : ""}${hard ? ", mode sulit" : ""}.`,
      ...(top && !hide ? [`Tautan terkuat: ${label(top.a)} dan ${label(top.b)}, ${Math.max(1, Math.round(top.score))}%`] : []),
    ],
    address: address.replace(/^https?:\/\/|\/$/g, ""),
  });
  const blob = await new Promise((done) => canvas.toBlob(done, "image/png"));
  picture = new File([blob], `tautin-kata-${name.toLowerCase().replace(" ", "-")}.png`, { type: "image/png" });
  URL.revokeObjectURL($("bagi-gambar").src);
  $("bagi-gambar").src = URL.createObjectURL(picture);
}

// Nothing can be pressed while the picture is being made, so an uncovered one can't slip out just after the switch is turned on.
async function preparePicture() {
  const controls = document.querySelectorAll(".ways button, #bagi-tutup");
  for (const control of controls) control.disabled = true;
  picture = null;
  $("bagi-pesan").textContent = "";
  try {
    await makePicture();
    $("bagi-menu").hidden = !sharesFiles();
    $("bagi-cara").textContent = "WhatsApp dan X terbuka di tab baru dengan teks yang sudah terisi. Gambarnya ikut tersalin, tinggal tempel di sana.";
  } catch (error) {
    console.error(error);
    logo = undefined;
    $("bagi-menu").hidden = true;
    $("bagi-cara").textContent = "Gambar tidak bisa dibuat, tetapi teksnya tetap bisa dibagikan.";
  }
  for (const control of controls) control.disabled = control.id === "bagi-simpan" && !picture;
}

function openShare() {
  $("bagikan").showModal();
  preparePicture();
}

// The phone's own share menu, the only way to hand over the picture and the text together.
async function sharePicture() {
  try {
    await navigator.share({ files: [picture], text: shareText(outcome(), address) });
  } catch (error) {
    if (error.name !== "AbortError") $("bagi-pesan").textContent = "Menu berbagi tidak bisa dibuka. Simpan gambarnya, lalu lampirkan."; // AbortError: the player closed the menu
  }
}

// Opens WhatsApp or X in a new tab. Web addresses can only carry text, so the picture goes along on the clipboard.
async function sendTo(link) {
  const text = shareText(outcome(), address);
  let copied = false;
  try {
    const copying = navigator.clipboard.write([new ClipboardItem({ "image/png": picture })]).then(() => true);
    copied = await Promise.race([copying, new Promise((done) => setTimeout(done, 800, false))]); // browsers only allow a new tab soon after the press
  } catch {
    // Not every browser can copy a picture.
  }
  const url = link + encodeURIComponent(text);
  const tab = window.open(url, "_blank");
  if (tab) tab.opener = null;
  $("bagi-pesan").replaceChildren(
    copied ? "Gambar tersalin. Tempel di sebelah teksnya." : "Gambar tidak bisa disalin di sini. Simpan gambarnya, lalu lampirkan.",
    ...(tab ? [] : [" ", element("a", { href: url, target: "_blank", rel: "noopener", textContent: "Buka halamannya" })]),
  );
}

async function copyText() {
  try {
    await navigator.clipboard.writeText(shareText(outcome(), address));
    $("bagi-pesan").textContent = "Teks dan tautan tersalin.";
  } catch {
    $("bagi-pesan").textContent = "Teks tidak bisa disalin di peramban ini.";
  }
}

function savePicture() {
  element("a", { href: $("bagi-gambar").src, download: picture.name }).click();
  $("bagi-pesan").textContent = "Gambar disimpan.";
}

function showResult() {
  $("hasil").style.scrollMarginBottom = `${$("dok").offsetHeight + 16}px`; // clear of the typing area
  $("hasil").scrollIntoView({ block: "nearest", behavior: calm() ? "auto" : "smooth" });
}

function remember() {
  play.words = board.words.slice(2).map((w) => w.label);
  save();
}

function choose(id) {
  selected = selected === id ? null : id;
  if (selected === null) say("");
  else {
    const links = board.links().filter((l) => l.a === id || l.b === id).sort((x, y) => y.score - x.score);
    const others = links.map((l) => bold(label(l.a === id ? l.b : l.a)));
    say(bold(label(id)), ...(others.length ? [" bertaut dengan ", ...list(others), "."] : [" belum bertaut."]));
  }
  mark();
}

function hint() {
  if (play.hard || play.guesses < HINT_AFTER || out()) return;
  if (board.route()) return say("Kedua kata sudah tersambung.");
  const found = board.hint();
  if (!found) return say("Tidak ada petunjuk dari sini.");
  const { from, word } = found;
  play.hinted ??= [];
  if (!play.hinted.includes(word)) {
    play.hinted.push(word); // asking again for the same hint costs nothing
    play.hints++;
    save();
  }
  say("Dari ", bold(from.label), ", coba kata ", bold(`${word.length} huruf`), " yang diawali ", bold(word.slice(0, word.length > 5 ? 2 : 1)), ".");
}

/* Drawing */

// Puts the board's words and links in the pool. Call it whenever the words change.
function draw() {
  if (!pool.width) return; // not on screen yet, such as in a background tab; drawn once it has a size
  const links = board.links();
  const route = board.route(links) ?? [];
  const progress = board.progress(links);

  for (const [id, { node }] of shown) {
    if (board.words.some((w) => w.id === id)) continue;
    node.remove();
    shown.delete(id);
  }
  $("kolam").classList.toggle("full", board.words.length > 26);
  const words = board.words.map((word) => {
    let item = shown.get(word.id);
    if (!item) {
      item = { node: element("button", { type: "button", textContent: word.label, onclick: () => choose(word.id) }), fresh: true };
      makeMovable(item, word.id);
      shown.set(word.id, item);
      $("kolam").append(item.node);
    }
    const t = progress.get(word.id) ?? null;
    const looks = ["word", word === board.start || word === board.goal ? "end" : "", route.includes(word.id) ? "route" : "", t === null ? "loose" : ""];
    item.node.className = looks.filter(Boolean).join(" ");
    item.node.style.setProperty("--t", t ?? 0.5);
    item.t = t;
    item.w = item.node.offsetWidth;
    item.h = item.node.offsetHeight;
    return { id: word.id, w: item.w, h: item.h, t };
  });

  const strong = board.mainLinks(links);
  const least = Math.max(pool.used, poolHeight(words, pool.width, pool.least));
  const before = new Map([...shown].filter(([, i]) => !i.fresh).map(([id, i]) => [id, i.goal]));
  const { spots, height } = arrange(words, links.map((l) => ({ ...l, strong: strong.has(l) })), { width: pool.width, height: least }, before, new Set([...shown].filter(([, i]) => i.pinned).map(([id]) => id)));
  pool.used = height; // never shrinks during a game
  const boxes = new Map(words.map((w) => [w.id, { id: w.id, w: w.w, h: w.h, ...spots.get(w.id) }]));

  const onRoute = (l) => route.some((id, i) => (id === l.a && route[i + 1] === l.b) || (id === l.b && route[i + 1] === l.a));
  paths = links
    .map((l) => ({ ...l, route: onRoute(l), strong: strong.has(l) }))
    .sort((x, y) => x.route - y.route || x.strong - y.strong)
    .map((l) => {
      const node = document.createElementNS("http://www.w3.org/2000/svg", "path");
      const loose = !progress.has(l.a);
      const t = loose ? null : (progress.get(l.a) + progress.get(l.b)) / 2;
      if (!loose) node.style.setProperty("--t", t);
      return { ...l, t, loose, node, curve: curve(l, boxes) };
    });
  $("garis").replaceChildren(...paths.map((p) => p.node));
  $("kolam").style.height = `${height}px`;
  mark();
  move(spots);
  drawControls();
  drawStrongest(links, route.length > 0);
  drawResult(route);
}

const curve = (link, boxes) =>
  bend(boxes.get(link.a), boxes.get(link.b), [...boxes.values()].filter((b) => b.id !== link.a && b.id !== link.b), { width: pool.width, height: pool.used }).curve;

// Shows which word is chosen, without moving anything.
function mark() {
  for (const [id, { node }] of shown) node.setAttribute("aria-pressed", id === selected);
  for (const p of paths) {
    const dim = selected !== null && p.a !== selected && p.b !== selected;
    p.node.setAttribute("class", [p.route ? "route" : p.loose ? "loose" : p.strong ? "" : "extra", dim ? "dim" : ""].filter(Boolean).join(" "));
  }
}

// Puts every word and line where the numbers say.
function place() {
  for (const { node, x, y, w, h } of shown.values()) node.style.transform = `translate(${x - w / 2}px, ${y - h / 2}px)`;
  for (const { node, a, b, curve } of paths) {
    const [p, q] = [shown.get(a), shown.get(b)];
    node.setAttribute("d", `M${p.x} ${p.y}Q${(p.x + q.x) / 2 - (q.y - p.y) * curve} ${(p.y + q.y) / 2 + (q.x - p.x) * curve} ${q.x} ${q.y}`);
  }
}

// Lets the player drag a word. It stays where it is dropped; a press that hardly moves still counts as a tap.
function makeMovable(item, id) {
  const { node } = item;
  let grip = null;
  let dragged = false;
  let waiting = 0;
  const step = () => {
    waiting = 0;
    if (!grip) return;
    [item.x, item.y] = [grip.x, grip.y];
    const words = [...shown].map(([other, i]) => ({ id: other, w: i.w, h: i.h, p: i }));
    drag(words, paths, id, { width: pool.width, height: pool.used });
    place();
  };
  node.addEventListener("pointerdown", (event) => {
    dragged = false;
    if (event.button !== 0 || !event.isPrimary) return;
    node.setPointerCapture(event.pointerId); // from the start, or a quick flick leaves the word behind
    grip = { fromX: event.clientX, fromY: event.clientY, dx: item.x - event.clientX, dy: item.y - event.clientY, x: item.x, y: item.y };
  });
  node.addEventListener("pointermove", (event) => {
    if (!grip) return;
    if (!dragged) {
      if (Math.hypot(event.clientX - grip.fromX, event.clientY - grip.fromY) < 6) return;
      dragged = true;
      cancelAnimationFrame(frame); // take over from a glide that is still going
      node.classList.add("held");
    }
    grip.x = event.clientX + grip.dx;
    grip.y = event.clientY + grip.dy;
    waiting ||= requestAnimationFrame(step);
  });
  const drop = () => {
    if (!grip) return;
    if (dragged) {
      cancelAnimationFrame(waiting);
      step();
      node.classList.remove("held");
      item.pinned = true;
      const boxes = new Map([...shown].map(([other, i]) => [other, { id: other, w: i.w, h: i.h, x: i.x, y: i.y }]));
      for (const [other, i] of shown) {
        // the start or goal, if it was pushed aside, may not jump back under the dropped word
        if ((other === board.start.id || other === board.goal.id) && Math.hypot(i.x - i.goal.x, i.y - i.goal.y) > 1) i.pinned = true;
        i.goal = { x: i.x, y: i.y };
      }
      for (const path of paths) path.curve = curve(path, boxes); // lines go around words again
      place();
    }
    grip = null;
  };
  node.addEventListener("pointerup", drop);
  node.addEventListener("pointercancel", drop);
  // The click that ends a drag must not choose the word.
  node.addEventListener("click", (event) => dragged && event.detail && event.stopImmediatePropagation(), true);
}

// Glides the words to their new places, their lines with them. New words appear in place.
function move(spots) {
  cancelAnimationFrame(frame);
  const trips = [...shown].map(([id, item]) => {
    const to = spots.get(id);
    const from = item.fresh ? to : { x: item.x, y: item.y };
    if (item.fresh) item.node.classList.add("new");
    item.fresh = false;
    item.goal = to;
    return { item, from, to };
  });
  const begun = performance.now();
  const time = calm() ? 0 : 500;
  const step = (now) => {
    const done = time ? Math.min(1, Math.max(0, now - begun) / time) : 1;
    const ease = 1 - (1 - done) ** 4;
    for (const { item, from, to } of trips) {
      item.x = from.x + (to.x - from.x) * ease;
      item.y = from.y + (to.y - from.y) * ease;
    }
    place();
    if (done < 1) frame = requestAnimationFrame(step);
  };
  step(begun);
}

// The pool fills the room between the title and the typing area. Measured only when the width changes, so that a phone's keyboard doesn't shake it.
function measure() {
  const width = $("kolam").clientWidth;
  if (!width || width === pool.width) return false;
  const taken = document.querySelector("header").offsetHeight + $("terkuat").offsetHeight + Math.max(44, $("atas").offsetHeight) + $("dok").offsetHeight + 112; // with room for a longer message
  for (const item of shown.values()) {
    item.pinned = false;
    if (item.goal) item.goal.x *= width / pool.width;
  }
  pool = { width, least: Math.min(620, Math.max(340, innerHeight - taken)), used: 0 };
  return true;
}

function drawControls() {
  $("hitung").textContent = `Tebakan ${play.guesses}/${most()}${play.hard ? ", mode sulit" : ""}`;
  $("petunjuk").hidden = play.hard;
  $("petunjuk").disabled = play.guesses < HINT_AFTER || out();
  $("form").hidden = out();
  for (const id of ["kata", "tambah"]) $(id).disabled = false;
  $("kata").placeholder = "Ketik satu kata";
  for (const id of ["ulang", "lewati"]) $(id).hidden = mode === "daily";
}

// How close the start's side and the goal's side are, or the strongest link of the finished bridge. Before the first guess, the page's own line about the game.
const welcome = [...$("terkuat").childNodes];
function drawStrongest(links, joined) {
  if (!play.guesses) return $("terkuat").replaceChildren(...welcome);
  const top = board.strongest(links);
  $("terkuat").replaceChildren(
    joined ? "Tautan terkuat di jembatanmu: " : "Tautan terkuat antara dua sisi: ",
    ...(top ? [bold(label(top.a)), " dan ", bold(label(top.b)), ", ", bold(`${Math.max(1, Math.round(top.score))}%`)] : ["belum ada"]),
  );
}

function drawResult(route) {
  const box = $("hasil");
  box.hidden = !route.length && !out();
  if (box.hidden) return;
  const fewest = current.puzzle[2];
  const used = route.length - 2;
  const tries = `${play.guesses} tebakan${play.hints ? `, ${play.hints} petunjuk` : ""}.`;
  const parts = [];
  if (route.length) {
    parts.push(element("h2", { textContent: `Tersambung dengan ${used} kata` }));
    const note = used <= fewest || out() ? "" : ` Masih bisa lebih pendek: ${fewest} kata cukup. Tambah kata lain kalau mau mencoba.`;
    parts.push(element("p", { textContent: `${used <= fewest ? "Itu jalur terpendek. " : ""}${tries}${note}` }));
  } else {
    parts.push(element("h2", { textContent: "Tebakan habis" }));
    parts.push(element("p", { textContent: `Kedua kata belum tersambung setelah ${tries}` }));
  }
  if (mode === "daily") {
    const row = streak(saved.history, today());
    const wins = Object.keys(saved.history).length;
    const record = wins ? `Menang ${wins} hari${row > 1 ? `, ${row} hari beruntun` : ""}. ` : "";
    parts.push(element("p", { textContent: `${record}Teka-teki baru muncul besok.` }));
  }

  // The answer appears by itself, and only when there is nothing left to guess.
  if (out() && !(used <= fewest && route.length)) {
    const items = graph.best(board.start.id, board.goal.id).map((path) =>
      element("li", {}, ...path.flatMap((id, i) => [...(i ? [element("span", { className: "arrow", role: "img", ariaLabel: "ke" })] : []), i && i < path.length - 1 ? bold(graph.words[id]) : graph.words[id]])));
    parts.push(element("p", { textContent: "Jalur terpendek yang tautannya paling kuat:" }), element("ol", {}, ...items));
  }

  const actions = element("div", { className: "actions" });
  actions.append(element("button", { type: "button", textContent: "Bagikan", onclick: openShare }));
  actions.append(
    mode === "daily"
      ? element("button", { type: "button", className: "main-action", textContent: "Lanjut latihan", onclick: () => open("practice") })
      : element("button", { type: "button", className: "main-action", textContent: "Teka-teki berikutnya", onclick: nextPractice }),
  );
  box.replaceChildren(...parts, actions);
}

function nextPractice() {
  saved.practice = { puzzle: pickAnother(puzzles.latihan.length, saved.practice.puzzle) };
  open("practice");
  save();
  scrollTo({ top: 0 });
}

/* Start */

$("form").addEventListener("submit", (event) => {
  event.preventDefault();
  add($("kata").value);
  $("kata").focus({ preventScroll: true });
});
$("harian").onclick = () => open("daily");
$("latihan").onclick = () => open("practice");
$("petunjuk").onclick = hint;
$("lewati").onclick = nextPractice;
$("ulang").onclick = () => {
  Object.assign(play, { words: [], guesses: 0, hints: 0, hinted: [] });
  save();
  open(mode);
};
$("bagi-menu").onclick = sharePicture;
$("bagi-wa").onclick = () => sendTo("https://api.whatsapp.com/send?text=");
$("bagi-x").onclick = () => sendTo("https://x.com/intent/post?text=");
$("bagi-salin").onclick = copyText;
$("bagi-simpan").onclick = savePicture;
$("bagi-tutup").onchange = () => preparePicture().then(() => $("bagi-tutup").focus()); // it was switched off meanwhile, which loses the focus
new ResizeObserver(() => measure() && board && draw()).observe($("kolam"));
// A page left open past midnight moves on to the new day.
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && board && mode === "daily" && !saved.daily[today()]) open("daily");
});

/* Pop-ups */

function drawStatistics() {
  const s = statistics(saved.history, saved.results.daily, today());
  const share = (won, played) => (played ? `${Math.round((100 * won) / played)}%` : "-");
  const figures = (...rows) => element("dl", { className: "figures" }, ...rows.map(([name, value]) => element("div", {}, element("dt", { textContent: name }), element("dd", { textContent: value }))));
  const title = (textContent) => element("h3", { textContent });
  if (!s.played) {
    return $("angka").replaceChildren(element("p", { textContent: "Belum ada teka-teki harian yang selesai. Statistikmu muncul di sini setelah yang pertama. Latihan tidak dihitung." }));
  }
  const most = Math.max(1, ...s.words);
  const bars = s.words.map((n, i) => {
    const bar = element("i", { className: n ? "" : "none", textContent: n });
    bar.style.setProperty("--share", n / most);
    return element("li", {}, element("span", { textContent: `${i + 2}${i === 4 ? "+" : ""} kata` }), bar);
  });
  const average = s.guesses === null ? "-" : s.guesses.toLocaleString("id", { maximumFractionDigits: 1 });
  $("angka").replaceChildren(
    title("Harian"),
    figures(["dimainkan", s.played], ["menang", share(s.won, s.played)], ["hari beruntun", s.row], ["beruntun terpanjang", s.longest]),
    title("Kata yang dipakai saat menang"),
    element("ul", { className: "bars" }, ...bars),
    title("Dari semua kemenangan"),
    figures(["rata-rata tebakan", average], ["jalur terpendek", s.shortest], ["tanpa petunjuk", s.noHints], ["mode sulit", s.hard]),
  );
}

for (const button of document.querySelectorAll("[data-opens]")) button.onclick = () => $(button.dataset.opens).showModal();
for (const dialog of document.querySelectorAll("dialog")) {
  dialog.addEventListener("click", (event) => event.target === dialog && dialog.close()); // a click beside it
}
if (!saved.seenHelp) $("bantuan").showModal();
$("bantuan").addEventListener("close", () => {
  saved.seenHelp = true;
  save();
});

const noteHard = () => {
  const waits = play?.guesses && play.hard !== saved.settings.hard;
  $("catatan-sulit").textContent = waits ? "Permainan ini sudah berjalan, jadi perubahan berlaku mulai teka-teki berikutnya." : "";
};
for (const choice of document.querySelectorAll('[name="tema"]')) {
  choice.checked = choice.value === saved.settings.theme;
  choice.onchange = () => {
    saved.settings.theme = choice.value;
    save();
    setTheme(choice.value); // from tema.js
  };
}
$("sulit").checked = saved.settings.hard;
$("sulit").onchange = () => {
  saved.settings.hard = $("sulit").checked;
  if (play && !play.guesses) {
    play.hard = saved.settings.hard;
    drawControls();
  }
  save();
  noteHard();
};
document.querySelector('[data-opens="pengaturan"]').addEventListener("click", noteHard);
document.querySelector('[data-opens="statistik"]').addEventListener("click", drawStatistics);

async function load(path) {
  const response = await fetch(new URL(`data/${path}`, import.meta.url));
  if (!response.ok) throw new Error(`${path}: ${response.status}`);
  return response;
}

try {
  say("Memuat daftar kata, sekitar 6 MB.");
  const [list, aliases, data, all] = await Promise.all([
    load("kata.bin").then((r) => r.arrayBuffer()),
    load("padanan.json").then((r) => r.json()),
    load("graf.bin").then((r) => r.arrayBuffer()),
    load("teka_teki.json").then((r) => r.json()),
  ]);
  const { words, codes } = unpack(list);
  graph = new Graph(words, aliases, new Uint16Array(data), codes);
  puzzles = all;
  measure();
  open("daily");
} catch (error) {
  console.error(error);
  $("kata").placeholder = "Gagal memuat";
  say("Data permainan gagal dimuat. Periksa sambungan internet, lalu muat ulang halaman ini.");
}
