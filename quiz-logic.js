// quiz-logic.js: Momo's question bank and small helpers.
// answer = index (0-3) of the correct option in `options`.

const TOPICS = [
  ["tech", "💻 Tech"],
  ["ai", "🤖 AI"],
  ["gk", "🌍 General knowledge"],
  ["art", "🎨 Art & design"],
  ["mine", "✏️ My own questions"],
];

const BANK = [
  // ---------------- Tech ----------------
  {
    id: "t1",
    topic: "tech",
    q: "What does HTTP stand for?",
    options: [
      "HyperText Transfer Protocol",
      "High Transfer Text Process",
      "Hyper Terminal Tracking Protocol",
      "Home Tool Transfer Program",
    ],
    answer: 0,
    why: "It's the protocol browsers and servers use to exchange web pages.",
  },
  {
    id: "t2",
    topic: "tech",
    q: "Which Git command copies a remote repository onto your computer?",
    options: ["git push", "git clone", "git merge", "git commit"],
    answer: 1,
    why: "git clone downloads the whole repository with its history.",
  },
  {
    id: "t3",
    topic: "tech",
    q: "RAM stands for…",
    options: [
      "Random Access Memory",
      "Read And Match",
      "Rapid Application Module",
      "Run Atomic Memory",
    ],
    answer: 0,
    why: "RAM is the fast, temporary memory programs use while they run.",
  },
  {
    id: "t4",
    topic: "tech",
    q: "Which data structure follows 'last in, first out'?",
    options: ["Queue", "Stack", "Array", "Graph"],
    answer: 1,
    why: "Like a pile of plates: the last plate you put on is the first you take off.",
  },
  {
    id: "t5",
    topic: "tech",
    q: "What does SQL stand for?",
    options: [
      "Simple Question Language",
      "Structured Query Language",
      "Stored Queue Logic",
      "System Query Layer",
    ],
    answer: 1,
    why: "SQL is used to ask questions of databases and to change their data.",
  },
  {
    id: "t6",
    topic: "tech",
    q: "What does the HTTP status code 404 mean?",
    options: [
      "Server crashed",
      "Not Found",
      "Access forbidden",
      "Moved permanently",
    ],
    answer: 1,
    why: "The server is reachable but can't find that page. (403 is forbidden, 301 is moved.)",
  },
  {
    id: "t7",
    topic: "tech",
    q: "What does DNS do?",
    options: [
      "Encrypts your passwords",
      "Turns domain names into IP addresses",
      "Speeds up your Wi-Fi",
      "Blocks viruses",
    ],
    answer: 1,
    why: "It's the internet's phone book: google.com becomes a numeric address.",
  },
  {
    id: "t8",
    topic: "tech",
    q: "Which tool lets you run JavaScript outside the browser?",
    options: ["Node.js", "Photoshop", "MySQL", "Bootstrap"],
    answer: 0,
    why: "Node.js runs JavaScript on your computer, and Electron (which Momo uses) is built on it.",
  },
  {
    id: "t9",
    topic: "tech",
    q: "JSON stands for…",
    options: [
      "JavaScript Object Notation",
      "Java Standard Online Network",
      "Joined Script Over Network",
      "JavaScript Ordered Nodes",
    ],
    answer: 0,
    why: "A simple text format for data, like Momo's settings files.",
  },
  {
    id: "t10",
    topic: "tech",
    q: "What is the binary number 1010 in decimal?",
    options: ["8", "10", "12", "14"],
    answer: 1,
    why: "8 + 0 + 2 + 0 = 10.",
  },
  {
    id: "t11",
    topic: "tech",
    q: "In an Electron app, which process creates the windows (BrowserWindow)?",
    options: [
      "Renderer process",
      "Main process",
      "Preload script only",
      "GPU process",
    ],
    answer: 1,
    why: "main.js runs in the main process and controls windows, menus and the tray.",
  },
  {
    id: "t12",
    topic: "tech",
    q: "Roughly how many steps does binary search need on 1,000,000 sorted items?",
    options: ["About 20", "About 1,000", "About 500,000", "About 1,000,000"],
    answer: 0,
    why: "It halves the range each step: log2(1,000,000) is about 20.",
  },

  // ---------------- AI ----------------
  {
    id: "a1",
    topic: "ai",
    q: "LLM stands for…",
    options: [
      "Large Language Model",
      "Linear Learning Machine",
      "Long Logic Memory",
      "Low-Level Module",
    ],
    answer: 0,
    why: "Chatbots like Claude and ChatGPT are built on large language models.",
  },
  {
    id: "a2",
    topic: "ai",
    q: "In GPT, what does the 'T' stand for?",
    options: ["Tensor", "Transformer", "Training", "Token"],
    answer: 1,
    why: "GPT = Generative Pre-trained Transformer.",
  },
  {
    id: "a3",
    topic: "ai",
    q: "Which 2017 paper introduced the Transformer architecture?",
    options: [
      "Attention Is All You Need",
      "Deep Blue Rising",
      "Learning to Think",
      "Sequence Is Everything",
    ],
    answer: 0,
    why: "It came from Google researchers, and almost every modern LLM builds on it.",
  },
  {
    id: "a4",
    topic: "ai",
    q: "What is 'overfitting' in machine learning?",
    options: [
      "A model memorizes its training data and does badly on new data",
      "A model that is too small to learn anything",
      "Training that finishes too quickly",
      "Using too many GPUs",
    ],
    answer: 0,
    why: "Like memorizing answers instead of understanding the subject.",
  },
  {
    id: "a5",
    topic: "ai",
    q: "In an LLM, what is a 'token'?",
    options: [
      "A password for the API",
      "A chunk of text, such as a word or word piece",
      "A type of GPU",
      "A single AI user",
    ],
    answer: 1,
    why: "Models read and write text as tokens; one word can be one token or several.",
  },
  {
    id: "a6",
    topic: "ai",
    q: "What is an AI 'hallucination'?",
    options: [
      "When a model overheats",
      "When a model states something false as if it were true",
      "When a model refuses to answer",
      "When two models disagree",
    ],
    answer: 1,
    why: "Always double-check important facts from an AI.",
  },
  {
    id: "a7",
    topic: "ai",
    q: "RAG in AI stands for…",
    options: [
      "Retrieval-Augmented Generation",
      "Random Answer Generator",
      "Recursive Algorithm Graph",
      "Ranked Action Gateway",
    ],
    answer: 0,
    why: "The model first looks up relevant documents, then answers using them.",
  },
  {
    id: "a8",
    topic: "ai",
    q: "What is 'fine-tuning'?",
    options: [
      "Cleaning the training data",
      "Further training a pre-trained model on specific data",
      "Making a model's file smaller",
      "Writing a better prompt",
    ],
    answer: 1,
    why: "You start from a general model and specialise it for your task.",
  },
  {
    id: "a9",
    topic: "ai",
    q: "What does 'temperature' control when an LLM writes text?",
    options: [
      "How fast it answers",
      "How random or creative the output is",
      "How long the answer is",
      "How much memory it uses",
    ],
    answer: 1,
    why: "Low is predictable and focused; high is more varied.",
  },
  {
    id: "a10",
    topic: "ai",
    q: "What is an 'embedding'?",
    options: [
      "A list of numbers that represents the meaning of text or images",
      "A hidden message inside a photo",
      "A way to compress video",
      "A type of chatbot",
    ],
    answer: 0,
    why: "Similar meanings get similar numbers, which makes search by meaning possible.",
  },
  {
    id: "a11",
    topic: "ai",
    q: "Why are GPUs popular for training AI models?",
    options: [
      "They do many calculations in parallel",
      "They use no electricity",
      "They store the whole internet",
      "They never make errors",
    ],
    answer: 0,
    why: "Neural networks are mostly huge batches of multiplication, which GPUs do in parallel.",
  },
  {
    id: "a12",
    topic: "ai",
    q: "Which DeepMind system beat world champion Lee Sedol at Go in 2016?",
    options: ["AlphaGo", "Deep Blue", "Watson", "Siri"],
    answer: 0,
    why: "AlphaGo's win was a landmark moment for reinforcement learning.",
  },

  // ---------------- Art & design ----------------
  {
    id: "d1",
    topic: "art",
    q: "In traditional painting, which are the three primary colours?",
    options: [
      "Red, yellow, blue",
      "Red, green, blue",
      "Orange, green, purple",
      "Black, white, grey",
    ],
    answer: 0,
    why: "Red, yellow and blue (RYB) are the painter's primaries. Screens use red, green and blue (RGB).",
  },
  {
    id: "d2",
    topic: "art",
    q: "Who painted 'The Starry Night'?",
    options: [
      "Claude Monet",
      "Vincent van Gogh",
      "Pablo Picasso",
      "Salvador Dalí",
    ],
    answer: 1,
    why: "Van Gogh painted it in 1889 while staying at an asylum in Saint-Rémy.",
  },
  {
    id: "d3",
    topic: "art",
    q: "In typography, what is 'kerning'?",
    options: [
      "The space between a specific pair of letters",
      "The space between lines of text",
      "The thickness of a font",
      "The height of capital letters",
    ],
    answer: 0,
    why: "Kerning adjusts one letter pair (like 'AV'). The space between lines is called leading.",
  },
  {
    id: "d4",
    topic: "art",
    q: "In typography, what is 'leading'?",
    options: [
      "Space between lines of text",
      "Space between words",
      "The first letter of a paragraph",
      "A font's weight",
    ],
    answer: 0,
    why: "It's the vertical distance from one baseline to the next.",
  },
  {
    id: "d5",
    topic: "art",
    q: "Which kind of typeface has small strokes at the ends of its letters?",
    options: ["Serif", "Sans-serif", "Monospace", "Script"],
    answer: 0,
    why: "'Sans-serif' literally means 'without serifs'.",
  },
  {
    id: "d6",
    topic: "art",
    q: "In the traditional colour wheel, what is the complement of blue?",
    options: ["Orange", "Green", "Purple", "Yellow"],
    answer: 0,
    why: "Complementary colours sit opposite each other, so they look strong side by side.",
  },
  {
    id: "d7",
    topic: "art",
    q: "What does the 'rule of thirds' help with?",
    options: [
      "Placing subjects when composing an image",
      "Mixing three paint colours",
      "Choosing three fonts",
      "Printing in three layers",
    ],
    answer: 0,
    why: "You split the frame into a 3×3 grid and place key things on the lines or crossings.",
  },
  {
    id: "d8",
    topic: "art",
    q: "In which country was the Bauhaus school founded in 1919?",
    options: ["Germany", "France", "Italy", "Austria"],
    answer: 0,
    why: "Walter Gropius founded it in Weimar, Germany. It shaped modern design.",
  },
  {
    id: "d9",
    topic: "art",
    q: "Which image format is vector-based, so it scales without losing sharpness?",
    options: ["SVG", "JPG", "PNG", "GIF"],
    answer: 0,
    why: "SVG stores shapes and paths, not pixels.",
  },
  {
    id: "d10",
    topic: "art",
    q: "Which colour model is used for printing?",
    options: ["CMYK", "RGB", "HSL", "ARGB"],
    answer: 0,
    why: "Printers mix cyan, magenta, yellow and black ink. Screens use RGB light.",
  },
  {
    id: "d11",
    topic: "art",
    q: "What colour does the hex code #FFFFFF show?",
    options: ["White", "Black", "Grey", "Yellow"],
    answer: 0,
    why: "FF is the maximum for each of red, green and blue, and all three together make white.",
  },
  {
    id: "d12",
    topic: "art",
    q: "What is a 'wireframe' in UI design?",
    options: [
      "A basic layout sketch of a screen",
      "A finished, coloured design",
      "A type of animation",
      "A file format for icons",
    ],
    answer: 0,
    why: "Wireframes show structure and placement before colours and style are added.",
  },
  {
    id: "d13",
    topic: "art",
    q: "Which art movement is Claude Monet best known for?",
    options: ["Impressionism", "Cubism", "Surrealism", "Pop art"],
    answer: 0,
    why: "The movement's name comes from his painting 'Impression, Sunrise'.",
  },
  {
    id: "d14",
    topic: "art",
    q: "Which artist is famous for his Campbell's Soup Can paintings?",
    options: [
      "Andy Warhol",
      "Roy Lichtenstein",
      "Jackson Pollock",
      "Frida Kahlo",
    ],
    answer: 0,
    why: "Warhol was a leading figure of pop art.",
  },
  {
    id: "d15",
    topic: "art",
    q: "In design, what is 'negative space'?",
    options: [
      "The empty area around and between elements",
      "A dark, shadowed area",
      "A mistake in the layout",
      "The space outside the page",
    ],
    answer: 0,
    why: "It gives a design room to breathe and can create hidden shapes.",
  },
  {
    id: "d16",
    topic: "art",
    q: "What is the minimum WCAG AA contrast ratio for normal body text?",
    options: ["4.5 : 1", "2 : 1", "10 : 1", "21 : 1"],
    answer: 0,
    why: "Large text needs 3 : 1. The best possible ratio, black on white, is 21 : 1.",
  },
  {
    id: "d17",
    topic: "art",
    q: "Pantone is best known for what?",
    options: [
      "A colour-matching system",
      "A font foundry",
      "A drawing tablet",
      "A printing press",
    ],
    answer: 0,
    why: "Designers use Pantone numbers so a colour looks the same across print jobs.",
  },
  {
    id: "d18",
    topic: "art",
    q: "Which two artists founded Cubism?",
    options: [
      "Pablo Picasso and Georges Braque",
      "Claude Monet and Edgar Degas",
      "Andy Warhol and Keith Haring",
      "Salvador Dalí and René Magritte",
    ],
    answer: 0,
    why: "They developed it in Paris in the early 1900s.",
  },
  {
    id: "d19",
    topic: "art",
    q: "The Gestalt principle of 'proximity' says that…",
    options: [
      "Things placed close together look like a group",
      "Bigger things look more important",
      "Bright colours attract the eye",
      "Symmetry looks calm",
    ],
    answer: 0,
    why: "It's why spacing is such a strong tool for organising a layout.",
  },
  {
    id: "d20",
    topic: "art",
    q: "The typeface Helvetica was created in which country?",
    options: ["Switzerland", "United States", "Germany", "England"],
    answer: 0,
    why: "Max Miedinger designed it in 1957. 'Helvetica' is Latin for 'Swiss'.",
  },
  {
    id: "d21",
    topic: "art",
    q: "Who designed the Guggenheim Museum in New York?",
    options: [
      "Frank Lloyd Wright",
      "Frank Gehry",
      "Zaha Hadid",
      "Le Corbusier",
    ],
    answer: 0,
    why: "Wright's spiral building opened in 1959. Gehry designed the Guggenheim in Bilbao.",
  },
  {
    id: "d22",
    topic: "art",
    q: "What does 'responsive design' mean for a website?",
    options: [
      "The layout adapts to different screen sizes",
      "The site answers questions",
      "The site loads in under a second",
      "The site has animations",
    ],
    answer: 0,
    why: "The same page reflows nicely on a phone, a tablet and a desktop.",
  },

  // ---------------- General knowledge ----------------
  {
    id: "g1",
    topic: "gk",
    q: "What is the capital of Australia?",
    options: ["Sydney", "Melbourne", "Canberra", "Perth"],
    answer: 2,
    why: "Sydney is bigger, but Canberra is the capital.",
  },
  {
    id: "g2",
    topic: "gk",
    q: "What is the chemical symbol for gold?",
    options: ["Ag", "Au", "Gd", "Go"],
    answer: 1,
    why: "Au comes from the Latin word 'aurum'.",
  },
  {
    id: "g3",
    topic: "gk",
    q: "Which is the largest planet in our solar system?",
    options: ["Saturn", "Jupiter", "Neptune", "Earth"],
    answer: 1,
    why: "More than 1,300 Earths could fit inside Jupiter.",
  },
  {
    id: "g4",
    topic: "gk",
    q: "Who wrote 'Romeo and Juliet'?",
    options: [
      "Charles Dickens",
      "William Shakespeare",
      "Jane Austen",
      "Mark Twain",
    ],
    answer: 1,
    why: "Shakespeare wrote it in the 1590s.",
  },
  {
    id: "g5",
    topic: "gk",
    q: "Which gas do plants take in for photosynthesis?",
    options: ["Oxygen", "Carbon dioxide", "Nitrogen", "Hydrogen"],
    answer: 1,
    why: "They use CO₂, water and sunlight to make food, and release oxygen.",
  },
  {
    id: "g6",
    topic: "gk",
    q: "What is the smallest prime number?",
    options: ["0", "1", "2", "3"],
    answer: 2,
    why: "2 is the only even prime; 1 is not counted as prime.",
  },
  {
    id: "g7",
    topic: "gk",
    q: "Who painted the Mona Lisa?",
    options: [
      "Michelangelo",
      "Vincent van Gogh",
      "Leonardo da Vinci",
      "Pablo Picasso",
    ],
    answer: 2,
    why: "Leonardo painted it in the early 1500s; it hangs in the Louvre.",
  },
  {
    id: "g8",
    topic: "gk",
    q: "What is the national animal of India?",
    options: ["Lion", "Tiger", "Elephant", "Peacock"],
    answer: 1,
    why: "The Bengal tiger. The peacock is the national bird.",
  },
  {
    id: "g9",
    topic: "gk",
    q: "What is the hardest natural substance?",
    options: ["Gold", "Iron", "Diamond", "Quartz"],
    answer: 2,
    why: "Diamond is the hardest naturally occurring material.",
  },
  {
    id: "g10",
    topic: "gk",
    q: "Which planet is known as the Red Planet?",
    options: ["Mars", "Venus", "Mercury", "Saturn"],
    answer: 0,
    why: "Iron oxide (rust) on its surface gives Mars its red colour.",
  },
  {
    id: "g11",
    topic: "gk",
    q: "What is the square root of 144?",
    options: ["10", "11", "12", "14"],
    answer: 2,
    why: "12 × 12 = 144.",
  },
  {
    id: "g12",
    topic: "gk",
    q: "What is the currency of Japan?",
    options: ["Won", "Yuan", "Yen", "Ringgit"],
    answer: 2,
    why: "The yen. (Won is Korea, yuan is China.)",
  },
  {
    id: "x1",
    topic: "gk",
    q: "In which country did the decorated Christmas tree tradition begin?",
    options: ["Germany", "Canada", "Italy", "Sweden"],
    answer: 0,
    why: "It started in Germany around the 1500s.",
  },
  {
    id: "x3",
    topic: "gk",
    q: "Which German city is famous for its Christkindlesmarkt Christmas market?",
    options: ["Nuremberg", "Hamburg", "Bonn", "Leipzig"],
    answer: 0,
    why: "Nuremberg's Christkindlesmarkt is one of the oldest and best known.",
  },
  {
    id: "x4",
    topic: "gk",
    q: "The red Christmas plant, the poinsettia, comes from which country?",
    options: ["Norway", "Mexico", "Japan", "Egypt"],
    answer: 1,
    why: "Poinsettias are native to Mexico.",
  },
  {
    id: "x5",
    topic: "gk",
    q: 'Who is the main character of Dickens\'s "A Christmas Carol"?',
    options: [
      "Oliver Twist",
      "Sherlock Holmes",
      "Ebenezer Scrooge",
      "Peter Pan",
    ],
    answer: 2,
    why: "Scrooge is visited by three ghosts on Christmas Eve.",
  },
  {
    id: "x6",
    topic: "gk",
    q: "Which famous ballet by Tchaikovsky is often shown at Christmas?",
    options: ["Swan Lake", "The Nutcracker", "Giselle", "Cinderella"],
    answer: 1,
    why: "The Nutcracker premiered in 1892.",
  },
  {
    id: "x7",
    topic: "gk",
    q: "How many sides does a snowflake crystal usually have?",
    options: ["4", "5", "6", "8"],
    answer: 2,
    why: "Ice crystals grow with six-fold symmetry.",
  },
];

// Your own questions, from my-questions.json. Bad entries are ignored.
function cleanCustom(list) {
  if (!Array.isArray(list)) return [];
  const out = [];
  list.forEach((x) => {
    if (!x || typeof x.q !== "string" || !x.q.trim()) return;
    if (
      !Array.isArray(x.options) ||
      x.options.length < 2 ||
      x.options.length > 4
    )
      return;
    if (!x.options.every((o) => typeof o === "string" && o.trim())) return;
    if (
      !Number.isInteger(x.answer) ||
      x.answer < 0 ||
      x.answer >= x.options.length
    )
      return;
    out.push({
      id: "mine:" + x.q.trim().slice(0, 60),
      topic: "mine",
      q: x.q.trim().slice(0, 300),
      options: x.options.map((o) => o.trim().slice(0, 120)),
      answer: x.answer,
      why: typeof x.why === "string" ? x.why.slice(0, 300) : "",
    });
  });
  return out.slice(0, 500);
}

// Picks a question you haven't seen yet. reset = true when all were seen.
function pick(pool, seen) {
  let fresh = pool.filter((q) => !seen.includes(q.id));
  let reset = false;
  if (!fresh.length) {
    fresh = pool;
    reset = true;
  }
  return { q: fresh[Math.floor(Math.random() * fresh.length)], reset };
}

// Random order for showing the options.
function shuffled(n) {
  const order = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  return order;
}

module.exports = { TOPICS, BANK, cleanCustom, pick, shuffled };
