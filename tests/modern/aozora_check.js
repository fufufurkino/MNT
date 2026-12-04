// 青空文庫の作品(3000字、40人・480作品)に基準値を当てはめ、近代の文学作品らしい向きに外れるかを確かめる
const {S,fs,path,ready}=require('./common.js');
global.MODERN=JSON.parse(fs.readFileSync(path.join(__dirname,'../../public/modern.js'),'utf8').replace(/^window\.MODERN=/,'').replace(/;\s*$/,''));
const C=JSON.parse(fs.readFileSync(path.join(__dirname,'../../.cache/aozora/corpus.json'),'utf8'));
ready(()=>{const fam={},it={};let n=0;
 for(const a of [...C.dev,...C.test])for(const w of C.authors[a].works){const r=S.rarity(w.ex['3000'],3000);n++;
  for(const f in r.fams){(fam[f]=fam[f]||[]).push(r.fams[f].r);for(const x of r.fams[f].items||[]){const k=f+'|'+x.name;(it[k]=it[k]||[]).push(x.p)}}}
 const md=a=>{const s=[...a].sort((x,y)=>x-y);return s[Math.floor(s.length/2)]};
 const famOut=Object.fromEntries(Object.entries(fam).map(([f,v])=>[f,{median:+md(v).toFixed(1),ge90:+(100*v.filter(x=>x>=90).length/v.length).toFixed(1)}]));
 const items=Object.entries(it).map(([k,v])=>({k,median:+(100*md(v)).toFixed(1)})).sort((a,b)=>Math.abs(b.median-50)-Math.abs(a.median-50));
 const pick=['文字種・記号|漢字率','文字種・記号|ひらがな率','文字種・記号|カタカナ率','文字種・記号|長音ー/千字','文の書き方|常体率','文の書き方|文長平均','敬体の使い分け|敬体率','文字種・記号|絵文字/千字','句読点|！/千字','表記ゆれ|漢数字率'];
 const out={n,families:famOut,selected:items.filter(x=>pick.some(p=>x.k.startsWith(p))),top:items.slice(0,25)};
 fs.writeFileSync(path.join(__dirname,'aozora_check.json'),JSON.stringify(out,null,1));console.log(JSON.stringify(famOut));console.log(out.selected);console.log(out.top.slice(0,15))});
