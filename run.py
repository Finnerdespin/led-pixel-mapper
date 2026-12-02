#!/usr/bin/env python3
"""LED Pixel Mapper - draaibare launcher."""
import os
import sys
import webbrowser
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

PORT = int(os.environ.get("LED_MAPPING_PORT", "8931"))
DIRECTORY = os.path.dirname(os.path.abspath(__file__))


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=DIRECTORY, **kwargs)

    def log_message(self, format, *args):
        sys.stderr.write("%s - %s\n" % (self.address_string(), format % args))


if __name__ == "__main__":
    server = ThreadingHTTPServer(("", PORT), Handler)
    print(f"LED Pixel Mapper draait op http://localhost:{PORT}")
    server.serve_forever()
