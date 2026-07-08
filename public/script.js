const recordBtn = document.getElementById("recordBtn");
const statusEl = document.getElementById("status");
const liveTranscriptEl = document.getElementById("liveTranscript");
const entriesEl = document.getElementById("entries");
const unsupportedBanner = document.getElementById("unsupportedBanner");
const aiBanner = document.getElementById("aiBanner");
const clearBtn = document.getElementById("clearBtn");

const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;

let recognition = null;
let recording = false;
let finalTranscript = "";
let recordingStartTime = 0;

function fmtTime(iso) {
  return new Date(iso).toLocaleString();
}

function renderEntries(entries) {
  entriesEl.innerHTML = "";
  if (!entries.length) {
    entriesEl.innerHTML = '<li class="empty" style="border:none;">No checklist items yet — record one above.</li>';
    return;
  }
  for (const e of entries) {
    const li = document.createElement("li");
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.checked = e.done;
    checkbox.addEventListener("change", () => toggleEntry(e.id));

    const body = document.createElement("div");
    body.className = "entry-body" + (e.done ? " done" : "");
    body.innerHTML = `
      <div class="todo">${e.todo}</div>
      <div class="raw">from: "${e.transcript}"</div>
      <div class="ts">${fmtTime(e.createdAt)}</div>
    `;

    li.appendChild(checkbox);
    li.appendChild(body);
    entriesEl.appendChild(li);
  }
}

async function loadEntries() {
  const res = await fetch("/api/entries");
  const data = await res.json();
  renderEntries(data.entries);
}

async function toggleEntry(id) {
  await fetch(`/api/entries/${id}/toggle`, { method: "POST" });
  await loadEntries();
}

async function clearEntries() {
  await fetch("/api/entries", { method: "DELETE" });
  await loadEntries();
  statusEl.textContent = "Cleared all to-dos.";
}

async function submitTranscript(transcript) {
  statusEl.textContent = "Summarizing into a checklist item...";
  try {
    const res = await fetch("/api/entries", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ transcript }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Request failed");
    aiBanner.hidden = !!data.usedLocalAI;
    statusEl.textContent = "Saved. Tap to record another.";
    liveTranscriptEl.textContent = "";
    await loadEntries();
  } catch (err) {
    statusEl.textContent = "Error: " + err.message;
  }
}

function setupRecognition() {
  const r = new SpeechRecognition();
  r.continuous = true;
  r.interimResults = true;
  r.lang = "en-US";

  r.onresult = (event) => {
    let interim = "";
    for (let i = event.resultIndex; i < event.results.length; i++) {
      const transcriptPiece = event.results[i][0].transcript;
      if (event.results[i].isFinal) {
        finalTranscript += transcriptPiece + " ";
      } else {
        interim += transcriptPiece;
      }
    }
    liveTranscriptEl.textContent = (finalTranscript + interim).trim();
  };

  r.onerror = (event) => {
    console.error("Speech recognition error:", event.error);
    if (event.error !== "no-speech" && event.error !== "aborted") {
      statusEl.textContent = "Mic/recognition error: " + event.error;
    }
  };

  r.onend = () => {
    if (recording) {
      const elapsed = Date.now() - recordingStartTime;
      if (elapsed > 12000) {
        // Give up after 12 seconds of failed attempts (Safari specifically
        // needs several retries before it catches a working session, so a
        // low attempt count gives up too early).
        recording = false;
        recordBtn.textContent = "Record";
        recordBtn.classList.remove("recording");
        statusEl.textContent =
          "Couldn't access your microphone after several tries. Check permissions and try again.";
        return;
      }
      // Some browsers auto-stop after a pause; restart if we're still "recording".
      r.start();
      return;
    }
    // We intentionally stopped. Recognition has now fully ended, which means
    // any trailing final result has already been delivered to onresult -
    // safe to check finalTranscript now (checking right after calling
    // stop() was too early and raced the async finalization).
    const transcript = finalTranscript.trim();
    if (transcript) {
      submitTranscript(transcript);
    } else {
      statusEl.textContent = "Didn't catch anything. Tap to try again.";
    }
  };

  return r;
}

clearBtn.addEventListener("click", () => {
  clearEntries();
});

recordBtn.addEventListener("click", () => {
  if (!SpeechRecognition) return;

  if (!recording) {
    finalTranscript = "";
    recordingStartTime = Date.now();
    liveTranscriptEl.textContent = "";
    recognition = setupRecognition();
    recognition.start();
    recording = true;
    recordBtn.textContent = "Stop";
    recordBtn.classList.add("recording");
    statusEl.textContent = "Recording... tap stop when done.";
  } else {
    recording = false; // set before stop() so onend knows this was intentional
    recognition.stop();
    recordBtn.textContent = "Record";
    recordBtn.classList.remove("recording");
    statusEl.textContent = "Finishing up...";
  }
});

if (!SpeechRecognition) {
  unsupportedBanner.hidden = false;
  recordBtn.disabled = true;
}

loadEntries();