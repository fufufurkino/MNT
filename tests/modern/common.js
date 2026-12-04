const fs=require('fs'),path=require('path');global.window=global;
eval(fs.readFileSync(path.join(__dirname,'../../public/core.js'),'utf8'));const S=global.Stylo;
const {loadTokenizer}=require('../sudachi.js');
const CACHE=path.join(__dirname,'../../.cache/modern');
const docs=()=>fs.readFileSync(path.join(CACHE,'docs.jsonl'),'utf8').split('\n').filter(Boolean).map(l=>JSON.parse(l));
// 本文の先頭から、空白を除いて L 字になるところまでを切り出す
const cut=(t,L)=>{let n=0;for(let i=0;i<t.length;i++){if(!/\s/.test(t[i]))n++;if(n>=L)return t.slice(0,i+1)}return t};
const ready=cb=>loadTokenizer().then(tk=>{S.setTokenizer(tk);cb()});
// 字数ごとに使う文書: その字数以上ある文書から、最大5000件(作る用と確かめる用が半分ずつ)
const pick=(D,L)=>D.filter(d=>d.len>=L).slice(0,5000);
module.exports={S,CACHE,docs,cut,ready,pick,fs,path};
