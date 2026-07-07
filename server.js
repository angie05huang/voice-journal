const express = require("express");
const fs = require("fs");
const path = require("path");

const app = express();
const PORT = process.env.PORT || 3000;

const DATA_DIR = path.join(__dirname, "data");
const DATA_FILE = path.join(DATA_DIR, "entries.json");

const OLLAMA_URL = process.env.OLLAMA_URL || "http://localhost:11434";
const OLLAMA_MODEL = process.env.OLLAMA_MODEL || "llama3.2";

function ensureDataFile() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(DATA_FILE)) fs.writeFileSync(DATA_FILE, "[]");
}

function readEntries() {
  ensureDataFile();
  return JSON.parse(fs.readFileSync(DATA_FILE, "utf-8"));
}

function saveEntries(entries) {
  fs.writeFileSync(DATA_FILE, JSON.stringify(entries, null, 2));
}

// Naive fallback used only if Ollama isn't reachable, so the app still
// works (just dumber) before you've installed/started Ollama.
function naiveSummarize(transcript) {
  let t = transcript.trim();
  t = t.replace(/^(today\s+)?i\s+(want|need|plan|would like)\s+to\s+/i, "");
  t = t.replace(/^i'?m\s+going\s+to\s+/i, "");
  t = t.charAt(0).toUpperCase() + t.slice(1);
  if (!/[.?!]$/.test(t)) t += "";
  return t;
}

async function summarizeWithOllama(transcript) {
  const prompt = `You turn a spoken voice note into ONE short, concrete to-do checklist item.
Respond with ONLY the checklist item text - no quotes, no labels, no extra commentary, no punctuation at the end unless natural.

Voice note: "${transcript}"

Checklist item:`;

  const res = await fetch(`${OLLAMA_URL}/api/generate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model: OLLAMA_MODEL,
      prompt,
      stream: false,
    }),
  });

  if (!res.ok) {
    throw new Error(`Ollama responded with ${res.status}`);
  }

  const data = await res.json();
  return (data.response || "").trim();
}

app.use(express.static(path.join(__dirname, "public")));
app.use(express.json());

app.post("/api/entries", async (req, res) => {
  try {
    const transcript = (req.body.transcript || "").trim();
    if (!transcript) {
      return res.status(400).json({ error: "No transcript provided" });
    }

    let todo;
    let usedLocalAI = true;
    try {
      todo = await summarizeWithOllama(transcript);
      if (!todo) throw new Error("Empty response from Ollama");
    } catch (err) {
      console.warn("Ollama unavailable, falling back to naive summarize:", err.message);
      todo = naiveSummarize(transcript);
      usedLocalAI = false;
    }

    const entries = readEntries();
    const entry = {
      id: Date.now().toString(36) + Math.random().toString(36).slice(2, 8),
      transcript,
      todo,
      done: false,
      createdAt: new Date().toISOString(),
    };
    entries.unshift(entry);
    saveEntries(entries);

    res.json({ entry, usedLocalAI });
  } catch (err) {
    console.error("entries POST error:", err);
    res.status(500).json({ error: err.message || "Something went wrong" });
  }
});

app.get("/api/entries", (req, res) => {
  res.json({ entries: readEntries() });
});

app.post("/api/entries/:id/toggle", (req, res) => {
  const entries = readEntries();
  const entry = entries.find((e) => e.id === req.params.id);
  if (!entry) return res.status(404).json({ error: "not found" });
  entry.done = !entry.done;
  saveEntries(entries);
  res.json({ entry });
});

app.listen(PORT, () => {
  console.log(`Voice checklist prototype running at http://localhost:${PORT}`);
  console.log(`Local AI: expecting Ollama at ${OLLAMA_URL} (model: ${OLLAMA_MODEL})`);
  console.log("If Ollama isn't running, entries will fall back to simple text cleanup instead of AI summarization.");
});
