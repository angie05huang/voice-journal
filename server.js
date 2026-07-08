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
// works (just dumber) before you've installed/started Ollama. Splits on
// commas and standalone "and" so multi-task recordings still become
// separate checklist items instead of one big blob.
function naiveSummarizeList(transcript) {
  let t = transcript.trim();
  t = t.replace(/^(today\s+)?i\s+(want|need|plan|would like)\s+to\s+/i, "");
  t = t.replace(/^i'?m\s+going\s+to\s+/i, "");

  let parts = t
    .split(/,|\band\b/i)
    .map((p) => p.trim())
    .filter(Boolean);

  parts = parts
    .map((p) => {
      p = p.replace(/^(to|and)\s+/i, "").trim();
      if (!p) return null;
      return p.charAt(0).toUpperCase() + p.slice(1);
    })
    .filter(Boolean);

  if (!parts.length) {
    const fallback = t.charAt(0).toUpperCase() + t.slice(1);
    return fallback ? [fallback] : [];
  }
  return parts;
}

// Ask Ollama to split the transcript into a JSON array of checklist items -
// one per distinct task mentioned, so "dishes, walk the dog, and groceries"
// becomes three items instead of one run-on line.
async function summarizeWithOllama(transcript) {
  const prompt = `You turn a spoken voice note into a JSON array of short, concrete to-do checklist items - one item per distinct task mentioned. If the voice note only mentions one task, return an array with just that one item.
Respond with ONLY a JSON array of strings. No markdown code fences, no extra commentary, no labels - just the raw JSON array.

Voice note: "${transcript}"

JSON array:`;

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
  let raw = (data.response || "").trim();
  // Strip markdown code fences in case the model adds them anyway.
  raw = raw.replace(/^```json\s*/i, "").replace(/^```\s*/i, "").replace(/```$/i, "").trim();

  let items;
  try {
    items = JSON.parse(raw);
  } catch {
    throw new Error("Could not parse Ollama response as JSON: " + raw.slice(0, 100));
  }

  if (!Array.isArray(items) || items.length === 0) {
    throw new Error("Ollama returned an empty or invalid list");
  }

  return items.map((s) => String(s).trim()).filter(Boolean);
}

app.use(express.static(path.join(__dirname, "public")));
app.use(express.json());

app.post("/api/entries", async (req, res) => {
  try {
    const transcript = (req.body.transcript || "").trim();
    if (!transcript) {
      return res.status(400).json({ error: "No transcript provided" });
    }

    let todos;
    let usedLocalAI = true;
    try {
      todos = await summarizeWithOllama(transcript);
      if (!todos.length) throw new Error("Empty list from Ollama");
    } catch (err) {
      console.warn("Ollama unavailable, falling back to naive summarize:", err.message);
      todos = naiveSummarizeList(transcript);
      usedLocalAI = false;
    }

    const entries = readEntries();
    const now = new Date().toISOString();
    const newEntries = todos.map((todo) => ({
      id: Date.now().toString(36) + Math.random().toString(36).slice(2, 8),
      transcript,
      todo,
      done: false,
      createdAt: now,
    }));
    // unshift in order so the first-mentioned task still ends up on top
    entries.unshift(...newEntries);
    saveEntries(entries);

    res.json({ entries: newEntries, usedLocalAI });
  } catch (err) {
    console.error("entries POST error:", err);
    res.status(500).json({ error: err.message || "Something went wrong" });
  }
});

app.get("/api/entries", (req, res) => {
  res.json({ entries: readEntries() });
});

app.delete("/api/entries", (req, res) => {
  saveEntries([]);
  res.json({ cleared: true });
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