// 同一筆者の確率の校正に使う測定: 書き手ごとに、基準の本数・群の本数・字数を乱数で選んだ180通りの組を比べる。
// 半分は同じ書き手、半分は別の書き手(同じ側の20人から乱数で選ぶ)。
// 使い方: node run_lr.js <dev|test> <shard> <nshards> > lr_<dev|test>_<shard>.jsonl
const {C,mk,score,ready}=require('./lib.js');
const set=process.argv[2],shard=+process.argv[3],nsh=+process.argv[4];
const A=C[set];
const rng=s=>()=>{s|=0;s=s+0x6D2B79F5|0;let t=Math.imul(s^s>>>15,1|s);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296};
const hash=s=>{let h=2166136261;for(const c of String(s)){h^=c.charCodeAt(0);h=Math.imul(h,16777619)}return h>>>0};
const shuf=(arr,r)=>{const a=[...arr];for(let i=a.length-1;i>0;i--){const j=Math.floor(r()*(i+1));[a[i],a[j]]=[a[j],a[i]]}return a};
const NREF=[2,3,5,8],NGRP=[1,2,3,5,7],LENS=[300,600,1200,2000,3000,4500,6000];
const text=(a,k,L)=>mk(a+'#'+C.authors[a].works[k].id,C.authors[a].works[k].ex['6000'].slice(0,L));
ready(()=>{
 A.forEach((X,xi)=>{if(xi%nsh!==shard)return;
  const r=rng(hash('lr'+X)),others=A.filter(y=>y!==X);
  for(let c=0;c<180;c++){
   let nr,ng;do{nr=NREF[Math.floor(r()*NREF.length)];ng=NGRP[Math.floor(r()*NGRP.length)]}while(nr+ng>12);
   const LR=LENS[Math.floor(r()*LENS.length)],LG=LENS[Math.floor(r()*LENS.length)],pos=c%2===0;
   const ks=shuf([...Array(12).keys()],r),Y=pos?X:others[Math.floor(r()*others.length)];
   const kr=ks.slice(0,nr),kg=pos?ks.slice(nr,nr+ng):shuf([...Array(12).keys()],r).slice(0,ng);
   const s=score(kr.map(k=>text(X,k,LR)),kg.map(k=>text(Y,k,LG)));
   console.log(JSON.stringify({X,Y,pos,nr,ng,LR,LG,kr,kg,abs:s.abs,rel:s.rel,ratio:s.ratio}));
  }
 });
});
