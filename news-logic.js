// news-logic.js: fetches tech, AI and design headlines from public RSS/Atom
// feeds. No account or API key needed. A feed that is down is simply skipped.
//
// cat: "tech" | "design" | "art". ai: true means every story in that feed is about AI.

const FEEDS = [
  // ---------------- Tech ----------------
  {
    id: "hn",
    name: "Hacker News",
    url: "https://hnrss.org/frontpage?points=150",
    cat: "tech",
  },
  {
    id: "verge",
    name: "The Verge",
    url: "https://www.theverge.com/rss/index.xml",
    cat: "tech",
  },
  {
    id: "techcrunch",
    name: "TechCrunch",
    url: "https://techcrunch.com/feed/",
    cat: "tech",
  },
  {
    id: "ars",
    name: "Ars Technica",
    url: "https://feeds.arstechnica.com/arstechnica/index",
    cat: "tech",
  },
  {
    id: "wired",
    name: "Wired",
    url: "https://www.wired.com/feed/rss",
    cat: "tech",
  },
  {
    id: "bbc-tech",
    name: "BBC Technology",
    url: "https://feeds.bbci.co.uk/news/technology/rss.xml",
    cat: "tech",
  },

  // ---------------- AI (every story counts as AI) ----------------
  {
    id: "mit-ai",
    name: "MIT Tech Review (AI)",
    url: "https://www.technologyreview.com/topic/artificial-intelligence/feed",
    cat: "tech",
    ai: true,
  },
  {
    id: "verge-ai",
    name: "The Verge (AI)",
    url: "https://www.theverge.com/rss/ai-artificial-intelligence/index.xml",
    cat: "tech",
    ai: true,
  },
  {
    id: "techcrunch-ai",
    name: "TechCrunch (AI)",
    url: "https://techcrunch.com/category/artificial-intelligence/feed/",
    cat: "tech",
    ai: true,
  },
  {
    id: "openai",
    name: "OpenAI",
    url: "https://openai.com/news/rss.xml",
    cat: "tech",
    ai: true,
  },
  {
    id: "deepmind",
    name: "Google DeepMind",
    url: "https://deepmind.google/blog/rss.xml",
    cat: "tech",
    ai: true,
  },
  {
    id: "google-ai",
    name: "Google AI",
    url: "https://blog.google/technology/ai/rss/",
    cat: "tech",
    ai: true,
  },
  {
    id: "hf",
    name: "Hugging Face",
    url: "https://huggingface.co/blog/feed.xml",
    cat: "tech",
    ai: true,
  },

  // ---------------- Design ----------------
  {
    id: "smashing",
    name: "Smashing Magazine",
    url: "https://www.smashingmagazine.com/feed/",
    cat: "design",
  },
  {
    id: "fastco-design",
    name: "Fast Company Design",
    url: "https://www.fastcompany.com/co-design/rss",
    cat: "design",
  },
  {
    id: "nngroup",
    name: "Nielsen Norman Group",
    url: "https://www.nngroup.com/feed/rss/",
    cat: "design",
  },
  {
    id: "uxcollective",
    name: "UX Collective",
    url: "https://uxdesign.cc/feed",
    cat: "design",
  },
  {
    id: "figma",
    name: "Figma Blog",
    url: "https://www.figma.com/blog/feed/atom.xml",
    cat: "design",
  },
  {
    id: "dezeen",
    name: "Dezeen",
    url: "https://www.dezeen.com/feed/",
    cat: "design",
  },
  {
    id: "designboom",
    name: "Designboom",
    url: "https://www.designboom.com/feed/",
    cat: "design",
  },
  {
    id: "wallpaper",
    name: "Wallpaper*",
    url: "https://www.wallpaper.com/feeds/all",
    cat: "design",
  },
  {
    id: "codrops",
    name: "Codrops (web design)",
    url: "https://tympanus.net/codrops/feed/",
    cat: "design",
  },
  {
    id: "sidebar",
    name: "Sidebar (best design links)",
    url: "https://sidebar.io/feed.xml",
    cat: "design",
  },
  {
    id: "abduzeedo",
    name: "Abduzeedo (branding)",
    url: "https://abduzeedo.com/rss.xml",
    cat: "design",
  },

  // ---------------- Art, ads & campaigns ----------------
  {
    id: "creativeboom",
    name: "Creative Boom",
    url: "https://www.creativeboom.com/feed/",
    cat: "art",
  },
  {
    id: "itsnicethat",
    name: "It's Nice That",
    url: "https://www.itsnicethat.com/articles.rss",
    cat: "art",
  },
  {
    id: "adweek",
    name: "Adweek (ads & campaigns)",
    url: "https://www.adweek.com/feed/",
    cat: "art",
  },
  {
    id: "adage",
    name: "Ad Age (ads & campaigns)",
    url: "https://adage.com/arc/outboundfeeds/rss/",
    cat: "art",
  },
  {
    id: "colossal",
    name: "Colossal (art)",
    url: "https://www.thisiscolossal.com/feed/",
    cat: "art",
  },
  {
    id: "hyperallergic",
    name: "Hyperallergic (art)",
    url: "https://hyperallergic.com/rss/",
    cat: "art",
  },
  {
    id: "artnewspaper",
    name: "The Art Newspaper",
    url: "https://www.theartnewspaper.com/rss.xml",
    cat: "art",
  },
  {
    id: "artnet",
    name: "artnet News",
    url: "https://news.artnet.com/feed",
    cat: "art",
  },
];

// The views shown in the menu and in the news window.
const MODES = [
  ["all", "All news"],
  ["tech", "Tech"],
  ["ai", "AI"],
  ["design", "Design"],
  ["art", "Art & Ads"],
];

// Used to spot AI stories in general tech feeds.
const AI_WORDS =
  /\b(ai|a\.i\.|llms?|gpt|chatgpt|claude|gemini|openai|anthropic|deepmind|copilot|neural|machine learning|deep learning|chatbot|generative|agents?|nvidia|diffusion|transformer)\b/i;

// A character code that isn't a real character is dropped, so one odd
// headline can't make the whole feed count as "couldn't reach".
function codePoint(n) {
  return Number.isInteger(n) && n >= 0 && n <= 0x10ffff
    ? String.fromCodePoint(n)
    : "";
}

function decode(s) {
  return String(s || "")
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/<[^>]+>/g, "")
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => codePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => codePoint(Number(d)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;|&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}

function tag(block, name) {
  const m = block.match(
    new RegExp("<" + name + "(?:\\s[^>]*)?>([\\s\\S]*?)</" + name + ">", "i"),
  );
  return m ? m[1] : "";
}

function linkOf(block) {
  // RSS: <link>https://...</link>
  const plain = decode(tag(block, "link"));
  if (/^https?:\/\//i.test(plain)) return plain;
  // Atom: <link rel="alternate" href="https://..."/>
  const tags = block.match(/<link\b[^>]*>/gi) || [];
  for (const t of tags) {
    if (/rel=["']?(?!alternate)[a-z]+/i.test(t) && !/alternate/i.test(t))
      continue;
    const h = t.match(/href=["']([^"']+)["']/i);
    if (h && /^https?:\/\//i.test(h[1])) return decode(h[1]);
  }
  return "";
}

function parseFeed(xml, source) {
  const items = [];
  const blocks = String(xml).match(/<(item|entry)[\s>][\s\S]*?<\/\1>/gi) || [];

  for (const block of blocks) {
    const title = decode(tag(block, "title"));
    const link = linkOf(block);
    if (!title || !link) continue;

    const rawDate =
      tag(block, "pubDate") ||
      tag(block, "published") ||
      tag(block, "updated") ||
      tag(block, "dc:date");
    const time = Date.parse(decode(rawDate)) || 0;

    items.push({ title, link, time, source });
  }
  return items;
}

// Many news sites refuse requests that don't look like a normal browser.
const HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/132.0 Safari/537.36 MochiPet/1.0",
  Accept:
    "application/rss+xml, application/atom+xml, application/xml;q=0.9, text/xml;q=0.9, */*;q=0.5",
};

async function download(url) {
  let lastError;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(url, {
        signal: AbortSignal.timeout(20000),
        headers: HEADERS,
        redirect: "follow",
      });
      if (!res.ok) throw new Error("HTTP " + res.status);
      return await res.text();
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError;
}

// Runs fn over items, at most `limit` at a time, like Promise.allSettled.
async function settledPool(items, limit, fn) {
  const results = new Array(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const i = next++;
      try {
        results[i] = { status: "fulfilled", value: await fn(items[i]) };
      } catch (reason) {
        results[i] = { status: "rejected", reason };
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

async function fetchFeed(feed) {
  const text = await download(feed.url);
  const parsed = parseFeed(text, feed.name)
    .sort((a, b) => b.time - a.time)
    .slice(0, 15); // newest 15 per feed, so no single site crowds out the rest
  return parsed.map((x) => ({
    ...x,
    cat: feed.cat,
    isAi: Boolean(feed.ai) || (feed.cat === "tech" && AI_WORDS.test(x.title)),
  }));
}

function normalise(title) {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

// Fetches every chosen source once. Each story carries its category (cat) and
// whether it is about AI (isAi), so the views below can be built from one fetch.
// sources: array of feed ids, or null for all.
async function getNews({ sources = null, maxAgeHours = 72, limit = 400 } = {}) {
  const chosen = FEEDS.filter((f) => !sources || sources.includes(f.id));

  // Six at a time: dozens of requests at once overwhelm slower connections.
  const results = await settledPool(chosen, 6, fetchFeed);
  const failed = [];
  let all = [];

  results.forEach((r, i) => {
    if (r.status === "fulfilled") all = all.concat(r.value);
    else {
      failed.push(chosen[i].name);
      const why = r.reason && (r.reason.cause || r.reason);
      console.warn("[momo] news feed failed:", chosen[i].name, "-", (why && (why.code || why.message)) || why);
    }
  });

  const cutoff = Date.now() - maxAgeHours * 3600 * 1000;
  const seen = new Map();

  // A story can come from a site's main feed and its AI feed: keep one copy,
  // and count it as AI if either feed says so.
  const items = all
    .filter((x) => x.time === 0 || x.time >= cutoff)
    .sort((a, b) => b.time - a.time)
    .filter((x) => {
      const key = normalise(x.title);
      const first = seen.get(key);
      if (first) {
        first.isAi = first.isAi || x.isAi;
        return false;
      }
      seen.set(key, x);
      return true;
    })
    .slice(0, limit);

  return { items, failed };
}

// Shopping and sale posts, which aren't news.
const DEAL_WORDS =
  /(\$\d[\d,.]*\s*(off|discount)|\d+%\s*off|\bdeals?\b|\bsale\b|gift guide|gifts? (for|under)|best .* to buy|(just|only|for) \$\d|coupon|promo code)/i;

// Picks the stories for one view, newest first, without letting one busy
// site fill it: each site gets a fair share of the places.
function filterMode(items, mode, limit = 40) {
  let out = items.filter((x) => !DEAL_WORDS.test(x.title));
  if (mode === "tech") out = out.filter((x) => x.cat === "tech");
  else if (mode === "ai") out = out.filter((x) => x.isAi);
  else if (mode === "design") out = out.filter((x) => x.cat === "design");
  else if (mode === "art") out = out.filter((x) => x.cat === "art");

  const share = Math.max(1, Math.ceil(limit / 6));
  const count = {};
  const picked = [];
  const extra = [];
  for (const x of out) {
    count[x.source] = (count[x.source] || 0) + 1;
    (count[x.source] <= share ? picked : extra).push(x);
  }
  // Too few sites to fill the view: top it up with the rest.
  return picked.concat(extra).slice(0, limit);
}

module.exports = { FEEDS, MODES, getNews, filterMode, parseFeed };
