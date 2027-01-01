"""Runs OBD Dash on this computer at http://localhost:8000 (used by start.bat).

Browsers only allow Bluetooth on https sites or on localhost, so the app
needs this small web server when you run it from your own laptop.
Press Ctrl+C (or close the window) to stop it.
"""
import http.server
import os
import webbrowser

PORT = 8000
os.chdir(os.path.dirname(os.path.abspath(__file__)))


class Handler(http.server.SimpleHTTPRequestHandler):
    # Windows sometimes reports .js files as plain text, which stops the app
    # from loading, so set the right types here.
    extensions_map = {
        **http.server.SimpleHTTPRequestHandler.extensions_map,
        ".js": "text/javascript",
        ".mjs": "text/javascript",
        ".css": "text/css",
        ".json": "application/json",
        ".html": "text/html",
        ".png": "image/png",
    }


if __name__ == "__main__":
    with http.server.ThreadingHTTPServer(("127.0.0.1", PORT), Handler) as server:
        url = f"http://localhost:{PORT}"
        print(f"OBD Dash is running at {url}  (leave this window open, Ctrl+C to stop)")
        webbrowser.open(url)
        server.serve_forever()
