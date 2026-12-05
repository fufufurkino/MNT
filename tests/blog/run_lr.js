// 同一筆者の確率の校正に使う測定(現代のブログ)。1つのブログを1人の書き手とみなす。
// ブログごとに、基準の本数・群の本数・字数を乱数で選んだ組を比べる。半分は同じブログ、半分は別のブログ。
// 別のブログは、話題の近い20ブログ(topic.py)のうち同じ側で使うものから乱数で選ぶ(同じ話題を書く別人を見分けられるかを測るため)。
// 使い方: node tests/blog/run_lr.js <dev|test> <shard> <nshards> > tests/blog/lr_<dev|test>_<shard>.jsonl
const fs=require('fs'),path=require('path');process.env.MNT_CORPUS=process.env.MNT_CORPUS||path.join(__dirname,'empty.json')   // 青空文庫のコーパスは使わない;
const {S,mk,score,ready}=require('../aozora/lib.js');
const B=JSON.parse(fs.readFileSync(path.join(__dirname,'../../.cache/blog/blogs.json'),'utf8')),NEAR=JSON.parse(fs.readFileSync(path.join(__dirname,'../../.cache/blog/near.json'),'utf8'));
const set=process.argv[2],shard=+process.argv[3],nsh=+process.argv[4],A=B.filter(b=>b.half===set).slice(+(process.env.OFFB||0),+(process.env.MAXB||1000));   // 各側1000ブログまで(blogs.json は乱数で並べてある)
const rng=s=>()=>{s|=0;s=s+0x6D2B79F5|0;let t=Math.imul(s^s>>>15,1|s);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296};
const hash=s=>{let h=2166136261;for(const c of String(s)){h^=c.charCodeAt(0);h=Math.imul(h,16777619)}return h>>>0};
const shuf=(arr,r)=>{const a=[...arr];for(let i=a.length-1;i>0;i--){const j=Math.floor(r()*(i+1));[a[i],a[j]]=[a[j],a[i]]}return a};
const NREF=[2,3,4,6],NGRP=[1,2,3],LENS=process.env.LENS?process.env.LENS.split(',').map(Number):[300,600,1000,1500,2500],PER=+(process.env.PER||24);
// 字数 L で切る(文の途中で切らないよう、L を超えた最初の行末まで)。文書が L より短ければ全文
const cut=(t,L)=>{let n=0,o=[];for(const l of t.split('\n')){o.push(l);n+=l.replace(/\s/g,'').length;if(n>=L)break}return o.join('\n')};
// ブログの名前は記録せず、SHA-1 の先頭12桁だけを記録する
const hid=b=>require('crypto').createHash('sha1').update(b).digest('hex').slice(0,12);
const len=t=>S.norm(S.parseArticle(t,{format:'plain'}).body).length;
// 画面の「基準群」と同じ近さ: 基準の文章を1本ずつ残りと比べた距離の平均の中で、群の文章の距離の平均がどの位置か(基準3本以上)
function near(ref,tgt){if(ref.length<3)return null;S.setExclude(S.CONTENT);const D=S.many([...ref,...tgt]).D,n=ref.length,A=[...Array(n).keys()],mean=a=>a.reduce((x,y)=>x+y,0)/a.length;
 const md=(i)=>mean(A.filter(j=>j!==i).map(j=>D[i][j])),loo=A.map(md);
 return mean(tgt.map((_,t)=>{const d=md(n+t);let c=0;for(const v of loo)c+=v>d?1:v===d?.5:0;return 100*c/n}))}
ready(()=>{
 A.forEach((X,xi)=>{if(xi%nsh!==shard)return;
  const r=rng(hash('blog'+X.blog)),byName=new Map(A.map(b=>[b.blog,b])),others=NEAR[X.blog].map(n=>byName.get(n)).filter(Boolean),nd=X.docs.length;
  for(let c=0;c<PER;c++){
   let nr,ng,tries=0;do{nr=NREF[Math.floor(r()*NREF.length)];ng=NGRP[Math.floor(r()*NGRP.length)];tries++}while(nr+ng>nd&&tries<100);if(nr+ng>nd)continue;
   const LR=LENS[Math.floor(r()*LENS.length)],LG=LENS[Math.floor(r()*LENS.length)],pos=c%2===0;
   const ks=shuf([...Array(nd).keys()],r);let Y=X,kg;
   if(pos)kg=ks.slice(nr,nr+ng);else{const cand=others.filter(y=>y.docs.length>=ng);if(!cand.length)continue;Y=cand[Math.floor(r()*cand.length)];kg=shuf([...Array(Y.docs.length).keys()],r).slice(0,ng)}
   const ref=ks.slice(0,nr).map(k=>mk(X.blog+'#'+k,cut(X.docs[k].text,LR))),tgt=kg.map(k=>mk(Y.blog+'#'+k,cut(Y.docs[k].text,LG)));
   const s=score(ref,tgt),aL=a=>a.reduce((t,x)=>t+S.norm(x.text).length,0)/a.length;
   console.log(JSON.stringify({X:hid(X.blog),Y:hid(Y.blog),pos,nr,ng,LR:Math.round(aL(ref)),LG:Math.round(aL(tgt)),kr:ks.slice(0,nr),kg,abs:s.abs,rel:s.rel,ratio:s.ratio,near:near(ref,tgt)}));
  }
 });
});
