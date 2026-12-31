"""Private OCR endpoint. Browser clients only communicate through ComfyUI."""
import asyncio, io, json, os, secrets, shutil, subprocess, tempfile, threading
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
from PIL import Image, ImageOps
from aiohttp import web, ClientSession, ClientTimeout
from server import PromptServer

LIMIT = 16*1024*1024
key = secrets.token_urlsafe(32)
worker = None
lock = threading.Lock()

def recognize(image):
    gray = image.convert("L")
    if gray.resize((1,1)).getpixel((0,0)) < 128:
        gray = ImageOps.invert(gray)
    scale = min(2.2, 2450/max(gray.size))
    image = gray.resize(tuple(max(1,round(n*scale)) for n in gray.size), Image.Resampling.LANCZOS).convert("RGB")
    boxes = []
    with tempfile.TemporaryDirectory() as d:
        path = str(Path(d)/"crop.png")
        image.save(path)
        if os.name == "nt":
            cmd = [os.path.join(os.environ['SystemRoot'],'System32','WindowsPowerShell','v1.0','powershell.exe'),'-NoProfile','-NonInteractive','-Command',Path(__file__).with_name('windows.ps1').read_text('utf8')]
        elif shutil.which('tesseract'):
            cmd = ['tesseract',path,'stdout','--psm','6','tsv']
        else:
            raise ValueError('OCR requires Windows OCR or local Tesseract.')
        p = subprocess.run(cmd,env=dict(os.environ,AIHONEY_INPUT=path),timeout=25,capture_output=True,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
        if p.returncode:
            raise ValueError('OCR failed. '+p.stderr.decode('utf8','replace')[:350])
        for line in p.stdout.decode('utf-8-sig','replace').splitlines():
            if os.name == 'nt':
                parts = line.split(' ',4)
                if len(parts)!=5: continue
                x,y,w,h,word = parts
            else:
                parts = line.split('\t',11)
                if len(parts)!=12 or parts[0]!='5': continue
                x,y,w,h,_,word = parts[6:]
            if word.strip(): boxes.append((int(x),int(y)+int(h)/2,int(h),word.strip()))
    rows = []
    for x,y,h,word in sorted(boxes,key=lambda b:b[1]):
        if not rows or abs(y-rows[-1][0])>max(h,rows[-1][1])*.57:
            rows.append([y,h,[]])
        rows[-1][2].append((x,word))
    return '\n'.join(' '.join(t for _,t in sorted(r)) for _,_,r in rows)

def extract(data, mode):
    with Image.open(io.BytesIO(data)) as img:
        if img.width*img.height>24000000: raise ValueError("Crop to the resources list first.")
        img.load()
        if mode!='ocr':
            for field in ('prompt','parameters','workflow'):
                text=img.info.get(field)
                if isinstance(text,str) and 0<len(text)<4000000:
                    return dict(text=text,kind=field)
            if mode=='metadata': raise ValueError("No supported embedded metadata.")
        return dict(text=recognize(ImageOps.exif_transpose(img)),kind='OCR')

class Handler(BaseHTTPRequestHandler):
    def log_message(self,*args): pass
    def do_POST(self):
        if self.headers.get("Authorization")!=key: return self.send_error(403)
        self.connection.settimeout(10)
        try:
            n=int(self.headers['Content-Length'])
            if not 0<n<=LIMIT: raise ValueError("Image too large")
            result=extract(self.rfile.read(n), self.path[1:])
        except Exception as exc:
            result={'error':str(exc)}
        self.send_response(200)
        self.end_headers()
        self.wfile.write(json.dumps(result).encode())

def start():
    global worker
    with lock:
        if worker is None:
            worker=HTTPServer(('127.0.0.1',0),Handler)
            threading.Thread(target=worker.serve_forever,daemon=True,name='AiHoney OCR').start()
            print('[AiHoney] Private OCR port',worker.server_port)
        return worker.server_port

@PromptServer.instance.routes.post('/aihoney-v2/read')
async def read(request):
    if request.headers.get('X-AiHoney')!='2': raise web.HTTPForbidden()
    data=bytearray()
    async for chunk in request.content.iter_chunked(65536):
        data.extend(chunk)
        if len(data)>LIMIT: return web.json_response({'error':'Crop below 16 MB.'})
    mode=request.query.get('mode','auto')
    if mode not in ('ocr','auto','metadata'): raise web.HTTPBadRequest()
    port=await asyncio.to_thread(start)
    async with ClientSession(timeout=ClientTimeout(total=35)) as session:
        async with session.post(f'http://127.0.0.1:{port}/{mode}',headers={'Authorization':key},data=bytes(data)) as response:
            return web.json_response(await response.json(content_type=None))
