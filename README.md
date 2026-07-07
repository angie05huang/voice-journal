# Voice Checklist Prototype (fully local, zero API keys)

Record a voice note answering "What do you want to accomplish today?" and it
gets turned into a checklist to-do item — no OpenAI/Anthropic account, no API
key, no billing, no cloud AI service required.

How it avoids API keys:
- **Transcription** happens in your browser using the built-in Web Speech
  API (Chrome/Edge only). No audio is uploaded to your own server at all.
- **Summarizing** the transcript into a short checklist item is done by a
  local LLM running on your machine via [Ollama](https://ollama.com) — free,
  no account, runs offline once the model is downloaded.

## Setup

### 1. Install Ollama (one-time, free)
Download from https://ollama.com, install it, then in a terminal:
```bash
ollama pull llama3.2
```
This downloads a small local model (~2GB). Ollama runs automatically as a
background service on `http://localhost:11434` after install.

### 2. Run this app
```bash
npm install
npm start
```
Open **http://localhost:3000 in Chrome or Edge** (Web Speech API doesn't work
in Firefox/Safari).

## Using it

1. Click **Record**, allow mic access, say what you want to accomplish today.
2. Click **Stop**. Your words appear as a live transcript, then get sent to
   your local Ollama model, which reduces them to one clean checklist item.
3. The item appears below with a checkbox — check it off like a normal to-do.

If Ollama isn't installed/running yet, the app still works — it just falls
back to simple text cleanup (stripping "I want to..." style phrasing) instead
of real AI summarization, and shows a banner saying so. Install Ollama and
pull a model any time to upgrade to real local AI, no code changes needed.

## Project structure

```
public/index.html   UI shell
public/script.js    Web Speech API recording + calls to the server
public/style.css    styling
server.js           Express server: POST /api/entries -> calls local Ollama,
                     saves result; GET /api/entries; toggle checkbox endpoint
data/entries.json   created automatically, holds your saved checklist items
```

## Notes / limitations of this prototype

- Web Speech API technically sends audio to your browser vendor's speech
  service in the background (that's how it works with zero setup) — but you
  never create an account, key, or get billed for it, unlike Whisper/OpenAI.
- Only tested in Chrome. Edge should also work since it's Chromium-based.
- You can swap the Ollama model by setting `OLLAMA_MODEL` env var (default
  `llama3.2`) if you want to try a different one you've pulled.
