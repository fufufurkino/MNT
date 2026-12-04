// 文書ごとに、600・1200・3000・6000字を切り出して測る
// 使い方: node measure.js <shard> <nshards> > .cache/modern/m_<shard>.jsonl
const {S,CACHE,docs,cut,ready,pick,fs,path}=require('./common.js');
const sh=+process.argv[2],ns=+process.argv[3],V=JSON.parse(fs.readFileSync(path.join(CACHE,'vocab.json'),'utf8')),D=docs();
ready(()=>{for(const L of S.MLENS){pick(D,L).forEach((d,k)=>{if(k%ns!==sh)return;let P;try{P=S.profileOf(cut(d.text,L))}catch(e){return}
 const seq={};for(const f in V)if(P.seq[f])seq[f]=V[f].map(g=>+(P.seq[f].get(g)||0).toPrecision(5));
 console.log(JSON.stringify({i:d.i,half:d.half,L,num:P.num,seq}))})}});
