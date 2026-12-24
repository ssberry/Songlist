import json,re,sys
norm=lambda s:re.sub(r'[^가-힣a-z0-9]','',(s or '').lower())
items=json.load(open('work/worklist.json'))
DONE2=['내게있는향유옥합','두손들고','사랑하는나의아버지','주님의성령','천국은마치','끝없는사랑','오랫동안기다리던','산소망','밤이나낮이나','예수님은누구신가','빛되신주']
SKIP4=['사랑하는나의아버지','두손들고']
def hit(i,L):
    t=norm(i['title'])+'|'+norm(i['latest']['ocr'][:160]); return any(k in t for k in L)
two=[i for i in items if i['team']=='2부' and not hit(i,DONE2)]
four=[i for i in items if i['team']=='4부' and not hit(i,SKIP4)]
two.sort(key=lambda i:i['latest']['file'],reverse=True); four.sort(key=lambda i:i['latest']['file'],reverse=True)
def pack(L,prefix,per,start):
    out=[]
    for n in range(0,len(L),per):
        ch=L[n:n+per]; a=f"a{start+len(out):02d}"
        its=[{"id":f"{prefix}{n+j+1:03d}","team":i['team'],"title_guess":i['title'],"file":i['latest']['file'],"drive_id":i['latest']['id'],"ocr":i['latest']['ocr'][:220],"older":i['older']} for j,i in enumerate(ch)]
        out.append((a,its))
    return out
import os
A2=pack(two,'b2-',9,1); A4=pack(four,'b4-',10,len(A2)+1)
for a,its in A2+A4:
    os.makedirs(f'work/{a}/src',exist_ok=True); os.makedirs(f'work/{a}/out',exist_ok=True)
    json.dump(its,open(f'work/{a}/items.json','w'),ensure_ascii=False,indent=1)
print('2부',len(two),'곡 →',len(A2),'명;','4부',len(four),'곡 →',len(A4),'명')
for i in two: print(' ',i['latest']['file'][2:8],i['n'],i['title'],'|',i['latest']['ocr'][:60])
