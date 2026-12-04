# 青空文庫のテキスト(aozorahack/aozorabunko_text)から、評価に使う40人・各12作品の抜粋を作る。
# 実行: python3 tests/aozora/build_corpus.py <aozorabunko_text のフォルダ>
# 出力: .cache/aozora/corpus.json(本文を含むため、リポジトリには置かない)
import os,re,sys,glob,json,random,collections
ROOT=os.path.join(sys.argv[1] if len(sys.argv)>1 else 'aozorabunko_text','cards')
OUT=os.path.join(os.path.dirname(os.path.abspath(__file__)),'..','..','.cache','aozora','corpus.json')
BAD=re.compile('ゐ|ゑ|ヰ|ヱ|てふ|ませう|でせう|であらう|ありませぬ|[體學國來氣圖對變醫驛會實當傳數戰]')
def clean(raw):
    t=raw.decode('cp932',errors='replace').replace('\r\n','\n').replace('\r','\n')
    L=t.split('\n')
    title=L[0].strip() if L else ''
    # 記号説明ブロックの終わり(2本目の ---- 線)の後が本文
    idx=[i for i,l in enumerate(L) if l.startswith('-------------------------------------------------------')]
    if len(idx)>=2: L=L[idx[1]+1:]
    else: L=L[2:]
    out=[]
    for l in L:
        if l.startswith('底本：') or l.startswith('底本:'): break
        out.append(l)
    t='\n'.join(out)
    t=re.sub(r'※?［＃[^］]*］','',t); t=re.sub(r'《[^》]*》','',t); t=t.replace('｜','')
    t=re.sub(r'\n{3,}','\n\n',t).strip()
    return title,t
works=collections.defaultdict(list)
for d in sorted(os.listdir(ROOT)):
    for f in glob.glob(f'{ROOT}/{d}/files/*/*.txt'):
        try:
            raw=open(f,'rb').read()
            L=raw.decode('cp932',errors='replace').split('\n')
            author=L[1].strip() if len(L)>1 else ''
            head=[x.strip() for x in L[:5]]
            if any(re.search(r'訳$|訳者|翻訳|譯|訳\s*$',x) for x in head): continue
            title,t=clean(raw)
        except Exception as e: continue
        if len(t)<6000 or BAD.search(t): continue
        # 著者行が副題のことがある: 人物IDで束ねる(著者名はID先頭の作品から)
        works[d].append({'id':os.path.basename(f)[:-4],'title':title,'author':author,'text':t})
auth={d:w for d,w in works.items() if len(w)>=14}
print('条件を満たす著者',len(auth),'作品数合計',sum(len(w) for w in auth.values()))
ids=sorted(auth); rnd=random.Random(20261201); rnd.shuffle(ids); pick=ids[:40]
out={'dev':pick[:20],'test':pick[20:],'authors':{}}
for d in pick:
    ws=sorted(auth[d],key=lambda w:w['id']); r=random.Random(int(d)); r.shuffle(ws)
    out['authors'][d]={'name':collections.Counter(w['author'] for w in ws).most_common(1)[0][0],'n_qualifying':len(ws),
      'works':[]}
    for w in ws[:12]:
        t=w['text']; r2=random.Random(w['id']); 
        lo=500; hi=len(t)-6000
        p=r2.randint(lo,max(lo,hi)); q=t.find('。',p); p=(q+1) if 0<=q<hi+500 else p
        ex={str(L):t[p:p+L] for L in (1200,3000,6000)}
        out['authors'][d]['works'].append({'id':w['id'],'title':w['title'],'start':p,'ex':ex})
os.makedirs(os.path.dirname(OUT),exist_ok=True)
json.dump(out,open(OUT,'w'),ensure_ascii=False)
print('開発',[out['authors'][d]['name'] for d in out['dev']]);print('検証',[out['authors'][d]['name'] for d in out['test']])
print('各著者の条件を満たす作品数',sorted(v['n_qualifying'] for v in out['authors'].values()))
