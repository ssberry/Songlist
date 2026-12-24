import json,re,csv,collections
norm=lambda s:re.sub(r'[^가-힣a-z0-9]','',s.lower())
cnt=collections.Counter();disp={}
for r in csv.DictReader(open('tuesworship/data/setlist_songs.csv',encoding='utf-8-sig')):
  t=re.sub(r'\([^)]*\)','',r['곡명']).strip();k=norm(t)
  if re.search('[가-힣]',k) and 3<=len(k)<=20: cnt[k]+=1;disp.setdefault(k,t)
for r in csv.reader(open('tuesworship/data/hymns.csv')):
  if len(r)>1 and re.search('[가-힣]',r[1]): k=norm(r[1]);cnt[k]+=5;disp.setdefault(k,r[1])
alias={}
for r in csv.reader(open('tuesworship/data/aliases.csv')):
  if len(r)==2 and not r[0].startswith('#'): alias[norm(r[0])]=norm(r[1])
keys=[k for k in cnt if cnt[k]>=2]
def chords(t): return len(re.findall(r'(?<![A-Za-z])[A-G](?:#|b)?(?:m|M|maj|sus|add|dim)?\d*(?:/[A-G][#b]?)?(?![a-z])',t))
TOK=r'(?:Intr[o0O]?\w{0,3}|Inter\w{0,3}|Outr\w{0,3}|V\d?|W\d?|C\d?|PC?\d?|B\d?|Tag|T|\d절|I\d|1[48])'
def annotated(s):
  h=s[:600]
  if re.search(r'BPM ?\d{2,3}|bpm ?:? ?\d{2,3}',h): return True
  return bool(re.search(r'(?:'+TOK+r'\s*(?:[xX×*]\s*\d)?\s*[-–]\s*){3,}',h))
out=[];skip=collections.Counter()
for n,b in(('b2','2부'),('b4','4부')):
  for f in json.load(open(n+'.json'))['files']:
    s=re.sub(r'\s+',' ',f.get('contentSnippet','').replace('\\',''))
    t=f['title']
    if t.lower().endswith('.pdf'): skip['pdf']+=1; continue
    if not(chords(s)>=6 and re.search('[가-힣]',s)): skip['not_sheet']+=1; continue
    if not annotated(s): skip['no_form']+=1; continue
    nn=norm(s[:300]);best=None
    for k in keys:
      p=nn.find(k)
      if p<0: continue
      sc=len(k)*3+min(cnt[k],20)*.3-p*.3
      if best is None or sc>best[0]: best=(sc,k)
    k=alias.get(best[1],best[1]) if best and best[0]>3 else None
    out.append({'team':b,'file':t,'id':f['id'],'date':t[:8],'size':int(f['fileSize']),'key':k,'title':disp.get(k) if k else None,'ocr':s[:260]})
print('annotated',len(out),dict(skip))
G=collections.defaultdict(list)
for o in out: G[(o['team'],o['key'] or 'F:'+o['file'])].append(o)
items=[]
for (team,k),v in G.items():
  v.sort(key=lambda o:o['file'],reverse=True)
  items.append({'team':team,'title':v[0]['title'],'latest':v[0],'older':[{'file':o['file'],'ocr':o['ocr'][:200]} for o in v[1:6]],'n':len(v)})
items.sort(key=lambda i:(i['team'],i['latest']['file']),reverse=False)
json.dump(items,open('work/worklist.json','w'),ensure_ascii=False,indent=0)
for team in('2부','4부'):
  it=[i for i in items if i['team']==team]; print(team,'곡',len(it),'제목 못 붙임',sum(1 for i in it if not i['title']),'파일',sum(i['n'] for i in it))
import random
for i in items[::12]: print(i['team'],i['latest']['file'][2:8],i['n'],i['title'],'|',i['latest']['ocr'][:70])
