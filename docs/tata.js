// Where the words float in the pool. No DOM access, so Node can test it.
// Positions are the centres of the words, in pixels from the pool's top left corner.

const EDGE = 12; // room between a word and the pool's edge
const GAP = 12; // room between two words
const CLEAR = 9; // room between a word and a line that isn't its own

const clamp = (value, low, high) => Math.max(low, Math.min(Math.max(low, high), value));

// Tall enough for all the words, never lower than the space there is.
export function poolHeight(words, width, least) {
  const needed = words.reduce((sum, w) => sum + (w.w + GAP) * (w.h + GAP), 0);
  return Math.round(Math.max(least, (needed * 1.4) / width));
}

// words: { id, w, h, t }, t running from 0 (the start) to 1 (the goal), or null without a link; start and goal come first.
// links: { a, b, strong }, strong ones being the lines that other words should keep clear of.
// before: the positions on show now, so that words stay near where they were.
// pinned: the ids of words the player put somewhere, which stay there.
// Returns the positions and the height, which grows if the words don't fit.
export function arrange(words, links, { width, height }, before = new Map(), pinned = new Set()) {
  const spots = new Map();
  const inside = (w, p) => {
    p.x = clamp(p.x, w.w / 2 + EDGE, width - w.w / 2 - EDGE);
    p.y = clamp(p.y, w.h / 2 + EDGE, height - w.h / 2 - EDGE);
  };
  const level = (w) => EDGE + w.h / 2 + w.t * (height - w.h - 2 * EDGE);

  words.forEach((w, i) => {
    const old = before.get(w.id);
    let spot;
    if (old && pinned.has(w.id)) spot = { ...old };
    else if (i < 2) spot = { x: i ? width * 0.78 : width * 0.22, y: level(w) };
    else if (old) spot = { ...old };
    else {
      // A new word starts in the emptiest place that suits it.
      const own = links.filter((l) => l.a === w.id || l.b === w.id).map((l) => spots.get(l.a === w.id ? l.b : l.a)).filter(Boolean);
      const middle = (axis) => own.reduce((sum, p) => sum + p[axis], 0) / own.length;
      const goal = own.length || w.t !== null ? {
        x: own.length ? middle("x") : width * (0.22 + 0.56 * w.t),
        y: w.t === null ? middle("y") : level(w),
      } : null;
      let best = Infinity;
      for (let row = 0; row < 14; row++) {
        for (let column = 0; column < 9; column++) {
          const p = { x: (width * (column + 0.5)) / 9, y: (height * (row + 0.5)) / 14 };
          inside(w, p);
          let cost = goal ? Math.hypot(p.x - goal.x, (p.y - goal.y) * 1.5) / 60 : 0;
          for (const [id, q] of spots) {
            const other = words.find((o) => o.id === id);
            const away = Math.hypot((p.x - q.x) / ((w.w + other.w) / 2 + GAP), (p.y - q.y) / ((w.h + other.h) / 2 + GAP));
            cost += 1 / Math.max(away, 0.2) ** 3;
          }
          if (cost < best) [best, spot] = [cost, p];
        }
      }
    }
    inside(w, spot);
    spots.set(w.id, spot);
  });

  const list = words.map((w, i) => ({ ...w, p: spots.get(w.id), fixed: i < 2 || pinned.has(w.id) }));
  const byId = new Map(list.map((w) => [w.id, w]));
  const lines = links.map((l) => ({ ...l, from: byId.get(l.a), to: byId.get(l.b) }));
  const strong = lines.filter((l) => l.strong);
  const push = (w, x, y) => {
    if (w.fixed) return;
    w.p.x += x;
    w.p.y += y;
  };

  const part = (gap) => separate(list, gap);

  const STEPS = 260;
  for (let step = 0; step < STEPS; step++) {
    const heat = 1 - step / STEPS; // pulls fade out, so that the last steps only make room
    for (const w of list) if (w.t !== null) push(w, (width * (0.22 + 0.56 * w.t) - w.p.x) * 0.01 * heat, (level(w) - w.p.y) * 0.06 * heat);
    for (const { from, to, strong: main } of lines) {
      const [dx, dy] = [to.p.x - from.p.x, to.p.y - from.p.y];
      const long = Math.hypot(dx, dy) || 1;
      const pull = ((long - (from.w + to.w) / 4 - 60) / long) * (main || from.t === null ? 0.04 : 0.008) * heat;
      if (pull <= 0) continue;
      push(from, dx * pull, dy * pull);
      push(to, -dx * pull, -dy * pull);
    }
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      for (let j = i + 1; j < list.length; j++) {
        const b = list[j];
        const dy = b.p.y - a.p.y || 0.01;
        const farY = Math.abs(dy) / ((a.h + b.h) / 2 + GAP);
        if (farY >= 2.2) continue; // most pairs end here
        const dx = b.p.x - a.p.x || 0.01 * (i + 1);
        const farX = Math.abs(dx) / ((a.w + b.w) / 2 + GAP);
        const away = Math.sqrt(farX * farX + farY * farY);
        if (away >= 2.2) continue;
        const force = ((2.2 - away) * 2.2 * heat) / Math.sqrt(dx * dx + dy * dy);
        push(a, -dx * force, -dy * force);
        push(b, dx * force, dy * force);
      }
    }
    part(GAP);
    if (step < STEPS - 30) {
      for (const { from, to } of strong) {
        const dx = to.p.x - from.p.x;
        const dy = to.p.y - from.p.y;
        const square = dx * dx + dy * dy || 1;
        const long = Math.sqrt(square);
        for (const w of list) {
          if (w === from || w === to || w.fixed) continue;
          const x = w.p.x - from.p.x;
          const y = w.p.y - from.p.y;
          const along = (x * dx + y * dy) / square;
          if (along <= 0 || along >= 1) continue;
          const off = (y * dx - x * dy) / long; // how far beside the line, to which side
          if (Math.abs(off) >= w.w / 2 + CLEAR) continue;
          const side = off < 0 ? -1 : 1;
          const nx = (-dy / long) * side;
          const ny = (dx / long) * side;
          const reach = Math.sqrt(((nx * w.w) / 2) ** 2 + ((ny * w.h) / 2) ** 2) + CLEAR; // of the oval, that way
          const need = (reach - Math.abs(off)) * 0.5;
          if (need > 0) push(w, nx * need, ny * need);
        }
      }
    }
    for (const w of list) inside(w, w.p);
  }
  // Whatever still overlaps gives way, with less and less room between words.
  for (let step = 0; step < 400 && part(GAP * (1 - step / 400)); step++) for (const w of list) inside(w, w.p);
  // A word stuck between others and the edge jumps to the nearest free place.
  const free = (w, p) => list.every((o) => o === w || Math.abs(o.p.x - p.x) >= (o.w + w.w) / 2 + 2 || Math.abs(o.p.y - p.y) >= (o.h + w.h) / 2 + 2);
  for (const w of list) {
    if (w.fixed || free(w, w.p)) continue;
    let nearest = Infinity;
    const from = { ...w.p };
    for (let y = 0; y <= height; y += 8) {
      for (let x = 0; x <= width; x += 8) {
        const p = { x, y };
        inside(w, p);
        const far = Math.hypot(p.x - from.x, p.y - from.y);
        if (far < nearest && free(w, p)) {
          nearest = far;
          Object.assign(w.p, p);
        }
      }
    }
    if (nearest === Infinity) return arrange(words, links, { width, height: height + 40 }, spots, pinned);
  }
  return { spots, height };
}

// Moves words apart that are closer than the gap, the shortest way. Says whether any were.
function separate(list, gap) {
  let any = false;
  for (let i = 0; i < list.length; i++) {
    const a = list[i];
    for (let j = i + 1; j < list.length; j++) {
      const b = list[j];
      const dy = b.p.y - a.p.y || 0.01;
      const overY = (a.h + b.h) / 2 + gap - Math.abs(dy);
      if (overY <= 0.01) continue; // most pairs end here
      const dx = b.p.x - a.p.x || 0.01;
      const overX = (a.w + b.w) / 2 + gap - Math.abs(dx);
      if (overX <= 0.01 || (a.fixed && b.fixed)) continue;
      any = true;
      const share = a.fixed || b.fixed ? 1 : 0.5;
      const x = overX < overY ? Math.sign(dx) * overX * share : 0;
      const y = overX < overY ? 0 : Math.sign(dy) * overY * share;
      if (!a.fixed) {
        a.p.x -= x;
        a.p.y -= y;
      }
      if (!b.fixed) {
        b.p.x += x;
        b.p.y += y;
      }
    }
  }
  return any;
}

// One moment of a drag: the held word is at its new place, the words it is linked to are towed along when
// the line gets long, and whatever is in the way steps aside. words: { id, w, h, p }, p being changed in place.
export function drag(words, links, held, { width, height }) {
  const list = words.map((w) => ({ ...w, fixed: w.id === held }));
  const byId = new Map(list.map((w) => [w.id, w]));
  const keep = () => {
    for (const { w, h, p } of list) {
      p.x = clamp(p.x, w / 2 + 4, width - w / 2 - 4);
      p.y = clamp(p.y, h / 2 + 4, height - h / 2 - 4);
    }
  };
  keep();
  for (const { a, b } of links) {
    if (a !== held && b !== held) continue;
    const [hand, other] = [byId.get(held), byId.get(a === held ? b : a)];
    const [dx, dy] = [hand.p.x - other.p.x, hand.p.y - other.p.y];
    const long = Math.hypot(dx, dy);
    const free = (hand.w + other.w) / 2 + 90;
    if (long <= free || words.indexOf(words.find((w) => w.id === other.id)) < 2) continue;
    other.p.x += (dx * (long - free) * 0.12) / long;
    other.p.y += (dy * (long - free) * 0.12) / long;
  }
  for (let step = 0; step < 12 && separate(list, 6); step++) keep();
}

// The curve of a line, as the point that bends it. Tries gentle bends first and takes the one that passes behind the fewest words.
export function bend(from, to, others, { width, height }) {
  const [dx, dy] = [to.x - from.x, to.y - from.y];
  let best = null;
  for (const curve of [0.14, -0.14, 0.32, -0.32, 0.55, -0.55, 0.8, -0.8]) {
    let hits = 0;
    const middle = { x: (from.x + to.x) / 2 - dy * curve, y: (from.y + to.y) / 2 + dx * curve };
    for (let i = 1; i < 16; i++) {
      const s = i / 16;
      const x = (1 - s) ** 2 * from.x + 2 * s * (1 - s) * middle.x + s * s * to.x;
      const y = (1 - s) ** 2 * from.y + 2 * s * (1 - s) * middle.y + s * s * to.y;
      if (x < 0 || y < 0 || x > width || y > height) hits++;
      for (const o of others) if (((x - o.x) / (o.w / 2 + 3)) ** 2 + ((y - o.y) / (o.h / 2 + 3)) ** 2 < 1) hits++;
    }
    if (!best || hits < best.hits) best = { curve, hits };
    if (!hits) break;
  }
  return best;
}
