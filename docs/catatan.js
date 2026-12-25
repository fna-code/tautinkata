// Wins, streaks and the text for sharing. No DOM access, so Node can test it.
// history maps a day such as "2026-12-25" to the fewest words used that day.

export function dayBefore(day) {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d - 1)).toISOString().slice(0, 10);
}

// Days won in a row up to today. Today not being won yet doesn't break the streak.
export function streak(history, today) {
  let day = today in history ? today : dayBefore(today);
  let count = 0;
  while (day in history) {
    count++;
    day = dayBefore(day);
  }
  return count;
}

// Keeps the best result per puzzle: a win beats a loss, then fewer words win.
export function keepBest(results, key, result) {
  const old = results[key];
  if (!old || (result.used && (!old.used || result.used < old.used))) results[key] = result;
}

// Any place in a list of this length except the previous one. chance is there for the tests.
export function pickAnother(length, previous, chance = Math.random) {
  if (!(previous >= 0 && previous < length) || length < 2) return Math.floor(chance() * length);
  const place = Math.floor(chance() * (length - 1));
  return place < previous ? place : place + 1;
}

// Daily puzzles only. results maps a day to { used, fewest, guesses, hints, hard }; used is 0 for a loss.
// Days won before results were kept are only in history.
export function statistics(history, results, today) {
  const daily = { ...Object.fromEntries(Object.entries(history).map(([day, used]) => [day, { used }])), ...results };
  let longest = 0;
  for (const day of Object.keys(history)) longest = Math.max(longest, streak(history, day));
  const wins = Object.values(daily).filter((g) => g.used);
  const timed = wins.filter((g) => g.guesses);
  const words = [2, 3, 4, 5, 6].map((n) => wins.filter((g) => (n === 6 ? g.used >= 6 : g.used === n)).length);
  return {
    played: Object.keys(daily).length,
    won: wins.length,
    row: streak(history, today),
    longest,
    words, // wins with 2, 3, 4, 5 and 6 or more words
    guesses: timed.length ? timed.reduce((sum, g) => sum + g.guesses, 0) / timed.length : null,
    shortest: timed.filter((g) => g.used <= g.fewest).length,
    noHints: timed.filter((g) => !g.hints).length,
    hard: timed.filter((g) => g.hard).length,
  };
}

// "2026-12-25" as "25 Desember 2026"
export function longDate(day) {
  return new Intl.DateTimeFormat("id", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${day}T00:00:00Z`));
}

// used is 0 when the words were never joined; day is left out for practice, which belongs to no day.
export function shareText({ name, day, used, fewest, guesses, hints, hard }, address = "") {
  const lines = [
    `tautin kata ${name}${day ? ` (${longDate(day)})` : ""}`,
    used
      ? `\u{1F535}${"\u{1F7E3}".repeat(used)}\u{1F534} ${used} kata${used <= fewest ? ", jalur terpendek!" : ` (terpendek ${fewest})`}`
      : "\u{1F535}\u{26AA}\u{1F534} belum tersambung",
    `${guesses} tebakan${hints ? `, ${hints} petunjuk` : ""}${hard ? ", mode sulit" : ""}`,
  ];
  return [...lines, ...(address ? [address] : [])].join("\n");
}
