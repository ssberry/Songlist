"""하위 작업자 결과를 모아 보관함에 넣을 묶음을 만든다.  python3 kit/merge.py [--make]"""
import json,glob,os,re,sys,collections
norm=lambda s:re.sub(r'[^가-힣a-z0-9]','',(s or '').lower())
PUSHED='work/pushed.json'
pushed=json.load(open(PUSHED)) if os.path.exists(PUSHED) else {}   # dbtitle -> {id,file}
DONE2={norm(t) for t in ['내게 있는 향유 옥합','두 손 들고 찬양합니다','사랑하는 나의 아버지','주님의 성령 지금 이곳에','천국은 마치','끝없는 사랑','오랫동안 기다리던','주 예수 나의 산 소망','밤이나 낮이나','예수님은 누구신가','빛 되신 주']}
rows=[]
for rp in sorted(glob.glob('work/a*/result.json')):
    a=rp.split('/')[1]
    try: R=json.load(open(rp,encoding='utf-8'))
    except Exception as e: print('!! 못 읽음',rp,e); continue
    for r in R: r['agent']=a; rows.append(r)
st=collections.Counter(r.get('status') for r in rows); print('전체',len(rows),dict(st))
best={}
for r in rows:
    if r.get('status')!='done' or not r.get('title'): continue
    p=f"work/{r['agent']}/out/{r['id']}"
    if not(os.path.exists(p+'.state.json') and os.path.exists(p+'.b64')): print('!! 결과 파일 없음',r['id'],r['title']); continue
    t=re.sub(r'\s+',' ',r['title']).strip()
    if r['team']=='2부' and norm(t) in DONE2: continue
    db=t if r['team']=='2부' else t+' (4부)'
    k=norm(db)
    if k not in best or r['file']>best[k]['file']: r['db']=db; r['path']=p; best[k]=r
todo=[r for k,r in sorted(best.items(),key=lambda x:x[1]['id']) if not(r['db'] in pushed and pushed[r['db']]['file']>=r['file'])]
print('넣을 곡',len(todo),'/ 이미 넣음',len(pushed))
if '--make' in sys.argv and todo:
    n=int(sys.argv[sys.argv.index('--make')+1]) if len(sys.argv)>sys.argv.index('--make')+1 else 12
    todo=todo[:n]; songs=[]
    for r in todo:
        s=json.loads(open(r['path']+'.state.json',encoding='utf-8').read()); s['title']=r['db']
        songs.append({"title":r['db'],"image":open(r['path']+'.b64').read(),"state":s})
    json.dump({"conti":1,"songs":songs},open('work/pack.json','w'),ensure_ascii=False)
    json.dump([{'db':r['db'],'id':r['id'],'file':r['file']} for r in todo],open('work/pack.list.json','w'),ensure_ascii=False)
    print('묶음',len(songs),'곡',os.path.getsize('work/pack.json')//1024,'KB'); [print('  ',r['db']) for r in todo]
