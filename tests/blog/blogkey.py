import re
from urllib.parse import urlparse
# ブログを1人の書き手として区別する鍵。サブドメインか、パスの最初の部分が書き手ごとに分かれるサービスだけを使う
SUB=('.hatenablog.com','.hatenablog.jp','.hateblo.jp','.hatenadiary.jp','.hatenadiary.com','.hatenadiary.org','.blog.fc2.com','.blog.jp','.exblog.jp','.seesaa.net','.livedoor.blog','.jugem.jp')
PATH={'ameblo.jp','blog.goo.ne.jp','note.com'}
def key(url):
  u=urlparse(url);h=u.netloc.lower().split(':')[0];p=[x for x in u.path.split('/') if x]
  for s in SUB:
    if h.endswith(s)and h.count('.')>=s.count('.'):
      sub=h[:-len(s)]
      if sub and sub not in('www','blog'):return h
  if h in PATH and p:return h+'/'+p[0]
  m=re.match(r'^blog\d*\.fc2\.com$',h)
  if m and p:return h+'/'+p[0]
  return None
