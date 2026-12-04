# 話題の近いブログを求める(別の書き手の組を、話題の近いブログから選ぶため)。
# ブログごとに、文書を合わせた本文から漢字2字以上・カタカナ2字以上の連なりを語として取り出し、TF-IDF(2ブログ以上に出て、2割未満のブログにしか出ない語)にする。
# 全ブログの平均を引いてから余弦類似度を求め、高い順に20ブログを、同じ側(開発用・検証用)から選ぶ。
# 実行: python3 tests/blog/topic.py  出力: .cache/blog/near.json({ブログ: [話題の近いブログ, ...]})
import os,json,re,numpy as np,collections,zlib
D=os.path.join(os.path.dirname(os.path.abspath(__file__)),'..','..','.cache','blog')
B=json.load(open(os.path.join(D,'blogs.json')));DIM=1<<15
W=re.compile(r'[一-龥々]{2,}|[ァ-ヺー]{2,}')
def vec(b):return collections.Counter(W.findall(''.join(d['text'] for d in b['docs'])))
V=[vec(b) for b in B];df=collections.Counter(k for v in V for k in v);N=len(B)
V=[{k:c for k,c in v.items() if 2<=df[k]<0.2*N} for v in V]
M=np.zeros((N,DIM),dtype=np.float32)
for i,v in enumerate(V):
  for k,c in v.items():M[i,zlib.crc32(k.encode())%DIM]+=(1+np.log(c))*np.log(N/df[k])
M/=np.linalg.norm(M,axis=1,keepdims=True)+1e-9
M-=M.mean(axis=0,keepdims=True);M/=np.linalg.norm(M,axis=1,keepdims=True)+1e-9
out={}
for half in('dev','test'):
  I=[i for i,b in enumerate(B) if b['half']==half];S=M[I]@M[I].T;np.fill_diagonal(S,-1)
  for r,i in enumerate(I):out[B[i]['blog']]=[B[I[j]]['blog'] for j in np.argsort(-S[r])[:20]]
json.dump(out,open(os.path.join(D,'near.json'),'w'),ensure_ascii=False)
import collections as C;h=C.Counter(y for v in out.values() for y in v[:5]);print('最も多く選ばれたブログの回数',h.most_common(3))
