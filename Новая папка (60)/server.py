#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
NewBest — локальный сервер.

Зачем он нужен:
  * браузер не умеет читать папку datasets/ с диска сам;
  * сервер отдаёт страницу и список датасетов через /api/datasets;
  * папка сканируется на каждый запрос, поэтому новый .txt
    подхватывается без перезапуска (страница опрашивает API сама).

Запуск:  python server.py        (или start.bat)
"""

import argparse
import json
import socket
import threading
import webbrowser
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent
DATASET_DIR = ROOT / "datasets"
DATASET_EXTS = {".txt", ".md", ".text", ".qna"}


def collect_datasets():
    """Читает все датасеты из папки datasets/ (UTF-8, запасной вариант — cp1251)."""
    items = []
    if not DATASET_DIR.is_dir():
        return items

    for path in sorted(DATASET_DIR.iterdir(), key=lambda p: p.name.lower()):
        if not path.is_file() or path.suffix.lower() not in DATASET_EXTS:
            continue
        try:
            stat = path.stat()
            raw = path.read_bytes()
        except OSError:
            continue
        try:
            text = raw.decode("utf-8-sig")
        except UnicodeDecodeError:
            text = raw.decode("cp1251", errors="replace")
        items.append({
            "name": path.name,
            "text": text,
            "size": stat.st_size,
            "mtime": int(stat.st_mtime),
        })
    return items


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store, max-age=0")
        super().end_headers()

    def do_GET(self):
        route = self.path.split("?", 1)[0].rstrip("/") or "/"

        if route == "/api/datasets":
            self._json({"datasets": collect_datasets(), "root": str(ROOT)})
            return

        if route == "/api/ping":
            self._json({"ok": True, "engine": "NewBest", "version": 1})
            return

        super().do_GET()

    def _json(self, payload):
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, fmt, *args):
        # Не засоряем консоль каждым запросом поллинга.
        if "api/datasets" not in (args[0] if args else ""):
            super().log_message(fmt, *args)


def find_port(start):
    for port in range(start, start + 40):
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
            sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            try:
                sock.bind(("127.0.0.1", port))
                return port
            except OSError:
                continue
    return start


def main():
    parser = argparse.ArgumentParser(description="NewBest local server")
    parser.add_argument("--port", type=int, default=8765)
    parser.add_argument("--no-browser", action="store_true", help="не открывать браузер")
    args = parser.parse_args()

    datasets = collect_datasets()
    pairs_hint = sum(1 for d in datasets)
    port = find_port(args.port)
    url = f"http://127.0.0.1:{port}/"

    server = ThreadingHTTPServer(("127.0.0.1", port), Handler)

    print()
    print("  NewBest — ИИ без обучения")
    print("  -------------------------")
    print(f"  Страница:  {url}")
    print(f"  Папка:     {DATASET_DIR}")
    print(f"  Датасетов: {pairs_hint}  (папка читается на лету)")
    print("  Остановить: Ctrl+C")
    print()

    if not args.no_browser:
        threading.Timer(0.7, lambda: webbrowser.open(url)).start()

    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\n  Остановлено. Пока!")
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
