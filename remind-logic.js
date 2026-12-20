// Understands things like "call mom in 30 minutes", "meeting at 4:30pm",
// "stretch at 16:00", "pay rent tomorrow at 9am". Pure functions, so they can
// be tested on their own.

function clean(text) {
  return text
    .replace(/^\s*(please\s+)?(remind me|reminder)\s*(to|about|that)?\s*/i, "")
    .replace(/^\s*to\s+/i, "")
    .replace(/\s{2,}/g, " ")
    .replace(/^[\s,.\-:]+|[\s,.\-:]+$/g, "");
}

function parse(input, now = new Date()) {
  let text = String(input || "")
    .trim()
    .slice(0, 200);
  if (!text) return { ok: false, error: "Type what to remind you about." };

  let at = null;

  // "in 30 minutes", "in 2 hours", "in an hour", "in half an hour"
  let m = text.match(
    /\bin\s+(half an hour|an hour|a minute|(\d+(?:\.\d+)?)\s*(seconds?|secs?|minutes?|mins?|m|hours?|hrs?|h))\b/i,
  );
  if (m) {
    let ms;
    if (/half an hour/i.test(m[1])) ms = 30 * 60000;
    else if (/an hour/i.test(m[1])) ms = 60 * 60000;
    else if (/a minute/i.test(m[1])) ms = 60000;
    else {
      const n = parseFloat(m[2]);
      const unit = m[3].toLowerCase();
      ms = unit.startsWith("s")
        ? n * 1000
        : unit.startsWith("h")
          ? n * 3600000
          : n * 60000;
    }
    at = now.getTime() + ms;
    text = text.replace(m[0], " ");
  } else {
    // "at 4pm", "4:30 pm", "at 16:30", optionally with "tomorrow"
    const tomorrow = /\btomorrow\b/i.test(text);
    m =
      text.match(/\b(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/i) ||
      text.match(/\bat\s+(\d{1,2})(?::(\d{2}))?()\b/i) ||
      text.match(/\b([01]?\d|2[0-3]):([0-5]\d)()\b/);
    if (m) {
      let h = parseInt(m[1], 10);
      const min = m[2] ? parseInt(m[2], 10) : 0;
      const ap = (m[3] || "").toLowerCase();
      if (ap === "pm" && h < 12) h += 12;
      if (ap === "am" && h === 12) h = 0;
      if (h > 23 || min > 59)
        return { ok: false, error: "That time doesn't look right." };
      const d = new Date(now);
      d.setHours(h, min, 0, 0);
      if (tomorrow) d.setDate(d.getDate() + 1);
      else if (d.getTime() <= now.getTime()) d.setDate(d.getDate() + 1); // already passed: tomorrow
      at = d.getTime();
      text = text
        .replace(m[0], " ")
        .replace(/\btomorrow\b/i, " ")
        .replace(/\btoday\b/i, " ");
    }
  }

  if (at === null) {
    return {
      ok: false,
      error: 'Add a time, like "in 30 minutes" or "at 4pm".',
    };
  }
  text = clean(text) || "Reminder";
  return { ok: true, at, text };
}

function whenLabel(at, now = new Date()) {
  const d = new Date(at);
  const time = d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  const sameDay = d.toDateString() === now.toDateString();
  const tmr = new Date(now);
  tmr.setDate(tmr.getDate() + 1);
  if (sameDay) return time;
  if (d.toDateString() === tmr.toDateString()) return "tomorrow " + time;
  return (
    d.toLocaleDateString([], { day: "numeric", month: "short" }) + " " + time
  );
}

module.exports = { parse, whenLabel };
