// 測った値から基準値(public/modern.js)を作り、確かめる用の文書で当てはまりを確かめる
// 使い方: node tests/modern/build.js <作成日>
const {S,CACHE,fs,path}=require('./common.js');
const V=JSON.parse(fs.readFileSync(path.join(CACHE,'vocab.json'),'utf8'));
const rows=fs.readdirSync(CACHE).filter(f=>/^m_\d+\.jsonl$/.test(f)).flatMap(f=>fs.readFileSync(path.join(CACHE,f),'utf8').split('\n').filter(Boolean).map(l=>JSON.parse(l)));
const Q=(a,k)=>{const s=[...a].sort((x,y)=>x-y);return Array.from({length:k+1},(_,i)=>{const p=i/k*(s.length-1),lo=Math.floor(p),hi=Math.ceil(p);return +(s[lo]+(s[hi]-s[lo])*(p-lo)).toPrecision(5)})};
const toP=r=>({num:r.num,seq:Object.fromEntries(Object.entries(r.seq).map(([f,a])=>[f,new Map(V[f].map((g,i)=>[g,a[i]]))]))});
// 観点の並び: 文書(docs/analysis.md)の順
const FAMS=S.FAMILIES.filter(f=>rows[0].num[f]||rows[0].seq[f]);
const out={g:V,meta:{source:'ABEJA CC-JA(先頭200MBずつ5ファイル)から選んだ散文',built:process.argv[2]||'',lens:{}},fams:FAMS,len:{}},check={};
for(const L of S.MLENS){const B=rows.filter(r=>r.L===L&&r.half==='build'),C=rows.filter(r=>r.L===L&&r.half==='check');
 const num={};for(const f of FAMS)if(B[0].num[f]){num[f]={};for(const n of Object.keys(B[0].num[f]))num[f][n]=Q(B.map(r=>r.num[f][n]).filter(v=>v!=null&&isFinite(v)),20)}
 const seq={};for(const f of FAMS)if(B[0].seq[f]){const g=V[f],m=g.map((_,i)=>B.reduce((a,r)=>a+r.seq[f][i],0)/B.length),sd=g.map((_,i)=>Math.max(Math.sqrt(B.reduce((a,r)=>a+(r.seq[f][i]-m[i])**2,0)/B.length),1e-6));seq[f]={m:m.map(v=>+v.toPrecision(5)),s:sd.map(v=>+v.toPrecision(5))}}
 const base={num,seq,dev:{}},PB=B.map(toP);
 for(const f of FAMS){const d=PB.map(p=>S.famDev(p,base,f,V)).filter(Boolean).map(x=>x.d);base.dev[f]=Q(d,100)}
 out.len[L]=base;out.meta.lens[L]={build:B.length,check:C.length};
 // 確かめる: 確かめる用の文書の位置(0〜100)が、中央値50付近・90以上が約10%になるか
 const PC=C.map(toP);check[L]={};
 for(const f of FAMS){const r=PC.map(p=>S.famDev(p,base,f,V)).filter(Boolean).map(x=>100*S.pctOf(base.dev[f],x.d)).sort((a,b)=>a-b);
  check[L][f]={n:r.length,median:+r[Math.floor(r.length/2)].toFixed(1),ge90:+(100*r.filter(v=>v>=90).length/r.length).toFixed(1)}}}
fs.writeFileSync(path.join(__dirname,'../../public/modern.js'),'window.MODERN='+JSON.stringify(out)+';\n');
fs.writeFileSync(path.join(__dirname,'check.json'),JSON.stringify({lens:out.meta.lens,check},null,1));
console.log(JSON.stringify(out.meta.lens));for(const L in check){const v=Object.values(check[L]);console.log(L,'中央値',Math.min(...v.map(x=>x.median)),'〜',Math.max(...v.map(x=>x.median)),' 90以上',Math.min(...v.map(x=>x.ge90)),'〜',Math.max(...v.map(x=>x.ge90)))}
