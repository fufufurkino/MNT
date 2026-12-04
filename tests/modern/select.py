# ABEJA CC-JA の一部から、現代文コーパスに使う文書を選ぶ。
# 実行: python3 tests/modern/select.py <jsonl のフォルダ>
# 出力: .cache/modern/docs.jsonl(本文を含むため、リポジトリには置かない)と、選び方の集計(標準出力)
import os,sys,json,glob,re,random,collections
from urllib.parse import urlparse
SRC=sys.argv[1];OUT=os.path.join(os.path.dirname(os.path.abspath(__file__)),'..','..','.cache','modern')
os.makedirs(OUT,exist_ok=True)
END=re.compile(r'[。！？!?」』）)]$')
files=sorted(glob.glob(os.path.join(SRC,'*.jsonl')))
n_all=n_len=n_end=0;by_host=collections.defaultdict(list)
for f in files:
  with open(f,encoding='utf-8',errors='replace') as fh:
    for line in fh:
      try:j=json.loads(line)
      except Exception:continue   # 先頭200MBで切ったため、最後の行は途中で切れている
      n_all+=1;c=j.get('content') or '';url=j.get('url') or ''
      L=[l.strip() for l in c.split('\n')];L=[l for l in L if l and not l.startswith('#')]   # 見出し(##)の行は除く
      body='\n'.join(L);n=len(re.sub(r'\s+','',body))
      if n<1000:continue
      n_len+=1
      tot=sum(len(l) for l in L);ok=sum(len(l) for l in L if END.search(l))
      if tot==0 or ok/tot<0.6:continue
      n_end+=1;by_host[urlparse(url).netloc.lower()].append({'url':url,'file':os.path.basename(f),'text':body,'len':n})
rnd=random.Random(20261203);keep=[]
for h in sorted(by_host):
  d=by_host[h];rnd.shuffle(d);keep+=d[:2]                    # 1つのホストから2件まで
rnd.shuffle(keep)
with open(os.path.join(OUT,'docs.jsonl'),'w') as w:
  for i,d in enumerate(keep):d['i']=i;d['half']='build' if i%2==0 else 'check';w.write(json.dumps(d,ensure_ascii=False)+'\n')
print(json.dumps({'files':[os.path.basename(f) for f in files],'文書':n_all,'1000字以上':n_len,'句点等で終わる行が6割以上':n_end,'ホスト数':len(by_host),'ホストあたり2件まで':len(keep),
 '600字以上':sum(d['len']>=600 for d in keep),'1200字以上':sum(d['len']>=1200 for d in keep),'3000字以上':sum(d['len']>=3000 for d in keep),'6000字以上':sum(d['len']>=6000 for d in keep)},ensure_ascii=False))
