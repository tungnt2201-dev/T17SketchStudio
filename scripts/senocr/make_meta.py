# senocr.json for the app: prompt token ids, image token, eos and the id -> piece table for decoding
# (BPE with byte fallback: "▁" is a space, "<0xXX>" pieces are UTF-8 bytes; special tokens decode to nothing).
#   python make_meta.py tokenizer.json preprocessor_config.json out.json
import json, sys
from tokenizers import Tokenizer
tj, pp, out = sys.argv[1:4]
tk = Tokenizer.from_file(tj); t = json.load(open(tj)); P = json.load(open(pp))
n = max(max(t['model']['vocab'].values()), max(a['id'] for a in t['added_tokens'])) + 1
pieces = [''] * n
for k, v in t['model']['vocab'].items(): pieces[v] = k
special = sorted(a['id'] for a in t['added_tokens'] if a.get('special'))
for a in t['added_tokens']:
    if not a.get('special'): pieces[a['id']] = a['content']
enc = lambda s: tk.encode(s, add_special_tokens=False).ids
meta = dict(format='t17.senocr/1', pre=enc('<|begin_of_sentence|>User: <|IMAGE_START|>'), post=enc('<|IMAGE_END|>OCR:\nAssistant:\n'),
            image_token=100295, eos=2, layers=18, kv_heads=2, head_dim=128, hidden=1024, patch=P['patch_size'], merge=P['merge_size'],
            min_pixels=P['min_pixels'], max_pixels=P['max_pixels'], mean=P['image_mean'], std=P['image_std'], special=special, pieces=pieces)
json.dump(meta, open(out, 'w'), ensure_ascii=False, separators=(',', ':')); print('pieces', n, 'special', len(special))
