# Adyen PSE Wizard 🧙🪄

A tiny, dependency-free local web app:

1. Lists local repositories (every subfolder) found directly under
   `~/Documents/Github`, plus any individually configured extra repos
   (e.g. `~/adyen-main`, which lives elsewhere on disk).
2. Lets you select one or more of them (searchable chip picker) and type a
   free-text question.
3. Sends a size-capped dump of each selected repo's source files to a
   locally running Ollama model, which is instructed to answer in Markdown,
   and renders the answer with headings, **bold**, `inline code`, code
   blocks, and lists.

## Why this setup

This machine doesn't have admin/sudo rights, Homebrew, or Node.js installed.
So everything here uses tools that don't require admin privileges:

- **Backend**: pure Python standard library (`http.server`), no pip installs.
- **Frontend**: vanilla HTML/CSS/JS, no build step, no framework.
- **AI model**: a portable Ollama binary downloaded and extracted straight
  into `bin/` (no `/Applications` install, no Homebrew). Model weights live
  in `ollama-models/` inside this project folder.

## Layout

```
repo-chat-app/
  bin/ollama          # portable Ollama CLI + server binary
  ollama-models/       # downloaded model weights (llama3.1:8b, ~4.9GB)
  server.py            # Python stdlib HTTP server (repo scan + Ollama proxy)
  static/               # frontend: index.html, app.js, markdown.js, style.css
  start.sh              # convenience script: starts Ollama (if needed) + server
```

## Setup from scratch (fresh clone)

`bin/` and `ollama-models/` are gitignored (the binaries are large and
platform-specific, and the model weights are ~5GB), so a fresh clone only
has the source code. Before `./start.sh` will work, you need to fetch those
yourself:

1. **Download the portable Ollama binary** for your platform into `bin/`
   (no admin/Homebrew required). For Apple Silicon macOS:

   ```bash
   mkdir -p bin
   curl -fL -o /tmp/ollama-darwin.tgz https://ollama.com/download/ollama-darwin.tgz
   tar -xzf /tmp/ollama-darwin.tgz -C bin
   rm /tmp/ollama-darwin.tgz
   chmod +x bin/ollama
   ```

   (If you *do* have admin rights, `brew install ollama` or the official
   installer from [ollama.com/download](https://ollama.com/download) work
   too — just make sure `ollama` is on your `PATH` or update `start.sh`.)

2. **Pull the model** into this project's local model directory (keeps
   weights self-contained instead of `~/.ollama`):

   ```bash
   OLLAMA_MODELS="$(pwd)/ollama-models" bin/ollama serve &
   OLLAMA_MODELS="$(pwd)/ollama-models" bin/ollama pull llama3.1:8b
   ```

   (Swap `llama3.1:8b` for whatever you set `OLLAMA_MODEL` to — see
   Configuration below.)

3. **Run the app**:

   ```bash
   ./start.sh
   ```

`bin/gh` (the GitHub CLI) is unrelated to running the app — it was only
used once, locally, to push this repo to GitHub, and isn't a runtime
dependency.

## Running it

```bash
./start.sh
```

Then open http://127.0.0.1:8000 in your browser.

If your default `python3` is too old or not on PATH, point at a specific
interpreter (Python 3.7+ is fine, standard library only):

```bash
PYTHON_BIN=/usr/local/adyen/python/bin/python3 ./start.sh
```

To stop: `Ctrl+C` the server, and if you also want to stop the model server,
kill the `ollama` process (`pkill -f "bin/ollama serve"`).

## Configuration (environment variables)

| Variable          | Default        | Purpose                                   |
|-------------------|----------------|--------------------------------------------|
| `REPO_SCAN_DIR`   | `~/Documents/Github` | Parent folder scanned for repos (every immediate subfolder is listed, whether or not it's an actual git clone) |
| `EXTRA_REPO_PATHS` | `~/adyen-main` | `:`-separated list of individual repo paths to include in addition to `REPO_SCAN_DIR`'s contents |
| `OLLAMA_MODEL`    | `llama3.1:8b`  | Model name to query                        |
| `OLLAMA_HOST_URL` | `http://127.0.0.1:11434` | Where the Ollama server is listening |
| `PORT`            | `8000`         | Port for the web app                       |

To use a different/faster model, pull it first, e.g.:

```bash
OLLAMA_MODELS=~/repo-chat-app/ollama-models ~/repo-chat-app/bin/ollama pull qwen2.5-coder:7b
OLLAMA_MODEL=qwen2.5-coder:7b ./start.sh
```

## Notes / limitations

- **Context strategy**: each repo is naively concatenated (skipping
  binaries, `.git`, `node_modules`, `.gradle`, `.build`, etc.) up to a
  ~24,000 character total budget (`MAX_TOTAL_CHARS` in `server.py`), split
  evenly across however many repos you select (with a `MIN_PER_REPO_CHARS`
  floor). For large repos (or many repos selected at once), most content
  gets truncated and the answer quality will suffer — this works best on a
  small number of small-to-medium repos. If you need better coverage of
  large repos, consider adding embeddings-based retrieval instead.
- Answers can take tens of seconds on CPU-only inference, longer for big
  prompts or multiple repos selected at once. `llama3.1:8b` took ~8-25s for
  small repos in testing.
- The model is explicitly prompted to answer in Markdown; `static/markdown.js`
  is a small dependency-free renderer (bold, headings, code blocks, inline
  code, lists, blockquotes, links) used to display it — no external libraries.
- No authentication — this binds to `127.0.0.1` only, not exposed to the
  network.
