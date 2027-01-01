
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

import hashlib, gzip, sqlite3, subprocess, shutil, io, secrets, tempfile, warnings, zipfile
from collections import OrderedDict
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
# Catalog snapshots: combined lookup for thumbnails, isolated listings for each gallery.
catalog = ("",{},b"",b"")
collections = {}
from local_setup import SESSION_BASE, clean_old_sessions
RECEIVED = SESSION_BASE / ("session-"+secrets.token_hex(16))
zip_slots = threading.BoundedSemaphore(2)
received_thumbs = OrderedDict()
MAX_THUMBS = 512
MAX_UPLOAD = 50 * 1024 * 1024
MAX_RECEIVED = 10 * 1024**3
upload_slots = threading.BoundedSemaphore(2)
upload_lock = threading.RLock()
owners = {}
revoked = set()
UPLOAD_FORMATS = {"JPEG":".jpg","PNG":".png","WEBP":".webp","GIF":".gif","BMP":".bmp","AVIF":".avif"}
GALLERY_NAME = re.compile(r"[A-Za-z0-9][A-Za-z0-9 _-]{0,59}")

def linked(path):
    return path.is_symlink() or bool(getattr(path.lstat(),"st_file_attributes",0)&1024) if path.exists() or path.is_symlink() else False

def gallery_folder(name):
    if not GALLERY_NAME.fullmatch(name) or name != name.strip():
        raise ValueError("Gallery name: 1–60 letters, numbers, spaces, underscores or hyphens.")
    path = RECEIVED / ("gallery-" + name)
    if linked(RECEIVED) or linked(path):
        raise ValueError("Unsafe receive folder.")
    return path

def received_folders():
    if not RECEIVED.is_dir() or linked(RECEIVED): return []
    return sorted(((p.name[8:],p) for p in RECEIVED.iterdir()
                   if p.name.startswith("gallery-") and GALLERY_NAME.fullmatch(p.name[8:])
                   and p.name[8:] not in revoked and p.is_dir() and not linked(p)),key=lambda x:x[0].casefold())

def purge_revoked():
    # Windows can refuse deletion while an earlier reader is closing. Hide the
    # gallery immediately; retry physical deletion until its handles close.
    with upload_lock:
        for name in tuple(revoked):
            folder=gallery_folder(name)
            if folder.exists():
                try: shutil.rmtree(folder)
                except OSError: pass

def is_revoked(item):
    return item[4]!=ROOT and item[4].name[8:] in revoked

def listing(rows, previous=None):
    rows=sorted(rows,key=lambda x:(-x[1][1][0],x[1][0]))
    sig=hashlib.sha256(''.join(i for i,_ in rows).encode()).hexdigest()[:20]
    if previous is not None and sig==previous[0]: return previous
    files=dict(rows)
    raw=json.dumps([[i,int(v[2]),v[3] if SHOW_FILENAMES else ''] for i,v in rows],separators=(',',':')).encode()
    return sig,files,raw,gzip.compress(raw,compresslevel=2)

failed = {}
ready = set()
scanned = False
scan_error = False

def discover(root=ROOT, recursive=RECURSIVE):
    stack=[root]
    while stack:
        folder=stack.pop()
        with os.scandir(folder) as entries:
            for e in entries:
                try:
                    if e.is_symlink(): continue
                    if e.is_dir(follow_symlinks=False):
                        if recursive and Path(e.path).resolve()!=SESSION_BASE.resolve() and Path(e.path).resolve()!=(DATA_DIR/"received").resolve() and not getattr(e.stat(follow_symlinks=False),'st_file_attributes',0)&1024:
                            stack.append(e.path)
                        continue
                    ext=os.path.splitext(e.name)[1].lower()
                    if ext not in MEDIA or not e.is_file(follow_symlinks=False): continue
                    st=e.stat(follow_symlinks=False)
                    if not st.st_size or getattr(st,'st_file_attributes',0)&1024: continue
                    stamp=(st.st_mtime_ns,st.st_size)
                    key=hashlib.blake2b(repr((e.path,stamp,EDGE,1)).encode(),digest_size=12).hexdigest()
                    yield key,(e.path,stamp,ext in VIDEOS,e.name,root)
                except FileNotFoundError: continue

def index_loop():
    global catalog,collections,scanned,scan_error
    while not stop.is_set():
        wake.clear()
        started=time.monotonic()
        try:
            # A temporarily unavailable ComfyUI folder must not hide received photos.
            try:
                output=listing(discover(),collections.get("output"))
                output_offline=False
            except OSError:
                output=collections.get("output",listing([]))
                output_offline=True
            purge_revoked()
            next_collections={"output":output}
            for name,folder in received_folders():
                key="received:"+name
                next_collections[key]=listing(discover(folder,False),collections.get(key))
            files={key:item for _,group,_,_ in next_collections.values() for key,item in group.items()}
            sig=hashlib.sha256(repr([(k,v[0]) for k,v in next_collections.items()]).encode()).hexdigest()[:20]
            if sig!=catalog[0]:
                catalog=(sig,files,b"",b"")
                collections=next_collections
                changed.set()
                print(f"Indexed {len(files)} files in {len(collections)} galleries in {time.monotonic()-started:.2f}s",flush=True)
            scanned=True
            scan_error=output_offline
        except OSError as ex:
            if not scan_error: print("Cannot scan folder, retrying:",ex)
            scan_error=True
        wake.wait(REFRESH)

def checked(item):
    if is_revoked(item): raise ValueError("Gallery is no longer shared")
    f=Path(item[0]).resolve(strict=True)
    f.relative_to(item[4].resolve())
    if linked(Path(item[0])) or linked(item[4]): raise ValueError("Unsafe file")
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

def cached(key,item):
    with db_lock:
        if item[4]!=ROOT:
            data=received_thumbs.get(key)
            if data is not None: received_thumbs.move_to_end(key)
            return data
        row=db.execute('SELECT jpeg FROM tiles WHERE id=?',(key,)).fetchone()
        return row[0] if row else None

def generate(key,item):
    with locks[int(key[:6],16)%len(locks)]:
        data=cached(key,item)
        if data: return data
        if failed.get(key,0)>time.monotonic(): return None
        try:
            data=create(item)
            if key not in catalog[1] or is_revoked(item): return None
            with db_lock:
                if item[4]!=ROOT:
                    received_thumbs[key]=data
                    received_thumbs.move_to_end(key)
                    if len(received_thumbs)>MAX_THUMBS:
                        received_thumbs.popitem(last=False)
                else:
                    with db:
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
            if item[4]!=ROOT or key in ready or failed.get(key,0)>time.monotonic(): continue
            generate(key,item)
            stop.wait(0.005)

class Server(ThreadingHTTPServer):
    request_queue_size=64
    daemon_threads=False
    def __init__(self,*args,**kwargs):
        self.clients=set()
        self.clients_lock=threading.Lock()
        super().__init__(*args,**kwargs)
    def process_request(self,request,addr):
        with self.clients_lock:
            self.clients.add(request)
        try:
            super().process_request(request,addr)
        except BaseException:
            with self.clients_lock: self.clients.discard(request)
            raise
    def process_request_thread(self,request,addr):
        try: super().process_request_thread(request,addr)
        finally:
            with self.clients_lock: self.clients.discard(request)
    def server_close(self):
        # Stop waiting on HTTP keep-alives, slow transfers, and interrupted uploads.
        with self.clients_lock:
            for request in self.clients:
                try: request.shutdown(socket.SHUT_RDWR)
                except OSError: pass
        super().server_close()
    def handle_error(self,request,addr):
        import sys
        if not isinstance(sys.exc_info()[1],(ConnectionError,TimeoutError)):
            super().handle_error(request,addr)

class H(BaseHTTPRequestHandler):
    disable_nagle_algorithm=True
    protocol_version="HTTP/1.1"
    timeout=25
    uploads_enabled=True
    show_received=True
    def upload_origin(self):
        return "http://"+self.headers.get("Host","")
    def owner(self):
        value=self.headers.get("X-Gallery-Owner","")
        return value if re.fullmatch(r"[a-f0-9]{64}",value) else None
    def allowed_collections(self):
        return {k:v for k,v in collections.items() if k=="output" or (self.show_received and k[9:] not in revoked)}
    def post_allowed(self):
        return (self.headers.get("Origin")==self.upload_origin() and not self.headers.get("Transfer-Encoding"))
    def form(self,limit):
        lengths=self.headers.get_all("Content-Length",[])
        if (len(lengths)!=1 or not re.fullmatch(r"[0-9]{1,9}",lengths[0])
            or not 0<int(lengths[0])<=limit or not self.post_allowed()
            or self.headers.get_content_type()!="application/x-www-form-urlencoded"):
            raise ValueError("Invalid request")
        return urllib.parse.parse_qs(self.rfile.read(int(lengths[0])).decode("utf-8"),max_num_fields=10002)
    def stop_sharing(self):
        try: args=self.form(4096)
        except (ValueError,UnicodeError): return self.send(b'{"message":"Invalid request."}',code=400)
        group=args.get("gallery",[""])[0]
        if not group.startswith("received:"): return self.send(b'{"message":"Cannot stop the main gallery."}',code=403)
        name=group[9:]
        owner=self.owner()
        with upload_lock:
            if not self.uploads_enabled or not owner or owners.get(name)!=owner or name in revoked:
                return self.send(b'{"message":"Only the sharer can stop this gallery."}',code=403)
            revoked.add(name)
            with db_lock:
                for key in collections.get(group,("",{},b"",b""))[1]:
                    received_thumbs.pop(key,None)
                    ready.discard(key)
            purge_revoked()
        wake.set()
        return self.send(b'{"message":"Sharing stopped."}')
    def selected_download(self):
        try: args=self.form(500000)
        except (ValueError,UnicodeError): return self.send_error(400)
        group=args.get("gallery",[""])[0]
        keys=list(dict.fromkeys(args.get("id",[])))
        allowed=self.allowed_collections()
        if not keys or len(keys)>10000 or group not in allowed: return self.send_error(400)
        files=allowed[group][1]
        if any(k not in files for k in keys): return self.send_error(404)
        name="Selected files" if group=="output" else group[9:]+" - selected"
        return self.download_gallery(name,{k:files[k] for k in keys})
    def do_POST(self):
        self.close_connection=True
        def result(code,message,**extra):
            return self.send(json.dumps(dict(message=message,**extra)).encode(),code=code)
        u=urllib.parse.urlsplit(self.path)
        if u.path=="/api/download-selected": return self.selected_download()
        if u.path=="/api/stop-sharing": return self.stop_sharing()
        if u.path!="/api/upload" or not self.uploads_enabled:
            return result(403,"Uploads are disabled.")
        if (self.headers.get("Origin")!=self.upload_origin() or
            self.headers.get("X-Gallery-Upload")!="1" or self.headers.get("Transfer-Encoding") or
            self.headers.get_content_type()!="application/octet-stream"):
            return result(403,"Invalid upload request.")
        lengths=self.headers.get_all("Content-Length",[])
        if len(lengths)!=1 or not re.fullmatch(r"[0-9]{1,10}",lengths[0]):
            return result(411,"Missing file size.")
        length=int(lengths[0])
        if not 0<length<=MAX_UPLOAD: return result(413,"Maximum file size is 50 MB.")
        args=urllib.parse.parse_qs(u.query)
        name=args.get("gallery",[""])[0]
        new=args.get("new",["0"])[0]=="1"
        filename=args.get("name",["photo"])[0]
        try: folder=gallery_folder(name)
        except ValueError as ex: return result(400,str(ex))
        owner=self.owner()
        if not owner: return result(403,"Missing sharing identity.")
        if not new and (owners.get(name)!=owner or name in revoked):
            return result(403,"Only the sharer can add to this gallery.")
        if not upload_slots.acquire(blocking=False): return result(429,"Other photos are uploading. Try again.")
        temp=None
        try:
            RECEIVED.mkdir(parents=True,exist_ok=True)
            with upload_lock:
                # Reserve headroom for both in-flight uploads. Only received originals count toward the cap.
                used=sum(p.stat().st_size for _,d in received_folders() for p in d.iterdir() if p.is_file() and not linked(p))
                if used+2*MAX_UPLOAD>MAX_RECEIVED or shutil.disk_usage(RECEIVED).free<2*MAX_UPLOAD+100*1024**2:
                    return result(507,"Receive storage is full.")
            with tempfile.NamedTemporaryFile(dir=RECEIVED,prefix=".incoming-",delete=False) as out:
                temp=Path(out.name)
                left=length
                while left:
                    if stop.is_set(): raise ValueError("Session ended.")
                    block=self.rfile.read(min(left,256*1024))
                    if not block: raise ValueError("Upload interrupted.")
                    out.write(block)
                    left-=len(block)
            try:
                with warnings.catch_warnings():
                    warnings.simplefilter("error",Image.DecompressionBombWarning)
                    with Image.open(temp) as im:
                        suffix=UPLOAD_FORMATS.get(im.format)
                        if not suffix: raise ValueError("Unsupported image format.")
                        im.verify()
                    with Image.open(temp) as im: im.load()
            except Exception:
                return result(415,"Unsupported or damaged photo. Use JPEG, PNG, WebP, GIF, BMP or AVIF (not HEIC).")
            stem=re.sub(r"[^A-Za-z0-9 _.-]","_",Path(filename.replace(chr(92),"/")).stem).strip(" .")[:80] or "photo"
            with upload_lock:
                if stop.is_set(): raise ValueError("Session ended.")
                existing={n.casefold():d for n,d in received_folders()}
                reserved=set(existing)|{n.casefold() for n in owners}
                if new and name.casefold() in reserved:
                    number=2
                    original=name
                    while name.casefold() in reserved:
                        suffix_name=" "+str(number)
                        name=original[:60-len(suffix_name)].rstrip()+suffix_name
                        number+=1
                if not new and (owners.get(name)!=owner or name in revoked):
                    return result(403,"Sharing has stopped or this gallery belongs to another device.")
                folder=existing.get(name.casefold(),gallery_folder(name))
                folder.mkdir(exist_ok=True)
                name=folder.name[8:]
                if new: owners[name]=owner
                # Preserve the original name if possible; never overwrite another photo.
                if re.fullmatch(r"(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\..*)?",stem,re.I): stem="_"+stem
                dest=folder/(stem+suffix)
                while dest.exists() or dest.is_symlink():
                    dest=folder/(stem+"-"+secrets.token_hex(8)+suffix)
                temp.replace(dest)
                temp=None
            wake.set()
            return result(201,"Uploaded",gallery="received:"+name)
        except (OSError,ValueError) as ex:
            return result(400,"Upload interrupted or could not be saved.")
        finally:
            try:
                if temp is not None: temp.unlink(missing_ok=True)
            finally: upload_slots.release()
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
        allowed=self.allowed_collections()
        if p=="/": return self.send(HTML,"text/html; charset=utf-8")
        if p=="/api/galleries":
            return self.send(json.dumps(dict(galleries=[dict(id=k,name="ComfyUI output" if k=="output" else k[9:],count=len(v[1]),owned=k!="output" and self.owner() is not None and owners.get(k[9:])==self.owner()) for k,v in allowed.items()] or [dict(id="output",name="ComfyUI output",count=0)],uploads=self.uploads_enabled)).encode())
        query=urllib.parse.parse_qs(u.query)
        group=query.get("gallery",["output"])[0]
        if p=="/api/download":
            if group=="output" or not group.startswith("received:") or group not in allowed:
                return self.send_error(404)
            return self.download_gallery(group[9:],allowed[group][1])
        if p in ("/api/status","/api/files"):
            if group not in allowed and group!="output": return self.send(b"{}",code=404)
            sig,files,raw,z=allowed.get(group,("",{},b"",b""))
            if p=="/api/status":
                if "refresh" in query or u.query=="refresh": wake.set()
                with db_lock: nready=len(files.keys() & ready)
                return self.send(json.dumps(dict(sig=sig,refresh=REFRESH,ready=nready,
                    errors=sum(k in failed for k in files),offline=scan_error and group=="output")).encode())
            if not sig: return self.send(b"[]")
            use='gzip' in self.headers.get('Accept-Encoding','')
            return self.send(z if use else raw,compressed=use)
        files=catalog[1]
        _,_,key=p[1:].partition('/')
        item=files.get(key)
        if not item or is_revoked(item) or (not self.show_received and key not in allowed.get("output",("",{},b"",b""))[1]): return self.send_error(404)
        if p.startswith("/name/"): return self.send(json.dumps(item[3]).encode())
        if p.startswith("/media/"):
            try: return self.serve(checked(item),item[1],item)
            except (OSError,ValueError,RuntimeError): return self.send_error(404)
        if p.startswith("/thumb/"):
            data=cached(key,item)
            if not data:
                if not demand.acquire(timeout=0.15): return self.send(b"",code=503)
                try: data=generate(key,item)
                finally: demand.release()
            if data: return self.send(data,"image/jpeg",cache="private, max-age=86400, immutable" if item[4]==ROOT else "private, no-store")
            return self.send(b"",code=422)
        self.send_error(404)
    def download_gallery(self,name,files):
        if not files: return self.send_error(404)
        if not zip_slots.acquire(blocking=False): return self.send_error(503,"Other downloads are running")
        self.close_connection=True
        active_items=[next(iter(files.values()))]
        class ChunkWriter:
            # zipfile can write to a non-seekable output using data descriptors.
            def __init__(self,stream): self.stream=stream
            def write(self,data):
                if data:
                    if stop.is_set() or any(is_revoked(item) for item in active_items): raise ConnectionError("Sharing ended")
                    self.stream.write(("%x\r\n"%len(data)).encode("ascii"))
                    self.stream.write(data)
                    self.stream.write(b"\r\n")
                return len(data)
            def flush(self): self.stream.flush()
        try:
            # Resolve the full snapshot before committing the response.
            paths=[checked(item) for item in files.values()]
            self.send_response(200)
            self.send_header("Content-Type","application/zip")
            self.send_header("Content-Disposition",'attachment; filename="'+name+'.zip"')
            self.send_header("Transfer-Encoding","chunked")
            self.send_header("Cache-Control","private, no-store, no-transform")
            self.send_header("X-Content-Type-Options","nosniff")
            self.send_header("Connection","close")
            self.end_headers()
            with zipfile.ZipFile(ChunkWriter(self.wfile),"w",compression=zipfile.ZIP_STORED,allowZip64=True) as archive:
                for path in paths:
                    archive.write(path,arcname=path.name)
            self.wfile.write(b"0\r\n\r\n")
            self.wfile.flush()
        except (OSError,ValueError,RuntimeError):
            # Incomplete transfers omit the final chunk and are flagged as failed.
            self.close_connection=True
        finally:
            zip_slots.release()
    def serve(self,f,stamp,item):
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
                    if is_revoked(item) or stop.is_set(): raise EOFError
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

def start_session():
    if ROOT==SESSION_BASE or ROOT.is_relative_to(SESSION_BASE):
        raise SystemExit("Temporary gallery storage cannot be the main output folder.")
    clean_old_sessions()
    SESSION_BASE.mkdir(parents=True,exist_ok=True)
    RECEIVED.mkdir()
    print("New temporary sharing session. Received photos are removed when the host stops.")

def end_session():
    stop.set();wake.set();changed.set()
    if RECEIVED.exists():
        try:
            shutil.rmtree(RECEIVED)
            print("Temporary shared galleries removed.",flush=True)
        except OSError as ex:
            print("Could not remove temporary session now; it will be removed at the next launch:",ex,flush=True)

if __name__=="__main__":
    if not ROOT.is_dir():
        print("ERROR: folder does not exist:",ROOT);print("Edit",cfg_path);input("Press Enter to exit...");raise SystemExit(2)
    start_session()
    threads=[]
    try:
        if "--share" in sys.argv:
            from sharing import share
            share(ROOT, DATA_DIR, Server, H, (index_loop,warm), stop, RECURSIVE)
        else:
            srv=Server((BIND,PORT),H)
            print("="*58);print("AiHoneyGallery 2.2.3-test running");print("Folder :",ROOT);print("PC     :",f"http://127.0.0.1:{PORT}");print("iPhone :",f"http://{ip()}:{PORT}" if BIND=="0.0.0.0" else "LAN disabled (run with --setup to enable)");print("Press Ctrl+C to stop and erase shared galleries.");print("="*58)
            print("Thumbnail cache:",dbfile)
            for job in (index_loop,warm):
                t=threading.Thread(target=job,daemon=True);t.start();threads.append(t)
            try: srv.serve_forever()
            except KeyboardInterrupt: pass
            finally:
                stop.set();wake.set();changed.set()
                srv.server_close()
                for t in threads: t.join(timeout=20)
    finally:
        end_session()
