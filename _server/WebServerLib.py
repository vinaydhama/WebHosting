
# WebServerLib.py
import http.server
import socketserver
import os
import html
import secrets
import threading
import time
import hashlib
import json
import ipaddress
import tempfile
import re
import urllib.error
import urllib.parse
import urllib.request
from http.cookies import SimpleCookie
from pathlib import Path
from typing import Optional
from urllib.parse import parse_qs, quote, unquote_to_bytes, urlsplit





class WebServer:
    PORT = 80
    HTTPIP= "0.0.0.0"
    httpd=""

    def __init__(self, host: str = "0.0.0.0", port: int = PORT, relative_webroot: Optional[str] = None) -> None:
        self.host = host
        self.port = port
        self.httpd = None
        self.username = os.getenv("EEJO_WEB_USERNAME", "")
        self.password = os.getenv("EEJO_WEB_PASSWORD", "")
        self.password_salt = ""
        self.password_hash = ""
        self.password_iterations = 310_000
        self.login_config_path = Path(__file__).resolve().parent / "state" / "WebServerAuth.json"
        self.sessions = {}
        self.sessions_lock = threading.Lock()
        self.heat_mirror_lock = threading.Lock()
        self.heat_mirror_dir = Path(__file__).resolve().parents[1] / "Data" / "Heat"
        self.receipt_copy_lock = threading.Lock()
        self.unrecognised_receipts_dir = Path(__file__).resolve().parents[1] / "Data" / "UnrecognisedReceipts"
        self.session_lifetime_seconds = 12 * 60 * 60
        if not (self.username and self.password):
            self._load_saved_login()

        # Default webroot path
        if relative_webroot is None:
            relative_webroot = str(Path(__file__).resolve().parents[1])

        base_dir = Path(__file__).resolve().parent
        self.webroot = (base_dir / relative_webroot).resolve()

        if not self.webroot.exists():
            raise FileNotFoundError(f"Web root not found: {self.webroot}")

    @property
    def login_configured(self) -> bool:
        return bool(self.username and self.password) or bool(self.username and self.password_salt and self.password_hash)

    def _load_saved_login(self) -> None:
        try:
            saved = json.loads(self.login_config_path.read_text(encoding="utf-8"))
            username = str(saved.get("username", ""))
            salt = str(saved.get("salt", ""))
            password_hash = str(saved.get("password_hash", ""))
            iterations = int(saved.get("iterations", self.password_iterations))
            if username and salt and password_hash and iterations >= 100_000:
                self.username = username
                self.password_salt = salt
                self.password_hash = password_hash
                self.password_iterations = iterations
        except FileNotFoundError:
            return
        except Exception as exc:
            print(f"WARNING: Could not load saved Eejo web login: {exc}")

    def _save_first_login(self, username: str, password: str) -> None:
        salt = secrets.token_bytes(16)
        password_hash = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, self.password_iterations)
        data = {
            "username": username,
            "salt": salt.hex(),
            "password_hash": password_hash.hex(),
            "iterations": self.password_iterations,
        }
        self.login_config_path.parent.mkdir(parents=True, exist_ok=True)
        temp_path = self.login_config_path.with_suffix(".tmp")
        temp_path.write_text(json.dumps(data, indent=2), encoding="utf-8")
        try:
            os.chmod(temp_path, 0o600)
        except OSError:
            pass
        os.replace(temp_path, self.login_config_path)
        self.username = username
        self.password = ""
        self.password_salt = salt.hex()
        self.password_hash = password_hash.hex()

    def _verify_login(self, username: str, password: str) -> bool:
        if self.username and self.password:
            return secrets.compare_digest(username.encode("utf-8"), self.username.encode("utf-8")) and secrets.compare_digest(
                password.encode("utf-8"), self.password.encode("utf-8")
            )
        if not (self.username and self.password_salt and self.password_hash):
            return False
        try:
            salt = bytes.fromhex(self.password_salt)
            candidate = hashlib.pbkdf2_hmac(
                "sha256", password.encode("utf-8"), salt, self.password_iterations
            ).hex()
            return secrets.compare_digest(username.encode("utf-8"), self.username.encode("utf-8")) and secrets.compare_digest(
                candidate, self.password_hash
            )
        except (ValueError, TypeError):
            return False

    def _login_html(self, next_path: str = "/home", error: str = "") -> str:
        parsed_next = urlsplit(next_path)
        if (not next_path.startswith("/") or next_path.startswith("//") or "\\" in next_path
                or parsed_next.scheme or parsed_next.netloc):
            next_path = "/home"
        error_html = f'<p class="error">{html.escape(error)}</p>' if error else ""
        setup_notice = ""
        if not self.login_configured:
            setup_notice = (
                '<p class="notice">First-time setup: create the manager username and password from '
                "the computer running Eejo using http://localhost/.</p>"
            )
        disabled = ""
        title = "Manager sign in" if self.login_configured else "Create manager login"
        intro = (
            "Sign in to open timer tools, live display, meet editor, and results."
            if self.login_configured else
            "Create the first manager account. This setup is only available locally on the Eejo computer."
        )
        submit_label = "Sign in" if self.login_configured else "Create account"
        return f'''<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color" content="#08111f">
<title>Eejo Manager · Sign in</title><style>
:root{{--bg:#08111f;--panel:#111d2e;--line:#26374d;--text:#edf4ff;--muted:#9aabc0;--accent:#55d4bf;--red:#ff9ca7}}
*{{box-sizing:border-box}}body{{min-height:100vh;margin:0;display:grid;place-items:center;padding:20px;background:radial-gradient(ellipse at 15% 0%,#153342 0,transparent 42%),var(--bg);color:var(--text);font:15px/1.5 Inter,"Segoe UI",Arial,sans-serif}}
.card{{width:min(430px,100%);padding:30px;border:1px solid var(--line);border-radius:20px;background:var(--panel);box-shadow:0 24px 70px #0006}}.brand{{color:var(--accent);font-size:11px;font-weight:850;letter-spacing:.16em;text-transform:uppercase}}h1{{margin:7px 0 6px;font-size:28px;letter-spacing:-.04em}}.intro{{margin:0 0 22px;color:var(--muted)}}label{{display:grid;gap:7px;margin:14px 0;color:var(--muted);font-size:12px;font-weight:750;letter-spacing:.05em;text-transform:uppercase}}input{{width:100%;min-height:46px;padding:10px 12px;border:1px solid #40536a;border-radius:10px;background:#091321;color:var(--text);font:inherit;text-transform:none;letter-spacing:normal}}button{{width:100%;min-height:48px;margin-top:10px;border:0;border-radius:10px;background:var(--accent);color:#06201e;font:inherit;font-weight:850;cursor:pointer}}button:disabled{{opacity:.45;cursor:not-allowed}}.error{{color:var(--red);font-size:13px}}.notice{{padding:10px 12px;border:1px solid #55d4bf55;border-radius:9px;color:#b4eee6;background:#55d4bf12;font-size:13px}}.foot{{margin:18px 0 0;color:#788ba2;font-size:11px;text-align:center}}
</style></head><body><main class="card"><div class="brand">EEJO · Meet operations</div><h1>{title}</h1><p class="intro">{intro}</p>{setup_notice}{error_html}
<form method="post" action="/_login"><input type="hidden" name="next" value="{html.escape(next_path, quote=True)}">
<label>Username<input name="username" autocomplete="username" required></label>
<label>Password<input type="password" name="password" autocomplete="current-password" minlength="8" required></label>
<button type="submit" {disabled}>{submit_label}</button></form><p class="foot">Eejo Manager · Local network access</p></main></body></html>'''

    @staticmethod
    def _home_html(username: str) -> str:
        cards = [
            ("◉", "Host Control", "Select a heat, operate the timer, and manage lanes.", "/EejoPages/HostControl.html", "Open Host Control", False),
            ("▤", "Live Display", "Open the live meet board in a separate tab.", "/EejoPages/LiveBoard_New.html", "Launch Live Display", True),
            ("✎", "Meet Editor", "Prepare and update meet, event, and heat information.", "/EejoPages/MeetEditor.html", "Open Meet Editor", False),
            ("▥", "Meet Results", "View heat and event results and reports.", "/EejoPages/MeetResults.html", "Open Meet Results", False),
        ]
        tile_items = []
        for icon, title, description, path, label, new_tab in cards:
            target = 'target="_blank" rel="noopener noreferrer"' if new_tab else ""
            tile_items.append(
                f'<article class="tile"><div class="icon">{icon}</div><h2>{html.escape(title)}</h2>'
                f'<p>{html.escape(description)}</p><a href="{path}" {target}>{label} →</a></article>'
            )
        tile_items.append(
            '<article class="tile"><div class="icon">♙</div><h2>View Swimmer Details</h2>'
            '<p>Browse the full swimmer roster, review photos and documents, or copy all phone numbers and email IDs.</p>'
            '<form action="/EejoPages/SwimmerDetails.html" method="get">'
            '<label for="swimmerDetailsMeet">Firebase meet key</label>'
            '<input id="swimmerDetailsMeet" name="MeetName" type="text" placeholder="e.g. Hassan_Swimmers_Club_Event_2026" required>'
            '<label for="swimmerDetailsHeat">Heat name / ID (optional)</label>'
            '<input id="swimmerDetailsHeat" name="HeatName" type="text" placeholder="Optional: preselect a swimmer from a heat">'
            '<button type="submit">View Swimmer Details →</button></form></article>'
        )
        tile_html = "".join(tile_items)
        return f'''<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color" content="#08111f">
<title>Eejo Manager · Home</title><style>
:root{{--bg:#08111f;--panel:#111d2e;--line:#26374d;--text:#edf4ff;--muted:#9aabc0;--accent:#55d4bf}}
*{{box-sizing:border-box}}body{{min-height:100vh;margin:0;padding:clamp(18px,4vw,44px);background:radial-gradient(ellipse at 12% 0%,#153342 0,transparent 38%),var(--bg);color:var(--text);font:15px/1.5 Inter,"Segoe UI",Arial,sans-serif}}.shell{{width:min(1120px,100%);margin:0 auto}}header{{display:flex;justify-content:space-between;align-items:center;gap:16px;margin-bottom:38px}}.brand{{display:flex;align-items:center;gap:13px}}.mark{{display:grid;width:48px;height:48px;place-items:center;border:1px solid #55d4bf66;border-radius:14px;color:var(--accent);background:#55d4bf14;font-size:12px;font-weight:900}}.eyebrow{{margin:0;color:var(--accent);font-size:11px;font-weight:850;letter-spacing:.16em;text-transform:uppercase}}h1{{margin:3px 0;font-size:clamp(28px,5vw,42px);letter-spacing:-.045em}}.welcome{{color:var(--muted)}}.logout{{padding:10px 14px;border:1px solid var(--line);border-radius:10px;color:var(--text);text-decoration:none;background:#ffffff08}}.intro{{max-width:700px;margin-bottom:25px}}.intro p{{color:var(--muted);font-size:16px}}.grid{{display:grid;grid-template-columns:repeat(auto-fit,minmax(235px,1fr));gap:15px}}.tile{{display:flex;min-height:235px;flex-direction:column;padding:21px;border:1px solid var(--line);border-radius:17px;background:linear-gradient(150deg,#ffffff08,transparent 55%),var(--panel);box-shadow:0 18px 45px #0003}}.icon{{display:grid;width:42px;height:42px;place-items:center;border:1px solid #55d4bf55;border-radius:12px;color:var(--accent);background:#55d4bf12;font-size:20px}}.tile h2{{margin:17px 0 5px;font-size:19px}}.tile p{{margin:0 0 18px;color:var(--muted);font-size:13px}}.tile a{{margin-top:auto;padding:11px 14px;border-radius:9px;background:var(--accent);color:#06201e;text-align:center;text-decoration:none;font-weight:800}}footer{{margin-top:30px;color:#74859b;font-size:12px}}
</style></head><body><main class="shell"><header><div class="brand"><div class="mark">EEJO</div><div><p class="eyebrow">Meet operations</p><h1>Eejo Manager</h1><div class="welcome">Welcome, {html.escape(username)}</div></div></div><a class="logout" href="/logout">Sign out</a></header>
<section class="intro"><p>Choose a workspace to manage the meet, operate the timer, or display live lane information.</p></section>
<section class="grid" aria-label="Eejo applications">{tile_html}</section><footer>Eejo Manager · Local network access</footer></main></body></html>'''

    def start(self) -> None:
        class ReusableTCPServer(socketserver.ThreadingTCPServer):
            allow_reuse_address = True
            daemon_threads = True

        self.httpd = ReusableTCPServer((self.host, self.port), _AuthenticatedStaticHandler)
        self.httpd.webapp = self
        print(f"Serving {self.webroot} at http://{self.host}:{self.port}")
        if not self.login_configured:
            warning = "No web account is configured; create the first account locally at http://localhost/."
            print(f"WARNING: {warning}")
        try:
            self.httpd.serve_forever()
        finally:
            if self.httpd:
                self.httpd.server_close()
                self.httpd = None

    def stop(self) -> None:
        if self.httpd:
            self.httpd.shutdown()
            self.httpd.server_close()
            self.httpd = None


class _AuthenticatedStaticHandler(http.server.SimpleHTTPRequestHandler):
    """Serve login/home publicly and require an in-memory session for app assets/pages."""

    def send_head(self):
        target = Path(self.translate_path(self.path)).resolve()
        try:
            relative = target.relative_to(self.webapp.webroot)
        except ValueError:
            self.send_error(403, "Access denied")
            return None
        if (any(part.startswith(('_', '.')) for part in relative.parts)
                or target.suffix.lower() in {'.py', '.pyc', '.bat', '.cmd', '.ps1'}
                or target.name.lower() == 'webserverauth.json'):
            self.send_error(403, "Server files are not accessible over HTTP")
            return None
        return super().send_head()

    def list_directory(self, path):
        self.send_error(403, "Directory listings are disabled")
        return None

    def __init__(self, *args, **kwargs):
        webapp = getattr(args[2], "webapp", None) if len(args) > 2 else None
        directory = str(webapp.webroot) if webapp else None
        super().__init__(*args, directory=directory, **kwargs)

    @property
    def webapp(self) -> WebServer:
        return self.server.webapp

    def _session_user(self) -> Optional[str]:
        cookies = SimpleCookie(self.headers.get("Cookie", ""))
        session_cookie = cookies.get("eejo_session")
        if not session_cookie:
            return None
        with self.webapp.sessions_lock:
            session = self.webapp.sessions.get(session_cookie.value)
            if not session:
                return None
            username, expires_at = session
            if expires_at <= time.time():
                self.webapp.sessions.pop(session_cookie.value, None)
                return None
            return username

    def _redirect(self, location: str, cookie_header: Optional[str] = None) -> None:
        self.send_response(303)
        self.send_header("Location", location)
        self.send_header("Cache-Control", "no-store")
        if cookie_header:
            self.send_header("Set-Cookie", cookie_header)
        self.end_headers()

    def _send_html(self, body: str, status_code: int = 200) -> None:
        data = body.encode("utf-8")
        self.send_response(status_code)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self) -> None:
        parsed = urlsplit(self.path)
        if parsed.path in {"/", "/index.html", "/login"}:
            username = self._session_user()
            if username:
                self._redirect("/home")
            else:
                next_path = parse_qs(parsed.query).get("next", ["/home"])[0]
                self._send_html(self.webapp._login_html(next_path))
            return
        if parsed.path == "/home":
            username = self._session_user()
            if not username:
                self._redirect("/login?next=%2Fhome")
                return
            self._send_html(self.webapp._home_html(username))
            return
        if parsed.path == "/_session":
            username = self._session_user()
            payload = json.dumps({"authenticated": bool(username), "username": username or ""}).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(payload)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(payload)
            return
        if parsed.path == "/logout":
            cookies = SimpleCookie(self.headers.get("Cookie", ""))
            session_cookie = cookies.get("eejo_session")
            if session_cookie:
                with self.webapp.sessions_lock:
                    self.webapp.sessions.pop(session_cookie.value, None)
            self._redirect("/login", "eejo_session=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax")
            return
        if parsed.path == "/_drive_image":
            self._drive_image(parsed.query)
            return
        if self._session_user():
            super().do_GET()
            return
        next_path = quote(self.path, safe="/?=&%")
        self._redirect(f"/login?next={next_path}")

    def do_HEAD(self) -> None:
        if self._session_user():
            super().do_HEAD()
        else:
            self._redirect("/login")

    def do_POST(self) -> None:
        if urlsplit(self.path).path == "/_mirror_cloud_upload":
            self._mirror_cloud_upload()
            return
        if urlsplit(self.path).path == "/_save_unrecognised_receipt":
            self._save_unrecognised_receipt()
            return
        if urlsplit(self.path).path != "/_login":
            self._redirect("/login")
            return

        try:
            content_length = int(self.headers.get("Content-Length", "0"))
            if content_length < 0 or content_length > 8192:
                self._send_html(self.webapp._login_html(error="Invalid sign-in request."), 400)
                return
            form = parse_qs(
                self.rfile.read(content_length).decode("utf-8", errors="replace"),
                keep_blank_values=True,
            )
            username = form.get("username", [""])[0]
            password = form.get("password", [""])[0]
            next_path = form.get("next", ["/home"])[0]
            parsed_next = urlsplit(next_path)
            if (not next_path.startswith("/") or next_path.startswith("//") or "\\" in next_path
                    or parsed_next.scheme or parsed_next.netloc):
                next_path = "/home"
            if not self.webapp.login_configured:
                try:
                    client_ip = ipaddress.ip_address(self.client_address[0])
                    is_local_request = client_ip.is_loopback
                except ValueError:
                    is_local_request = False
                if not is_local_request:
                    self._send_html(
                        self.webapp._login_html(error="Create the first account on the Eejo computer using http://localhost/."),
                        403,
                    )
                    return
                if not username.strip() or len(username) > 64 or len(password) < 8 or len(password) > 256:
                    self._send_html(
                        self.webapp._login_html(error="Choose a username (max 64 characters) and password (8–256 characters)."),
                        400,
                    )
                    return
                self.webapp._save_first_login(username.strip(), password)
            elif not self.webapp._verify_login(username, password):
                self._send_html(
                    self.webapp._login_html(next_path, "Username or password is incorrect."),
                    401,
                )
                return

            token = secrets.token_urlsafe(32)
            with self.webapp.sessions_lock:
                self.webapp.sessions[token] = (
                    username,
                    time.time() + self.webapp.session_lifetime_seconds,
                )
            session_cookie = (
                f"eejo_session={token}; Path=/; Max-Age={self.webapp.session_lifetime_seconds}; "
                "HttpOnly; SameSite=Lax"
            )
            self._redirect(next_path, session_cookie)
        except Exception as exc:
            print(f"Web login request failed: {exc}")
            self._send_html(self.webapp._login_html(error="Unable to process sign in."), 400)

    def _mirror_cloud_upload(self) -> None:
        def respond(status: int, message: str) -> None:
            payload = json.dumps({"ok": status == 200, "message": message}).encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(payload)))
            self.end_headers()
            self.wfile.write(payload)

        if not self._session_user():
            respond(401, "Sign in to the Eejo web server to save the local copy.")
            return
        origin = self.headers.get("Origin", "")
        host = self.headers.get("Host", "")
        parsed_origin = urlsplit(origin)
        if parsed_origin.scheme not in ("http", "https") or parsed_origin.netloc.lower() != host.lower() or parsed_origin.path:
            respond(403, "Local copy requests must come from this Eejo web server.")
            return
        if self.headers.get_content_type() != 'application/json':
            respond(415, "Local copies require application/json.")
            return
        try:
            encoded_key = self.headers.get('X-Eejo-Firebase-Key', '')
            if not encoded_key or re.search(r'%(?![0-9A-Fa-f]{2})', encoded_key):
                raise ValueError('Missing or invalid key')
            key = unquote_to_bytes(encoded_key).decode('utf-8', errors='strict')
            if (not key or key in ('.', '..') or key.endswith((' ', '.')) or
                    len((key + '.json').encode('utf-16-le')) // 2 > 255 or
                    re.search(r'[<>:"/\\|?*\x00-\x1f\x7f]', key) or
                    re.match(r'^(CON|PRN|AUX|NUL|COM[1-9¹²³]|LPT[1-9¹²³])(?:\.|$)', key, re.IGNORECASE)):
                raise ValueError('Unsafe filename')
        except (ValueError, UnicodeDecodeError):
            respond(400, "Firebase key cannot be used safely as a Windows filename.")
            return
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if length <= 0 or length > 25 * 1024 * 1024:
                respond(413, "JSON is empty or exceeds the 25 MB local-copy limit.")
                return
            data = self.rfile.read(length)
            if len(data) != length:
                respond(400, "Incomplete JSON request.")
                return
            meet = json.loads(data.decode("utf-8"), parse_constant=lambda value: (_ for _ in ()).throw(ValueError("Invalid JSON constant")))
            if not isinstance(meet, dict):
                raise ValueError('A complete meet object is required')
        except (ValueError, UnicodeDecodeError):
            respond(400, "The local copy must be valid UTF-8 JSON.")
            return
        temp_name = None
        try:
            directory = self.webapp.heat_mirror_dir
            with self.webapp.heat_mirror_lock:
                directory.mkdir(parents=True, exist_ok=True)
                if directory.is_symlink() or directory.parent.is_symlink():
                    raise OSError('Mirror directory must not be a symbolic link')
                filename = key + '.json'
                if any(existing.name.casefold() == filename.casefold() and existing.name != filename for existing in directory.iterdir()):
                    respond(409, "A differently cased Firebase key already uses this local filename.")
                    return
                destination = directory / filename
                with tempfile.NamedTemporaryFile(mode="wb", dir=directory, prefix=".heat-", suffix=".tmp", delete=False) as temp:
                    temp_name = temp.name
                    temp.write(data)
                    temp.flush()
                    os.fsync(temp.fileno())
                os.replace(temp_name, destination)
                temp_name = None
            respond(200, f"Saved to EejoManagerPortal/Data/Heat/{filename} on the Eejo server.")
        except OSError as exc:
            print(f"Cloud upload local copy failed: {exc}")
            respond(500, "Could not write the local JSON copy.")
        finally:
            if temp_name:
                try:
                    os.unlink(temp_name)
                except OSError:
                    pass

    def _drive_image(self, query: str) -> None:
        """Serve a bounded image from Drive to same-origin OCR after manager login."""
        def respond_error(status: int, message: str) -> None:
            payload = json.dumps({"error": message}).encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(payload)))
            self.end_headers()
            self.wfile.write(payload)

        if not self._session_user():
            respond_error(401, "Sign in to Eejo Manager to read payment screenshots.")
            return
        file_id = parse_qs(query, keep_blank_values=True).get("id", [""])[0]
        if not re.fullmatch(r"[A-Za-z0-9_-]{10,200}", file_id):
            respond_error(400, "Invalid Google Drive file ID.")
            return

        source = "https://drive.google.com/uc?export=download&id=" + urllib.parse.quote(file_id, safe="")
        request = urllib.request.Request(source, headers={"User-Agent": "EejoManager/1.0", "Accept": "image/*"})
        class DriveRedirectHandler(urllib.request.HTTPRedirectHandler):
            def redirect_request(self, req, fp, code, msg, headers, newurl):
                target = urllib.parse.urlsplit(newurl)
                host = target.hostname or ""
                allowed = host in {"drive.google.com", "drive.usercontent.google.com"} or host.endswith(".googleusercontent.com")
                if target.scheme != "https" or target.port not in (None, 443) or not allowed or target.username or target.password:
                    raise urllib.error.URLError("Drive redirected to an unsupported host.")
                return super().redirect_request(req, fp, code, msg, headers, newurl)

        try:
            with urllib.request.build_opener(DriveRedirectHandler()).open(request, timeout=20) as response:
                content_type = str(response.headers.get("Content-Type", "")).split(";", 1)[0].lower()
                if content_type not in {"image/jpeg", "image/png", "image/webp", "image/gif", "image/bmp"}:
                    respond_error(415, "The Drive file is not an image or is not publicly readable.")
                    return
                length = response.headers.get("Content-Length")
                if length and int(length) > 10 * 1024 * 1024:
                    respond_error(413, "Payment screenshot exceeds the 10 MB OCR limit.")
                    return
                data = response.read(10 * 1024 * 1024 + 1)
                if not data or len(data) > 10 * 1024 * 1024:
                    respond_error(413, "Payment screenshot exceeds the 10 MB OCR limit or is empty.")
                    return
        except urllib.error.HTTPError as error:
            respond_error(502, f"Google Drive could not provide this image (HTTP {error.code}). Check sharing access.")
            return
        except (urllib.error.URLError, TimeoutError, OSError, ValueError):
            respond_error(502, "Could not retrieve the Google Drive image. Check network and Drive sharing access.")
            return

        self.send_response(200)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "private, no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        self.wfile.write(data)

    def _save_unrecognised_receipt(self) -> None:
        """Keep a copy of a receipt image the OCR could not read, for manual review."""
        def respond(status: int, message: str, name: str = "") -> None:
            payload = json.dumps({"ok": status == 200, "message": message, "file": name}).encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(payload)))
            self.end_headers()
            self.wfile.write(payload)

        if not self._session_user():
            respond(401, "Sign in to Eejo Manager to keep receipt copies.")
            return
        origin = urlsplit(self.headers.get("Origin", ""))
        if origin.scheme not in ("http", "https") or origin.netloc.lower() != self.headers.get("Host", "").lower() or origin.path:
            respond(403, "Receipt copies must come from this Eejo web server.")
            return
        extensions = {"image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp", "image/gif": ".gif", "image/bmp": ".bmp"}
        content_type = self.headers.get_content_type()
        if content_type not in extensions:
            respond(415, "Only image receipts can be kept.")
            return
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            length = 0
        if length <= 0 or length > 10 * 1024 * 1024:
            respond(413, "Receipt image is empty or exceeds 10 MB.")
            return
        data = self.rfile.read(length)
        if len(data) != length:
            respond(400, "Incomplete image upload.")
            return

        def header_text(name: str) -> str:
            return " ".join(urllib.parse.unquote(self.headers.get(name, "")).split())[:120]

        def safe_part(value: str, fallback: str) -> str:
            return re.sub(r"[^A-Za-z0-9._-]+", "_", value).strip("._")[:60] or fallback

        meet = safe_part(header_text("X-Eejo-Meet"), "meet")
        swimmer = header_text("X-Eejo-Swimmer")
        reason = header_text("X-Eejo-Reason") or "not recognised"
        filename = f"{safe_part(swimmer, 'swimmer')}_{time.strftime('%Y%m%d_%H%M%S')}_{secrets.token_hex(3)}{extensions[content_type]}"
        try:
            with self.webapp.receipt_copy_lock:
                root = self.webapp.unrecognised_receipts_dir
                directory = root / meet
                directory.mkdir(parents=True, exist_ok=True)
                if root.is_symlink() or directory.is_symlink():
                    raise OSError("Receipt directory must not be a symbolic link")
                with open(directory / filename, "xb") as handle:
                    handle.write(data)
                with open(directory / "index.txt", "a", encoding="utf-8") as index:
                    index.write(f"{time.strftime('%Y-%m-%d %H:%M:%S')}\t{swimmer}\t{reason}\t{filename}\n")
        except OSError as error:
            print(f"Could not keep unrecognised receipt: {error}")
            respond(500, "Could not write the receipt copy on the Eejo server.")
            return
        respond(200, f"Saved a copy to Data/UnrecognisedReceipts/{meet}/{filename} on the Eejo server.", filename)
