// 同一筆者の確率の式を当てはめる(ロジスティック回帰)。現代のブログの開発用で当てはめて検証用で確かめ、開発用と検証用の全部で当てはめ直したものを使う。
// 信頼度(合計字数ごとの正解率)は、開発用で当てはめた式で検証用を判定した結果から作る。青空文庫の検証用でも確かめる。
// 使い方: node tests/blog/fit_lr.js > tests/blog/lr_summary.json
const fs=require('fs'),path=require('path');global.window=global;
eval(fs.readFileSync(path.join(__dirname,'../../public/core.js'),'utf8'));const S=global.Stylo;
const load=(dir,set)=>fs.readdirSync(dir).filter(f=>new RegExp('^lr_'+set+'_\\d+\\.jsonl$').test(f)).flatMap(f=>fs.readFileSync(path.join(dir,f),'utf8').split('\n').filter(Boolean).map(l=>JSON.parse(l))).filter(r=>r.abs!=null);
const X=r=>S.lrX(r.abs,r.nr,r.ng,r.LR,r.LG);
function fit(R,lam=1){const n=R.length,d=X(R[0]).length,xs=R.map(X),ys=R.map(r=>r.pos?1:0);let w=new Array(d).fill(0);
 const np=ys.filter(Boolean).length,wt=ys.map(y=>y?n/2/np:n/2/(n-np));   // 同じ書き手と別の書き手に同じ重み
 for(let it=0;it<50;it++){const g=new Array(d).fill(0),H=Array.from({length:d},()=>new Array(d).fill(0));
  xs.forEach((x,i)=>{const z=x.reduce((t,v,k)=>t+v*w[k],0),p=1/(1+Math.exp(-z)),e=(p-ys[i])*wt[i],h=p*(1-p)*wt[i];for(let a=0;a<d;a++){g[a]+=e*x[a];for(let b=0;b<d;b++)H[a][b]+=h*x[a]*x[b]}});
  for(let a=1;a<d;a++){g[a]+=lam*w[a];H[a][a]+=lam}
  const st=solve(H,g);w=w.map((v,k)=>v-st[k]);if(Math.max(...st.map(Math.abs))<1e-9)break}
 return w}
function solve(A,b){const n=b.length,M=A.map((r,i)=>[...r,b[i]]);for(let i=0;i<n;i++){let p=i;for(let j=i+1;j<n;j++)if(Math.abs(M[j][i])>Math.abs(M[p][i]))p=j;[M[i],M[p]]=[M[p],M[i]];for(let j=i+1;j<n;j++){const f=M[j][i]/M[i][i];for(let k=i;k<=n;k++)M[j][k]-=f*M[i][k]}}
 const x=new Array(n).fill(0);for(let i=n-1;i>=0;i--){let s=M[i][n];for(let k=i+1;k<n;k++)s-=M[i][k]*x[k];x[i]=s/M[i][i]}return x}
const CAP=Math.log(3600);
const llr=(w,r)=>Math.max(-CAP,Math.min(CAP,X(r).reduce((t,v,k)=>t+v*w[k],0)));
function auc(R,sc){const P=R.filter(r=>r.pos).map(sc),N=R.filter(r=>!r.pos).map(sc);let s=0;for(const a of P)for(const b of N)s+=a>b?1:a===b?.5:0;return s/(P.length*N.length)}
function cllr(R,w){const P=R.filter(r=>r.pos),N=R.filter(r=>!r.pos),l2=Math.log(2);return .5*(P.reduce((a,r)=>a+Math.log1p(Math.exp(-llr(w,r))),0)/P.length/l2+N.reduce((a,r)=>a+Math.log1p(Math.exp(llr(w,r))),0)/N.length/l2)}
// 正解率: 確率50%を境に判定し、同じ書き手の組と別の書き手の組の正解率を平均する
const acc=(R,w)=>{const P=R.filter(r=>r.pos),N=R.filter(r=>!r.pos);if(!P.length||!N.length)return null;return(P.filter(r=>llr(w,r)>0).length/P.length+N.filter(r=>llr(w,r)<=0).length/N.length)/2};
function bins(R,w){const B=Array.from({length:10},()=>({n:0,pos:0,sp:0}));R.forEach(r=>{const p=1/(1+Math.exp(-llr(w,r))),k=Math.min(9,Math.floor(p*10));B[k].n++;B[k].pos+=r.pos?1:0;B[k].sp+=p});
 return B.map((b,k)=>({予測:`${k*10}〜${k*10+10}%`,件数:b.n,予測の平均:b.n?+(100*b.sp/b.n).toFixed(1):null,実際に同じ書き手:b.n?+(100*b.pos/b.n).toFixed(1):null}))}
const tot=r=>Math.min(r.nr*r.LR,r.ng*r.LG),EDGES=[1000,2000,3000,5000,null];
const BL=path.join(__dirname),AZ=path.join(__dirname,'../aozora');
const dev=load(BL,'dev'),test=load(BL,'test'),w=fit(dev),all=fit([...dev,...test]);
const azTest=load(AZ,'test'),azW=require('./aozora_w.json')   // 青空文庫で当てはめた式(tests/aozora/fit_lr.js);
const subsets={'測った条件すべて':r=>true,'少ないほうの合計が1000字未満':r=>tot(r)<1000,'1000〜2999字':r=>tot(r)>=1000&&tot(r)<3000,'3000字以上':r=>tot(r)>=3000,'群が1本':r=>r.ng===1};
// 感度・特異度: 確率 th を超えたら同じ書き手と判定したときの、同じ書き手の組・別の書き手の組の正解率
const ss=(R,w,th)=>{const t=Math.log(th/(1-th)),P=R.filter(r=>r.pos),N=R.filter(r=>!r.pos);return[P.filter(r=>llr(w,r)>t).length/P.length,N.filter(r=>llr(w,r)<=t).length/N.length]};
const ev=(R,w)=>Object.fromEntries(Object.entries(subsets).map(([k,f])=>{const Q=R.filter(f);return[k,{件数:Q.length,AUC:+auc(Q,r=>llr(w,r)).toFixed(3),Cllr:+cllr(Q,w).toFixed(3),正解率:+acc(Q,w).toFixed(3),感度:+ss(Q,w,.5)[0].toFixed(3),特異度:+ss(Q,w,.5)[1].toFixed(3),'感度(90%以上)':+ss(Q,w,.9)[0].toFixed(3),'特異度(90%以上)':+ss(Q,w,.9)[1].toFixed(3),総合点だけのAUC:+auc(Q,r=>r.abs).toFixed(3)}]}));
let lo=0;const rel=EDGES.map(max=>{const Q=test.filter(r=>tot(r)>=lo&&(max==null||tot(r)<max)),o={min:lo,max,件数:Q.length,acc:+acc(Q,w).toFixed(3)};lo=max;return o});
const nearQ=test.filter(r=>r.near!=null);
console.log(JSON.stringify({n:{dev:dev.length,test:test.length,blogs:{dev:new Set(dev.map(r=>r.X)).size,test:new Set(test.map(r=>r.X)).size}},cap:CAP,
 features:['定数','(総合点-75)/10','基準の字数','群の字数','基準の本数','群の本数','字数の差','総合点×基準の字数','総合点×群の字数','総合点×基準の本数','総合点×群の本数','総合点×字数の差','総合点の2乗'],
 w_dev:w,w_all:all,検証用:ev(test,w),当たり方:bins(test,w),開発用Cllr:+cllr(dev,w).toFixed(3),信頼度:rel,
 前の式_青空文庫の式でブログの検証用:ev(test,azW),前の式の当たり方:bins(test,azW),
 青空文庫の検証用:ev(azTest,w),
 基準群の近さ:{件数:nearQ.length,AUC:+auc(nearQ,r=>r.near).toFixed(3),'同じ書き手の平均':+(nearQ.filter(r=>r.pos).reduce((a,r)=>a+r.near,0)/nearQ.filter(r=>r.pos).length).toFixed(1),'別の書き手の平均':+(nearQ.filter(r=>!r.pos).reduce((a,r)=>a+r.near,0)/nearQ.filter(r=>!r.pos).length).toFixed(1)}},null,1));
