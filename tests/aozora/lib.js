const fs=require('fs'),path=require('path');global.window=global;
eval(fs.readFileSync(path.join(__dirname,'../../public/core.js'),'utf8'));const S=global.Stylo;
const {loadTokenizer}=require('../sudachi.js');
const SC=R=>R==null?null:Math.min(100,100/Math.max(R,1e-9));
const P3=q=>[['近さ',q&&q.rows[0].R!=null?SC(q.rows[0].R):null],['傾向',q&&q.trend?q.trend.score:null],['類似度',(q&&q.absn&&q.absn.h&&q.absn.cross)?Math.min(100,100*q.absn.h/q.absn.cross):null]].filter(x=>x[1]!=null);
const GM=P=>P.length?Math.exp(P.reduce((a,x)=>a+Math.log(Math.max(x[1],1)),0)/P.length):null;
const C=JSON.parse(fs.readFileSync(process.env.MNT_CORPUS||path.join(__dirname,'../../.cache/aozora/corpus.json'),'utf8')); // 本文を含むため、リポジトリには置かない(build_corpus.py で作る)
const mk=(name,text)=>{const art=S.parseArticle(text,{format:'auto'});return{name,text:art.body,art}};
const item=(a,k,L)=>mk(a+'#'+C.authors[a].works[k].id,C.authors[a].works[k].ex[String(L)]);
function score(ref,tgt){ // 画面(runR)と同じ設定で、基準の群1つと比べる群1つを計算する
  S.setExclude(S.CONTENT);
  const r=S.against(ref,[{name:'G',items:tgt}]);const g=r.groups[0];
  const q=S.simple(ref,tgt),p=P3(q);
  const o={rel:g.score,ratio:g.arts.reduce((a,x)=>a+x.ratio,0)/g.arts.length,abs:GM(p)};
  for(const [n,v] of p)o[n]=v;return o;
}
// 群の内側のばらつき: 基準と群を1回で計算し、群の文章どうしの距離の平均を、基準の文章どうしの距離の平均で割る(画面と同じ)
function spread(ref,grp){S.setExclude(S.CONTENT);const n=ref.length,m=S.many([...ref,...grp]),D=m.D,pm=(I)=>{const v=[];for(let a=0;a<I.length;a++)for(let b=a+1;b<I.length;b++)v.push(D[I[a]][I[b]]);return v.reduce((x,y)=>x+y,0)/v.length};
  const R=[...Array(n).keys()],G=grp.map((_,i)=>n+i);return pm(G)/pm(R)}
function ready(cb){loadTokenizer().then(tk=>{S.setTokenizer(tk);cb()}).catch(e=>{throw e})}
module.exports={S,C,item,mk,score,spread,ready};
