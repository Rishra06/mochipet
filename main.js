const {
  app,
  BrowserWindow,
  ipcMain,
  screen,
  Menu,
  session,
  systemPreferences,
  Tray,
  nativeImage,
  clipboard,
  shell,
  dialog,
  net,
} = require("electron");
const path = require("node:path");
const fs = require("node:fs");
const { execFile } = require("node:child_process");
// Use Chromium's network stack (the same one Chrome uses) for every fetch in
// the app, including the news feeds. It follows the system proxy, VPN, DNS
// and macOS keychain certificates. Node's own fetch often fails on Macs
// ("No internet?") even when the browser works fine.
const nodeFetch = globalThis.fetch;
globalThis.fetch = (url, opts) =>
  app.isReady() ? net.fetch(url, opts) : nodeFetch(url, opts);

const weatherLogic = require("./weather-logic.js");
const remindLogic = require("./remind-logic.js");
const newsLogic = require("./news-logic.js");
const quizLogic = require("./quiz-logic.js");

// ---------------------------------------------------------------------
// Clipboard history: the last few things you copied (text only).
// Kept in memory only: nothing is saved to disk, and it is gone when Momo
// quits. Turn it off in the menu if you copy passwords.
// ---------------------------------------------------------------------
const CLIP_MAX = 5;
const CLIP_MAX_CHARS = 5000;
let clipEnabled = true;
let clipItems = [];
let clipLast = "";
let clipTimer = null;

function clipPoll() {
  if (!clipEnabled) return;
  let text = "";
  try {
    text = clipboard.readText();
  } catch (_) {
    return;
  }
  if (!text || text === clipLast) return;
  clipLast = text;
  if (!text.trim() || text.length > CLIP_MAX_CHARS) return;
  clipItems = [text, ...clipItems.filter((t) => t !== text)].slice(0, CLIP_MAX);
}

function startClipWatcher() {
  clearInterval(clipTimer);
  clipLast = ""; // pick up whatever is on the clipboard right now
  clipTimer = setInterval(clipPoll, 1000);
  clipPoll();
}

function clipLabel(text) {
  const one = text.replace(/\s+/g, " ").trim();
  return one.length > 42 ? one.slice(0, 41) + "…" : one;
}

function clipboardMenu() {
  const items = clipItems.map((text) => ({
    label: clipLabel(text).replace(/&/g, "&&"),
    click: () => {
      clipLast = text; // don't re-add it as "new"
      clipboard.writeText(text);
      clipItems = [text, ...clipItems.filter((t) => t !== text)];
      sendCommand("say:Copied again! 📋");
    },
  }));
  if (!items.length)
    items.push({ label: "Nothing copied yet", enabled: false });
  return [
    ...items,
    { type: "separator" },
    {
      label: "Clear history",
      enabled: clipItems.length > 0,
      click: () => {
        clipItems = [];
      },
    },
    {
      label: "Remember what I copy",
      type: "checkbox",
      checked: clipEnabled,
      click: (item) => {
        clipEnabled = item.checked;
        if (!clipEnabled) clipItems = [];
        else startClipWatcher();
      },
    },
  ];
}

// ---------------------------------------------------------------------
// Quick reminders: "call mom in 30 minutes". Saved to disk, so they survive
// a restart; one that came due while Momo was closed is shown on start-up.
// ---------------------------------------------------------------------
let reminders = []; // { id, text, at }
const reminderTimers = {};
let remindWindow = null;

function remindFile() {
  return path.join(app.getPath("userData"), "reminders.json");
}

function saveReminders() {
  try {
    fs.writeFileSync(remindFile(), JSON.stringify(reminders));
  } catch (_) {
    /* not critical */
  }
}

function fireReminder(id, missed) {
  const item = reminders.find((x) => x.id === id);
  if (!item) return;
  delete reminderTimers[id];
  reminders = reminders.filter((x) => x.id !== id);
  saveReminders();
  sendCommand((missed ? "remind-missed:" : "remind:") + item.text);
}

function scheduleReminder(item) {
  clearTimeout(reminderTimers[item.id]);
  // setTimeout can't wait longer than ~24 days; re-check daily in that case.
  const wait = item.at - Date.now();
  reminderTimers[item.id] = setTimeout(
    () =>
      Date.now() >= item.at - 500
        ? fireReminder(item.id, false)
        : scheduleReminder(item),
    Math.min(Math.max(wait, 0), 2 ** 31 - 1),
  );
}

function loadReminders() {
  try {
    reminders = JSON.parse(fs.readFileSync(remindFile(), "utf8"));
    if (!Array.isArray(reminders)) reminders = [];
  } catch (_) {
    reminders = [];
  }
  let delay = 4000; // give her page a moment to load first
  for (const item of [...reminders]) {
    if (item.at <= Date.now()) {
      setTimeout(() => fireReminder(item.id, true), delay);
      delay += 9000; // one after another
    } else {
      scheduleReminder(item);
    }
  }
}

function addReminder(text, at) {
  const item = {
    id: Date.now() + "-" + Math.round(Math.random() * 1e6),
    text,
    at,
  };
  reminders.push(item);
  reminders.sort((a, b) => a.at - b.at);
  saveReminders();
  scheduleReminder(item);
  return item;
}

function cancelReminder(id) {
  clearTimeout(reminderTimers[id]);
  delete reminderTimers[id];
  reminders = reminders.filter((x) => x.id !== id);
  saveReminders();
}

function openRemindWindow() {
  if (remindWindow && !remindWindow.isDestroyed()) {
    remindWindow.focus();
    return;
  }
  remindWindow = new BrowserWindow({
    width: 400,
    height: 270,
    resizable: false,
    minimizable: false,
    maximizable: false,
    alwaysOnTop: true,
    autoHideMenuBar: true,
    title: "New reminder",
    webPreferences: {
      // Only ever loads our own local page.
      nodeIntegration: true,
      contextIsolation: false,
    },
  });
  remindWindow.setMenuBarVisibility(false);
  remindWindow.loadFile(path.join(__dirname, "remind.html"));
  remindWindow.on("closed", () => {
    remindWindow = null;
  });
}

function fromRemindWindow(event) {
  return (
    remindWindow &&
    !remindWindow.isDestroyed() &&
    event.sender === remindWindow.webContents
  );
}

ipcMain.handle("remind:parse", (event, text) => {
  if (!fromRemindWindow(event)) return { ok: false, error: "" };
  const r = remindLogic.parse(String(text).slice(0, 200));
  if (!r.ok) return r;
  return { ok: true, text: r.text, when: remindLogic.whenLabel(r.at) };
});

ipcMain.on("remind:add", (event, text) => {
  if (!fromRemindWindow(event)) return;
  const r = remindLogic.parse(String(text).slice(0, 200));
  if (!r.ok) return;
  addReminder(r.text, r.at);
  remindWindow.close();
  momoSays("Okay! I'll remind you at " + remindLogic.whenLabel(r.at) + " ⏰");
});

function remindMenu() {
  const items = reminders.map((x) => ({
    label: ("✖ " + remindLogic.whenLabel(x.at) + " · " + x.text)
      .replace(/&/g, "&&")
      .slice(0, 60),
    click: () => cancelReminder(x.id),
  }));
  return [
    { label: "➕ Add a reminder…", click: () => openRemindWindow() },
    { type: "separator" },
    ...(items.length
      ? [{ label: "Click one to cancel it:", enabled: false }, ...items]
      : [{ label: "No reminders yet", enabled: false }]),
  ];
}

// ---------------------------------------------------------------------
// Daily briefing + health breaks.
//  - Briefing: once a day, the first time Momo is open, she greets you with
//    the date and the weather.
//  - Breaks (off by default): every 20 minutes a gentle eye-rest / posture /
//    stretch nudge. No sound.
// Both choices are remembered between runs.
// ---------------------------------------------------------------------
let briefingOn = true;
let breaksOn = false;
let lastBriefing = "";
let breakTimer = null;
let breakCount = 0;

function settingsFile() {
  return path.join(app.getPath("userData"), "settings.json");
}

function loadSettings() {
  try {
    const s = JSON.parse(fs.readFileSync(settingsFile(), "utf8"));
    if (typeof s.briefingOn === "boolean") briefingOn = s.briefingOn;
    if (typeof s.breaksOn === "boolean") breaksOn = s.breaksOn;
    if (typeof s.lastBriefing === "string") lastBriefing = s.lastBriefing;
    if (typeof s.chatterOn === "boolean") chatterOn = s.chatterOn;
    if (typeof s.waterReminders === "boolean") waterReminders = s.waterReminders;
    if (typeof s.reminderSound === "boolean") reminderSound = s.reminderSound;
    if (typeof s.surprisesEnabled === "boolean")
      surprisesEnabled = s.surprisesEnabled;
    if (typeof s.perchEnabled === "boolean") perchEnabled = s.perchEnabled;
  } catch (_) {
    /* first run */
  }
}

function saveSettings() {
  try {
    fs.writeFileSync(
      settingsFile(),
      JSON.stringify({
        briefingOn,
        breaksOn,
        lastBriefing,
        chatterOn,
        waterReminders,
        reminderSound,
        surprisesEnabled,
        perchEnabled,
      }),
    );
  } catch (_) {
    /* not critical */
  }
}

function greetingFor(hour) {
  if (hour < 5) return "Up late? 🌙";
  if (hour < 12) return "Good morning! ☀️";
  if (hour < 17) return "Good afternoon! 🌤️";
  return "Good evening! 🌙";
}

async function showBriefing() {
  const now = new Date();
  // Several short bubbles one after another: a long one would cover her face.
  const lines = [
    greetingFor(now.getHours()),
    now.toLocaleDateString([], {
      weekday: "long",
      day: "numeric",
      month: "long",
    }) + " 📅",
  ];
  try {
    if (await ensureLocation(true)) {
      const data = await fetchForecast();
      if (data) {
        lines.push(weatherLogic.summary(data, weatherLoc.name));
        const alerts = weatherLogic.analyze(data) || [];
        if (alerts.length && alerts[0].text) lines.push(alerts[0].text);
      }
    }
  } catch (_) {
    /* no internet: just the greeting */
  }
  if (newsInBriefing) {
    try {
      await refreshNews(false);
      newsBriefingLines().forEach((line) => lines.push(line));
    } catch (_) {
      /* no news today */
    }
  }
  lines.forEach((line, i) =>
    setTimeout(() => sendCommand("brief:" + line), i * 5500),
  );
}

// Once a day, a few seconds after start-up (her page needs a moment to load).
function maybeAutoBriefing() {
  if (!briefingOn) return;
  const today = new Date().toDateString();
  if (lastBriefing === today) return;
  lastBriefing = today;
  saveSettings();
  setTimeout(showBriefing, 8000);
}

const BREAK_LINES = [
  "👀 Eye break! Look far away for 20 sec",
  "🪑 Sit up straight, relax your shoulders",
  "👀 Blink a few times, rest your eyes",
  "🧘 Stand up and stretch for a minute",
];

function startBreaks() {
  clearInterval(breakTimer);
  breakTimer = null;
  if (!breaksOn) return;
  breakTimer = setInterval(
    () => {
      if (!alive()) return;
      sendCommand("break:" + BREAK_LINES[breakCount % BREAK_LINES.length]);
      breakCount += 1;
    },
    20 * 60 * 1000,
  );
}

// ---------------------------------------------------------------------
// News (Tech, AI & Design): headlines from public RSS feeds. Every story
// has a link you can open or copy from the news window.
// ---------------------------------------------------------------------
const NEWS_REFRESH_MS = 2 * 60 * 60 * 1000; // refresh every 2 hours
const NEWS_FRESH_MS = 10 * 60 * 1000; // reuse results younger than this

let newsInBriefing = true;
let newsMode = "all"; // all | tech | ai | design
let newsSources = null; // null = every source
let newsItems = []; // every story from every chosen source
let newsFailed = [];
let newsFetchedAt = 0;
let newsFetching = null;
let newsTimer = null;
let newsWindow = null;

function newsFile() {
  return path.join(app.getPath("userData"), "news.json");
}

function validNewsMode(m) {
  return newsLogic.MODES.some(([key]) => key === m);
}

// The sources before the list was refreshed (Dec 2026), for older saved files.
const OLD_NEWS_IDS = [
  "hn", "verge", "techcrunch", "ars", "mit-ai", "openai", "hf", "smashing",
  "creativebloq", "nngroup", "uxcollective", "figma", "dezeen", "designboom",
  "creativereview", "creativeboom", "itsnicethat", "adweek", "colossal",
  "hyperallergic", "booooooom",
];

function loadNews() {
  try {
    const s = JSON.parse(fs.readFileSync(newsFile(), "utf8"));
    if (typeof s.inBriefing === "boolean") newsInBriefing = s.inBriefing;
    if (validNewsMode(s.mode)) newsMode = s.mode;
    else if (s.aiOnly === true) newsMode = "ai"; // from the older version
    if (Array.isArray(s.sources)) {
      // Keep the user's choices, drop sources that no longer exist, and
      // switch on sources added since the list was saved.
      const all = newsLogic.FEEDS.map((f) => f.id);
      const known = Array.isArray(s.known) ? s.known : OLD_NEWS_IDS;
      const next = all.filter(
        (id) => s.sources.includes(id) || !known.includes(id),
      );
      newsSources = next.length && next.length < all.length ? next : null;
    }
  } catch (_) {
    /* first run */
  }
}

function saveNews() {
  try {
    fs.writeFileSync(
      newsFile(),
      JSON.stringify({
        inBriefing: newsInBriefing,
        mode: newsMode,
        sources: newsSources,
        known: newsLogic.FEEDS.map((f) => f.id),
      }),
    );
  } catch (_) {
    /* not critical */
  }
}

// Fetches every chosen source (cached for a few minutes unless forced).
async function refreshNews(force) {
  if (newsFetching) return newsFetching;
  if (
    !force &&
    newsItems.length &&
    Date.now() - newsFetchedAt < NEWS_FRESH_MS
  ) {
    return newsItems;
  }
  newsFetching = newsLogic
    .getNews({ sources: newsSources })
    .then((r) => {
      newsItems = r.items;
      newsFailed = r.failed;
      newsFetchedAt = Date.now();
      return newsItems;
    })
    .catch(() => newsItems)
    .finally(() => {
      newsFetching = null;
    });
  return newsFetching;
}

function startNewsTimer() {
  clearInterval(newsTimer);
  setTimeout(() => refreshNews(false), 10 * 1000);
  newsTimer = setInterval(() => refreshNews(true), NEWS_REFRESH_MS);
}

// Her bubble is small, so keep each headline short.
function newsShort(title, icon = "📰") {
  return icon + " " + (title.length > 70 ? title.slice(0, 69) + "…" : title);
}

// Say the top headlines of one view in her bubble, and open the news window
// on that view so the links are right there.
async function sayTopNews(mode, count = 3) {
  momoSays("Let me check the news… 📰");
  newsMode = validNewsMode(mode) ? mode : "all";
  saveNews();
  await refreshNews(false);
  const items = newsLogic.filterMode(newsItems, newsMode, count);
  if (!items.length) {
    momoSays("I couldn't reach the news 🥺 Check your internet");
    return;
  }
  items.forEach((it, i) => {
    setTimeout(
      () =>
        sendCommand(
          "brief:" +
            newsShort(
              it.title,
              it.cat === "design" ? "🎨" : it.cat === "art" ? "🖼️" : "📰",
            ),
        ),
      1500 + i * 5500,
    );
  });
  openNewsWindow();
}

// For the morning briefing: one tech story and one design story.
function newsBriefingLines() {
  const lines = [];
  const tech = newsLogic.filterMode(newsItems, "tech", 1)[0];
  const design = newsLogic.filterMode(newsItems, "design", 1)[0];
  const art = newsLogic.filterMode(newsItems, "art", 1)[0];
  if (tech) lines.push(newsShort(tech.title, "📰"));
  if (design) lines.push(newsShort(design.title, "🎨"));
  if (art) lines.push(newsShort(art.title, "🖼️"));
  return lines;
}

function openNewsWindow() {
  if (newsWindow && !newsWindow.isDestroyed()) {
    newsWindow.focus();
    newsWindow.webContents.send("news:reload");
    return;
  }
  newsWindow = new BrowserWindow({
    width: 480,
    height: 640,
    minWidth: 360,
    minHeight: 360,
    autoHideMenuBar: true,
    title: "News",
    webPreferences: {
      // Only ever loads our own local page.
      nodeIntegration: true,
      contextIsolation: false,
    },
  });
  newsWindow.setMenuBarVisibility(false);
  newsWindow.loadFile(path.join(__dirname, "news.html"));
  newsWindow.on("closed", () => {
    newsWindow = null;
  });
}

function fromNewsWindow(event) {
  return (
    newsWindow &&
    !newsWindow.isDestroyed() &&
    event.sender === newsWindow.webContents
  );
}

ipcMain.handle("news:get", async (event, opts) => {
  if (!fromNewsWindow(event)) return null;
  const o = opts || {};
  if (validNewsMode(o.mode) && o.mode !== newsMode) {
    newsMode = o.mode;
    saveNews();
  }
  await refreshNews(Boolean(o.force));
  return {
    items: newsLogic.filterMode(newsItems, newsMode),
    failed: newsFailed,
    mode: newsMode,
    modes: newsLogic.MODES,
  };
});

ipcMain.handle("news:set-mode", (event, mode) => {
  if (!fromNewsWindow(event) || !validNewsMode(mode)) return;
  newsMode = mode;
  saveNews();
});

function safeHttpUrl(url) {
  try {
    const u = new URL(String(url));
    return u.protocol === "https:" || u.protocol === "http:" ? u.href : null;
  } catch (_) {
    return null;
  }
}

ipcMain.on("news:open", (event, url) => {
  if (!fromNewsWindow(event)) return;
  const href = safeHttpUrl(url);
  if (href) shell.openExternal(href);
});

ipcMain.on("news:copy", (event, url) => {
  if (!fromNewsWindow(event)) return;
  const href = safeHttpUrl(url);
  if (!href) return;
  clipLast = href; // don't list it twice in the clipboard history
  clipboard.writeText(href);
});

function newsMenu() {
  const toggleSource = (id, on) => {
    const all = newsLogic.FEEDS.map((f) => f.id);
    let next = (newsSources || all).filter((x) => x !== id);
    if (on) next = all.filter((x) => x === id || next.includes(x));
    if (!next.length) next = [id]; // keep at least one source
    newsSources = next.length === all.length ? null : next;
    saveNews();
    refreshNews(true);
  };

  const sourceItems = (cat) =>
    newsLogic.FEEDS.filter((f) => f.cat === cat).map((f) => ({
      label: f.name,
      type: "checkbox",
      checked: !newsSources || newsSources.includes(f.id),
      click: (item) => toggleSource(f.id, item.checked),
    }));

  return [
    { label: "📖 Read headlines (with links)…", click: () => openNewsWindow() },
    { label: "🗞️ Top 3 tech & AI", click: () => sayTopNews("tech", 3) },
    { label: "🎨 Top 3 design", click: () => sayTopNews("design", 3) },
    { label: "🖼️ Top 3 art & ads", click: () => sayTopNews("art", 3) },
    {
      label: "Refresh now",
      click: async () => {
        await refreshNews(true);
        momoSays("News updated 📰");
      },
    },
    { type: "separator" },
    {
      label: "Show in the news window",
      submenu: newsLogic.MODES.map(([key, label]) => ({
        label,
        type: "radio",
        checked: newsMode === key,
        click: () => {
          newsMode = key;
          saveNews();
        },
      })),
    },
    {
      label: "Include in morning briefing",
      type: "checkbox",
      checked: newsInBriefing,
      click: (item) => {
        newsInBriefing = item.checked;
        saveNews();
      },
    },
    {
      label: "Sources",
      submenu: [
        { label: "Tech & AI", enabled: false },
        ...sourceItems("tech"),
        { type: "separator" },
        { label: "Design", enabled: false },
        ...sourceItems("design"),
        { type: "separator" },
        { label: "Art, ads & campaigns", enabled: false },
        ...sourceItems("art"),
      ],
    },
  ];
}

// ---------------------------------------------------------------------
// Daily quiz: Momo asks 10 questions a day, spread out. Progress, topics and your streak
// are saved in quiz.json, so they survive a restart.
// ---------------------------------------------------------------------
const QUIZ_PER_DAY = 10;
// Hours of the day (24h clock). Keep as many slots as QUIZ_PER_DAY.
const QUIZ_SLOTS = [9, 10, 11, 12, 14, 15, 16, 17, 19, 20];
const QUIZ_GAP_MS = 20 * 60 * 1000; // at least this long between questions
const QUIZ_SNOOZE_MS = 30 * 60 * 1000; // "Later" waits this long
const QUIZ_W = 400;
const QUIZ_H = 420;

let quiz = {
  enabled: true,
  topics: quizLogic.TOPICS.map(([key]) => key),
  date: "",
  asked: 0,
  correct: 0,
  seen: [],
  lastAskedAt: 0,
  streak: 0,
  lastFullDay: "",
  v: 2,
};
let quizWindow = null;
let quizCurrent = null; // { q, order, bonus, answered }
let quizSnoozeUntil = 0;
let quizTimer = null;

function quizFile() {
  return path.join(app.getPath("userData"), "quiz.json");
}

function myQuestionsFile() {
  return path.join(app.getPath("userData"), "my-questions.json");
}

function loadQuiz() {
  try {
    const s = JSON.parse(fs.readFileSync(quizFile(), "utf8"));
    if (typeof s.enabled === "boolean") quiz.enabled = s.enabled;
    if (Array.isArray(s.topics)) {
      const valid = quizLogic.TOPICS.map(([key]) => key);
      const kept = s.topics.filter((k) => valid.includes(k));
      if (kept.length) quiz.topics = kept;
    }
    if (typeof s.date === "string") quiz.date = s.date;
    if (Number.isInteger(s.asked)) quiz.asked = s.asked;
    if (Number.isInteger(s.correct)) quiz.correct = s.correct;
    if (Array.isArray(s.seen)) quiz.seen = s.seen.slice(-200);
    if (typeof s.lastAskedAt === "number") quiz.lastAskedAt = s.lastAskedAt;
    if (Number.isInteger(s.streak)) quiz.streak = s.streak;
    if (typeof s.lastFullDay === "string") quiz.lastFullDay = s.lastFullDay;
    if (s.v !== 2) {
      // Saved by an older version: switch on the new topic once.
      for (const k of ["art"]) {
        if (!quiz.topics.includes(k)) quiz.topics.push(k);
      }
      quiz.v = 2;
      saveQuiz();
    }
  } catch (_) {
    /* first run */
  }
  quizRollDay();
}

function saveQuiz() {
  try {
    fs.writeFileSync(quizFile(), JSON.stringify(quiz));
  } catch (_) {
    /* not critical */
  }
}

// A new day starts with a fresh score.
function quizRollDay() {
  const today = new Date().toDateString();
  if (quiz.date === today) return;
  quiz.date = today;
  quiz.asked = 0;
  quiz.correct = 0;
  quiz.lastAskedAt = 0;
  saveQuiz();
}

function quizStreak() {
  const yesterday = new Date(Date.now() - 864e5).toDateString();
  return quiz.lastFullDay === quiz.date || quiz.lastFullDay === yesterday
    ? quiz.streak
    : 0;
}

function quizPool() {
  let pool = quizLogic.BANK.filter((q) => quiz.topics.includes(q.topic));
  if (quiz.topics.includes("mine")) {
    try {
      const mine = JSON.parse(fs.readFileSync(myQuestionsFile(), "utf8"));
      pool = pool.concat(quizLogic.cleanCustom(mine));
    } catch (_) {
      /* no custom file yet */
    }
  }
  return pool;
}

function topicLabel(key) {
  const t = quizLogic.TOPICS.find(([k]) => k === key);
  return t ? t[1] : key;
}

function offerQuiz(manual) {
  if (!alive()) return;
  if (quizWindow && !quizWindow.isDestroyed()) {
    if (manual) quizWindow.focus();
    return;
  }

  quizRollDay();
  const pool = quizPool();
  if (!pool.length) {
    momoSays("Turn on a quiz topic first 🧠");
    return;
  }

  const { q, reset } = quizLogic.pick(pool, quiz.seen);
  if (reset) quiz.seen = [];
  quiz.seen = [...quiz.seen, q.id].slice(-200);

  const bonus = quiz.asked >= QUIZ_PER_DAY;
  quizCurrent = {
    q,
    order: quizLogic.shuffled(q.options.length),
    bonus,
    answered: false,
  };

  momoSays(bonus ? "Bonus question! 🎁" : "Quiz time! 🧠");
  openQuizWindow();
}

function openQuizWindow() {
  const b = petWindow.getBounds();
  const area = currentArea();

  const x = clamp(
    Math.round(b.x + WIN_W / 2 - QUIZ_W / 2),
    area.x,
    area.x + area.width - QUIZ_W,
  );
  let y = b.y - QUIZ_H - 8; // above Momo
  if (y < area.y) y = Math.min(b.y + WIN_H + 8, area.y + area.height - QUIZ_H);

  quizWindow = new BrowserWindow({
    x,
    y,
    width: QUIZ_W,
    height: QUIZ_H,
    show: false,
    resizable: false,
    minimizable: false,
    maximizable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    autoHideMenuBar: true,
    title: "Momo's quiz",
    webPreferences: {
      // Only ever loads our own local page.
      nodeIntegration: true,
      contextIsolation: false,
    },
  });
  quizWindow.setMenuBarVisibility(false);
  quizWindow.setAlwaysOnTop(true, "floating");
  quizWindow.loadFile(path.join(__dirname, "quiz.html"));
  // Appears without stealing the keyboard from what you are typing.
  quizWindow.once("ready-to-show", () => {
    if (quizWindow && !quizWindow.isDestroyed()) quizWindow.showInactive();
  });

  quizWindow.on("closed", () => {
    const cur = quizCurrent;
    quizWindow = null;
    quizCurrent = null;
    // Closed without answering: ask again later; the question isn't used up.
    if (cur && !cur.answered) {
      quiz.seen = quiz.seen.filter((id) => id !== cur.q.id);
      quizSnoozeUntil = Date.now() + QUIZ_SNOOZE_MS;
      saveQuiz();
      momoSays("Okay, quiz later 🧠");
    }
  });
}

function fromQuizWindow(event) {
  return (
    quizWindow &&
    !quizWindow.isDestroyed() &&
    quizCurrent &&
    event.sender === quizWindow.webContents
  );
}

// Called when the last question of the day (QUIZ_PER_DAY) is done.
function quizFinishDay() {
  const yesterday = new Date(Date.now() - 864e5).toDateString();
  quiz.streak = quiz.lastFullDay === yesterday ? quiz.streak + 1 : 1;
  quiz.lastFullDay = quiz.date;
  saveQuiz();

  const days = quiz.streak;
  setTimeout(() => {
    momoSays(
      "All " +
        QUIZ_PER_DAY +
        " done! " +
        quiz.correct +
        "/" +
        QUIZ_PER_DAY +
        " correct 🔥 Streak: " +
        days +
        " day" +
        (days === 1 ? "" : "s"),
    );
    if (quiz.correct === QUIZ_PER_DAY) sendCommand("trick:flip");
  }, 3000);
}

ipcMain.handle("quiz:get", (event) => {
  if (!fromQuizWindow(event)) return null;
  const { q, order, bonus } = quizCurrent;
  return {
    label: bonus
      ? "Bonus question 🎁"
      : "Question " + (quiz.asked + 1) + " of " + QUIZ_PER_DAY,
    topic: topicLabel(q.topic),
    question: q.q,
    options: order.map((i) => q.options[i]),
  };
});

ipcMain.handle("quiz:answer", (event, chosen) => {
  if (!fromQuizWindow(event) || quizCurrent.answered) return null;
  const { q, order, bonus } = quizCurrent;
  if (!Number.isInteger(chosen) || chosen < 0 || chosen >= order.length) {
    return null;
  }

  const correctIndex = order.indexOf(q.answer);
  const correct = chosen === correctIndex;
  quizCurrent.answered = true;

  if (!bonus) {
    quiz.asked += 1;
    if (correct) quiz.correct += 1;
    quiz.lastAskedAt = Date.now();
  }
  saveQuiz();

  const happy = ["Correct! 🎉", "Yes! Big brain 🧠", "Nailed it ✨"];
  momoSays(
    correct
      ? happy[Math.floor(Math.random() * happy.length)]
      : "Not quite 🥺 Now you know!",
  );

  if (!bonus && quiz.asked >= QUIZ_PER_DAY) quizFinishDay();

  return { correct, correctIndex, why: q.why || "" };
});

ipcMain.on("quiz:skip", (event) => {
  if (!fromQuizWindow(event) || quizCurrent.answered) return;
  quizCurrent.answered = true;
  if (!quizCurrent.bonus) {
    quiz.asked += 1;
    quiz.lastAskedAt = Date.now();
    saveQuiz();
    if (quiz.asked >= QUIZ_PER_DAY) quizFinishDay();
  }
  quizWindow.close();
});

ipcMain.on("quiz:later", (event) => {
  if (!fromQuizWindow(event)) return;
  quizWindow.close(); // the "closed" handler snoozes it
});

// Checked once a minute: is a question due?
function quizTick() {
  if (!quiz.enabled || !alive()) return;
  if (quizWindow && !quizWindow.isDestroyed()) return;

  quizRollDay();
  const now = Date.now();
  if (quiz.asked >= QUIZ_PER_DAY) return;
  if (now < quizSnoozeUntil || now - quiz.lastAskedAt < QUIZ_GAP_MS) return;
  if (sleeping || !petWindow.isVisible()) return;

  const d = new Date();
  const hour = d.getHours() + d.getMinutes() / 60;
  const due = QUIZ_SLOTS.filter((h) => hour >= h).length;
  if (due > quiz.asked) offerQuiz(false);
}

function startQuizTimer() {
  clearInterval(quizTimer);
  setTimeout(quizTick, 20 * 1000);
  quizTimer = setInterval(quizTick, 60 * 1000);
}

function openMyQuestions() {
  const file = myQuestionsFile();
  try {
    if (!fs.existsSync(file)) {
      fs.writeFileSync(
        file,
        JSON.stringify(
          [
            {
              q: "Example: what is 2 + 2? (edit or delete me!)",
              options: ["3", "4", "5", "22"],
              answer: 1,
              why: "Add your own questions in this file, then save it.",
            },
          ],
          null,
          2,
        ),
      );
    }
    shell.openPath(file);
  } catch (_) {
    momoSays("I couldn't open the file 🥺");
  }
}

function quizMenu() {
  quizRollDay();
  const streak = quizStreak();

  return [
    {
      label:
        "Today: " +
        Math.min(quiz.asked, QUIZ_PER_DAY) +
        "/" +
        QUIZ_PER_DAY +
        " asked · " +
        quiz.correct +
        " correct",
      enabled: false,
    },
    {
      label: "🔥 Streak: " + streak + " day" + (streak === 1 ? "" : "s"),
      enabled: false,
    },
    { type: "separator" },
    {
      label:
        quiz.asked >= QUIZ_PER_DAY ? "🎁 Bonus question" : "🧠 Ask me one now",
      click: () => offerQuiz(true),
    },
    { type: "separator" },
    {
      label: "Daily quiz (" + QUIZ_PER_DAY + " questions a day)",
      type: "checkbox",
      checked: quiz.enabled,
      click: (item) => {
        quiz.enabled = item.checked;
        saveQuiz();
      },
    },
    {
      label: "Topics",
      submenu: quizLogic.TOPICS.map(([key, label]) => ({
        label,
        type: "checkbox",
        checked: quiz.topics.includes(key),
        click: (item) => {
          const next = item.checked
            ? [...new Set([...quiz.topics, key])]
            : quiz.topics.filter((t) => t !== key);
          quiz.topics = next.length ? next : [key]; // keep at least one
          saveQuiz();
        },
      })),
    },
    { label: "✏️ Edit my own questions…", click: () => openMyQuestions() },
  ];
}

// ---------------------------------------------------------------------
// Chit-chat: every so often Momo says something kind (and sometimes takes
// a little bow). Switch it off in Settings.
// ---------------------------------------------------------------------
const CHATTER = [
  "Hi! I'm right here 🌻",
  "Don't forget to drink some water 💧",
  "You're doing great today ✨",
  "Stretch your shoulders for a second 🧘",
  "Look away from the screen for 20 seconds 👀",
  "I'm proud of you 🥹",
  "Snack time? 🍪",
  "Sit up straight, little friend 🌸",
];
let chatterTimer = null;
let chatterOn = true;
let lastChatter = "";

function sayChatter() {
  if (!alive() || sleeping || talking || !petWindow.isVisible()) return false;
  const lines = CHATTER.filter((l) => l !== lastChatter);
  lastChatter = lines[Math.floor(Math.random() * lines.length)];
  sendCommand("say:" + lastChatter);
  if (Math.random() < 0.6) setTimeout(() => sendCommand("trick:bow"), 600);
  return true;
}

function scheduleChatter() {
  clearTimeout(chatterTimer);
  chatterTimer = null;
  if (!chatterOn) return;
  const wait = (8 + Math.random() * 10) * 60 * 1000; // every 8-18 minutes
  chatterTimer = setTimeout(() => {
    // Stay quiet while another window is in front of the user.
    const busy = [quizWindow, newsWindow, xmasWindow, gamesWindow, cameraWindow].some(
      (w) => w && !w.isDestroyed() && w.isFocused(),
    );
    if (!busy) sayChatter();
    scheduleChatter();
  }, wait);
}

// ---------------------------------------------------------------------
// Christmas mode: in December Momo counts down the days, wears her Santa
// hat and lets it snow for a bit once a day. After New Year's Day the hat
// comes off again (only if Christmas mode put it on).
// ---------------------------------------------------------------------
const XMAS_THEME = "Christmas 🎄";
const XMAS_FACTS = [
  "🎄 The decorated Christmas tree comes from Germany, around the 1500s.",
  "🎅 Santa's red suit was made famous by Coca-Cola ads in the 1930s.",
  "❄️ No two snowflakes are exactly alike, but they always have 6 sides.",
  '🎶 "Jingle Bells" was written for Thanksgiving, not Christmas!',
  "🌺 The poinsettia, the red Christmas plant, comes from Mexico.",
  '🇫🇮 In Finland Santa is called Joulupukki, the "Christmas goat".',
  "🇩🇪 In Germany, presents are opened on Christmas Eve, 24 December.",
  "🍪 Germans bake Plätzchen (Christmas cookies) and Lebkuchen (gingerbread).",
];

let xmas = {
  auto: true,
  day: "",
  hatByMode: false,
  decor: true,
  opened: [],
};
let xmasTimer = null;

function xmasFile() {
  return path.join(app.getPath("userData"), "christmas.json");
}

function loadXmas() {
  try {
    const s = JSON.parse(fs.readFileSync(xmasFile(), "utf8"));
    if (typeof s.auto === "boolean") xmas.auto = s.auto;
    if (typeof s.day === "string") xmas.day = s.day;
    if (typeof s.hatByMode === "boolean") xmas.hatByMode = s.hatByMode;
    if (typeof s.decor === "boolean") xmas.decor = s.decor;
    if (Array.isArray(s.opened))
      xmas.opened = s.opened.filter(
        (d) => Number.isInteger(d) && d >= 1 && d <= 24,
      );
  } catch (_) {
    /* first run */
  }
}

function saveXmas() {
  try {
    fs.writeFileSync(xmasFile(), JSON.stringify(xmas));
  } catch (_) {
    /* not critical */
  }
}

function isChristmasSeason() {
  const d = new Date();
  return d.getMonth() === 11 || (d.getMonth() === 0 && d.getDate() === 1);
}

function daysToChristmas() {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  let xm = new Date(now.getFullYear(), 11, 25);
  if (xm < today) xm = new Date(now.getFullYear() + 1, 11, 25);
  return Math.round((xm - today) / 86400000);
}

function xmasCountdownText() {
  const n = daysToChristmas();
  if (n === 0) return "🎄 Frohe Weihnachten! Merry Christmas! 🎁";
  if (n === 1) return "🎁 Only 1 day until Christmas! Morgen ist Weihnachten!";
  return "🎄 " + n + " days until Christmas!";
}

function setCostumeFromXmas(next) {
  costume = next;
  saveCostume();
  sendCommand("costume:" + next);
}

function xmasTick() {
  if (!xmas.auto || !alive() || sleeping || !petWindow.isVisible()) return;
  const today = new Date().toDateString();

  if (isChristmasSeason()) {
    if (xmas.decor && !xmasDecorWin) startXmasDecor();
    if (xmas.day === today) return;
    xmas.day = today;
    if (costume === "none") {
      setCostumeFromXmas("santa");
      xmas.hatByMode = true;
    }
    saveXmas();
    if (daysToChristmas() === 0) {
      momoSays("🎄 Frohe Weihnachten! Merry Christmas! 🎁");
    } else if (adventDay() && !xmas.opened.includes(adventDay())) {
      momoSays("🎁 Today's advent door is ready!");
    }
  } else if (xmas.hatByMode) {
    // Christmas is over: take the hat off, unless you picked another costume.
    if (costume === "santa") setCostumeFromXmas("none");
    xmas.hatByMode = false;
    saveXmas();
  }
  if (!isChristmasSeason() && !xmasDecorForced) stopXmasDecor();
}

function startXmasTimer() {
  clearInterval(xmasTimer);
  setTimeout(xmasTick, 40 * 1000);
  xmasTimer = setInterval(xmasTick, 10 * 60 * 1000);
}

// ---- Christmas window (advent calendar, gift list, card maker) ----
let xmasWindow = null;
let xmasStart = "advent";
let xmasDecorWin = null;
let xmasDecorForced = false;

function adventDay() {
  const d = new Date();
  if (d.getMonth() !== 11) return 0;
  return Math.min(d.getDate(), 24);
}

function openXmasWindow(tab) {
  xmasStart = ["advent", "card"].includes(tab) ? tab : "advent";
  if (xmasWindow && !xmasWindow.isDestroyed()) {
    xmasWindow.focus();
    xmasWindow.webContents.send("xmas:reload");
    return;
  }
  xmasWindow = new BrowserWindow({
    width: 470,
    height: 680,
    minWidth: 380,
    minHeight: 480,
    autoHideMenuBar: true,
    title: "Christmas with Momo",
    webPreferences: {
      // Only ever loads our own local page.
      nodeIntegration: true,
      contextIsolation: false,
    },
  });
  xmasWindow.setMenuBarVisibility(false);
  xmasWindow.loadFile(path.join(__dirname, "christmas.html"));
  xmasWindow.on("closed", () => {
    xmasWindow = null;
  });
}

function fromXmasWindow(event) {
  return (
    xmasWindow &&
    !xmasWindow.isDestroyed() &&
    event.sender === xmasWindow.webContents
  );
}

ipcMain.handle("xmas:get", (event) => {
  if (!fromXmasWindow(event)) return null;
  return {
    day: adventDay(),
    opened: xmas.opened,
    daysLeft: daysToChristmas(),
    start: xmasStart,
  };
});

ipcMain.handle("xmas:open-door", (event, m) => {
  if (!fromXmasWindow(event) || !m) return false;
  const day = Number(m.day);
  if (!Number.isInteger(day) || day < 1 || day > adventDay()) return false;
  if (!xmas.opened.includes(day)) {
    xmas.opened.push(day);
    saveXmas();
  }
  momoSays(("🎁 Door " + day + ": " + String(m.title || "")).slice(0, 70));
  sendCommand("trick:spin");
  return true;
});

ipcMain.handle("xmas:mail", (event, m) => {
  if (!fromXmasWindow(event) || !m) return { ok: false };
  const emailOk = /^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]{2,}$/;
  const to = String(m.to || "")
    .split(/[,;\s]+/)
    .map((x) => x.trim())
    .filter(Boolean);
  if (!to.length || to.length > 10 || !to.every((x) => emailOk.test(x)))
    return { ok: false, error: "Please enter a valid email address 📮" };
  const subject = String(m.subject || "Frohe Weihnachten!").slice(0, 120);
  const body = String(m.body || "").slice(0, 1500);

  // Copy the card picture so it can be pasted into the email.
  try {
    const prefix = "data:image/png;base64,";
    if (
      typeof m.png === "string" &&
      m.png.startsWith(prefix) &&
      m.png.length < 8 * 1024 * 1024
    ) {
      const img = nativeImage.createFromDataURL(m.png);
      if (!img.isEmpty()) clipboard.writeImage(img);
    }
  } catch (_) {
    /* the text still goes out */
  }

  const list = to.join(",");
  const url =
    m.via === "gmail"
      ? "https://mail.google.com/mail/?view=cm&fs=1&to=" +
        encodeURIComponent(list) +
        "&su=" +
        encodeURIComponent(subject) +
        "&body=" +
        encodeURIComponent(body)
      : "mailto:" +
        to.map(encodeURIComponent).join(",") +
        "?subject=" +
        encodeURIComponent(subject) +
        "&body=" +
        encodeURIComponent(body);
  shell.openExternal(url).catch(() => {});
  return { ok: true };
});

ipcMain.handle("xmas:card", (event, m) => {
  if (!fromXmasWindow(event) || !m) return { ok: false };
  const prefix = "data:image/png;base64,";
  if (typeof m.png !== "string" || !m.png.startsWith(prefix))
    return { ok: false };
  if (m.png.length > 8 * 1024 * 1024) return { ok: false };
  try {
    const img = nativeImage.createFromDataURL(m.png);
    if (img.isEmpty()) return { ok: false };
    if (m.action === "copy") {
      clipboard.writeImage(img);
      return { ok: true };
    }
    if (m.action === "save") {
      const file = path.join(
        app.getPath("pictures"),
        "Momo Christmas card " +
          new Date().toISOString().slice(0, 10) +
          " " +
          (Date.now() % 100000) +
          ".png",
      );
      fs.writeFileSync(file, img.toPNG());
      shell.showItemInFolder(file);
      return { ok: true };
    }
  } catch (_) {
    /* fall through */
  }
  return { ok: false };
});

// ---- Desktop decorations: fairy lights and a little tree, click-through ----
function startXmasDecor() {
  if (xmasDecorWin && !xmasDecorWin.isDestroyed()) return;
  if (!alive()) return;
  const display = screen.getDisplayMatching(petWindow.getBounds());
  const b = display.bounds;
  // Where the taskbar starts (bottom of the free area), measured from the top
  // of this window, so the tree and snowman stand right on it.
  const floor = display.workArea.y + display.workArea.height - b.y;
  const win = new BrowserWindow({
    x: b.x,
    y: b.y,
    width: b.width,
    height: b.height,
    frame: false,
    transparent: true,
    backgroundColor: "#00000000",
    resizable: false,
    movable: false,
    focusable: false,
    skipTaskbar: true,
    hasShadow: false,
    alwaysOnTop: true,
    show: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  xmasDecorWin = win;
  win.setIgnoreMouseEvents(true); // clicks pass straight through
  win.setAlwaysOnTop(true, "floating");
  win.loadFile(path.join(__dirname, "xmas-overlay.html"), {
    query: { floor: String(floor) },
  });
  win.webContents.once("did-finish-load", () => {
    if (win.isDestroyed()) return;
    win.showInactive();
    if (alive()) petWindow.moveTop(); // Momo stays in front of the lights
  });
  win.on("closed", () => {
    if (xmasDecorWin === win) xmasDecorWin = null;
  });
}

function stopXmasDecor() {
  if (xmasDecorWin && !xmasDecorWin.isDestroyed()) xmasDecorWin.destroy();
  xmasDecorWin = null;
}

function christmasMenu() {
  const rand = (list) => list[Math.floor(Math.random() * list.length)];
  return [
    { label: "📅 Advent calendar…", click: () => openXmasWindow("advent") },
    { label: "💌 Make a Christmas card…", click: () => openXmasWindow("card") },
    {
      label: "✨ Decorate my desktop (lights & tree)",
      type: "checkbox",
      checked: Boolean(xmasDecorWin && !xmasDecorWin.isDestroyed()),
      click: (item) => {
        xmas.decor = item.checked;
        xmasDecorForced = item.checked;
        saveXmas();
        if (item.checked) startXmasDecor();
        else stopXmasDecor();
      },
    },
    { type: "separator" },
    {
      label: "🎅 Santa hat",
      type: "checkbox",
      checked: costume === "santa",
      click: (item) => {
        xmas.hatByMode = false;
        saveXmas();
        setCostumeFromXmas(item.checked ? "santa" : "none");
      },
    },
    { type: "separator" },
    { label: "🎄 Christmas fact", click: () => momoSays(rand(XMAS_FACTS)) },
    { type: "separator" },
    {
      label: "Christmas mode in December (hat, lights, advent reminder)",
      type: "checkbox",
      checked: xmas.auto,
      click: (item) => {
        xmas.auto = item.checked;
        saveXmas();
      },
    },
  ];
}

// ---------------------------------------------------------------------
// Games with Momo: tic-tac-toe, cookie catch, memory
// match. Scores are saved in games.json.
// ---------------------------------------------------------------------
const GAME_FIELDS = {
  ttt: ["w", "l", "d"],
  cookie: ["best"],
  memory: ["best"],
  snake: ["best"],
  g2048: ["best"],
  wordguess: ["w", "l"],
  hangman: ["w", "l"],
};
let gamesWindow = null;
let gamesStart = "ttt";
let gameStats = {};

function gamesFile() {
  return path.join(app.getPath("userData"), "games.json");
}

// Only known games and plain numbers are kept.
function cleanGameStats(raw) {
  const out = {};
  for (const [game, fields] of Object.entries(GAME_FIELDS)) {
    const src = raw && typeof raw[game] === "object" ? raw[game] : null;
    if (!src) continue;
    out[game] = {};
    for (const f of fields) {
      const n = Number(src[f]);
      out[game][f] = Number.isFinite(n) && n >= 0 && n < 1e7 ? n : 0;
    }
  }
  return out;
}

function loadGames() {
  try {
    gameStats = cleanGameStats(
      JSON.parse(fs.readFileSync(gamesFile(), "utf8")),
    );
  } catch (_) {
    gameStats = {};
  }
}

function saveGames() {
  try {
    fs.writeFileSync(gamesFile(), JSON.stringify(gameStats));
  } catch (_) {
    /* not critical */
  }
}

function openGamesWindow(game) {
  gamesStart = Object.keys(GAME_FIELDS).includes(game) ? game : "ttt";
  if (gamesWindow && !gamesWindow.isDestroyed()) {
    gamesWindow.focus();
    gamesWindow.webContents.send("games:start", gamesStart);
    return;
  }
  gamesWindow = new BrowserWindow({
    width: 460,
    height: 640,
    minWidth: 420,
    minHeight: 560,
    autoHideMenuBar: true,
    title: "Play with Momo",
    webPreferences: {
      // Only ever loads our own local page.
      nodeIntegration: true,
      contextIsolation: false,
    },
  });
  gamesWindow.setMenuBarVisibility(false);
  gamesWindow.loadFile(path.join(__dirname, "games.html"));
  gamesWindow.on("closed", () => {
    gamesWindow = null;
  });
}

function fromGamesWindow(event) {
  return (
    gamesWindow &&
    !gamesWindow.isDestroyed() &&
    event.sender === gamesWindow.webContents
  );
}

ipcMain.handle("games:get", (event) => {
  if (!fromGamesWindow(event)) return null;
  return {
    start: gamesStart,
    stats: gameStats,
  };
});

ipcMain.on("games:save", (event, stats) => {
  if (!fromGamesWindow(event)) return;
  gameStats = { ...gameStats, ...cleanGameStats(stats) };
  saveGames();
});

ipcMain.on("games:say", (event, text) => {
  if (!fromGamesWindow(event) || typeof text !== "string") return;
  momoSays(text.slice(0, 80));
});

ipcMain.on("games:win", (event) => {
  if (!fromGamesWindow(event)) return;
  sendCommand("trick:spin");
});

function gamesMenu() {
  return [
    { label: "❌⭕ Tic-tac-toe", click: () => openGamesWindow("ttt") },
    { label: "🍪 Cookie catch", click: () => openGamesWindow("cookie") },
    { label: "🃏 Memory match", click: () => openGamesWindow("memory") },
    { label: "🐍 Snake", click: () => openGamesWindow("snake") },
    { label: "🔢 2048", click: () => openGamesWindow("g2048") },
    { label: "🔤 Word guess", click: () => openGamesWindow("wordguess") },
    { label: "🪢 Hangman", click: () => openGamesWindow("hangman") },
  ];
}

// ---------------------------------------------------------------------
// Vintage camera: webcam photos (or your own pictures) in old-film styles.
// Every photo is kept in Pictures/Momo Photos, so it is easy to find. The
// camera is only on while the camera window is open; nothing is uploaded.
// ---------------------------------------------------------------------
const PHOTO_EXT = /\.(png|jpe?g)$/i;
const IMPORT_TYPES = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".bmp": "image/bmp",
};
const PHOTO_LINES = [
  "Ooh, a classic! 📷",
  "That one's going in the album 🖼️",
  "So vintage! ✨",
  "Click! Beautiful 🎞️",
  "Frame-worthy! 🌻",
];
let cameraWindow = null;
let cameraStart = "camera";
const thumbCache = new Map(); // name -> { mtime, data }

function photosDir() {
  const dir = path.join(app.getPath("pictures"), "Momo Photos");
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

// Only plain names of photos inside that folder.
function photoPath(name) {
  if (
    typeof name !== "string" ||
    name !== path.basename(name) ||
    !PHOTO_EXT.test(name)
  )
    return null;
  try {
    const file = path.join(photosDir(), name);
    return fs.existsSync(file) ? file : null;
  } catch (_) {
    return null; // Pictures folder not reachable
  }
}

function openPhotosFolder() {
  try {
    shell.openPath(photosDir());
  } catch (_) {
    momoSays("I can't open the Momo Photos folder 🥺");
  }
}

function openCameraWindow(tab) {
  cameraStart = tab === "album" ? "album" : "camera";
  // macOS asks the user once for camera access; the page shows its own
  // "no camera" message if they say no.
  if (cameraStart === "camera" && process.platform === "darwin") {
    systemPreferences.askForMediaAccess("camera").catch(() => {});
  }
  if (cameraWindow && !cameraWindow.isDestroyed()) {
    cameraWindow.focus();
    cameraWindow.webContents.send("camera:tab", cameraStart);
    return;
  }
  cameraWindow = new BrowserWindow({
    width: 560,
    height: 820,
    minWidth: 480,
    minHeight: 660,
    autoHideMenuBar: true,
    backgroundColor: "#1e1916",
    title: "Momo's vintage camera",
    webPreferences: {
      // Only ever loads our own local page.
      nodeIntegration: true,
      contextIsolation: false,
    },
  });
  cameraWindow.setMenuBarVisibility(false);
  cameraWindow.loadFile(path.join(__dirname, "camera.html"));
  cameraWindow.on("closed", () => {
    cameraWindow = null;
  });
  if (cameraStart === "camera") momoSays("Say cheese! 📸");
}

function fromCameraWindow(event) {
  return (
    cameraWindow &&
    !cameraWindow.isDestroyed() &&
    event.sender === cameraWindow.webContents
  );
}

ipcMain.handle("camera:get", (event) =>
  fromCameraWindow(event) ? { start: cameraStart } : null,
);

ipcMain.handle("camera:save", (event, m) => {
  if (!fromCameraWindow(event) || !m) return { ok: false };
  const prefix = "data:image/png;base64,";
  if (
    typeof m.png !== "string" ||
    !m.png.startsWith(prefix) ||
    m.png.length > 40 * 1024 * 1024
  )
    return { ok: false };
  const style = /^[a-z0-9]{1,12}$/.test(m.style) ? m.style : "photo";
  try {
    const d = new Date();
    const p2 = (n) => String(n).padStart(2, "0");
    const stamp =
      d.getFullYear() +
      "-" +
      p2(d.getMonth() + 1) +
      "-" +
      p2(d.getDate()) +
      " " +
      p2(d.getHours()) +
      "." +
      p2(d.getMinutes()) +
      "." +
      p2(d.getSeconds());
    const dir = photosDir();
    let name = "Momo " + stamp + " " + style + ".png";
    for (let n = 2; fs.existsSync(path.join(dir, name)); n++) {
      name = "Momo " + stamp + " " + style + " " + n + ".png";
    }
    fs.writeFileSync(
      path.join(dir, name),
      Buffer.from(m.png.slice(prefix.length), "base64"),
    );
    momoSays(PHOTO_LINES[Math.floor(Math.random() * PHOTO_LINES.length)]);
    return { ok: true, name };
  } catch (error) {
    console.warn("[momo] could not save photo:", error.message);
    return { ok: false };
  }
});

// Every photo in the folder, newest first. The small preview pictures are
// fetched one by one with camera:thumb, so a big album never freezes Momo.
ipcMain.handle("camera:list", (event) => {
  if (!fromCameraWindow(event)) return null;
  let dir;
  let names = [];
  try {
    dir = photosDir();
    names = fs.readdirSync(dir).filter((n) => PHOTO_EXT.test(n));
  } catch (_) {
    return [];
  }
  const list = [];
  for (const name of names) {
    try {
      const st = fs.statSync(path.join(dir, name));
      if (st.isFile()) list.push({ name, time: st.mtimeMs });
    } catch (_) {
      /* vanished meanwhile */
    }
  }
  list.sort((a, b) => b.time - a.time);
  return list.slice(0, 500);
});

ipcMain.handle("camera:thumb", async (event, name) => {
  if (!fromCameraWindow(event)) return "";
  const file = photoPath(name);
  if (!file) return "";
  let time = 0;
  try {
    time = fs.statSync(file).mtimeMs;
  } catch (_) {
    return "";
  }
  const hit = thumbCache.get(name);
  if (hit && hit.mtime === time) return hit.data;

  let data = "";
  try {
    // The system's own thumbnails (Windows / Mac) are made off Momo's thread.
    let img = null;
    if (process.platform !== "linux") {
      img = await nativeImage
        .createThumbnailFromPath(file, { width: 320, height: 320 })
        .catch(() => null);
    }
    if (!img || img.isEmpty()) {
      img = nativeImage.createFromPath(file);
      if (!img.isEmpty()) img = img.resize({ width: 320 });
    }
    if (!img.isEmpty()) data = img.toDataURL();
  } catch (_) {
    /* shown without a preview */
  }
  thumbCache.set(name, { mtime: time, data });
  return data;
});

ipcMain.handle("camera:full", (event, name) => {
  if (!fromCameraWindow(event)) return null;
  const file = photoPath(name);
  if (!file) return null;
  try {
    const mime = /\.png$/i.test(file) ? "image/png" : "image/jpeg";
    return "data:" + mime + ";base64," + fs.readFileSync(file).toString("base64");
  } catch (_) {
    return null;
  }
});

ipcMain.handle("camera:copy", (event, name) => {
  if (!fromCameraWindow(event)) return false;
  const file = photoPath(name);
  if (!file) return false;
  const img = nativeImage.createFromPath(file);
  if (img.isEmpty()) return false;
  clipboard.writeImage(img);
  return true;
});

ipcMain.handle("camera:delete", async (event, name) => {
  if (!fromCameraWindow(event)) return false;
  const file = photoPath(name);
  if (!file) return false;
  try {
    await shell.trashItem(file); // to the Recycle Bin, so it can be restored
    thumbCache.delete(name);
    return true;
  } catch (_) {
    return false;
  }
});

ipcMain.on("camera:open", (event, name) => {
  const file = fromCameraWindow(event) && photoPath(name);
  if (file) shell.openPath(file);
});

ipcMain.on("camera:reveal", (event, name) => {
  const file = fromCameraWindow(event) && photoPath(name);
  if (file) shell.showItemInFolder(file);
});

ipcMain.on("camera:folder", (event) => {
  if (fromCameraWindow(event)) openPhotosFolder();
});

// Pick pictures from your computer; they are styled in the camera window.
ipcMain.handle("camera:import", async (event) => {
  if (!fromCameraWindow(event)) return null;
  const r = await dialog.showOpenDialog(cameraWindow, {
    title: "Choose photos for Momo's camera",
    properties: ["openFile", "multiSelections"],
    filters: [
      { name: "Pictures", extensions: ["jpg", "jpeg", "png", "gif", "webp", "bmp"] },
    ],
  });
  if (r.canceled) return { images: [], skipped: 0 };
  const images = [];
  let skipped = 0;
  for (const file of r.filePaths.slice(0, 12)) {
    try {
      const mime = IMPORT_TYPES[path.extname(file).toLowerCase()];
      if (!mime || fs.statSync(file).size > 30 * 1024 * 1024) {
        skipped += 1;
        continue;
      }
      images.push(
        "data:" + mime + ";base64," + fs.readFileSync(file).toString("base64"),
      );
    } catch (_) {
      skipped += 1;
    }
  }
  skipped += Math.max(0, r.filePaths.length - 12);
  return { images, skipped };
});

function cameraMenu() {
  return [
    { label: "📸 Take photos…", click: () => openCameraWindow("camera") },
    { label: "🖼️ Photo album…", click: () => openCameraWindow("album") },
    {
      label: "📂 Open Momo Photos folder",
      click: () => openPhotosFolder(),
    },
  ];
}

// ---------------------------------------------------------------------
// Costume box: her chosen costume is remembered between runs.
// ---------------------------------------------------------------------
const COSTUMES = [
  ["none", "🌻 Plain Momo"],
  ["party", "🎉 Party hat"],
  ["santa", "🎅 Santa hat"],
  ["crown", "👑 Crown"],
  ["ears", "🐱 Cat ears"],
  ["wizard", "🧙 Wizard hat"],
  ["flowers", "🌸 Flower crown"],
  ["headphones", "🎧 Headphones"],
  ["bow", "🎀 Bow"],
];
let costume = "none";

function costumeFile() {
  return path.join(app.getPath("userData"), "costume.json");
}

function loadCostume() {
  try {
    const saved = JSON.parse(fs.readFileSync(costumeFile(), "utf8"));
    if (COSTUMES.some(([key]) => key === saved.costume))
      costume = saved.costume;
  } catch (_) {
    /* first run: plain Momo */
  }
}

function saveCostume() {
  try {
    fs.writeFileSync(costumeFile(), JSON.stringify({ costume }));
  } catch (_) {
    /* not critical */
  }
}

// ---------------------------------------------------------------------
// Start with the computer, tray icon, Mac / Windows details
// ---------------------------------------------------------------------
let tray = null;

function loginOptions() {
  // When running from source (npm start) the app is "electron <folder>".
  return app.isPackaged
    ? {}
    : { path: process.execPath, args: [app.getAppPath()] };
}

function autoStartEnabled() {
  try {
    return app.getLoginItemSettings(loginOptions()).openAtLogin;
  } catch (_) {
    return false;
  }
}

function setAutoStart(on) {
  try {
    app.setLoginItemSettings({ openAtLogin: on, ...loginOptions() });
  } catch (error) {
    console.warn("[momo] could not change start-with-computer:", error.message);
  }
}

// First launch of an installed Momo: start with the computer from now on.
// Its own marker file, so settings saved by `npm start` don't skip this.
// After that, the user's choice in the menu is kept.
function firstRunDefaults() {
  if (!app.isPackaged) return;
  const file = path.join(app.getPath("userData"), "autostart-set.json");
  try {
    if (fs.existsSync(file)) return;
    setAutoStart(true);
    fs.writeFileSync(file, JSON.stringify({ at: new Date().toISOString() }));
  } catch (_) {
    /* not critical */
  }
}

function toggleMomoVisible() {
  if (!alive()) return;
  if (petWindow.isVisible()) petWindow.hide();
  else {
    petWindow.showInactive();
    petWindow.moveTop();
  }
}

function createTray() {
  try {
    let image = nativeImage.createFromPath(path.join(__dirname, "icon.png"));
    if (image.isEmpty()) return;
    image = image.resize({ width: process.platform === "darwin" ? 18 : 16 });

    tray = new Tray(image);
    tray.setToolTip("Momo 🌻");

    const build = () =>
      Menu.buildFromTemplate([
        { label: "Momo 🌻", enabled: false },
        { type: "separator" },
        {
          label: alive() && petWindow.isVisible() ? "Hide Momo" : "Show Momo",
          click: () => {
            toggleMomoVisible();
          },
        },
        {
          label: "Start when I open my computer",
          type: "checkbox",
          checked: autoStartEnabled(),
          click: (item) => setAutoStart(item.checked),
        },
        { type: "separator" },
        { label: "Quit Momo", click: () => app.quit() },
      ]);

    tray.on("click", toggleMomoVisible);
    tray.on("right-click", () => tray.popUpContextMenu(build()));
    if (process.platform === "darwin") {
      tray.on("mouse-down", () => tray.popUpContextMenu(build()));
    }
  } catch (error) {
    console.warn("[momo] tray icon not available:", error.message);
  }
}

// Only one Momo at a time.
const gotSingleLock = app.requestSingleInstanceLock();
if (!gotSingleLock) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (alive() && !petWindow.isVisible()) toggleMomoVisible();
  });
}

const WIN_W = 112;
const WIN_H = 144;

const WALK_SPEED = 45; // pixels per second
const TICK_MS = 33;
const MIN_WALK_DISTANCE = 70;
const MAX_WALK_DISTANCE = 260;

// ---------------------------------------------------------------------
// Window perching (walk / sleep on the top edge of other apps' windows)
// ---------------------------------------------------------------------
const FEET_SINK = 0; // px. Raise (e.g. 6) to sink her feet into window tops.
const PERCH_INSET = process.platform === "win32" ? 16 : 10; // keep off corners
// get-windows reports Windows bounds in physical pixels; Electron uses DIPs.
// If she floats/sinks on a scaled display (125%/150%), flip this to false.
const WINDOWS_BOUNDS_ARE_PHYSICAL = true;
const POLL_FAST_MS = 200; // while she is standing on a window
const POLL_SLOW_MS = 500; // otherwise
const PERCH_CHANCE = 0.45; // chance a ground walk heads for a window
const DROP_CHANCE = 0.3; // chance a window walk ends by hopping down
// Climbing: she walks to a window's side wall and climbs up to its top edge.
const CLIMB_SPEED = 55; // pixels per second
const CLIMB_GAP = 50; // her centre sits this far from the wall (body + hands)
const WALL_PAD = process.platform === "win32" ? 7 : 0; // invisible window border
const MIN_PERCH_W = 240;
const MIN_PERCH_H = 120;
const SNAP_UP = 90; // dropped this far below a window top? she hops up onto it
const SNAP_SIDE = 24; // dropped this far outside a window's edge? still counts
// Room she needs above a window top. Her sprite starts ~45px below the top of
// her (transparent) window, so on Windows she may overlap the screen top a bit.
const PERCH_ROOM = process.platform === "win32" ? WIN_H - 44 : WIN_H;
const IGNORED_OWNERS = new Set([
  "Window Server",
  "Dock",
  "Control Center",
  "Notification Center",
  "Spotlight",
  "SystemUIServer",
  "Screenshot",
]);
const IGNORED_TITLES = new Set([
  "Program Manager",
  "Windows Input Experience",
  "Settings", // UWP shells often report odd frames; remove if you want it
]);
const DEBUG = process.env.MOMO_DEBUG === "1";

// ---------------------------------------------------------------------
// Surprises (weather now; portal and UFO can plug into runSurprise later)
// ---------------------------------------------------------------------
const SURPRISE_EVERY_MS = 4 * 60 * 60 * 1000; // a surprise every 4 hours
const WEATHER_MIN_MS = 25 * 1000;
const WEATHER_MAX_MS = 40 * 1000;
const WEATHER_TYPES = ["rain", "snow", "sakura"];

let overlay = null;
let overlayTimer = null;
let weatherActive = null;
let surprisesEnabled = true;
let surpriseTimer = null;
let listening = false;
let waterReminders = true;
let reminderSound = true; // the little chime for water reminders and alerts

let petWindow = null;
let movementTimer = null;
let pollTimer = null;

let paused = false;
let sleeping = false;
let talking = false;
let direction = 1;
let targetX = null;
let restingUntil = 0;
let lastTick = 0;
let lastFacing = null;

// Momo's real position is tracked as a float; reading it back from
// getBounds() every tick loses sub-pixel steps on scaled displays.
let posX = null;
let needsSync = true;

// Perching state
let perchEnabled = true;
let perchingAvailable = true;
let pollFailures = 0;
let polling = false;
let getWindowsModule = null;
let allWindows = [];
let perches = [];
let surface = null; // the perch she is standing on, or null for the ground
let plan = null; // { perchId } or { drop: true }
let tween = null; // active hop / fall animation
let climb = null; // { id, side, y } while she is climbing a wall

const clamp = (v, lo, hi) => Math.max(lo, Math.min(v, hi));

function alive() {
  return petWindow && !petWindow.isDestroyed();
}

function sendCommand(command) {
  if (alive()) petWindow.webContents.send("pet:command", command);
}

function face(dir) {
  if (dir === lastFacing) return;
  lastFacing = dir;
  sendCommand(dir === 1 ? "face-right" : "face-left");
}

function stopMovement() {
  if (movementTimer !== null) {
    clearInterval(movementTimer);
    movementTimer = null;
  }
}

function currentArea() {
  return screen.getDisplayMatching(petWindow.getBounds()).workArea;
}

// ---------------------------------------------------------------------
// Perch helpers
// ---------------------------------------------------------------------
function perchRange(p) {
  const minX = p.left + PERCH_INSET - WIN_W / 2;
  const maxX = Math.max(minX, p.right - PERCH_INSET - WIN_W / 2);
  return { minX, maxX };
}

function perchY(p) {
  return p.top - WIN_H + FEET_SINK;
}

// Where her window sits (x) while she is standing against a side wall.
function wallBaseX(p, side) {
  const centre =
    side === "left"
      ? p.wallLeft + WALL_PAD - CLIMB_GAP
      : p.wallRight - WALL_PAD + CLIMB_GAP;
  return centre - WIN_W / 2;
}

function climbable(p, side, area) {
  const x = wallBaseX(p, side);
  const groundTop = area.y + area.height - WIN_H;
  return (
    x >= area.x &&
    x <= area.x + area.width - WIN_W &&
    groundTop - perchY(p) > 30
  );
}

// ---- Climbing body language: runs inside Momo's window and animates her real sprite
// in place (no drawn hands/feet, nothing cloned): reach, grip, pull, weight shift, pause.
const CLIMB_SCRIPT = String.raw`
(function () {
  // Climbing = body language only. The real #sprite is animated in place (nothing is cloned,
  // hidden or drawn), as an extra layer added on top of her normal idle/walk animation.
  if (!window.__momoClimb) {
    var anims = [];
    var saved = null;   // inline styles we override while climbing, restored afterwards
    var stopAll = function () {
      anims.forEach(function (a) { try { a.cancel(); } catch (e) {} });
      anims = [];
      if (saved) {
        if (saved.sprite) saved.sprite.style.animation = saved.anim;
        if (saved.hands) saved.hands.style.display = saved.display;
        saved = null;
      }
    };
    window.__momoClimb = function (dir) {
      stopAll();
      if (!dir) return;
      var sprite = document.getElementById("sprite");
      if (!sprite || !sprite.animate) return;
      var hands = document.getElementById("hands");

      // While climbing: no drawn hands and no fast CSS bounce, only the motion below.
      saved = { sprite: sprite, anim: sprite.style.animation, hands: hands, display: hands ? hands.style.display : "" };
      sprite.style.animation = "none";
      if (hands) hands.style.display = "none";

      var unit = Math.max(1, Math.round((sprite.offsetWidth || 82) / 24));  // one sprite pixel, whole screen pixels
      var STROKE_MS = 1300;
      // One stroke = reach, grip, pull, weight shift, pause. The window rises steadily, so
      // during the grip she sinks back a pixel or two (holding on) and the pull catches up.
      // x: toward wall (+) / away (-), y: down (+) / up (-), both in sprite pixels; r: tilt toward wall, degrees.
      function K(o, x, y, r) { return { o: o, x: x, y: y, r: r }; }
      var strokes = [
        { s: 1.0, wobble: false, pause: 0.86 },
        { s: 0.7, wobble: false, pause: 0.82 },
        { s: 1.0, wobble: false, pause: 0.88 },
        { s: 0.8, wobble: true,  pause: 0.80 }   // a small clumsy wobble in this pause
      ];
      var move = [], tilt = [];
      strokes.forEach(function (st, i) {
        var s = st.s;
        var f = [
          K(0.00, 0, 0, 0),
          K(0.10, 1, 0, 1.5 * s),       // reach toward the wall
          K(0.24, 1, 1, 1.1 * s),       // grip: hold on while the window keeps rising
          K(0.38, 1, 2, 0.9 * s),       // still gripping
          K(0.48, 1, -1, 0.4 * s),      // pull up fast
          K(0.58, 0, -1, 0),            // body comes up over the hold
          K(0.68, -1, 0, -0.6 * s),     // weight shift back
          K(st.pause, 0, 0, 0),         // small pause
          K(1.00, 0, 0, 0)
        ];
        if (st.wobble) {
          f.splice(f.length - 1, 0, K(0.86, 0, 0, -1.2), K(0.90, 0, 0, 0.9), K(0.94, 0, 0, -0.4));
        }
        f.forEach(function (k) {
          var off = (i + k.o) / strokes.length;
          move.push({ offset: off, transform: "translate(" + (dir * k.x * unit) + "px," + (k.y * unit) + "px)", easing: "step-end" });
          tilt.push({ offset: off, transform: "rotate(" + (dir * k.r) + "deg)", easing: "ease-in-out" });
        });
      });
      function clean(list) {
        var out = [];
        list.forEach(function (k) { if (out.length && out[out.length - 1].offset === k.offset) out.pop(); out.push(k); });
        out[0].offset = 0; out[out.length - 1].offset = 1;
        return out;
      }
      var opts = { duration: strokes.length * STROKE_MS, iterations: Infinity, composite: "add" };
      anims.push(sprite.animate(clean(move), opts));
      anims.push(sprite.animate(clean(tilt), opts));
    };
  }
})();
`;

function climbFx(side) {
  if (!alive()) return;
  // wall on her right when she stands left of the window ("left" wall)
  const arg = side ? (side === "left" ? 1 : -1) : 0;
  petWindow.webContents
    .executeJavaScript(CLIMB_SCRIPT + "\n;window.__momoClimb(" + arg + ");")
    .catch(() => {});
}

function endClimb() {
  if (!climb) return;
  climb = null;
  sendCommand("climb-end");
  climbFx(null);
}

function toDip(b) {
  if (process.platform === "win32" && WINDOWS_BOUNDS_ARE_PHYSICAL) {
    try {
      const p1 = screen.screenToDipPoint({ x: b.x, y: b.y });
      const p2 = screen.screenToDipPoint({
        x: b.x + b.width,
        y: b.y + b.height,
      });
      return { x: p1.x, y: p1.y, width: p2.x - p1.x, height: p2.y - p1.y };
    } catch (_) {
      /* fall through to raw bounds */
    }
  }
  return { x: b.x, y: b.y, width: b.width, height: b.height };
}

function computePerches(list, area) {
  const result = [];

  list.forEach((w, i) => {
    if (w.width < MIN_PERCH_W || w.height < MIN_PERCH_H) return;
    if (IGNORED_OWNERS.has(w.ownerName)) return;
    if (
      process.platform === "win32" &&
      (!w.title || IGNORED_TITLES.has(w.title))
    ) {
      return;
    }

    const left = Math.max(w.x, area.x);
    const right = Math.min(w.x + w.width, area.x + area.width);
    if (right - left < MIN_PERCH_W / 2) return;

    // Needs room above for her, and must be above the taskbar/dock.
    if (w.y < area.y + PERCH_ROOM) return;
    if (w.y > area.y + area.height - 60) return;

    // Skip edges hidden behind a window in front of them.
    const midX = (left + right) / 2;
    const covered = list
      .slice(0, i)
      .some(
        (f) =>
          f.width >= 100 &&
          f.height >= 60 &&
          midX >= f.x &&
          midX <= f.x + f.width &&
          w.y + 2 >= f.y &&
          w.y + 2 <= f.y + f.height,
      );
    if (covered) return;

    result.push({
      id: w.id,
      left,
      right,
      top: w.y,
      wallLeft: w.x,
      wallRight: w.x + w.width,
    });
  });

  return result;
}

function refreshPerches() {
  if (!alive()) return;

  perches = perchEnabled ? computePerches(allWindows, currentArea()) : [];
  if (DEBUG) console.log("[momo] perches:", perches);

  if (climb && !tween && !perches.some((x) => x.id === climb.id)) {
    fallToGround(); // the window vanished while she was climbing it
    return;
  }

  if (!surface || tween) return;

  const p = perches.find((x) => x.id === surface.id);
  if (!p) {
    fallToGround(); // window closed, minimised, covered or moved away
    return;
  }

  // Follow the window if it moved or resized.
  const dx = p.left - surface.left;
  surface = p;

  const r = perchRange(p);
  posX = clamp((posX ?? petWindow.getBounds().x) + dx, r.minX, r.maxX);
  if (targetX !== null) targetX += dx;

  petWindow.setBounds({
    x: Math.round(posX),
    y: perchY(p),
    width: WIN_W,
    height: WIN_H,
  });
}

async function pollWindows() {
  if (polling || !perchingAvailable || !alive()) return;
  polling = true;

  try {
    if (!getWindowsModule) getWindowsModule = import("get-windows");
    const mod = await getWindowsModule;
    // On macOS, window titles need Screen Recording permission and URLs need Accessibility;
    // Momo only needs positions and app names, so don't require either (otherwise the call
    // fails and perching gets switched off).
    const raw = await mod.openWindows(
      process.platform === "darwin"
        ? { accessibilityPermission: false, screenRecordingPermission: false }
        : undefined,
    );

    allWindows = raw
      .filter((w) => w.bounds && w.owner && w.owner.processId !== process.pid)
      .map((w) => {
        const b = toDip(w.bounds);
        return {
          id: `${w.owner.processId}:${w.id}`,
          x: b.x,
          y: b.y,
          width: b.width,
          height: b.height,
          title: w.title || "",
          ownerName: w.owner.name || "",
        };
      });

    pollFailures = 0;
    refreshPerches();
  } catch (error) {
    pollFailures += 1;
    console.warn("[momo] could not read windows:", error.message);

    if (pollFailures >= 3) {
      perchingAvailable = false;
      allWindows = [];
      perches = [];
      console.warn("[momo] window perching disabled; staying on the ground.");
      if (surface) fallToGround();
    }
  } finally {
    polling = false;
  }
}

function schedulePoll() {
  clearTimeout(pollTimer);
  if (!perchingAvailable) return;

  pollTimer = setTimeout(
    async () => {
      await pollWindows();
      schedulePoll();
    },
    surface ? POLL_FAST_MS : POLL_SLOW_MS,
  );
}

// ---------------------------------------------------------------------
// Hops and falls
// ---------------------------------------------------------------------
function startTween({ toX, toY, arc = 0, dur, ease = "smooth", onDone }) {
  const b = petWindow.getBounds();
  tween = {
    fromX: b.x,
    fromY: b.y,
    toX,
    toY,
    arc,
    dur,
    ease,
    onDone,
    start: Date.now(),
  };
}

function stepTween(now) {
  const t = Math.min(1, (now - tween.start) / tween.dur);
  const e = tween.ease === "in" ? t * t : t * t * (3 - 2 * t);

  const x = tween.fromX + (tween.toX - tween.fromX) * e;
  const y =
    tween.fromY + (tween.toY - tween.fromY) * e - tween.arc * 4 * t * (1 - t);

  petWindow.setBounds({
    x: Math.round(x),
    y: Math.round(y),
    width: WIN_W,
    height: WIN_H,
  });

  if (t >= 1) {
    const done = tween.onDone;
    posX = tween.toX;
    needsSync = true;
    tween = null;
    restingUntil = Date.now() + 400;
    if (done) done();
  }
}

function hopUp(p) {
  const r = perchRange(p);
  const b = petWindow.getBounds();

  sendCommand("hop");
  startTween({
    toX: clamp(b.x, r.minX, r.maxX),
    toY: perchY(p),
    arc: 50,
    dur: 450,
    onDone: () => {
      const fresh = perches.find((x) => x.id === p.id);
      if (fresh) {
        surface = fresh;
        targetX = null;
      } else {
        fallToGround();
      }
    },
  });
}

function fallTo(target, onLanded) {
  const b = petWindow.getBounds();
  const area = currentArea();
  let toX;
  let toY;

  if (target) {
    const r = perchRange(target);
    toX = clamp(b.x, r.minX, r.maxX);
    toY = perchY(target);
  } else {
    toX = clamp(b.x, area.x, area.x + area.width - WIN_W);
    toY = area.y + area.height - WIN_H;
  }

  endClimb();
  surface = null;
  plan = null;
  targetX = null;

  const goingUp = toY < b.y;

  startTween({
    toX,
    toY,
    arc: goingUp ? 40 : 0, // hop up, or drop down with gravity
    dur: goingUp ? 450 : Math.min(700, 250 + Math.abs(toY - b.y) * 0.8),
    ease: goingUp ? "smooth" : "in",
    onDone: onLanded,
  });
}

function fallToGround() {
  fallTo(null);
}

function startClimb(p, side) {
  const b = petWindow.getBounds();
  climb = { id: p.id, side, y: b.y };
  face(side === "left" ? 1 : -1); // face the wall
  sendCommand("climb-start");
  climbFx(side);
}

// She reaches the top: swing over the edge onto the window's top.
function mantle(p, side) {
  endClimb();

  const r = perchRange(p);
  sendCommand("hop");

  startTween({
    toX: side === "left" ? r.minX : r.maxX,
    toY: perchY(p),
    arc: 14,
    dur: 350,
    onDone: () => {
      const fresh = perches.find((x) => x.id === p.id);
      if (fresh) {
        surface = fresh;
        targetX = null;
      } else {
        fallToGround();
      }
    },
  });
}

// Used by the menu: send her to climb the nearest window right now.
function assignClimbPlan() {
  if (!alive() || surface || climb || tween || !perches.length) return;

  const area = currentArea();
  const b = petWindow.getBounds();
  let best = null;

  for (const p of perches) {
    for (const side of ["left", "right"]) {
      if (!climbable(p, side, area)) continue;
      const d = Math.abs(wallBaseX(p, side) - b.x);
      if (!best || d < best.d) best = { p, side, d };
    }
  }

  if (!best) return;

  targetX = Math.round(wallBaseX(best.p, best.side));
  direction = targetX >= b.x ? 1 : -1;
  plan = { perchId: best.p.id, side: best.side };
  restingUntil = 0;
  needsSync = true;
}

function landAfterDrag() {
  if (!alive()) return;

  const b = petWindow.getBounds();
  const feet = b.y + WIN_H - FEET_SINK;
  const centre = b.x + WIN_W / 2;

  // Any window edge under her (or a little above her feet) can catch her;
  // the edge closest to her feet wins.
  const spots = perches
    .filter(
      (p) =>
        centre >= p.left - SNAP_SIDE &&
        centre <= p.right + SNAP_SIDE &&
        p.top >= feet - SNAP_UP,
    )
    .sort((a, c) => Math.abs(a.top - feet) - Math.abs(c.top - feet));

  if (DEBUG) {
    console.log("[momo] dropped: feet", feet, "centre", centre, "spots", spots);
  }

  const target = spots[0] || null;

  fallTo(target, () => {
    if (target) {
      const fresh = perches.find((x) => x.id === target.id);
      if (fresh) surface = fresh;
    }
  });
}

// ---------------------------------------------------------------------
// Walking
// ---------------------------------------------------------------------
function chooseNextDestination(currentX, minX, maxX) {
  const roomLeft = currentX - minX;
  const roomRight = maxX - currentX;

  if (roomRight < MIN_WALK_DISTANCE) {
    direction = -1;
  } else if (roomLeft < MIN_WALK_DISTANCE) {
    direction = 1;
  } else if (Math.random() < 0.35) {
    direction *= -1;
  }

  const distance =
    MIN_WALK_DISTANCE + Math.random() * (MAX_WALK_DISTANCE - MIN_WALK_DISTANCE);

  targetX = Math.round(
    Math.max(minX, Math.min(currentX + direction * distance, maxX)),
  );

  plan = null;

  if (!surface && perches.length && Math.random() < PERCH_CHANCE) {
    const p = perches[Math.floor(Math.random() * perches.length)];
    const area = currentArea();
    const sides = ["left", "right"]
      .filter((side) => climbable(p, side, area))
      .sort(
        (a, b) =>
          Math.abs(wallBaseX(p, a) - currentX) -
          Math.abs(wallBaseX(p, b) - currentX),
      );

    if (sides.length) {
      // Walk to the side wall and climb up it.
      targetX = Math.round(wallBaseX(p, sides[0]));
      direction = targetX >= currentX ? 1 : -1;
      plan = { perchId: p.id, side: sides[0] };
    } else {
      // No room beside the wall (screen edge): hop up from the nearer end.
      const r = perchRange(p);
      const edgeX =
        Math.abs(currentX - r.minX) < Math.abs(currentX - r.maxX)
          ? r.minX
          : r.maxX;

      targetX = Math.round(clamp(edgeX, minX, maxX));
      direction = targetX >= currentX ? 1 : -1;
      plan = { perchId: p.id };
    }
  } else if (surface && Math.random() < DROP_CHANCE) {
    plan = { drop: true }; // after this walk, hop back down
  }

  // Short rest before the next little walk.
  restingUntil = Date.now() + 700 + Math.random() * 1800;
}

function startMovement() {
  if (movementTimer !== null || !alive()) return;

  lastTick = Date.now();

  movementTimer = setInterval(() => {
    if (!alive()) {
      stopMovement();
      return;
    }

    const now = Date.now();

    // Hops and falls run even while she is paused or asleep.
    if (tween) {
      stepTween(now);
      lastTick = now;
      return;
    }

    if (paused || sleeping || talking) {
      lastTick = now;
      return;
    }

    // Climbing a wall: follow the window and rise until she reaches its top.
    if (climb) {
      const p = perches.find((x) => x.id === climb.id);
      if (!p) {
        fallToGround();
        lastTick = now;
        return;
      }

      const dt = Math.min((now - lastTick) / 1000, 0.1);
      lastTick = now;

      const topY = perchY(p);
      const baseX = wallBaseX(p, climb.side);
      climb.y = Math.max(topY, climb.y - CLIMB_SPEED * dt);
      posX = baseX;

      petWindow.setBounds({
        x: Math.round(baseX),
        y: Math.round(climb.y),
        width: WIN_W,
        height: WIN_H,
      });

      if (climb.y <= topY) mantle(p, climb.side);
      return;
    }

    const bounds = petWindow.getBounds();
    const area = screen.getDisplayMatching(bounds).workArea;

    let minX;
    let maxX;
    let y;

    if (surface) {
      const r = perchRange(surface);
      minX = r.minX;
      maxX = r.maxX;
      y = perchY(surface);
    } else {
      minX = area.x;
      maxX = Math.max(minX, area.x + area.width - WIN_W);
      y = area.y + area.height - WIN_H;
    }

    // Re-sync if she was dragged / moved by something else.
    if (needsSync || posX === null || Math.abs(bounds.x - posX) > 3) {
      posX = bounds.x;
      needsSync = false;
    }

    if (targetX === null || targetX < minX || targetX > maxX) {
      chooseNextDestination(posX, minX, maxX);
    }

    if (now < restingUntil) {
      lastTick = now;
      return;
    }

    const elapsed = Math.min((now - lastTick) / 1000, 0.1);
    lastTick = now;

    const step = WALK_SPEED * elapsed;
    const remaining = targetX - posX;
    let arrived = false;

    if (Math.abs(remaining) <= step) {
      posX = targetX;
      arrived = true;
    } else {
      direction = remaining > 0 ? 1 : -1;
      posX += direction * step;
    }

    petWindow.setBounds({
      x: Math.round(posX),
      y,
      width: WIN_W,
      height: WIN_H,
    });

    face(direction);

    if (!arrived) return;

    if (plan && plan.perchId) {
      const p = perches.find((x) => x.id === plan.perchId);
      const side = plan.side;
      plan = null;
      if (p) {
        if (side) startClimb(p, side);
        else hopUp(p);
        return;
      }
    } else if (plan && plan.drop) {
      plan = null;
      fallToGround();
      return;
    }

    chooseNextDestination(posX, minX, maxX);
  }, TICK_MS);
}

function startFromLeft() {
  if (!alive()) return;

  const area = currentArea();

  petWindow.setBounds({
    x: area.x,
    y: area.y + area.height - WIN_H,
    width: WIN_W,
    height: WIN_H,
  });

  posX = area.x;
  needsSync = true;
  direction = 1;
  targetX = null;
  restingUntil = 0;
  lastFacing = null;
  surface = null;
  plan = null;
  tween = null;
  endClimb();
  paused = false;
  sleeping = false;
  talking = false;

  face(1);
  sendCommand("walk");
  startMovement();
}

// A full-screen, click-through window that draws the weather. It exists only
// while the weather lasts, so it costs nothing the rest of the time.
function stopWeather() {
  clearTimeout(overlayTimer);
  overlayTimer = null;

  if (overlay && !overlay.isDestroyed()) overlay.destroy();
  overlay = null;

  if (weatherActive) {
    weatherActive = null;
    sendCommand("weather-end");
  }
}

function startWeather(
  type = WEATHER_TYPES[Math.floor(Math.random() * WEATHER_TYPES.length)],
  ms = WEATHER_MIN_MS + Math.random() * (WEATHER_MAX_MS - WEATHER_MIN_MS),
) {
  if (!alive()) return;

  stopWeather();

  const b = screen.getDisplayMatching(petWindow.getBounds()).bounds;

  const win = new BrowserWindow({
    x: b.x,
    y: b.y,
    width: b.width,
    height: b.height,
    frame: false,
    transparent: true,
    backgroundColor: "#00000000",
    resizable: false,
    movable: false,
    focusable: false, // never steals focus from your apps
    skipTaskbar: true,
    hasShadow: false,
    alwaysOnTop: true,
    show: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  overlay = win;
  weatherActive = type;

  win.setIgnoreMouseEvents(true); // clicks pass straight through
  win.setAlwaysOnTop(true, "floating");
  win.loadFile(path.join(__dirname, "overlay.html"));

  win.webContents.once("did-finish-load", () => {
    if (win.isDestroyed()) return;
    win.showInactive();
    if (alive()) petWindow.moveTop(); // keep Momo in front of the weather
    win.webContents
      .executeJavaScript(
        `window.startWeather(${JSON.stringify(type)}, ${Math.round(ms)})`,
      )
      .catch(() => {});
    sendCommand("weather-" + type);
  });

  overlayTimer = setTimeout(stopWeather, ms + 800);
}

// ---------------------------------------------------------------------
// Real weather (Open-Meteo, no account or key needed)
// ---------------------------------------------------------------------
const WEATHER_CHECK_MS = 15 * 60 * 1000;
let weatherAlerts = true;
let weatherLoc = null; // { lat, lon, name }
let weatherTimer = null;
let weatherSeen = {};
let weatherAskedForCity = false;
let cityWindow = null;

function weatherFile() {
  return path.join(app.getPath("userData"), "weather.json");
}

function loadWeatherLoc() {
  try {
    const saved = JSON.parse(fs.readFileSync(weatherFile(), "utf8"));
    if (saved && saved.loc) weatherLoc = saved.loc;
    if (typeof saved.alerts === "boolean") weatherAlerts = saved.alerts;
  } catch (_) {
    /* first run: no saved location yet */
  }
}

function saveWeatherLoc() {
  try {
    fs.writeFileSync(
      weatherFile(),
      JSON.stringify({
        loc: weatherLoc,
        alerts: weatherAlerts,
      }),
    );
  } catch (_) {
    /* not critical */
  }
}

async function getJson(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(12000) });
  if (!res.ok) throw new Error("HTTP " + res.status);
  return res.json();
}

// Rounded to 2 decimals (about 1 km): plenty for weather, and your exact
// position never leaves the computer.
const roundCoord = (n) => Math.round(n * 100) / 100;

// Windows' own location service (Wi-Fi / GPS based, much better than a guess
// from the internet connection). Needs Settings > Privacy > Location turned on.
function windowsLocation() {
  if (process.platform !== "win32") return Promise.resolve(null);
  const script = [
    "Add-Type -AssemblyName System.Device",
    "$w = New-Object System.Device.Location.GeoCoordinateWatcher",
    "$null = $w.TryStart($false, [TimeSpan]::FromSeconds(10))",
    "for ($i = 0; $i -lt 20 -and $w.Position.Location.IsUnknown; $i++) { Start-Sleep -Milliseconds 500 }",
    "$l = $w.Position.Location",
    "if (-not $l.IsUnknown) { [string]::Format([cultureinfo]::InvariantCulture, '{0} {1}', $l.Latitude, $l.Longitude) }",
    "$w.Stop()",
  ].join("; ");
  return new Promise((resolve) => {
    execFile(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-Command", script],
      { windowsHide: true, timeout: 25000 },
      (_error, stdout) => {
        const [lat, lon] = String(stdout || "")
          .trim()
          .split(/\s+/)
          .map(Number);
        const ok =
          Number.isFinite(lat) &&
          Number.isFinite(lon) &&
          Math.abs(lat) <= 90 &&
          Math.abs(lon) <= 180 &&
          !(lat === 0 && lon === 0);
        resolve(ok ? { lat: roundCoord(lat), lon: roundCoord(lon) } : null);
      },
    );
  });
}

// A town / city name for a (rounded) position.
async function placeName(lat, lon) {
  try {
    const d = await getJson(
      "https://api.bigdatacloud.net/data/reverse-geocode-client?localityLanguage=en&latitude=" +
        lat +
        "&longitude=" +
        lon,
    );
    return (d && (d.city || d.locality || d.principalSubdivision)) || null;
  } catch (_) {
    return null;
  }
}

// Both the briefing and the weather check may ask at start-up: look once.
let detecting = null;
function detectLocation() {
  if (!detecting) {
    detecting = findLocation().finally(() => {
      detecting = null;
    });
  }
  return detecting;
}

async function findLocation() {
  const dev = await windowsLocation();
  if (dev) {
    const name = await placeName(dev.lat, dev.lon);
    return { lat: dev.lat, lon: dev.lon, name: name || "your area", source: "device" };
  }
  const ip = await ipLocation();
  return ip ? { ...ip, source: "ip" } : null;
}

// Rough location from your internet connection (city level only, often the
// city of your internet provider): only used when Windows location is off.
async function ipLocation() {
  try {
    const d = await getJson("https://ipwho.is/");
    if (d && d.success !== false && typeof d.latitude === "number") {
      return { lat: d.latitude, lon: d.longitude, name: d.city || "your area" };
    }
  } catch (_) {
    /* try the next service */
  }
  try {
    const d = await getJson("https://ipapi.co/json/");
    if (d && typeof d.latitude === "number") {
      return { lat: d.latitude, lon: d.longitude, name: d.city || "your area" };
    }
  } catch (_) {
    /* give up below */
  }
  return null;
}

async function geocodeCity(name) {
  const d = await getJson(
    "https://geocoding-api.open-meteo.com/v1/search?count=1&language=en&format=json&name=" +
      encodeURIComponent(name),
  );
  const r = d && d.results && d.results[0];
  if (!r) return null;
  // label shows region and country, so a same-named town elsewhere is obvious
  const label = [...new Set([r.name, r.admin1, r.country].filter(Boolean))].join(
    ", ",
  );
  return {
    lat: r.latitude,
    lon: r.longitude,
    name: r.name,
    label,
    source: "city",
  };
}

async function fetchForecast() {
  if (!weatherLoc) return null;
  return getJson(
    "https://api.open-meteo.com/v1/forecast?latitude=" +
      weatherLoc.lat +
      "&longitude=" +
      weatherLoc.lon +
      "&current=temperature_2m,weather_code,is_day" +
      "&hourly=precipitation_probability,weather_code" +
      "&forecast_hours=6&timezone=auto",
  );
}

function momoSays(text) {
  sendCommand("say:" + text);
}

// A city you typed is kept. A detected location is looked up again once a
// day, so it follows you when you travel.
async function ensureLocation(quiet) {
  const today = new Date().toDateString();
  if (weatherLoc && (weatherLoc.source === "city" || weatherLoc.day === today))
    return true;
  const found = await detectLocation();
  if (found) {
    // A rough internet guess never replaces a real Windows location
    // (Windows location can be briefly unavailable, e.g. with Wi-Fi off).
    const keep =
      found.source === "ip" && weatherLoc && weatherLoc.source === "device";
    weatherLoc = { ...(keep ? weatherLoc : found), day: today };
    saveWeatherLoc();
    return true;
  }
  if (weatherLoc) {
    // Offline: keep the last one, and don't look again until tomorrow.
    weatherLoc = { ...weatherLoc, day: today };
    return true;
  }

  if (!quiet || !weatherAskedForCity) {
    weatherAskedForCity = true;
    momoSays(
      "I can't find where you are 🥺 Right-click → Weather → Change city",
    );
  }
  return false;
}

// One check: warn about rain / thunder / snow / heat / cold.
// Clear sunny sky (daytime) -> Momo puts on sunglasses.
function sendSky(cur, explicit) {
  // 0 = clear sky, 1 = mainly clear; daytime only
  const clear =
    (cur.weather_code === 0 || cur.weather_code === 1) && cur.is_day !== 0;
  sendCommand(clear ? (explicit ? "sky:clear!" : "sky:clear") : "sky:other");
}

async function checkWeather(testAlert) {
  if (!alive()) return;

  try {
    if (!(await ensureLocation(true))) return;

    const data = testAlert ? null : await fetchForecast();
    if (data && data.current) sendSky(data.current);
    const alerts = testAlert ? [testAlert] : weatherLogic.analyze(data);
    const pick = testAlert
      ? testAlert
      : weatherLogic.pickAlert(alerts, weatherSeen, Date.now());

    if (!pick) return;

    warningUntil = Date.now() + 35 * 1000;
    if (pick.effect) startWeather(pick.effect, 40 * 1000);
    // Warn a moment later so the effect's own line doesn't cover it.
    const kind = String(pick.key).split("-")[0]; // rain, thunder, snow, heat, cold
    setTimeout(
      () => sendCommand("warn:" + kind + "|" + pick.text),
      pick.effect ? 1500 : 0,
    );
  } catch (error) {
    console.warn("[momo] weather check failed:", error.message);
  }
}

async function sayWeatherNow() {
  try {
    if (!(await ensureLocation(false))) return;
    const data = await fetchForecast();
    if (data && data.current) sendSky(data.current, true);
    momoSays(weatherLogic.summary(data, weatherLoc.name));
  } catch (error) {
    console.warn("[momo] weather failed:", error.message);
    momoSays("I couldn't reach the weather 🥺 Check your internet");
  }
}

function startWeatherWatcher() {
  clearInterval(weatherTimer);
  weatherTimer = null;
  if (!weatherAlerts) return;

  setTimeout(() => {
    if (weatherAlerts) checkWeather();
  }, 8000);
  weatherTimer = setInterval(() => {
    if (weatherAlerts) checkWeather();
  }, WEATHER_CHECK_MS);
}

function openCityWindow() {
  if (cityWindow && !cityWindow.isDestroyed()) {
    cityWindow.focus();
    return;
  }

  cityWindow = new BrowserWindow({
    width: 360,
    height: 210,
    resizable: false,
    minimizable: false,
    maximizable: false,
    alwaysOnTop: true,
    autoHideMenuBar: true,
    title: "Momo's weather city",
    webPreferences: {
      // Only ever loads our own local page.
      nodeIntegration: true,
      contextIsolation: false,
    },
  });
  cityWindow.setMenuBarVisibility(false);
  cityWindow.loadFile(path.join(__dirname, "city.html"));
  cityWindow.on("closed", () => {
    cityWindow = null;
  });
}

// Double-click on Momo: stop whatever is running (weather effect, climbing).
ipcMain.on("pet:stop-tasks", (_event, opts) => {
  stopWeather();
  if (climb && !(opts && opts.keepClimb)) fallToGround(); // let go of the wall
});

ipcMain.on("city:submit", async (event, name) => {
  try {
    const found = await geocodeCity(String(name).slice(0, 80));
    if (!found) {
      event.sender.send(
        "city:error",
        "I couldn't find that place. Try another spelling.",
      );
      return;
    }
    weatherLoc = found;
    weatherSeen = {};
    saveWeatherLoc();
    if (cityWindow && !cityWindow.isDestroyed()) cityWindow.close();
    momoSays("Weather set to " + (found.label || found.name) + " 🌦️");
    setTimeout(() => checkWeather(), 3000);
  } catch (error) {
    console.warn("[momo] city lookup failed:", error);
    const timedOut = error && (error.name === "TimeoutError" || error.name === "AbortError");
    event.sender.send(
      "city:error",
      timedOut
        ? "The weather service is slow right now. Please try again."
        : "Couldn't reach the weather service (" + ((error && error.message) || "network error") + ").",
    );
  }
});

let surpriseRetry = null;
let warningUntil = 0; // a real weather warning is on screen until then

function runSurprise() {
  // A real warning is more important: try again in a minute.
  if (Date.now() < warningUntil) {
    clearTimeout(surpriseRetry);
    surpriseRetry = setTimeout(runSurprise, 60 * 1000);
    return;
  }
  // Later: pick between weather, a UFO visit and a teleport portal.
  startWeather();
}

function scheduleSurprise() {
  clearTimeout(surpriseTimer);
  surpriseTimer = null;
  if (!surprisesEnabled) return;

  const wait = SURPRISE_EVERY_MS;

  surpriseTimer = setTimeout(() => {
    if (!weatherActive) runSurprise();
    scheduleSurprise();
  }, wait);
}

function createWindow() {
  const area = screen.getPrimaryDisplay().workArea;

  petWindow = new BrowserWindow({
    width: WIN_W,
    height: WIN_H,
    x: area.x,
    y: area.y + area.height - WIN_H,
    frame: false,
    transparent: true,
    backgroundColor: "#00000000",
    resizable: false,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    hasShadow: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      autoplayPolicy: "no-user-gesture-required", // let reminders chime on their own
    },
  });

  petWindow.setMenuBarVisibility(false);
  petWindow.setAlwaysOnTop(true, "floating");

  if (process.platform === "darwin") {
    // Follow you across desktops (Spaces) and over full-screen apps.
    petWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    if (app.dock) app.dock.hide(); // no Dock icon for a desktop pet
  }
  petWindow.loadFile(path.join(__dirname, "index.html"));

  // Start only once the page (and its onCommand listener) has fully loaded.
  petWindow.webContents.once("did-finish-load", () => {
    if (!alive()) return;
    petWindow.showInactive();
    startFromLeft();
    loadCostume();
    sendCommand("costume-set:" + costume);
    // Her page starts with water reminders and sound on: apply saved choices.
    if (!waterReminders) sendCommand("water-off");
    if (!reminderSound) sendCommand("sound-off");
    schedulePoll();
    scheduleSurprise();
    loadWeatherLoc();
    startWeatherWatcher();
  });

  petWindow.on("closed", () => {
    stopMovement();
    clearTimeout(pollTimer);
    clearTimeout(surpriseTimer);
    clearTimeout(surpriseRetry);
    clearInterval(weatherTimer);
    stopWeather();
    petWindow = null;
  });
}

ipcMain.handle("pet:get-bounds", () => {
  if (!alive()) return null;

  const bounds = petWindow.getBounds();
  const display = screen.getDisplayMatching(bounds);

  return { bounds, workArea: display.workArea };
});

ipcMain.on("pet:set-position", (_event, x, y) => {
  if (!alive() || !Number.isFinite(x) || !Number.isFinite(y)) return;

  const area = currentArea();

  const safeX = clamp(Math.round(x), area.x, area.x + area.width - WIN_W);
  const safeY = clamp(Math.round(y), area.y, area.y + area.height - WIN_H);

  petWindow.setBounds({ x: safeX, y: safeY, width: WIN_W, height: WIN_H });

  // Picked up: she is no longer standing on anything.
  posX = safeX;
  needsSync = true;
  targetX = null;
  surface = null;
  plan = null;
  tween = null;
  endClimb();
});

// Renderer says the drag finished: let her fall onto a window or the ground.
ipcMain.on("pet:dropped", () => landAfterDrag());

ipcMain.on("pet:pause-movement", (_event, value) => {
  paused = Boolean(value);
  lastTick = Date.now();
});

ipcMain.on("pet:set-state", (_event, state) => {
  if (typeof state !== "string") return;

  sleeping = state === "sleep";
  talking = state === "talk" || state === "eat"; // stand still while eating
  lastTick = Date.now();

  // No napping halfway up a wall: she lets go and drops.
  if (sleeping && climb) fallToGround();

  if (state === "walk") {
    // `paused` is owned by the renderer (hover / drag), so leave it alone.
    targetX = null;
    plan = null;
    needsSync = true;
    startMovement();
  }
});

ipcMain.on("pet:quit", () => app.quit());

// The page could not open the microphone (permission denied / no device).
ipcMain.on("pet:mic-denied", () => {
  listening = false;
});

ipcMain.on("pet:context-menu", () => {
  if (!alive()) return;

  Menu.buildFromTemplate([
    { label: "Momo 🌻", enabled: false },
    { type: "separator" },
    { label: "🍪 Give cookie", click: () => sendCommand("eat") },
    {
      label: "🧗 Climb a window",
      enabled: perches.length > 0 && !surface && !climb,
      click: () => {
        sendCommand("walk"); // wake her first (this clears any old plan)
        setTimeout(assignClimbPlan, 200);
      },
    },
    { label: "💤 Sleep", click: () => sendCommand("sleep") },
    { type: "separator" },
    {
      label: "💧 Reminders",
      submenu: [
        {
          label: "Water every 1 hour",
          type: "checkbox",
          checked: waterReminders,
          click: (item) => {
            waterReminders = item.checked;
            saveSettings();
            sendCommand(waterReminders ? "water-on" : "water-off");
          },
        },
        { label: "Remind me now", click: () => sendCommand("water-now") },
        { type: "separator" },
        {
          label: "Morning briefing (once a day)",
          type: "checkbox",
          checked: briefingOn,
          click: (item) => {
            briefingOn = item.checked;
            saveSettings();
          },
        },
        { label: "Show today's briefing now", click: () => showBriefing() },
        {
          label: "Eye & posture breaks (every 20 min)",
          type: "checkbox",
          checked: breaksOn,
          click: (item) => {
            breaksOn = item.checked;
            saveSettings();
            startBreaks();
            if (breaksOn) momoSays("Okay! I'll nudge you every 20 minutes 👀");
          },
        },
        { type: "separator" },
        {
          label: "Reminder sound 🔔",
          type: "checkbox",
          checked: reminderSound,
          click: (item) => {
            reminderSound = item.checked;
            saveSettings();
            sendCommand(reminderSound ? "sound-on" : "sound-off");
          },
        },
      ],
    },
    { label: "⏰ Quick reminder", submenu: remindMenu() },
    {
      label: "🌦️ Weather",
      submenu: [
        { label: "☁️ Weather now", click: () => sayWeatherNow() },
        {
          label: "Warn me about rain, thunder & storms",
          type: "checkbox",
          checked: weatherAlerts,
          click: (item) => {
            weatherAlerts = item.checked;
            saveWeatherLoc();
            startWeatherWatcher();
          },
        },
        { type: "separator" },
        {
          label:
            "📍 " + (weatherLoc ? weatherLoc.name : "Location not set yet"),
          enabled: false,
        },
        { label: "Change city…", click: () => openCityWindow() },
        {
          label: "Detect my location",
          click: async () => {
            momoSays("Finding you… 📍");
            const found = await detectLocation();
            if (found) {
              weatherLoc = { ...found, day: new Date().toDateString() };
              weatherSeen = {};
              saveWeatherLoc();
              momoSays(
                found.source === "ip"
                  ? "Weather set to " +
                      found.name +
                      " (a rough guess 🥺 turn on Windows location, or use Change city)"
                  : "Weather set to " + found.name + " 🌦️",
              );
              setTimeout(() => checkWeather(), 3000);
            } else {
              momoSays("I couldn't detect it 🥺 Try Change city");
            }
          },
        },
        { type: "separator" },
        {
          label: "Try a warning",
          submenu: [
            {
              label: "😎 Clear sky (specs)",
              click: () => sendCommand("sky:clear!"),
            },
            {
              label: "⚡ Thunder",
              click: () =>
                checkWeather({
                  key: "thunder-test",
                  text: "⚡ Thunderstorm! Save your work",
                }),
            },
            {
              label: "☔ Rain coming",
              click: () =>
                checkWeather({
                  key: "rain-test",
                  text: "☔ Rain in an hour! Take an umbrella",
                }),
            },
            {
              label: "❄️ Cold",
              click: () =>
                checkWeather({
                  key: "cold-test",
                  text: "🥶 Only 6°C! Dress warm",
                }),
            },
            {
              label: "🥵 Heat",
              click: () =>
                checkWeather({
                  key: "heat-test",
                  text: "🥵 41°C! Stay cool, drink water 💧",
                }),
            },
          ],
        },
      ],
    },
    { label: "📋 Clipboard history", submenu: clipboardMenu() },
    { label: "📰 News (Tech, AI, Design & Art)", submenu: newsMenu() },
    { label: "🧠 Daily quiz", submenu: quizMenu() },
    { label: "🎮 Play with Momo", submenu: gamesMenu() },
    { label: "📷 Vintage camera", submenu: cameraMenu() },
    { label: "🎄 Christmas", submenu: christmasMenu() },
    { type: "separator" },
    {
      label: "✨ Fun",
      submenu: [
        {
          label: "🎪 Tricks",
          submenu: [
            { label: "🪑 Sit", click: () => sendCommand("trick:sit") },
            { label: "🌀 Spin", click: () => sendCommand("trick:spin") },
            { label: "🤸 Backflip", click: () => sendCommand("trick:flip") },
            { label: "💀 Play dead", click: () => sendCommand("trick:dead") },
            { label: "🎩 Take a bow", click: () => sendCommand("trick:bow") },
          ],
        },
        {
          label: "👗 Costume box",
          submenu: COSTUMES.map(([key, label]) => ({
            label,
            type: "radio",
            checked: costume === key,
            click: () => {
              costume = key;
              saveCostume();
              sendCommand("costume:" + key);
            },
          })),
        },
        {
          label: "✨ Surprises",
          submenu: [
            { label: "🎲 Surprise me now", click: () => runSurprise() },
            { type: "separator" },
            { label: "🌧️ Rain", click: () => startWeather("rain") },
            { label: "❄️ Snow", click: () => startWeather("snow") },
            { label: "🌸 Sakura petals", click: () => startWeather("sakura") },
            {
              label: "☀️ Clear sky",
              enabled: Boolean(weatherActive),
              click: () => stopWeather(),
            },
            { type: "separator" },
            {
              label: "Random surprises",
              type: "checkbox",
              checked: surprisesEnabled,
              click: (item) => {
                surprisesEnabled = item.checked;
                saveSettings();
                scheduleSurprise();
              },
            },
          ],
        },
        {
          label: "🎤 Listen to me",
          type: "checkbox",
          checked: listening,
          click: async (item) => {
            listening = item.checked;

            if (listening && process.platform === "darwin") {
              try {
                const ok =
                  await systemPreferences.askForMediaAccess("microphone");
                if (!ok) {
                  listening = false;
                  sendCommand("listen-off");
                  return;
                }
              } catch (_) {
                /* fall through; the page will report if it fails */
              }
            }

            sendCommand(listening ? "listen-on" : "listen-off");
          },
        },
      ],
    },
    { type: "separator" },
    {
      label: "⚙️ Settings",
      submenu: [
        {
          label: "🪟 Perch on windows",
          type: "checkbox",
          checked: perchEnabled,
          enabled: perchingAvailable,
          click: (item) => {
            perchEnabled = item.checked;
            saveSettings();
            refreshPerches();
            if (!perchEnabled && surface) fallToGround();
          },
        },
        {
          label: "🚀 Start when I open my computer",
          type: "checkbox",
          checked: autoStartEnabled(),
          click: (item) => setAutoStart(item.checked),
        },
        {
          label: "💬 Chit-chat every so often",
          type: "checkbox",
          checked: chatterOn,
          click: (item) => {
            chatterOn = item.checked;
            saveSettings();
            scheduleChatter();
          },
        },
        { label: "Hide Momo", click: () => toggleMomoVisible() },
      ],
    },
    { type: "separator" },
    { label: "Quit Momo", click: () => app.quit() },
  ]).popup({
    window: petWindow,
    // The native menu swallows mouseleave, so tell the page it closed.
    callback: () => sendCommand("menu-closed"),
  });
});

// Only Momo's own window may use the microphone, and only the camera window
// may use the webcam. Nothing else gets media access.
function setupPermissions() {
  const ses = session.defaultSession;
  const mediaAllowed = (wc) =>
    (alive() && wc === petWindow.webContents) ||
    (cameraWindow &&
      !cameraWindow.isDestroyed() &&
      wc === cameraWindow.webContents);

  ses.setPermissionRequestHandler((wc, permission, callback) => {
    callback(permission === "media" && mediaAllowed(wc));
  });

  ses.setPermissionCheckHandler(
    (wc, permission) => permission === "media" && mediaAllowed(wc),
  );
}

// Momo's windows only ever show their own local page: never follow a link,
// a dropped file or a pop-up somewhere else (several of them can use Node).
app.on("web-contents-created", (_event, contents) => {
  contents.setWindowOpenHandler(() => ({ action: "deny" }));
  contents.on("will-navigate", (event) => event.preventDefault());
});

app.whenReady().then(() => {
  // A second copy that is about to quit must not start timers or write files.
  if (!gotSingleLock) return;
  // Before anything saves settings.json, or it never looks like a first run.
  firstRunDefaults();
  startClipWatcher();
  loadReminders();
  loadSettings();
  maybeAutoBriefing();
  startBreaks();
  loadNews();
  startNewsTimer();
  loadQuiz();
  startQuizTimer();
  loadGames();
  loadXmas();
  startXmasTimer();
  scheduleChatter();
  setupPermissions();
  createWindow();
  createTray();
});

app.on("window-all-closed", () => {
  stopMovement();
  app.quit();
});

app.on("activate", () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow();
});
