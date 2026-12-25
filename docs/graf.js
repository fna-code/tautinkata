// The link graph and the board rules. No DOM access, so Node can test it.

export const LINKED = 40; // scores from here up are links; lower ones are near misses
export const PER_ROOT = 2; // words from one root allowed at a time
export const MOST_GUESSES = 50; // with the start and the goal, 52 words in the pool
export const HARD_GUESSES = 25; // in hard mode, which has no hints
export const HINT_AFTER = 20; // guesses before hints open
const REMOTE = 20; // the most that words can score without a link or a near miss
const COMMON = 5000; // shown answers prefer the most common words

// Reads data/kata.bin: the core words, and one-way codes for the rarer ones, which have no text here.
export function unpack(buffer) {
  const [core, rarer] = new Uint32Array(buffer, 0, 2);
  const codes = new Uint32Array(buffer, 8, rarer);
  const bytes = new Uint8Array(buffer, 8 + 4 * rarer);
  const words = [];
  let word = "";
  for (let bit = 0; words.length < core; bit += 5) {
    const at = bit >> 3;
    const letter = (((bytes[at] << 8) | (bytes[at + 1] ?? 0)) >> (11 - (bit & 7))) & 31;
    if (letter) word += String.fromCharCode(96 + letter);
    else {
      words.push(word);
      word = "";
    }
  }
  return { words, codes };
}

// The one-way code of a word (32-bit FNV-1a).
export function code(word) {
  let out = 2166136261;
  for (const letter of new TextEncoder().encode(word)) out = Math.imul(out ^ letter, 16777619) >>> 0;
  return out;
}

export class Graph {
  // Ids run through the core words first, then through the rarer words' codes.
  constructor(words, aliases, data, codes = []) {
    const n = words.length + codes.length;
    this.size = n;
    const total = (data.length - 2 * n) / 2;
    this.words = words;
    this.index = new Map(words.map((w, i) => [w, i]));
    this.rarer = new Map(Array.from(codes, (c, i) => [c, words.length + i]));
    this.aliases = new Map(Object.entries(aliases));
    this.root = data.subarray(n + 2 * total);

    const start = new Uint32Array(n + 1);
    for (let i = 0, at = n; i < n; i++) {
      for (let end = at + data[i]; at < end; at++) {
        start[i + 1]++;
        start[data[at] + 1]++;
      }
    }
    for (let i = 0; i < n; i++) start[i + 1] += start[i];
    if (start[n] !== total * 2) throw new Error("Daftar kata dan data tautan tidak cocok");

    const next = start.slice();
    this.start = start;
    this.ids = new Uint16Array(total * 2);
    this.scores = new Float32Array(total * 2);
    const add = (from, to, score) => {
      this.ids[next[from]] = to;
      this.scores[next[from]++] = score / 100;
    };
    for (let i = 0, at = n; i < n; i++) {
      for (let end = at + data[i]; at < end; at++) {
        add(i, data[at], data[at + total]);
        add(data[at], i, data[at + total]);
      }
    }
  }

  // The word a player means, or null. "kupu-kupu" is stored as "kupu".
  find(text) {
    const typed = text.trim().toLowerCase();
    const [half, ...rest] = typed.split("-");
    const plain = rest.length === 1 && rest[0] === half ? half : typed;
    const id = this.index.get(this.aliases.get(plain) ?? plain) ?? this.rarer.get(code(plain));
    if (id === undefined) return null;
    return { id, label: plain !== typed ? typed : this.words[id] ?? plain };
  }

  // 0 when the words have nothing to do with each other, under LINKED for a near miss.
  score(a, b) {
    for (let e = this.start[a]; e < this.start[a + 1]; e++) if (this.ids[e] === b) return this.scores[e];
    return 0;
  }

  // The words linked to this one.
  linked(word) {
    this.known ??= new Map();
    if (!this.known.has(word)) {
      const out = new Set();
      for (let e = this.start[word]; e < this.start[word + 1]; e++) if (this.scores[e] >= LINKED) out.add(this.ids[e]);
      this.known.set(word, out);
    }
    return this.known.get(word);
  }

  // Like score, but words without one get 0 to REMOTE for the linked words they share; a word linked to many counts less.
  closeness(a, b) {
    const score = this.score(a, b);
    if (score) return score;
    const [x, y] = [this.linked(a), this.linked(b)];
    let shared = 0;
    for (const word of x) if (y.has(word)) shared += 1 / Math.log(2 + this.linked(word).size);
    return shared && REMOTE * Math.min(1, Math.sqrt(shared / Math.sqrt(x.size * y.size) / 0.06));
  }

  // Links needed from every word to the nearest of the goals; -1 when out of reach.
  distances(goals, allowed = () => true) {
    const distance = new Int16Array(this.size).fill(-1);
    const queue = [...goals];
    for (const g of queue) distance[g] = 0;
    for (const word of queue) {
      for (let e = this.start[word]; e < this.start[word + 1]; e++) {
        const other = this.ids[e];
        if (this.scores[e] < LINKED || distance[other] !== -1 || !allowed(other)) continue;
        distance[other] = distance[word] + 1;
        queue.push(other);
      }
    }
    return distance;
  }

  sameRoot(ids, word) {
    return ids.filter((i) => this.root[i] === this.root[word]);
  }

  // The shortest chains from a to b through core words, the one with the strongest weakest link first.
  best(a, b, top = 3) {
    for (const limit of [COMMON, this.words.length]) {
      const allowed = (i) => i < limit || i === a || i === b;
      const distance = this.distances([b], allowed);
      if (distance[a] < 0) continue;
      let chains = [{ path: [a], total: 0, weakest: 100 }];
      for (let left = distance[a] - 1; left >= 0; left--) {
        const grown = [];
        for (const { path, total, weakest } of chains) {
          const from = path[path.length - 1];
          for (let e = this.start[from]; e < this.start[from + 1]; e++) {
            const to = this.ids[e];
            const score = this.scores[e];
            if (score < LINKED || distance[to] !== left || this.sameRoot(path, to).length >= PER_ROOT) continue;
            grown.push({ path: [...path, to], total: total + score, weakest: Math.min(weakest, score) });
          }
        }
        chains = grown.sort((x, y) => y.weakest - x.weakest || y.total - x.total).slice(0, 3000);
      }
      if (chains.length) return chains.slice(0, top).map((c) => c.path);
    }
    return [];
  }
}

export class Board {
  constructor(graph, start, goal) {
    this.graph = graph;
    this.start = start;
    this.goal = goal;
    this.words = [start, goal]; // { id, label }
  }

  ids() {
    return this.words.map((w) => w.id);
  }

  // Tries to place a word. The answer says what happened:
  // unknown, repeated, root (too many from one root), or placed with its links and nearest miss.
  add(text) {
    const word = this.graph.find(text);
    if (!word) return { type: "unknown" };
    if (this.ids().includes(word.id)) return { type: "repeated", word };
    const family = this.graph.sameRoot(this.ids(), word.id);
    if (family.length >= PER_ROOT) {
      return { type: "root", word, family: this.words.filter((w) => family.includes(w.id)) };
    }
    const scored = this.words
      .map((other) => ({ word: other, score: this.graph.score(word.id, other.id) }))
      .filter((l) => l.score > 0)
      .sort((x, y) => y.score - x.score);
    this.words.push(word);
    return {
      type: "placed",
      word,
      links: scored.filter((l) => l.score >= LINKED),
      near: scored.find((l) => l.score < LINKED) ?? null,
    };
  }

  links() {
    const out = [];
    this.words.forEach((a, i) => {
      for (const b of this.words.slice(i + 1)) {
        const score = this.graph.score(a.id, b.id);
        if (score >= LINKED) out.push({ a: a.id, b: b.id, score });
      }
    });
    return out;
  }

  // Steps from one word to every other word on the board that it reaches.
  reach(from, links = this.links()) {
    const steps = new Map([[from, 0]]);
    for (const [word] of steps) {
      for (const { a, b } of links) {
        const other = a === word ? b : b === word ? a : null;
        if (other !== null && !steps.has(other)) steps.set(other, steps.get(word) + 1);
      }
    }
    return steps;
  }

  // The shortest route from start to goal on the board, the strongest if several; or null.
  route(links = this.links()) {
    const steps = this.reach(this.goal.id, links);
    if (!steps.has(this.start.id)) return null;
    const walk = (word) => {
      if (word === this.goal.id) return { path: [word], weakest: 100 };
      let best = null;
      for (const { a, b, score } of links) {
        const other = a === word ? b : b === word ? a : null;
        if (other === null || steps.get(other) !== steps.get(word) - 1) continue;
        const rest = walk(other);
        const weakest = Math.min(score, rest.weakest);
        if (!best || weakest > best.weakest) best = { path: [word, ...rest.path], weakest };
      }
      return best;
    };
    return walk(this.start.id).path;
  }

  // Which line each word is on. Words on neither line are not in the map.
  lines(links = this.links()) {
    const fromStart = this.reach(this.start.id, links);
    const fromGoal = this.reach(this.goal.id, links);
    const out = new Map();
    for (const { id } of this.words) {
      const s = fromStart.get(id) ?? Infinity;
      const g = fromGoal.get(id) ?? Infinity;
      if (s === Infinity && g === Infinity) continue;
      const side = id === this.goal.id || (id !== this.start.id && g < s) ? "goal" : "start";
      out.set(id, { side, depth: side === "goal" ? g : s });
    }
    return out;
  }

  // The pair that says most about the bridge: { a, b, score }, or null.
  // Until the two lines meet, the closest words on opposite lines; afterwards, the strongest link on the route.
  strongest(links = this.links()) {
    const route = this.route(links);
    const pairs = [];
    if (route) for (let i = 1; i < route.length; i++) pairs.push([route[i - 1], route[i]]);
    else {
      const lines = [...this.lines(links)];
      const on = (side) => lines.filter(([, l]) => l.side === side).map(([id]) => id);
      for (const a of on("start")) for (const b of on("goal")) pairs.push([a, b]);
    }
    let best = null;
    for (const [a, b] of pairs) {
      const score = this.graph.closeness(a, b);
      if (score > (best?.score ?? 0)) best = { a, b, score };
    }
    return best;
  }

  // The links that matter most: the winning route, and each word's strongest link one step closer to its end.
  mainLinks(links = this.links()) {
    const lines = this.lines(links);
    const route = this.route(links) ?? [];
    const best = new Map();
    const out = new Set();
    for (const link of links) {
      for (const [from, to] of [[link.a, link.b], [link.b, link.a]]) {
        if (route.includes(from) && route[route.indexOf(from) + 1] === to) out.add(link);
        const [f, t] = [lines.get(from), lines.get(to)];
        if (f && t && f.side === t.side && t.depth === f.depth - 1 && link.score > (best.get(from)?.score ?? 0)) best.set(from, link);
      }
    }
    for (const link of best.values()) out.add(link);
    return out;
  }

  // How far each linked word is on the way from the start (0) to the goal (1). Loose words are not in the map.
  progress(links = this.links()) {
    const fromStart = this.reach(this.start.id, links);
    const fromGoal = this.reach(this.goal.id, links);
    const out = new Map();
    for (const { id } of this.words) {
      const s = fromStart.get(id);
      const g = fromGoal.get(id);
      if (s !== undefined && g !== undefined) out.set(id, s / (s + g));
      else if (s !== undefined) out.set(id, s / (s + 4) / 1.2); // stays in the start's half
      else if (g !== undefined) out.set(id, 1 - g / (g + 4) / 1.2);
    }
    return out;
  }

  // The next word on a shortest way to join the two lines, or null.
  hint() {
    const lines = [...this.lines()];
    const goals = lines.filter(([, l]) => l.side === "goal").map(([id]) => id);
    const ids = this.ids();
    for (const limit of [COMMON, this.graph.words.length]) {
      const fits = (i) => ids.includes(i) || (i < limit && this.graph.sameRoot(ids, i).length < PER_ROOT);
      const distance = this.graph.distances(goals, fits);
      const from = lines
        .filter(([id, l]) => l.side === "start" && distance[id] > 1)
        .sort((x, y) => distance[x[0]] - distance[y[0]])[0]?.[0];
      if (from === undefined) continue;
      let best = null;
      for (let e = this.graph.start[from]; e < this.graph.start[from + 1]; e++) {
        const id = this.graph.ids[e];
        const score = this.graph.scores[e];
        if (score >= LINKED && distance[id] === distance[from] - 1 && !ids.includes(id) && score > (best?.score ?? 0)) best = { id, score };
      }
      if (best) return { from: this.words.find((w) => w.id === from), word: this.graph.words[best.id] };
    }
    return null;
  }
}

// Which daily puzzle belongs to a local date, counted from the first day.
export function dailyNumber(first, today) {
  const day = (d) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86_400_000;
  const [y, m, d] = first.split("-").map(Number);
  return Math.max(0, day(today) - day(new Date(y, m - 1, d)));
}
