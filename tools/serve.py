# The local test server: a plain static file server that tells the browser never to keep old copies,
# so a changed file always shows up on the next reload. Used by .claude/launch.json. Not part of the game.
import http.server
import os
import sys


class Handler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()

    def log_message(self, fmt, *args):
        pass


if __name__ == '__main__':
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8797
    os.chdir(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
    http.server.ThreadingHTTPServer(('127.0.0.1', port), Handler).serve_forever()
