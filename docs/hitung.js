// Anonymous counting with GoatCounter: how many games are begun and finished, and in how many browsers.
// Nothing about the player or the guesses is sent, and only the public site counts.

const COUNTER = "https://tautinkata.goatcounter.com/count";
const SITE = "fna-code.github.io";

// What a guess adds to the count. Marks the game, so that reloading or restarting it doesn't count again.
export function signals(saved, play, mode, wasJoined, joined) {
  const kind = mode === "daily" ? "harian" : "latihan";
  const sent = [];
  if (!play.counted && !wasJoined) {
    if (!saved.counted) sent.push("pemain-baru");
    sent.push(`main/${kind}`);
    saved.counted = play.counted = true;
  }
  if (play.counted === true && joined && !wasJoined) {
    sent.push(`tersambung/${kind}`);
    play.counted = "joined";
  }
  return sent;
}

// e: an event, not a page. ns: count it even if someone on the same network just sent one. rnd: never from a cache.
export const address = (signal) => `${COUNTER}?${new URLSearchParams({ p: signal, t: signal, e: "true", ns: "true", rnd: Math.random().toString(36).slice(2, 7) })}`;

export function count(sent) {
  if (location.hostname !== SITE || navigator.webdriver) return;
  try {
    for (const signal of sent) navigator.sendBeacon(address(signal));
  } catch {
    // Blocked or not supported: the game goes on uncounted.
  }
}
