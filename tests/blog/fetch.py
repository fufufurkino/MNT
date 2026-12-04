# ABEJA CC-JA(公開の S3 の ppi_filtered/passed_common_crawl_<番号>.jsonl)の一部を読み、ブログの文書だけを残す。
# 実行: python3 tests/blog/fetch.py <ファイル番号> <開始バイト> <バイト数>
# 出力: .cache/blog/raw/cc<番号>_<開始>.jsonl(本文を含むため、リポジトリには置かない)
import os,sys,json,urllib.request,re
sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
from blogkey import key
no,start,size=sys.argv[1],int(sys.argv[2]),int(sys.argv[3])
OUT=os.path.join(os.path.dirname(os.path.abspath(__file__)),'..','..','.cache','blog','raw');os.makedirs(OUT,exist_ok=True)
req=urllib.request.Request(f'https://abeja-cc-ja.s3.amazonaws.com/ppi_filtered/passed_common_crawl_{no}.jsonl',headers={'Range':f'bytes={start}-{start+size-1}'})
n=k=0;first=start>0
with urllib.request.urlopen(req,timeout=120) as r,open(os.path.join(OUT,f'cc{no}_{start}.jsonl'),'w') as w:
  for line in r:
    if first:first=False;continue      # 範囲の先頭は行の途中から始まるので読み飛ばす
    try:j=json.loads(line)
    except Exception:continue          # 範囲の最後の行は途中で切れている
    n+=1
    if key(j.get('url') or ''):k+=1;w.write(json.dumps({'url':j['url'],'content':j.get('content','')},ensure_ascii=False)+'\n')
print(no,start,n,k)
