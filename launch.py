import argparse
import hashlib
import os
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import subprocess
import sys
import time
from urllib.error import URLError
from urllib.request import build_opener, ProxyHandler, Request
import webbrowser


ROOT = Path(__file__).resolve().parent
HOST = "127.0.0.1"
PORT = 4173
URL = f"http://{HOST}:{PORT}/"
READY_PATH = "/_idea-orbit"
CHECKOUT_ID = hashlib.sha256(os.fsencode(ROOT)).hexdigest()
DIRECT_HTTP = build_opener(ProxyHandler({}))


class AppHandler(SimpleHTTPRequestHandler):
    def do_HEAD(self):
        if self.path != READY_PATH:
            return super().do_HEAD()
        self.send_response(204)
        self.send_header("X-Idea-Orbit", CHECKOUT_ID)
        self.end_headers()


def serve():
    static = ROOT / "dist"
    if not (static / "index.html").is_file():
        raise FileNotFoundError(f"Missing application files in {static}")

    handler = partial(AppHandler, directory=static)
    with ThreadingHTTPServer((HOST, PORT), handler) as server:
        server.serve_forever()


def is_running():
    try:
        request = Request(URL + READY_PATH[1:], method="HEAD")
        with DIRECT_HTTP.open(request, timeout=0.25) as response:
            return response.status == 204 and response.headers.get("X-Idea-Orbit") == CHECKOUT_ID
    except (OSError, URLError):
        return False


def launch():
    if not is_running():
        options = {"creationflags": subprocess.CREATE_NO_WINDOW} if os.name == "nt" else {
            "start_new_session": True,
        }
        subprocess.Popen(
            [sys.executable, str(Path(__file__).resolve()), "--serve"],
            stdin=subprocess.DEVNULL,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            **options,
        )
        deadline = time.monotonic() + 5
        while not is_running():
            if time.monotonic() >= deadline:
                raise RuntimeError(f"Could not start Idea Orbit at {URL}. Check that port {PORT} is free.")
            time.sleep(0.1)

    if not webbrowser.open(URL):
        raise RuntimeError(f"Open {URL} in your browser.")


def main():
    parser = argparse.ArgumentParser(description="Run Idea Orbit locally.")
    parser.add_argument("--serve", action="store_true", help="Run the server in the foreground.")
    args = parser.parse_args()
    try:
        serve() if args.serve else launch()
    except KeyboardInterrupt:
        return 0
    except (OSError, RuntimeError) as error:
        if sys.stderr is not None:
            print(f"Idea Orbit: {error}", file=sys.stderr)
        elif os.name == "nt":
            from ctypes import windll

            windll.user32.MessageBoxW(None, str(error), "Idea Orbit", 0x10)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
