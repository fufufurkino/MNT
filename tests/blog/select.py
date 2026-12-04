# ABEJA CC-JA の一部から、1つのブログ = 1人の書き手として使える文書を選ぶ(同一筆者の確率の校正用)。
# 実行: python3 tests/blog/select.py <jsonl のフォルダ>...(先頭200MBの5ファイルと、fetch.py で取り出したもの)
# 出力: .cache/blog/blogs.json(本文を含むため、リポジトリには置かない)と、選び方の集計(標準出力)
import os,sys,json,glob,re,random,collections,hashlib
from urllib.parse import urlparse
SRC=sys.argv[1:];OUT=os.path.join(os.path.dirname(os.path.abspath(__file__)),'..','..','.cache','blog')
os.makedirs(OUT,exist_ok=True)
END=re.compile(r'[。！？!?」』）)]$')
sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
from blogkey import key
n_all=n_key=n_len=n_end=0;by=collections.defaultdict(dict)
for f in sorted(x for d in SRC for x in glob.glob(os.path.join(d,'*.jsonl'))):
  with open(f,encoding='utf-8',errors='replace') as fh:
    for line in fh:
      try:j=json.loads(line)
      except Exception:continue
      n_all+=1;k=key(j.get('url') or '')
      if not k:continue
      n_key+=1;c=j.get('content') or ''
      L=[l.strip() for l in c.split('\n')];L=[l for l in L if l and not l.startswith('#')]
      body='\n'.join(L);n=len(re.sub(r'\s+','',body))
      if n<600:continue
      n_len+=1;tot=sum(len(l) for l in L);ok=sum(len(l) for l in L if END.search(l))
      if tot==0 or ok/tot<0.6:continue
      n_end+=1;h=hashlib.sha1(re.sub(r'\s+','',body)[:300].encode()).hexdigest()
      by[k][h]={'url':j['url'],'text':body,'len':n}
# 同じブログの中で、先頭300字が同じ文書は1つにする。
# 同じブログの2件以上に出てくる行(定型のあいさつ・宣伝・署名など)は、書き手の文体ではないので除く。
# そのあと600字以上ある文書が4件以上あるブログを使い、各ブログから乱数で12件まで
rnd=random.Random(20261204);blogs=[];n_boiler=0
for k in sorted(by):
  d=list(by[k].values())
  if len(d)<4:continue
  cnt=collections.Counter(l for x in d for l in set(x['text'].split('\n')))
  for x in d:
    L=x['text'].split('\n');K=[l for l in L if cnt[l]<2];n_boiler+=len(L)-len(K)
    x['text']='\n'.join(K);x['len']=len(re.sub(r'\s+','',x['text']))
  d=[x for x in d if x['len']>=600]
  if len(d)<4:continue
  rnd.shuffle(d);blogs.append({'blog':k,'docs':d[:12]})
rnd.shuffle(blogs);n_ok=len(blogs);blogs=blogs[:3000]   # 乱数で並べた先頭3000ブログを使う(開発用と検証用に1500ずつ)
for i,b in enumerate(blogs):b['half']='dev' if i%2==0 else 'test'
json.dump(blogs,open(os.path.join(OUT,'blogs.json'),'w'),ensure_ascii=False)
print(json.dumps({'文書':n_all,'ブログの文書':n_key,'600字以上':n_len,'句点等で終わる行が6割以上':n_end,'ブログ数':len(by),'除いた定型の行':n_boiler,'600字以上が4件以上のブログ':n_ok,'使ったブログ':len(blogs),'文書数':sum(len(b['docs']) for b in blogs),
 'サービス別':collections.Counter(re.sub(r'^[^.]*\.|/.*$','',b['blog']) for b in blogs).most_common()},ensure_ascii=False))
