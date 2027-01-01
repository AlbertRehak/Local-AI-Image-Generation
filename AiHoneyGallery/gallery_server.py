
import json, mimetypes, os, posixpath, re, socket, threading, time, urllib.parse
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler
from pathlib import Path

APP_DIR = Path(__file__).resolve().parent
from local_setup import load_settings, configure, SETTINGS, DATA_DIR, cache_path
import sys
if __name__ == "__main__":
    from local_setup import guard_windows_session
    guard_windows_session()
cfg_path = SETTINGS
try:
    CFG = load_settings()
except (OSError, ValueError) as exc:
    raise SystemExit(f"Cannot read local settings: {exc}")
if __name__ == "__main__" and ("--setup" in sys.argv or not CFG.get("folder")):
    CFG = configure()
if not CFG.get("folder"):
    raise SystemExit("No output directory configured. Run with --setup.")

ROOT = Path(os.path.expandvars(str(CFG["folder"]))).expanduser().resolve()
PORT = int(CFG["port"])
BIND = str(CFG["bind"])
REFRESH = max(1, int(CFG["refresh_seconds"]))
RECURSIVE = bool(CFG["recursive"])
SHOW_FILENAMES = bool(CFG["show_filenames"])

IMAGES = {".jpg",".jpeg",".png",".webp",".gif",".bmp",".avif"}
VIDEOS = {".mp4",".mov",".m4v",".webm",".avi",".mkv"}
MEDIA = IMAGES | VIDEOS

import hashlib, gzip, sqlite3, subprocess, shutil, io
from PIL import Image, ImageOps
try:
    import imageio_ffmpeg
    FFMPEG = imageio_ffmpeg.get_ffmpeg_exe()
except Exception:
    FFMPEG = shutil.which("ffmpeg")
HTML = (APP_DIR / "index.html").read_bytes()
EDGE = max(128,min(640,int(CFG.get("thumbnail_px",320))))
cache_dir = DATA_DIR
cache_dir.mkdir(parents=True,exist_ok=True)
dbfile = cache_path(ROOT)
db = sqlite3.connect(dbfile,check_same_thread=False,timeout=10)
db.execute("PRAGMA journal_mode=WAL")
db.execute("PRAGMA synchronous=NORMAL")
db.execute("CREATE TABLE IF NOT EXISTS tiles (id TEXT PRIMARY KEY, jpeg BLOB NOT NULL)")
db.commit()
db_lock = threading.Lock()
locks = [threading.Lock() for _ in range(127)]
demand = threading.BoundedSemaphore(2)
wake = threading.Event()
changed = threading.Event()
stop = threading.Event()
catalog = ("",{},b"",b"")
failed = {}
ready = set()
scanned = False
scan_error = False

def discover():
    stack=[ROOT]
    while stack:
        folder=stack.pop()
        with os.scandir(folder) as entries:
            for e in entries:
                try:
                    if e.is_symlink(): continue
                    if e.is_dir(follow_symlinks=False):
                        if RECURSIVE and not getattr(e.stat(follow_symlinks=False),'st_file_attributes',0)&1024:
                            stack.append(e.path)
                        continue
                    ext=os.path.splitext(e.name)[1].lower()
                    if ext not in MEDIA or not e.is_file(follow_symlinks=False): continue
                    st=e.stat(follow_symlinks=False)
                    if not st.st_size or getattr(st,'st_file_attributes',0)&1024: continue
                    stamp=(st.st_mtime_ns,st.st_size)
                    key=hashlib.blake2b(repr((e.path,stamp,EDGE,1)).encode(),digest_size=12).hexdigest()
                    yield key,(e.path,stamp,ext in VIDEOS,e.name)
                except FileNotFoundError: continue

def index_loop():
    global catalog,scanned,scan_error
    while not stop.is_set():
        wake.clear()
        started=time.monotonic()
        try:
            rows=sorted(discover(),key=lambda x:(-x[1][1][0],x[1][0]))
            sig=hashlib.sha256(''.join(i for i,_ in rows).encode()).hexdigest()[:20]
            if sig!=catalog[0]:
                files=dict(rows)
                data=[[i,int(v[2]),v[3] if SHOW_FILENAMES else ''] for i,v in rows]
                raw=json.dumps(data,separators=(',',':')).encode()
                catalog=(sig,files,raw,gzip.compress(raw,compresslevel=2))
                changed.set()
                print(f"Indexed {len(rows)} files in {time.monotonic()-started:.2f}s",flush=True)
            scanned=True
            scan_error=False
        except OSError as ex:
            if not scan_error: print("Cannot scan folder, retrying:",ex)
            scan_error=True
        wake.wait(REFRESH)

def checked(item):
    f=Path(item[0]).resolve(strict=True)
    f.relative_to(ROOT)
    st=f.stat()
    if (st.st_mtime_ns,st.st_size)!=item[1]: raise ValueError("File changed")
    return f

def create(item):
    f=checked(item)
    if item[2]:
        if not FFMPEG: raise ValueError("Video thumbnails need FFmpeg")
        result=subprocess.run([FFMPEG,"-nostdin","-loglevel","error","-threads","1","-i",str(f),
            "-frames:v","1","-vf",f"scale={EDGE}:{EDGE}:force_original_aspect_ratio=increase,crop={EDGE}:{EDGE}",
            "-c:v","mjpeg","-q:v","5","-f","image2pipe","pipe:1"],
            stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,timeout=15,
            creationflags=getattr(subprocess,"CREATE_NO_WINDOW",0))
        if not result.stdout.startswith(b"\xff\xd8"): raise ValueError("Video frame unavailable")
        return result.stdout
    with Image.open(f) as im:
        im.draft("RGB",(EDGE,EDGE))
        w,h=im.size
        # Keep the whole frame for instant viewing within the old tile pixel budget.
        scale=min(1, EDGE/(w*h)**0.5, 2*EDGE/max(w,h))
        size=(max(1,round(w*scale)),max(1,round(h*scale)))
        if im.mode in ("P","1"): im=im.convert("RGBA")
        tile=im.resize(size,Image.Resampling.LANCZOS,reducing_gap=2)
        tile=ImageOps.exif_transpose(tile)
        if 'A' in tile.getbands():
            bg=Image.new('RGB',tile.size,'#111111')
            bg.paste(tile,mask=tile.getchannel('A'))
            tile=bg
        out=io.BytesIO()
        tile.convert('RGB').save(out,'JPEG',quality=82,exif=b'')
        return out.getvalue()

def cached(key):
    with db_lock:
        row=db.execute('SELECT jpeg FROM tiles WHERE id=?',(key,)).fetchone()
    return row[0] if row else None

def generate(key,item):
    with locks[int(key[:6],16)%len(locks)]:
        data=cached(key)
        if data: return data
        if failed.get(key,0)>time.monotonic(): return None
        try:
            data=create(item)
            if key not in catalog[1]: return None
            with db_lock,db:
                db.execute("INSERT OR REPLACE INTO tiles VALUES (?,?)",(key,data))
                ready.add(key)
            failed.pop(key,None)
            return data
        except Exception as ex:
            failed[key]=time.monotonic()+300
            if len(failed)<6: print("Thumbnail skipped:",item[3],str(ex)[:140])
            return None

def warm():
    with db_lock:
        ready.update(x[0] for x in db.execute('SELECT id FROM tiles'))
    while not stop.is_set():
        changed.wait(60)
        changed.clear()
        files=catalog[1]
        if not scanned and not files: continue
        with db_lock:
            old=ready.difference(files)
        for key in list(failed):
            if key not in files: failed.pop(key,None)
        for i in range(0,len(old),300):
            if changed.is_set(): break
            batch=[old.pop() for _ in range(min(len(old),300))]
            with db_lock,db:
                db.executemany('DELETE FROM tiles WHERE id=?',((k,) for k in batch))
                ready.difference_update(batch)
        for key,item in files.items():
            if stop.is_set() or changed.is_set(): break
            if key in ready or failed.get(key,0)>time.monotonic(): continue
            generate(key,item)
            stop.wait(0.005)

class Server(ThreadingHTTPServer):
    request_queue_size=64
    def handle_error(self,request,addr):
        import sys
        if not isinstance(sys.exc_info()[1],(ConnectionError,TimeoutError)):
            super().handle_error(request,addr)

class H(BaseHTTPRequestHandler):
    disable_nagle_algorithm=True
    protocol_version="HTTP/1.1"
    timeout=25
    def log_message(self,*a): pass
    def send(self,data,kind="application/json",code=200,cache="no-store",compressed=False):
        self.send_response(code)
        self.send_header("Content-Type",kind)
        self.send_header("Content-Length",str(len(data)))
        self.send_header("Cache-Control",cache)
        self.send_header("X-Content-Type-Options","nosniff")
        if compressed:
            self.send_header("Content-Encoding","gzip")
            self.send_header("Vary","Accept-Encoding")
        self.end_headers()
        if data: self.wfile.write(data)
    def do_GET(self):
        u=urllib.parse.urlsplit(self.path)
        p=u.path
        sig,files,raw,z=catalog
        if p=="/": return self.send(HTML,"text/html; charset=utf-8")
        if p=="/api/status":
            if u.query=="refresh": wake.set()
            return self.send(json.dumps(dict(sig=sig,refresh=REFRESH,ready=min(len(files),len(ready)),
                errors=len(failed),offline=scan_error)).encode())
        if p=="/api/files":
            if not sig: return self.send(b"[]")
            use='gzip' in self.headers.get('Accept-Encoding','')
            return self.send(z if use else raw,compressed=use)
        _,_,key=p[1:].partition('/')
        item=files.get(key)
        if not item: return self.send_error(404)
        if p.startswith("/name/"): return self.send(json.dumps(item[3]).encode())
        if p.startswith("/media/"):
            try: return self.serve(checked(item),item[1])
            except (OSError,ValueError,RuntimeError): return self.send_error(404)
        if p.startswith("/thumb/"):
            data=cached(key)
            if not data:
                if not demand.acquire(timeout=0.15): return self.send(b"",code=503)
                try: data=generate(key,item)
                finally: demand.release()
            if data: return self.send(data,"image/jpeg",cache="private, max-age=86400, immutable")
            return self.send(b"",code=422)
        self.send_error(404)
    def serve(self,f,stamp):
        with f.open("rb") as q:
            st=os.fstat(q.fileno())
            if (st.st_mtime_ns,st.st_size)!=stamp:
                return self.send_error(404)
            size=st.st_size
            start,end=0,size-1
            rh=self.headers.get("Range")
            if rh:
                m=re.fullmatch(r"bytes=(\d{0,18})-(\d{0,18})",rh)
                if not m: return self.send_error(416)
                a,b=m.groups()
                start=int(a) if a else max(0,size-int(b or 0))
                if a and b: end=min(int(b),end)
                if start>=size or end<start:
                    self.send_response(416)
                    self.send_header("Content-Range",f"bytes */{size}")
                    self.send_header("Content-Length","0")
                    self.end_headers()
                    return
            q.seek(start)
            left=end-start+1
            self.send_response(206 if rh else 200)
            self.send_header("Content-Type",mimetypes.guess_type(str(f))[0] or "application/octet-stream")
            self.send_header("Content-Length",str(left))
            self.send_header("X-Original-Size",str(size))
            self.send_header("Accept-Ranges","bytes")
            self.send_header("Cache-Control","private, no-store, no-transform")
            if rh: self.send_header("Content-Range",f"bytes {start}-{end}/{size}")
            try:
                self.end_headers()
                while left:
                    block=q.read(min(left,256*1024))
                    if not block: raise EOFError
                    self.wfile.write(block)
                    left-=len(block)
            except (OSError,EOFError):
                self.close_connection=True

def ip():
    try:
        s=socket.socket(socket.AF_INET,socket.SOCK_DGRAM);s.connect(("8.8.8.8",80));v=s.getsockname()[0];s.close();return v
    except: return socket.gethostbyname(socket.gethostname())

if __name__=="__main__":
    if not ROOT.is_dir():
        print("ERROR: folder does not exist:",ROOT);print("Edit",cfg_path);input("Press Enter to exit...");raise SystemExit(2)
    if "--share" in sys.argv:
        from sharing import share
        share(ROOT, DATA_DIR, Server, H, (index_loop,warm), stop, RECURSIVE)
        raise SystemExit
    srv=Server((BIND,PORT),H)
    print("="*58);print("AiHoneyGallery 2.1.2 running");print("Folder :",ROOT);print("PC     :",f"http://127.0.0.1:{PORT}");print("iPhone :",f"http://{ip()}:{PORT}" if BIND=="0.0.0.0" else "LAN disabled (run with --setup to enable)");print("Keep this window open.");print("="*58)
    print("Thumbnail cache:",dbfile)
    for job in (index_loop,warm): threading.Thread(target=job,daemon=True).start()
    try:srv.serve_forever()
    except KeyboardInterrupt:stop.set();srv.server_close()
