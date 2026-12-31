"""Rebuild KinoTix's small offline word-embedding dictionary, CPU only.

Usage: python build.py PATH_TO_VERIFIED_MODEL_DIRECTORY
The directory must contain tokenizer.json and model_qint8_arm64.onnx from
sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2 at revision
e8f8c211226b894fcb81acc59f3b34ba3efd5f42 (Apache-2.0). No private inputs.
"""
import json, re, sys, unicodedata
from pathlib import Path
import numpy as np
import onnxruntime as ort
from tokenizers import Tokenizer
here=Path(__file__).resolve().parent
base=Path(sys.argv[1])
def key(s):
    return re.sub('[^a-z0-9]','',unicodedata.normalize('NFD',s.lower().replace('ß','ss')))
vocab={key(w):w for w in (here/'vokabular.txt').read_text().split() if len(key(w))>=2}
texts=sorted(vocab)
tok=Tokenizer.from_file(str(base/'tokenizer.json'))
tok.enable_padding(pad_id=1,pad_token='<pad>')
opts=ort.SessionOptions()
opts.intra_op_num_threads=3
sess=ort.InferenceSession(str(base/'model_qint8_arm64.onnx'),opts,providers=['CPUExecutionProvider'])
def project(words):
    batch=tok.encode_batch(words)
    inputs={name:np.array([getattr(t,attr) for t in batch],dtype='int64') for name,attr in [('input_ids','ids'),('attention_mask','attention_mask'),('token_type_ids','type_ids')]}
    mask=inputs['attention_mask'][:,:,None]
    return (sess.run(None,inputs)[0]*mask).sum(axis=1)/mask.sum(axis=1)
def unit(x):
    return x/np.maximum(np.linalg.norm(x,axis=1,keepdims=True),1e-6)
features=unit(np.concatenate([project([vocab[k] for k in texts[i:i+32]]) for i in range(0,len(texts),32)],axis=0))
# Principal components keep semantic proximity without shipping model weights.
features-=features.mean(axis=0)
values,axes=np.linalg.eigh(features.T@features)
axes=axes[:,-64:][:,::-1]
axes*=np.sign(axes[np.abs(axes).argmax(axis=0),np.arange(64)])
vectors=np.rint(unit(features@axes)*127).astype(int)
result={'version':1,'dimensions':64,'vectors':dict(zip(texts,vectors.tolist()))}
(here.parent.parent/'app'/'film-model.json').write_text(json.dumps(result,ensure_ascii=False,separators=(',',':'))+'\n')
for word in ['weltall','zeitreisen','gruselig','lustig','magisch','romantisch','spannend']:
    score=vectors@vectors[texts.index(word)]
    print(word,[texts[k] for k in np.argsort(-score)[1:7]])
print(len(texts),'vectors',float(values[-64:].sum()/values.sum()))
