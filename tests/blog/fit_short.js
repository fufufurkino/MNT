// 短い文章(基準か群の1本あたりの平均が300字未満)の同一筆者の確率の式を当てはめる。fit_lr.js と同じ方法で、字数の範囲だけが違う(50〜300字)。
// 測定は run_lr.js を、fit_lr.js で使っていない各側の1001〜1500番目のブログで、字数 50・100・150・200・300字として行う。
// 使い方: node tests/blog/fit_short.js > tests/blog/lrs_summary.json
const fs=require('fs'),path=require('path');global.window=global;
eval(fs.readFileSync(path.join(__dirname,'../../public/core.js'),'utf8'));const S=global.Stylo;
const load=set=>fs.readdirSync(__dirname).filter(f=>new RegExp('^lrs_'+set+'_\\d+\\.jsonl$').test(f)).sort().flatMap(f=>fs.readFileSync(path.join(__dirname,f),'utf8').split('\n').filter(Boolean).map(l=>JSON.parse(l))).filter(r=>r.abs!=null&&Math.min(r.LR,r.LG)<300);
const X=r=>S.lrXs(r.abs,r.nr,r.ng,r.LR,r.LG);
function solve(A,b){const n=b.length,M=A.map((r,i)=>[...r,b[i]]);for(let i=0;i<n;i++){let p=i;for(let j=i+1;j<n;j++)if(Math.abs(M[j][i])>Math.abs(M[p][i]))p=j;[M[i],M[p]]=[M[p],M[i]];for(let j=i+1;j<n;j++){const f=M[j][i]/M[i][i];for(let k=i;k<=n;k++)M[j][k]-=f*M[i][k]}}
 const x=new Array(n).fill(0);for(let i=n-1;i>=0;i--){let s=M[i][n];for(let k=i+1;k<n;k++)s-=M[i][k]*x[k];x[i]=s/M[i][i]}return x}
function fit(R,lam=1){const n=R.length,xs=R.map(X),ys=R.map(r=>r.pos?1:0),d=xs[0].length;let w=new Array(d).fill(0);
 const np=ys.filter(Boolean).length,wt=ys.map(y=>y?n/2/np:n/2/(n-np));   // 同じ書き手と別の書き手に同じ重み
 for(let it=0;it<50;it++){const g=new Array(d).fill(0),H=Array.from({length:d},()=>new Array(d).fill(0));
  xs.forEach((x,i)=>{const z=x.reduce((t,v,k)=>t+v*w[k],0),p=1/(1+Math.exp(-z)),e=(p-ys[i])*wt[i],h=p*(1-p)*wt[i];for(let a=0;a<d;a++){g[a]+=e*x[a];for(let b=0;b<d;b++)H[a][b]+=h*x[a]*x[b]}});
  for(let a=1;a<d;a++){g[a]+=lam*w[a];H[a][a]+=lam}
  const st=solve(H,g);w=w.map((v,k)=>v-st[k]);if(Math.max(...st.map(Math.abs))<1e-9)break}
 return w}
const CAP=Math.log(3600),llr=(w,r)=>Math.max(-CAP,Math.min(CAP,X(r).reduce((t,v,k)=>t+v*w[k],0)));
function auc(R,sc){const P=R.filter(r=>r.pos).map(sc),N=R.filter(r=>!r.pos).map(sc);let s=0;for(const a of P)for(const b of N)s+=a>b?1:a===b?.5:0;return s/(P.length*N.length)}
function cllr(R,w){const P=R.filter(r=>r.pos),N=R.filter(r=>!r.pos),l2=Math.log(2);return .5*(P.reduce((a,r)=>a+Math.log1p(Math.exp(-llr(w,r))),0)/P.length/l2+N.reduce((a,r)=>a+Math.log1p(Math.exp(llr(w,r))),0)/N.length/l2)}
const acc=(R,w)=>{const P=R.filter(r=>r.pos),N=R.filter(r=>!r.pos);return(P.filter(r=>llr(w,r)>0).length/P.length+N.filter(r=>llr(w,r)<=0).length/N.length)/2};
function bins(R,w){const B=Array.from({length:10},()=>({n:0,pos:0,sp:0}));R.forEach(r=>{const p=1/(1+Math.exp(-llr(w,r))),k=Math.min(9,Math.floor(p*10));B[k].n++;B[k].pos+=r.pos?1:0;B[k].sp+=p});
 return B.map((b,k)=>({予測:`${k*10}〜${k*10+10}%`,件数:b.n,予測の平均:b.n?+(100*b.sp/b.n).toFixed(1):null,実際に同じ書き手:b.n?+(100*b.pos/b.n).toFixed(1):null}))}
const tot=r=>Math.min(r.nr*r.LR,r.ng*r.LG),EDGES=[300,600,null];
const dev=load('dev'),test=load('test'),w=fit(dev),all=fit([...dev,...test]);
const lrW=JSON.parse(fs.readFileSync(path.join(__dirname,'lr_summary.json'),'utf8')).w_all,llrL=r=>Math.max(-CAP,Math.min(CAP,S.lrX(r.abs,r.nr,r.ng,r.LR,r.LG).reduce((t,v,k)=>t+v*lrW[k],0)));
const subsets={'測った条件すべて':r=>true,'少ないほうの合計が300字未満':r=>tot(r)<300,'300〜599字':r=>tot(r)>=300&&tot(r)<600,'600字以上':r=>tot(r)>=600};
// 感度・特異度: 確率 th を超えたら同じ書き手と判定したときの、同じ書き手の組・別の書き手の組の正解率
const ss=(R,w,th)=>{const t=Math.log(th/(1-th)),P=R.filter(r=>r.pos),N=R.filter(r=>!r.pos);return[P.filter(r=>llr(w,r)>t).length/P.length,N.filter(r=>llr(w,r)<=t).length/N.length]};
const ev=R=>Object.fromEntries(Object.entries(subsets).map(([k,f])=>{const Q=R.filter(f);return[k,{件数:Q.length,AUC:+auc(Q,r=>llr(w,r)).toFixed(3),Cllr:+cllr(Q,w).toFixed(3),正解率:+acc(Q,w).toFixed(3),感度:+ss(Q,w,.5)[0].toFixed(3),特異度:+ss(Q,w,.5)[1].toFixed(3),'感度(90%以上)':+ss(Q,w,.9)[0].toFixed(3),'特異度(90%以上)':+ss(Q,w,.9)[1].toFixed(3)}]}));
let lo=0;const rel=EDGES.map(max=>{const Q=test.filter(r=>tot(r)>=lo&&(max==null||tot(r)<max)),o={min:lo,max,件数:Q.length,acc:+acc(Q,w).toFixed(3)};lo=max;return o});
function binsL(R){const B=Array.from({length:10},()=>({n:0,pos:0,sp:0}));R.forEach(r=>{const p=1/(1+Math.exp(-llrL(r))),k=Math.min(9,Math.floor(p*10));B[k].n++;B[k].pos+=r.pos?1:0;B[k].sp+=p});
 return B.map((b,k)=>({予測:`${k*10}〜${k*10+10}%`,件数:b.n,予測の平均:b.n?+(100*b.sp/b.n).toFixed(1):null,実際に同じ書き手:b.n?+(100*b.pos/b.n).toFixed(1):null}))}
console.log(JSON.stringify({n:{dev:dev.length,test:test.length,blogs:{dev:new Set(dev.map(r=>r.X)).size,test:new Set(test.map(r=>r.X)).size}},cap:CAP,
 w_dev:w,w_all:all,検証用:ev(test),当たり方:bins(test,w),開発用Cllr:+cllr(dev,w).toFixed(3),信頼度:rel,
 長い文章の式をそのまま使った場合の当たり方:binsL(test)},null,1));
