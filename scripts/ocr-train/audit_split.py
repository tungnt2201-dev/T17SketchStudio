#!/usr/bin/env python3
"""Audit a handwriting OCR dataset (folder with manifest.csv, images/, labels/) and split it 80/10/10.

  python scripts/ocr-train/audit_split.py --data .cache/t17ocr50k/T17_OCR_50K --out .cache/t17ocr50k/splits \
         --report docs/OCR50K_AUDIT.md --split-list bench/ocr50k/split.csv

Checks: image <-> TXT <-> manifest agreement, UTF-8, NFC (reported, never rewritten), empty labels, exact (SHA-256)
and near-duplicate images (difference hash), text length / image size / diacritic statistics, unusual labels.
Split (seed 42): the source has no writer ids, so a writer-independent split is impossible; instead every group of
samples that share the same text OR look the same (near-duplicate images) goes to one split only, so no image, no
near-copy and no word is in two splits (the test set measures words the model never saw). Labels are never edited.
"""
import argparse, csv, collections, hashlib, json, os, random, sys, unicodedata
from PIL import Image

TONE = {'\u0300': 'huyền', '\u0301': 'sắc', '\u0303': 'ngã', '\u0309': 'hỏi', '\u0323': 'nặng'}
HAT = {'\u0302', '\u0306', '\u031b'}


def dhash(path, w=17, h=8):
    im = Image.open(path).convert('L').resize((w, h), Image.BILINEAR)
    p = list(im.getdata()); bits = 0
    for y in range(h):
        for x in range(w - 1):
            bits = bits << 1 | (p[y * w + x] > p[y * w + x + 1])
    return bits


class DSU:
    def __init__(s, n): s.p = list(range(n))
    def f(s, a):
        while s.p[a] != a: s.p[a] = s.p[s.p[a]]; a = s.p[a]
        return a
    def u(s, a, b): s.p[s.f(a)] = s.f(b)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--data', required=True); ap.add_argument('--out', required=True)
    ap.add_argument('--seed', type=int, default=42); ap.add_argument('--near', type=int, default=4, help='max Hamming distance of near-duplicates (of 128 bits)')
    ap.add_argument('--report'); ap.add_argument('--split-list')
    a = ap.parse_args()
    D = a.data
    rows = list(csv.DictReader(open(os.path.join(D, 'manifest.csv'), encoding='utf-8-sig')))
    issues = collections.defaultdict(list); stats = {}
    imgs = set(os.listdir(os.path.join(D, 'images'))); labs = set(os.listdir(os.path.join(D, 'labels')))
    stats['manifest_rows'] = len(rows); stats['image_files'] = len(imgs); stats['label_files'] = len(labs)
    stats['orphan_images'] = len(imgs - {os.path.basename(r['image']) for r in rows}); stats['orphan_labels'] = len(labs - {os.path.basename(r['label']) for r in rows})
    ok = []; sizes = []; hashes = []
    for i, r in enumerate(rows):
        ip, lp = os.path.join(D, r['image']), os.path.join(D, r['label'])
        try: raw = open(lp, 'rb').read(); t = raw.decode('utf-8')
        except FileNotFoundError: issues['label file missing'].append(r['id']); continue
        except UnicodeDecodeError: issues['label not UTF-8'].append(r['id']); continue
        t = t.rstrip('\r\n')
        if t.startswith('\ufeff'): issues['label has BOM'].append(r['id'])
        if t != r['text']: issues['label file differs from manifest'].append(r['id'])
        if not t.strip(): issues['empty label'].append(r['id']); continue
        if unicodedata.normalize('NFC', t) != t: issues['label not NFC (normalised for training only)'].append(r['id'])
        if t != t.strip() or '  ' in t: issues['extra spaces'].append(r['id'])
        try:
            b = open(ip, 'rb').read()
            if hashlib.sha256(b).hexdigest() != r['sha256']: issues['image SHA-256 differs from manifest'].append(r['id'])
            im = Image.open(ip); im.verify(); im = Image.open(ip); W, H = im.size
        except Exception: issues['image missing or unreadable'].append(r['id']); continue
        if W < 8 or H < 8: issues['image smaller than 8 px'].append(r['id']); continue
        ok.append(dict(r, text=unicodedata.normalize('NFC', t), w=W, h=H)); sizes.append((W, H)); hashes.append(dhash(ip))
        if i % 10000 == 9999: print('checked', i + 1, file=sys.stderr)
    n = len(ok)
    # exact duplicates
    by_sha = collections.defaultdict(list)
    for k, r in enumerate(ok): by_sha[r['sha256']].append(k)
    stats['exact_duplicate_groups'] = sum(1 for v in by_sha.values() if len(v) > 1)
    # near duplicates: LSH on 8 bands of 16 bits, then exact Hamming check
    dsu = DSU(n); near_pairs = 0; near_conflict = 0
    for v in by_sha.values():
        for k in v[1:]: dsu.u(v[0], k)
    for band in range(8):
        buckets = collections.defaultdict(list)
        for k, hv in enumerate(hashes): buckets[(hv >> (band * 16)) & 0xFFFF].append(k)
        for v in buckets.values():
            if len(v) < 2 or len(v) > 400: continue
            for x in range(len(v)):
                for y in range(x + 1, len(v)):
                    if bin(hashes[v[x]] ^ hashes[v[y]]).count('1') <= a.near and dsu.f(v[x]) != dsu.f(v[y]):
                        near_pairs += 1; dsu.u(v[x], v[y])
                        if ok[v[x]]['text'] != ok[v[y]]['text']: near_conflict += 1
    stats['near_duplicate_pairs_merged'] = near_pairs; stats['near_duplicates_with_different_text'] = near_conflict
    # same text -> same group
    by_text = {}
    for k, r in enumerate(ok):
        if r['text'] in by_text: dsu.u(k, by_text[r['text']])
        else: by_text[r['text']] = k
    groups = collections.defaultdict(list)
    for k in range(n): groups[dsu.f(k)].append(k)
    G = sorted(groups.values(), key=lambda g: min(ok[k]['id'] for k in g))
    random.Random(a.seed).shuffle(G)
    split = {}; target = {'train': .8, 'val': .1, 'test': .1}; count = collections.Counter()
    for g in G:  # greedy fill keeps the 80/10/10 ratio on samples, groups stay whole
        s = min(target, key=lambda s: count[s] / n - target[s])
        for k in g: split[k] = s
        count[s] += len(g)
    # statistics
    L = [len(r['text']) for r in ok]; marks = collections.Counter(); hatc = 0; dia = 0
    for r in ok:
        for ch in r['text']:
            d = unicodedata.normalize('NFD', ch)
            if len(d) > 1 or ch in 'đĐ': dia += 1
            for m in d[1:]:
                if m in TONE: marks[TONE[m]] += 1
                if m in HAT: hatc += 1
            if ch in 'đĐ': hatc += 1
    unusual = [r for r in ok if len(r['text']) == 1 or any(not (c.isalpha() or c in "-' ") for c in r['text'])]
    upper = sum(1 for r in ok if r['text'].isupper()); charset = sorted(set(''.join(r['text'] for r in ok)))
    pc = lambda arr, q: sorted(arr)[int(q * (len(arr) - 1))]
    stats.update(usable=n, length_chars={'min': min(L), 'p50': pc(L, .5), 'p95': pc(L, .95), 'max': max(L)},
                 width={'min': min(w for w, _ in sizes), 'p50': pc([w for w, _ in sizes], .5), 'max': max(w for w, _ in sizes)},
                 height={'min': min(h for _, h in sizes), 'p50': pc([h for _, h in sizes], .5), 'max': max(h for _, h in sizes)},
                 distinct_texts=len(by_text), samples_with_diacritics=sum(1 for r in ok if any(len(unicodedata.normalize('NFD', c)) > 1 or c in 'đĐ' for c in r['text'])),
                 letters_with_marks=dia, tone_marks=dict(marks), hat_marks=hatc, all_caps=upper, unusual_labels=len(unusual), charset=''.join(charset),
                 groups=len(G), split_counts=dict(count), seed=a.seed, issues={k: len(v) for k, v in issues.items()})
    os.makedirs(a.out, exist_ok=True)
    for s in ('train', 'val', 'test'):
        with open(os.path.join(a.out, s + '.csv'), 'w', encoding='utf-8', newline='') as f:
            wr = csv.writer(f); wr.writerow(['id', 'image', 'text', 'sha256', 'width', 'height'])
            for k in sorted((k for k in range(n) if split[k] == s), key=lambda k: ok[k]['id']):
                r = ok[k]; wr.writerow([r['id'], r['image'], r['text'], r['sha256'], r['w'], r['h']])
    # leakage check: nothing shared between splits
    sets = {s: {ok[k]['text'] for k in range(n) if split[k] == s} for s in target}
    shas = {s: {ok[k]['sha256'] for k in range(n) if split[k] == s} for s in target}
    stats['leak_text'] = {f'{x}-{y}': len(sets[x] & sets[y]) for x, y in (('train', 'val'), ('train', 'test'), ('val', 'test'))}
    stats['leak_sha'] = {f'{x}-{y}': len(shas[x] & shas[y]) for x, y in (('train', 'val'), ('train', 'test'), ('val', 'test'))}
    json.dump({'stats': stats, 'issues': issues, 'unusual_examples': [r['text'] for r in unusual[:60]]}, open(os.path.join(a.out, 'audit.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    if a.split_list:
        os.makedirs(os.path.dirname(a.split_list), exist_ok=True)
        with open(a.split_list, 'w', encoding='utf-8', newline='') as f:
            f.write('id,split\n'); f.writelines(f"{ok[k]['id']},{split[k]}\n" for k in sorted(range(n), key=lambda k: ok[k]['id']))
    if a.report: open(a.report, 'w', encoding='utf-8').write(report(stats, issues, unusual))
    print(json.dumps({k: stats[k] for k in ('usable', 'split_counts', 'leak_text', 'leak_sha', 'issues', 'near_duplicate_pairs_merged')}, ensure_ascii=False))


def report(s, issues, unusual):
    t = ['# Audit bộ T17_OCR_50K (HAT2023)', '', 'Tạo bởi `scripts/ocr-train/audit_split.py` (seed ' + str(s['seed']) + '). Nhãn không bị sửa; chỉ chuẩn hóa NFC khi huấn luyện.', '',
         '| Mục | Giá trị |', '|---|---|',
         f"| Dòng manifest / ảnh / nhãn | {s['manifest_rows']} / {s['image_files']} / {s['label_files']} |",
         f"| Ảnh hoặc nhãn thừa (không có trong manifest) | {s['orphan_images']} / {s['orphan_labels']} |",
         f"| Mẫu dùng được | {s['usable']} |",
         f"| Độ dài nhãn (ký tự) min / trung vị / p95 / max | {s['length_chars']['min']} / {s['length_chars']['p50']} / {s['length_chars']['p95']} / {s['length_chars']['max']} |",
         f"| Rộng ảnh min / trung vị / max (px) | {s['width']['min']} / {s['width']['p50']} / {s['width']['max']} |",
         f"| Cao ảnh min / trung vị / max (px) | {s['height']['min']} / {s['height']['p50']} / {s['height']['max']} |",
         f"| Số chữ (nhãn) khác nhau | {s['distinct_texts']} |",
         f"| Mẫu có dấu tiếng Việt | {s['samples_with_diacritics']} |",
         f"| Dấu thanh | " + ', '.join(f'{k} {v}' for k, v in sorted(s['tone_marks'].items())) + f" · dấu mũ/móc/đ {s['hat_marks']} |",
         f"| Nhãn VIẾT HOA toàn bộ | {s['all_caps']} |",
         f"| Ảnh trùng hệt (SHA-256) | {s['exact_duplicate_groups']} nhóm |",
         f"| Cặp ảnh gần trùng (dHash ≤ 4/128 bit) | {s['near_duplicate_pairs_merged']} (khác nhãn: {s['near_duplicates_with_different_text']}) |",
         f"| Nhãn bất thường (1 ký tự hoặc có ký tự không phải chữ) | {s['unusual_labels']} |",
         '', '## Lỗi phát hiện', '']
    t += [f'- {k}: {len(v)}' for k, v in issues.items()] or ['- Không có.']
    t += ['', '## Chia tập', '', 'Nguồn không có mã người viết nên **không thể chia theo người viết**. Thay vào đó: các mẫu cùng chữ hoặc gần trùng ảnh gộp thành một nhóm, mỗi nhóm chỉ vào một tập. Vì vậy tập test chỉ gồm những **từ model chưa từng thấy** khi huấn luyện (khó hơn chia ngẫu nhiên).', '',
          '| Tập | Mẫu |', '|---|---|'] + [f'| {k} | {v} |' for k, v in s['split_counts'].items()]
    t += ['', f"Kiểm tra rò rỉ: chữ chung giữa các tập {s['leak_text']}, ảnh chung {s['leak_sha']}.", '', 'Bảng ký tự (' + str(len(s['charset'])) + '): `' + s['charset'] + '`', '']
    return '\n'.join(t) + '\n'


if __name__ == '__main__':
    main()
