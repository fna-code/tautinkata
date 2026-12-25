// Draws the finished game as a picture for sharing, always in the light colours. Needs a canvas and nothing else from the page.

const GROUND = "#FAF6ED", SURFACE = "#ffffff", INK = "#18402E", MUTED = "#55685d", GOLD = "#DAA02E", START = "#1b55c4", GOAL = "#bd2342";
const FONT = '"Segoe UI", system-ui, -apple-system, Roboto, sans-serif';
const WIDTH = 1080, EDGE = 60, INNER = WIDTH - 2 * EDGE, TALLEST = 1250;

// The same as color-mix(in oklab, a share, b) in the style sheet, which older browsers can't use on a canvas.
export function mix(a, b, share) {
  const toLab = (hex) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
  };
  const [x, y] = [toLab(a), toLab(b)];
  const [L, A, B] = x.map((v, i) => v * share + y[i] * (1 - share));
  const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3;
  const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3;
  const s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
  const rgb = [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
  return "#" + rgb.map((v) => Math.round(255 * Math.min(1, Math.max(0, v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055))).toString(16).padStart(2, "0")).join("");
}

function drawLogo(pen, logo, x, y, width) {
  const scale = width / 720; // the logo's viewBox is 60 52 720 222
  pen.save();
  pen.translate(x - 60 * scale, y - 52 * scale);
  pen.scale(scale, scale);
  pen.lineCap = pen.lineJoin = "round";
  pen.fillStyle = pen.strokeStyle = INK;
  for (const path of logo.querySelectorAll("path")) {
    const shape = new Path2D(path.getAttribute("d"));
    const line = path.getAttribute("fill") === "none";
    if (!line) pen.fill(shape);
    pen.lineWidth = line ? 8.5 : 2.6;
    pen.stroke(shape);
  }
  pen.fillStyle = GOLD;
  for (const dot of logo.querySelectorAll("circle")) {
    pen.beginPath();
    pen.arc(...["cx", "cy", "r"].map((n) => Number(dot.getAttribute(n))), 0, 2 * Math.PI);
    pen.fill();
  }
  pen.restore();
}

// words: { id, label, x, y, w, h, size, t, end, route }, lines: { a, b, t, curve, route, strong }, with t null when not joined to either side.
// hide leaves the player's own words blank, so the picture gives nothing away.
export function drawPicture(canvas, { logo, name, date, words, lines, width, height, title, notes, address, hide }) {
  const scale = Math.min(INNER / width, TALLEST / height);
  const top = 190;
  const bottom = top + height * scale;
  canvas.width = WIDTH;
  canvas.height = Math.ceil(bottom + 118 + notes.length * 46 + 90);
  const pen = canvas.getContext("2d");
  const write = (text, x, y, size, { weight = 400, color = INK, align = "left", most = INNER } = {}) => {
    pen.font = `${weight} ${size}px ${FONT}`;
    pen.fillStyle = color;
    pen.textAlign = align;
    pen.fillText(text, x, y, most);
  };
  const tone = (t) => mix(GOAL, START, t);

  pen.fillStyle = GROUND;
  pen.fillRect(0, 0, canvas.width, canvas.height);
  drawLogo(pen, logo, EDGE, 50, 340);
  write(name, WIDTH - EDGE, date ? 100 : 124, 44, { weight: 700, align: "right", most: 560 });
  if (date) write(date, WIDTH - EDGE, 146, 34, { color: MUTED, align: "right", most: 560 });

  pen.fillStyle = SURFACE;
  pen.fillRect(EDGE, top, INNER, bottom - top);
  pen.save();
  pen.beginPath();
  pen.rect(EDGE, top, INNER, bottom - top);
  pen.clip();
  pen.translate(EDGE + (INNER - width * scale) / 2, top);
  pen.scale(scale, scale);
  const spot = new Map(words.map((w) => [w.id, w]));
  for (const line of lines) {
    const [p, q] = [spot.get(line.a), spot.get(line.b)];
    pen.beginPath();
    pen.moveTo(p.x, p.y);
    pen.quadraticCurveTo((p.x + q.x) / 2 - (q.y - p.y) * line.curve, (p.y + q.y) / 2 + (q.x - p.x) * line.curve, q.x, q.y);
    pen.lineWidth = line.route ? 3 : 1.5;
    pen.strokeStyle = line.t === null ? MUTED : tone(line.t);
    pen.globalAlpha = line.route ? 1 : line.t === null ? 0.6 : line.strong ? 1 : 0.4;
    pen.stroke();
  }
  pen.globalAlpha = 1;
  pen.textBaseline = "middle";
  for (const word of words) {
    const color = word.t === null ? MUTED : tone(word.t);
    const filled = word.end || word.route;
    pen.beginPath();
    pen.ellipse(word.x, word.y, word.w / 2 - 1.25, word.h / 2 - 1.25, 0, 0, 2 * Math.PI);
    pen.fillStyle = filled ? color : SURFACE;
    pen.fill();
    pen.lineWidth = 2.5;
    pen.strokeStyle = word.t === null ? mix(MUTED, SURFACE, 0.6) : color;
    pen.stroke();
    if (hide && !word.end) continue;
    write(word.label, word.x, word.y, word.size, { weight: filled ? 600 : 500, color: filled ? SURFACE : word.t === null ? MUTED : mix(color, INK, 0.82), align: "center", most: word.w });
  }
  pen.restore();
  pen.lineWidth = 3;
  pen.strokeStyle = MUTED;
  pen.strokeRect(EDGE, top, INNER, bottom - top);

  write(title, EDGE, bottom + 74, 48, { weight: 700 });
  notes.forEach((note, i) => write(note, EDGE, bottom + 126 + i * 46, 34, { color: MUTED }));
  pen.fillStyle = GOLD;
  pen.fillRect(EDGE, canvas.height - 92, INNER, 4);
  write(address, EDGE, canvas.height - 36, 34, { weight: 600 });
}
