from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import sys


class AlwaysCurrent(SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-cache")
        if self.path.split("?")[0].endswith(("/", ".html")):
            self.send_header("Clear-Site-Data", '"cache"')
        super().end_headers()

    def log_message(self, *args):
        pass


port = int(sys.argv[1]) if len(sys.argv) > 1 else 8642
folder = sys.argv[2] if len(sys.argv) > 2 else Path(__file__).parent
ThreadingHTTPServer(("127.0.0.1", port), partial(AlwaysCurrent, directory=folder)).serve_forever()
