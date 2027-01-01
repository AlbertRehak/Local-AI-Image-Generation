"""One temporary sharing session; uploads are opt-in. No persistent credentials."""
import hashlib
import json
import os
from pathlib import Path
import platform
import re
import secrets
import shutil
import subprocess
import tempfile
import threading
import time
import urllib.request

LOGIN = """<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>AiHoneyGallery</title>
<style>
body{color:white;background:#101012;font:16px system-ui;display:grid;place-items:center;min-height:90vh;margin:0}
form{text-align:center;width:min(85vw,300px)}input,button{box-sizing:border-box;width:100%;border:0;border-radius:14px;padding:14px;color:white}
input{font:28px monospace;letter-spacing:10px;text-align:center;background:#272729;margin:18px auto}
button{background:#2165ca;font-size:17px}p{color:#ffb48e}
</style><form action="/unlock" method="post"><h2>AiHoneyGallery</h2>
<label for="code">Enter the four-digit code</label>
<input id="code" name="code" type="password" inputmode="numeric" pattern="[0-9]{4}" maxlength="4" autocomplete="off" required autofocus>
<button>Open gallery</button><p role="alert">MESSAGE</p></form></html>"""

class Session:
    def __init__(self):
        self.code = f"{secrets.randbelow(10000):04d}"
        self.token = secrets.token_urlsafe(32)
        self.lock = threading.Lock()
        self.failures = 0
        self.resume = 0
        self.host = None
        self.uploads = False

    def check(self, code):
        with self.lock:
            if self.failures >= 20:
                return 429, "Sign-in locked. Ask the host to restart sharing."
            if time.monotonic() < self.resume:
                return 429, "Too many attempts. Try again in a minute."
            if secrets.compare_digest(code, self.code.encode()):
                return 200, ""
            self.failures += 1
            if self.failures % 5 == 0:
                self.resume = time.monotonic() + 60
            return 403, "Incorrect code."

def protected(base, session):
    class Shared(base):
        uploads_enabled = session.uploads
        show_received = session.uploads
        def upload_origin(self):
            return "https://"+session.host
        def authenticated(self):
            cookie = "__Host-gallery=" + session.token
            return any(secrets.compare_digest(c.strip().encode(),cookie.encode())
                       for c in self.headers.get("Cookie","").split(";"))
        server_version = "AiHoneyGallery"
        sys_version = ""

        def send_header(self, keyword, value):
            if keyword.lower() not in ("cache-control","x-content-type-options"):
                super().send_header(keyword, value)

        def end_headers(self):
            super().send_header("Cache-Control", "private, no-store")
            self.send_header("Referrer-Policy", "same-origin")
            super().send_header("X-Content-Type-Options", "nosniff")
            self.send_header("X-Frame-Options", "DENY")
            self.send_header("Content-Security-Policy",
                "default-src 'self'; img-src 'self' blob:; media-src 'self' blob:; "
                "script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; "
                "frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'")
            super().end_headers()

        def login(self, status=200, message=""):
            return self.send(LOGIN.replace("MESSAGE",message).encode(), "text/html; charset=utf-8", status)

        def valid_host(self):
            return session.host and self.headers.get("Host","").lower() == session.host

        def do_GET(self):
            if not self.valid_host() or self.headers.get("Transfer-Encoding") or self.headers.get("Content-Length","0")!="0":
                self.close_connection=True
                return self.send(b"", code=403)
            if not self.authenticated():
                if self.path.split("?")[0] == "/": return self.login()
                return self.send(b"",code=401)
            super().do_GET()

        def do_POST(self):
            self.close_connection=True
            if self.path.split("?",1)[0] in ("/api/upload","/api/stop-sharing","/api/download-selected"):
                if not self.valid_host() or not self.authenticated() or (self.path.split("?",1)[0]!="/api/download-selected" and not session.uploads):
                    return self.send(b'{"message":"Uploads are disabled or session expired."}',code=403)
                return super().do_POST()
            if (not self.valid_host() or self.path!="/unlock" or
                self.headers.get("Origin")!="https://"+session.host or
                self.headers.get_content_type()!="application/x-www-form-urlencoded" or
                self.headers.get_all("Content-Length")!=["9"] or self.headers.get("Transfer-Encoding")):
                return self.send(b"",code=403)
            body=self.rfile.read(9)
            if not re.fullmatch(rb"code=[0-9]{4}",body): return self.login(400,"Enter four digits.")
            status,message=session.check(body[5:])
            if status!=200: return self.login(status,message)
            self.send_response(303)
            self.send_header("Set-Cookie",f"__Host-gallery={session.token}; Secure; HttpOnly; SameSite=Strict; Path=/")
            self.send_header("Location","/")
            self.send_header("Content-Length","0")
            self.send_header("Connection","close")
            self.end_headers()
    return Shared

def helper(data_dir):
    if os.name!="nt":
        binary=shutil.which("cloudflared")
        if not binary: raise SystemExit("Install cloudflared for sharing on this platform.")
        return binary
    return windows_helper(data_dir)

def windows_helper(data_dir):
    from local_setup import TOOLS_DIR as folder
    arch="amd64" if platform.machine().lower() in ("amd64","x86_64","arm64") else "386"
    name=f"cloudflared-windows-{arch}.exe"
    print("Checking the latest Cloudflare tunnel helper...")
    with urllib.request.urlopen("https://api.github.com/repos/cloudflare/cloudflared/releases/latest",timeout=20) as r:
        release=json.load(r)
    asset=next((x for x in release["assets"] if x["name"]==name),{})
    digest=asset.get("digest") or ""
    url=asset.get("browser_download_url","")
    if not re.fullmatch("sha256:[0-9a-f]{64}",digest) or not url.startswith("https://github.com/cloudflare/cloudflared/releases/download/"):
        raise SystemExit("Cannot verify Cloudflare's Windows release. Sharing remains off.")
    folder.mkdir(parents=True,exist_ok=True)
    target=folder/name
    def checksum(path):
        h=hashlib.sha256()
        with path.open("rb") as f:
            for chunk in iter(lambda:f.read(1024*1024),b""): h.update(chunk)
        return "sha256:"+h.hexdigest()
    legacy = data_dir / name
    if not target.is_file() or checksum(target) != digest:
        with tempfile.TemporaryDirectory(dir=folder) as temp:
            path = Path(temp) / name
            if legacy.is_file() and not legacy.is_symlink() and checksum(legacy) == digest:
                shutil.copyfile(legacy, path)
            else:
                print("Downloading cloudflared from its official GitHub release...")
                with urllib.request.urlopen(url,timeout=60) as r, path.open("wb") as f:
                    shutil.copyfileobj(r,f)
            if checksum(path) != digest:
                raise SystemExit("Download checksum mismatch. Sharing remains off.")
            path.replace(target)
    if legacy.is_file() and not legacy.is_symlink() and legacy != target:
        try:
            if checksum(legacy) == digest:
                legacy.unlink()
            else:
                print("Older Cloudflare helper found. Use Manage Storage to clear both copies.")
        except OSError:
            print("Close other sharing windows before removing the old helper.")
    return str(target)

def share(root, folder, server, base, jobs, stop, recursive):
    print("Share via Cloudflare:",root)
    print("Includes subfolders." if recursive else "Top folder only.")
    print("Anyone with the link and code can save originals, including metadata and new files.")
    if input("Start temporary sharing? [y/N] ").strip().lower() not in ("y","yes"): return
    session=Session()
    session.uploads = input("Allow visitors to share temporary photo galleries and download them? [y/N] ").strip().lower() in ("y","yes")
    if session.uploads:
        print("Anyone with the code can view, upload to and download temporary shared galleries. They are erased when this session ends; ComfyUI output is unchanged.")
    binary=helper(folder)
    with server(("127.0.0.1",0),protected(base,session)) as srv:
        dest="http://127.0.0.1:"+str(srv.server_port)
        proc=subprocess.Popen([binary,"tunnel","--no-autoupdate","--url",dest],
            stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True,errors="replace")
        serving=False
        workers=[]
        try:
            def monitor():
                for line in proc.stdout:
                    m=re.search(r"https://([a-z0-9-]+\.trycloudflare\.com)\b",line)
                    if m and not session.host:
                        session.host=m.group(1)
                        print("\nShare link:",m.group(0),"\nSession code:",session.code)
                        print("Press Ctrl+C to stop sharing.",flush=True)
                    elif " ERR " in line: print(line.strip())
            threading.Thread(target=monitor,daemon=True).start()
            for job in jobs:
                t=threading.Thread(target=job,daemon=True)
                t.start();workers.append(t)
            threading.Thread(target=srv.serve_forever,daemon=True).start()
            serving=True
            started=time.monotonic()
            while proc.poll() is None:
                if not session.host and time.monotonic()-started>60:
                    raise SystemExit("No tunnel URL received. Check network and cloudflared configuration.")
                time.sleep(.25)
            raise SystemExit("Cloudflare tunnel stopped. Sharing is off.")
        except KeyboardInterrupt:
            print("Stopping sharing.")
        finally:
            session.host=None
            stop.set()
            if serving: srv.shutdown()
            if proc.poll() is None:
                proc.terminate()
                try: proc.wait(timeout=4)
                except subprocess.TimeoutExpired: proc.kill();proc.wait()
            # Close request sockets and join their threads before deleting the session.
            # The server context manager also closes the listening socket.
            srv.server_close()
            for worker in workers: worker.join(timeout=20)
