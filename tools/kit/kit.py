#!/usr/bin/env python3
"""송폼 옮기기 도구.
  python3 kit.py grid IMG [y0 y1]      -> IMG 옆에 .grid.jpg (실제 픽셀 좌표 눈금)
  python3 kit.py build SPEC.json        -> outdir에 <id>.jpg <id>.top.jpg <id>.state.json <id>.b64
"""
import sys,json,re,os,http.server,threading,functools
from PIL import Image,ImageDraw,ImageFont
FONT="/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
def grid(path,y0=0,y1=None):
    im=Image.open(path).convert('RGB'); W,H=im.size; y1=min(H,y1 if y1 else 700); y0=max(0,y0)
    c=im.crop((0,y0,W,y1)); d=ImageDraw.Draw(c); fs=max(16,W//75); f=ImageFont.truetype(FONT,fs)
    for x in range(0,W,50):
        d.line([(x,0),(x,c.height)],fill=(255,150,150) if x%100 else (255,60,60),width=1)
        if x%100==0: d.text((x+2,1),str(x),fill=(200,0,0),font=f)
    y=(y0//50)*50
    while y<y1:
        if y>=y0:
            d.line([(0,y-y0),(W,y-y0)],fill=(150,150,255) if y%100 else (60,60,255),width=1)
            d.text((2,y-y0+1),str(y),fill=(0,0,200),font=f)
        y+=50
    out=os.path.splitext(path)[0]+'.grid.jpg'; c.save(out,quality=88)
    print(f"size {W}x{H}  rows {y0}-{y1}  -> {out}")
INST=("Intro","Inter","Outro")
TOK=re.compile(r'^(Intro|Inter|Outro|Tag|Ending|V|C|P|B|T)(\d+)?(?:\+(\d+)마디)?(?:[xX×](\d+)|\((반복)\))?$')
def parse_form(s):
    out=[]
    for raw in re.split(r'\s+[-–]\s+',s.strip()):
        raw=raw.strip()
        if not raw: continue
        cues=[]; m=re.search(r'\[([^\]]*)\]\s*$',raw)
        if m: cues=[c.strip() for c in m.group(1).split(',') if c.strip()]; raw=raw[:m.start()].strip()
        t=TOK.match(raw)
        if t:
            key,num,extra,rep,inf=t.groups(); num=int(num) if num else 0
            e={"key":key,"verse":0 if key in INST else num,"custom":False,"rep":"inf" if inf else (min(9,int(rep)) if rep else 1),"bars":num if key in INST else 0,"extra":int(extra) if extra else 0,"cues":cues}
        else: e={"key":raw[:16],"verse":0,"custom":True,"rep":1,"bars":0,"extra":0,"cues":cues}
        out.append(e)
    return out
JS="""(sp)=>{var t=window.__t,f=t.fn,S=t.S,W=f.W();
 S.title=sp.title;S.key=sp.key||'';S.bpm=sp.bpm||'';S.form=sp.form;
 (sp.notes||[]).forEach(function(o){S.items.push({id:f.nid(),type:'note',x:o.x*sp.k,y:o.y*sp.k,text:o.text,color:o.color||'black',s:o.s||1});f.fonts(o.text);});
 S.form.forEach(function(e){e.cues.forEach(function(c){f.fonts(c);});f.fonts(e.key);});
 f.sync();f.refresh(false);
 return document.fonts.ready.then(function(){f.refresh(false);
  return {W:W,H:f.H(),pad:S.pad,dbg:(function(){var fi=S.items.filter(function(i){return i.type==='form';})[0];return fi?[fi.y,fi._bb?fi._bb.y:null,fi._bb?fi._bb.h:null]:null;})(),names:S.form.map(function(e){var s=e.custom?e.key:e.key+(e.verse?e.verse:'')+(e.bars?e.bars:'');if(e.extra)s+='+'+e.extra+'마디';if(e.rep==='inf')s+='(반복)';else if(e.rep>1)s+='x'+e.rep;return s+(e.cues.length?'['+e.cues.join(', ')+']':'');}).join(' - ')};});}"""
def build(specpath):
    sp=json.load(open(specpath,encoding='utf-8')); out=sp.get('outdir') or os.path.join(os.path.dirname(os.path.abspath(specpath)),'out'); os.makedirs(out,exist_ok=True)
    i=sp['id']; im=Image.open(sp['src']).convert('RGB'); d=ImageDraw.Draw(im)
    for r in sp.get('whites') or []: d.rectangle([int(v) for v in r],fill='white')
    if sp.get('erase_color'):
        # 네모 안에서 색 있는 픽셀(송폼 글자·동그라미·형광펜)만 흰색으로. 검은 제목·코드 글자는 남는다
        import numpy as np
        A=np.array(im).astype(np.int16)
        for r in sp['erase_color']:
            x0,y0,x1,y1=[int(v) for v in r]; R=A[y0:y1,x0:x1]
            sat=R.max(axis=2)-R.min(axis=2); dark=(R.max(axis=2)<int(sp.get('erase_dark',95)))&(sat<40)   # 진한 검정 잉크만 씨앗으로
            k=dark.copy()
            for _ in range(2):   # 검정 글자의 가장자리(회색)도 지키기
                d0=k.copy(); k[1:,:]|=d0[:-1,:]; k[:-1,:]|=d0[1:,:]; k[:,1:]|=d0[:,:-1]; k[:,:-1]|=d0[:,1:]
            k&=(sat<60)
            R[~k]=255
        im=Image.fromarray(A.astype('uint8')); d=ImageDraw.Draw(im)
    if sp.get('cut'):
        a,b=[int(v) for v in sp['cut']]; n=Image.new('RGB',(im.width,im.height-(b-a)),'white'); n.paste(im.crop((0,0,im.width,a)),(0,0)); n.paste(im.crop((0,b,im.width,im.height)),(0,a)); im=n
    base=os.path.join(out,i+'.base.jpg'); im.save(base,quality=95)
    form=parse_form(sp['form'])
    from playwright.sync_api import sync_playwright
    H=functools.partial(http.server.SimpleHTTPRequestHandler,directory="/home/claude/demo"); H.log_message=lambda *a,**k:None
    srv=http.server.ThreadingHTTPServer(("127.0.0.1",0),H); port=srv.server_address[1]; threading.Thread(target=srv.serve_forever,daemon=True).start()
    CORS={"access-control-allow-origin":"*","access-control-allow-headers":"*"}
    def handle(route,req):
        if req.method=="OPTIONS": return route.fulfill(status=204,headers=CORS)
        route.fulfill(status=200,headers=CORS,content_type="application/json",body=json.dumps({"text":'{"title":null,"bpm":null,"form":null}'}))
    try:
        with sync_playwright() as p:
            b=p.chromium.launch(executable_path="/usr/bin/google-chrome",args=["--no-sandbox"])
            ctx=b.new_context(viewport={"width":1100,"height":1000},accept_downloads=True); pg=ctx.new_page(); errs=[]; pg.on("pageerror",lambda e:errs.append(str(e)))
            pg.add_init_script("localStorage.setItem('conti.teamPass','1')")
            pg.route("https://hltgpfjqdtvmmitococf.supabase.co/**",handle)
            pg.route("https://accounts.google.com/**",lambda r,q:r.abort())
            pg.goto(f"http://127.0.0.1:{port}/index.html"); pg.wait_for_timeout(300)
            pg.set_input_files("#file",[base]); pg.wait_for_timeout(2200)
            k=min(1.0,1600/im.width)
            info=pg.evaluate(JS,{"title":sp['title'],"key":sp.get('key'),"bpm":sp.get('bpm'),"form":form,"notes":sp.get('notes'),"k":k}); pg.wait_for_timeout(600)
            # 큐 글자가 긴 송폼 줄이 악보 그림에 가려지지 않게 위 여백을 넉넉히
            info["pad"]=pg.evaluate("""()=>{var t=window.__t,f=t.fn,S=t.S,W=f.W();var fi=S.items.filter(function(i){return i.type==='form';})[0];
              if(fi&&fi._bb){var need=Math.ceil(fi._bb.y+fi._bb.h+W*0.016);if(need>S.pad){S.pad=need;f.sync();f.refresh(false);}}return S.pad;}"""); pg.wait_for_timeout(400)
            open(os.path.join(out,i+'.state.json'),'w',encoding='utf-8').write(pg.evaluate("window.__t.fn.snap()"))
            open(os.path.join(out,i+'.b64'),'w').write(pg.evaluate("window.__t.base().toDataURL('image/jpeg',0.9)").split(",")[1])
            pg.evaluate("document.querySelector(\"[data-step='6']\").click()"); pg.wait_for_timeout(300)
            with pg.expect_download(timeout=30000) as dl: pg.click("#saveJpg")
            jp=os.path.join(out,i+'.jpg'); dl.value.save_as(jp); b.close()
    finally: srv.shutdown()
    r=Image.open(jp); t=r.crop((0,0,r.width,int(r.height*0.42))); t=t.resize((1100,int(t.height*1100/t.width))); t.save(os.path.join(out,i+'.top.jpg'),quality=85)
    print(json.dumps({"id":i,"title":sp['title'],"form_rendered":info['names'],"errors":errs,"pad":info["pad"],"check":os.path.join(out,i+'.top.jpg'),"full":jp},ensure_ascii=False))
if __name__=="__main__":
    if sys.argv[1]=="grid": grid(sys.argv[2],*[int(v) for v in sys.argv[3:5]])
    elif sys.argv[1]=="build": build(sys.argv[2])
    elif sys.argv[1]=="form": print(json.dumps(parse_form(sys.argv[2]),ensure_ascii=False))
