# The local test server: a plain static file server that tells the browser never to keep old copies,
# so a changed file always shows up on the next reload. Used by .claude/launch.json. Not part of the game.
import http.server
import os
import sys


class Handler(http.server.SimpleHTTPRequestHandler):
    # Keep-alive (HTTP/1.1): the browser reuses a few connections instead of opening a new one per
    # file. With HTTP/1.0 every file was its own connection, and a long engine check (hundreds of
    # offline renders, each loading the sound thread's ~25 module files again, never cached) used up
    # Windows' ~16,000 client ports (each closed one waits about 2 minutes): the next load failed
    # with "Failed to load worklet module script".
    protocol_version = 'HTTP/1.1'

    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()

    def log_message(self, fmt, *args):
        pass


if __name__ == '__main__':
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8797
    os.chdir(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
    http.server.ThreadingHTTPServer(('127.0.0.1', port), Handler).serve_forever()
