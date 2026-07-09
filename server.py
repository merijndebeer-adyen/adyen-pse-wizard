#!/usr/bin/env python3
"""
Adyen PSE Wizard - a tiny dependency-free web server.

- Lists local repositories (subfolders) found under REPO_SCAN_DIR (defaults
  to ~/Documents/Github), plus any individually configured EXTRA_REPO_PATHS
  (defaults to ~/adyen-main).
- Lets you pick one or more repos and ask a free-text question about them.
- Sends each repo's (size-capped) source as context to a local Ollama model
  and returns a Markdown-formatted answer.

Only uses the Python standard library, so it runs fine even without pip
access (tested on Python 3.7+).
"""
import http.server
import json
import os
import time
import urllib.error
import urllib.request

# ---------------------------------------------------------------------------
# Configuration (overridable via environment variables)
# ---------------------------------------------------------------------------
REPO_SCAN_DIR = os.path.expanduser(os.environ.get("REPO_SCAN_DIR", "~/Documents/Github"))
# Extra individual repos to include even though they live outside REPO_SCAN_DIR.
EXTRA_REPO_PATHS = [
    os.path.expanduser(p)
    for p in os.environ.get("EXTRA_REPO_PATHS", "~/adyen-main").split(os.pathsep)
    if p.strip()
]
OLLAMA_HOST = os.environ.get("OLLAMA_HOST_URL", "http://127.0.0.1:11434")
MODEL_NAME = os.environ.get("OLLAMA_MODEL", "llama3.1:8b")
PORT = int(os.environ.get("PORT", "8000"))

STATIC_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "static")

# Directories we never want to walk into.
EXCLUDE_DIRS = {
    ".git", "node_modules", "venv", ".venv", "env", "__pycache__",
    "dist", "build", ".next", "target", "vendor", ".idea", ".vscode",
    ".mypy_cache", ".pytest_cache", "coverage", ".tox", "ollama-models",
    "bin", ".build", ".gradle",
}

# File extensions that are unlikely to be useful/readable as text.
BINARY_EXTENSIONS = {
    ".png", ".jpg", ".jpeg", ".gif", ".ico", ".bmp", ".webp", ".pdf",
    ".zip", ".tar", ".gz", ".tgz", ".7z", ".rar", ".mp3", ".mp4", ".mov",
    ".avi", ".woff", ".woff2", ".ttf", ".eot", ".otf", ".class", ".jar",
    ".exe", ".dll", ".dylib", ".so", ".bin", ".lock", ".pyc", ".o", ".a",
}

MAX_FILE_CHARS = 4000       # cap how much of any single file we include
MAX_TOTAL_CHARS = 24000     # total dump budget, shared across selected repos
MIN_PER_REPO_CHARS = 4000   # floor so each repo gets at least a little context
MAX_FILE_SIZE_BYTES = 300_000  # skip files bigger than this outright
OLLAMA_NUM_CTX = int(os.environ.get("OLLAMA_NUM_CTX", "8192"))


class OllamaError(Exception):
    pass


def list_repos():
    """Return [{"name": ..., "path": ...}, ...] combining every subfolder of
    REPO_SCAN_DIR (some may be actual git clones, others just downloaded/
    extracted source trees without a .git folder - both are listed) with any
    individually configured EXTRA_REPO_PATHS that live elsewhere."""
    repos = []
    seen_names = set()
    try:
        entries = sorted(os.listdir(REPO_SCAN_DIR))
    except OSError:
        entries = []
    for name in entries:
        if name.startswith("."):
            continue
        path = os.path.join(REPO_SCAN_DIR, name)
        if os.path.isdir(path):
            repos.append({"name": name, "path": path})
            seen_names.add(name)

    for path in EXTRA_REPO_PATHS:
        name = os.path.basename(path.rstrip(os.sep))
        if os.path.isdir(path) and name not in seen_names:
            repos.append({"name": name, "path": path})
            seen_names.add(name)

    return repos


def dump_repo(repo_path, max_total_chars):
    """Concatenate readable source files under repo_path, respecting size
    limits. Returns (text, truncated, file_count)."""
    chunks = []
    total = 0
    file_count = 0
    truncated = False

    for root, dirs, files in os.walk(repo_path):
        dirs[:] = sorted(d for d in dirs if d not in EXCLUDE_DIRS and not d.startswith("."))
        for fname in sorted(files):
            if total >= max_total_chars:
                truncated = True
                break
            ext = os.path.splitext(fname)[1].lower()
            if ext in BINARY_EXTENSIONS:
                continue
            fpath = os.path.join(root, fname)
            try:
                if os.path.getsize(fpath) > MAX_FILE_SIZE_BYTES:
                    continue
                with open(fpath, "r", encoding="utf-8", errors="ignore") as f:
                    content = f.read(MAX_FILE_CHARS)
            except OSError:
                continue

            rel = os.path.relpath(fpath, repo_path)
            header = "\n----- {} -----\n".format(rel)
            remaining = max_total_chars - total
            piece = header + content
            if len(piece) > remaining:
                piece = piece[:remaining]
                truncated = True
            chunks.append(piece)
            total += len(piece)
            file_count += 1
        if total >= max_total_chars:
            truncated = True
            break

    return "".join(chunks), truncated, file_count


def build_prompt(repo_dumps, question):
    """repo_dumps: list of (name, dump, truncated) tuples, one per selected repo."""
    sections = []
    for name, dump, truncated in repo_dumps:
        note = (
            "\n(Note: this repository is larger than its context budget, so "
            "only a subset of files is shown above.)\n" if truncated else ""
        )
        sections.append(
            "=== BEGIN REPOSITORY: {name} ===\n{dump}\n=== END REPOSITORY: "
            "{name} ==={note}".format(name=name, dump=dump, note=note)
        )
    repo_list = ", ".join('"{}"'.format(name) for name, _, _ in repo_dumps)
    return (
        "You are a helpful assistant answering questions about the local "
        "code repositories {repos}. Use the file contents below as your "
        "only source of truth about the code.\n\n"
        "Format your answer in Markdown to make it easy to scan: use "
        "**bold** for key terms and file/function names, `inline code` for "
        "identifiers, fenced code blocks for code snippets, and bullet or "
        "numbered lists for multi-step or multi-item answers. Use short "
        "headings if the answer covers multiple repositories or topics.\n\n"
        "{sections}\n\nQuestion: {question}\nAnswer:"
    ).format(repos=repo_list, sections="\n\n".join(sections), question=question)


def query_ollama(prompt):
    payload = json.dumps({
        "model": MODEL_NAME,
        "prompt": prompt,
        "stream": False,
        "options": {"num_ctx": OLLAMA_NUM_CTX},
    }).encode("utf-8")
    req = urllib.request.Request(
        OLLAMA_HOST.rstrip("/") + "/api/generate",
        data=payload,
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=300) as resp:
            data = json.loads(resp.read().decode("utf-8"))
    except urllib.error.URLError as e:
        raise OllamaError(
            "Could not reach Ollama at {} ({}). Is it running?".format(OLLAMA_HOST, e)
        )
    if "error" in data:
        raise OllamaError(data["error"])
    return data.get("response", "").strip()


class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=STATIC_DIR, **kwargs)

    def do_GET(self):
        if self.path == "/api/repos":
            self._send_json(200, list_repos())
            return
        super().do_GET()

    def do_POST(self):
        if self.path == "/api/query":
            self._handle_query()
        else:
            self.send_error(404)

    def _handle_query(self):
        try:
            length = int(self.headers.get("Content-Length", 0))
            body = self.rfile.read(length)
            data = json.loads(body or b"{}")
            repo_names = data.get("repos")
            if repo_names is None and "repo" in data:
                repo_names = [data["repo"]]  # backwards compatible single-repo shape
            if not isinstance(repo_names, list) or not repo_names:
                raise ValueError("no repos selected")
            question = data["question"].strip()
            if not question:
                raise ValueError("empty question")
        except (KeyError, ValueError, json.JSONDecodeError):
            self._send_json(400, {"error": "Request must be JSON with 'repos' (list) and 'question'."})
            return

        available = {r["name"]: r["path"] for r in list_repos()}
        unknown = [name for name in repo_names if name not in available]
        if unknown:
            self._send_json(400, {"error": "Unknown repositories: {}".format(", ".join(unknown))})
            return

        try:
            per_repo_budget = max(MAX_TOTAL_CHARS // len(repo_names), MIN_PER_REPO_CHARS)
            repo_dumps = []
            per_repo_stats = []
            for name in repo_names:
                dump, truncated, file_count = dump_repo(available[name], per_repo_budget)
                repo_dumps.append((name, dump, truncated))
                per_repo_stats.append({"repo": name, "files_included": file_count, "truncated": truncated})

            prompt = build_prompt(repo_dumps, question)
            start = time.time()
            answer = query_ollama(prompt)
            elapsed = round(time.time() - start, 1)
        except OllamaError as e:
            self._send_json(502, {"error": str(e)})
            return
        except Exception as e:  # noqa: BLE001 - surface any unexpected error to the UI
            self._send_json(500, {"error": "Unexpected error: {}".format(e)})
            return

        self._send_json(200, {
            "answer": answer,
            "repos": per_repo_stats,
            "truncated": any(s["truncated"] for s in per_repo_stats),
            "elapsed_seconds": elapsed,
        })

    def _send_json(self, status, obj):
        payload = json.dumps(obj).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(payload)))
        self.end_headers()
        self.wfile.write(payload)

    def log_message(self, fmt, *args):
        # Slightly quieter default logging.
        print("[{}] {}".format(self.address_string(), fmt % args))


def main():
    with http.server.ThreadingHTTPServer(("127.0.0.1", PORT), Handler) as httpd:
        print("Scanning for repos under: {}".format(REPO_SCAN_DIR))
        print("Using Ollama model '{}' at {}".format(MODEL_NAME, OLLAMA_HOST))
        print("Serving on http://127.0.0.1:{}".format(PORT))
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            print("\nShutting down.")


if __name__ == "__main__":
    main()
