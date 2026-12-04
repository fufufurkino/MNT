// 並びの観点で使う項目(出現の多い順に、観点ごとに決めた数)を、作る用の文書1000件(3000字)から決める
const {S,CACHE,docs,cut,ready,pick,fs,path}=require('./common.js');
ready(()=>{const D=pick(docs(),3000).filter(d=>d.half==='build').slice(0,1000),tot={};
 for(const d of D){const P=S.profileOf(cut(d.text,3000));for(const f in P.seq){const m=tot[f]||(tot[f]=new Map());for(const [g,v] of P.seq[f])m.set(g,(m.get(g)||0)+v)}}
 const K={"助詞・語尾":300,...Object.fromEntries(Object.entries(S.MSEQ).filter(x=>x[1]).map(([f,v])=>[f,v[1]]))};
 const out={};for(const f in tot)out[f]=[...tot[f]].sort((a,b)=>b[1]-a[1]).slice(0,K[f]).map(x=>x[0]);
 fs.writeFileSync(path.join(CACHE,'vocab.json'),JSON.stringify(out));console.log(Object.fromEntries(Object.entries(out).map(([k,v])=>[k,v.length])))});
