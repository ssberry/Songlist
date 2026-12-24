import re
s=open('/home/claude/conti-editor/index.html',encoding='utf-8').read()
link=re.search(r'<link rel="stylesheet" href="https://fonts.googleapis.com[^>]+>',s).group(0)
s=s.replace(link,'<link rel="stylesheet" href="fonts/fontsource-anton-5.3.1/index.css"><link rel="stylesheet" href="fonts/fontsource-black-han-sans-5.3.1/index.css">')
s=s.replace('https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js','fonts/jspdf/dist/jspdf.umd.min.js')
s=s.replace('loadExample();syncInputs();','window.__t={fn:{paint:paintMeasures,label:addLabelAt,mid:addMidLabel,ne:newEntry,edges:measureEdges,starts:measureStarts,refresh:refreshAll,fonts:ensureFonts,sync:syncInputs,snap:snapshot,W:function(){return W;},H:function(){return imgH;},nid:function(){return nextId++;}},base:function(){return base;},sys:function(){return systems;},get S(){return S;},ck:function(){return S.items.filter(function(i){return i.type!=="bpm"&&i.type!=="form";}).map(function(i){return i.type+":"+(i.text||i.dir||"")+"="+colorKey(i)+"@"+Math.round(i.x)+","+Math.round(i.y)+(i.s&&i.s!==1?"*"+i.s:"");});},docs:function(){return docs.map(function(d,i){return (i===cur?S:d.S).title+"/"+(i===cur?S:d.S).form.length+"/"+(i===cur?S:d.S).items.length;});}};loadExample();syncInputs();')
open('/home/claude/demo/index.html','w',encoding='utf-8').write(s)
