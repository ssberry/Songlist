# 2부 결과(키·송폼)를 4부 항목에 form_2bu로 붙인다
import json,glob,re
norm=lambda s:re.sub(r'[^가-힣a-z0-9]','',(s or '').lower())
two={}
PRE=[("내게 있는 향유 옥합","E","Intro4[band in] - Vx2 - C1 - V - C2 - V - C3 - C1"),("천국은 마치","G","Intro10 - Vx2 - C[Solo] - V - C[Solo] - Inter10 - Cx2[마지막 Halftime] - V[out] - V[16비트]"),
 ("주님의 성령 지금 이곳에","C","Vx2 - Cx2[band in] - V - V'[Key up] - C(반복)"),("끝없는 사랑","F","Intro4 - Vx2[band in] - C - Vx2 - Cx3 - C[4bit] - Cx2[Out, 느리게]"),
 ("오랫동안 기다리던","F","Intro8 - V1 - C1 - V2 - C1 - Inter4[물려서] - V3[out] - C1x2[첫 줄만] - C2 - Ending - C1[out]"),("주 예수 나의 산 소망","C","Intro8 - V1 - V2 - Cx2 - Inter4[물려서] - Cx3 - Tagx2 - Outro4"),
 ("밤이나 낮이나","E","Intro8 - Vx2[pad] - C[pad] - Inter1[pad, A] - Vx2[band in] - Cx4 - C[out, 클릭 끄기]"),("예수님은 누구신가","D","Intro8[패드 먼저] - V1 - Inter4[band in] - V2+1마디 - C - V3+1마디[out] - Cx2 - V4 - Tagx2 - Cx2"),
 ("빛 되신 주","F","Intro1 - V1 - C - V1 - Brake - V2[band in] - C(반복)")]
for t,k,f in PRE: two[norm(t)]={"title":t,"key":k,"form":f}
for rp in glob.glob('work/a0[1-7]/result.json'):
    for r in json.load(open(rp,encoding='utf-8')):
        if r.get('status')=='done' and r.get('title'):
            k=norm(r['title'])
            if k not in two or r['file']>two[k].get('file',''): two[k]={"title":r['title'],"key":r.get('key'),"bpm":r.get('bpm'),"form":r.get('form'),"file":r['file']}
n=0
for ip in sorted(glob.glob('work/a*/items.json')):
    its=json.load(open(ip,encoding='utf-8'))
    if its[0]['team']!='4부': continue
    for i in its:
        g=norm(i.get('title_guess')); hit=two.get(g)
        if not hit and g:
            c=[v for k,v in two.items() if len(g)>=4 and (g in k or k in g)]
            hit=c[0] if len(c)==1 else None
        if not hit:
            o=norm(i['ocr'][:120]); c=[v for k,v in two.items() if len(k)>=2 and k in o]
            hit=max(c,key=lambda v:len(norm(v['title']))) if c else None
        if hit: i['form_2bu']={"title":hit['title'],"key":hit['key'],"form":hit['form']}; n+=1
        else: i.pop('form_2bu',None)
    json.dump(its,open(ip,'w'),ensure_ascii=False,indent=1)
print('2부 곡',len(two),'/ 4부 항목에 붙임',n)
