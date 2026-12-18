"""为新增绘本（101+）生成逐句时间轴 -> tools/new_timing.json。

沿用与原版 100 篇完全相同的 Ana 童声 en-US-AnaNeural：
根据 edge-tts WordBoundary 的词级 offset/duration 汇总出每句 [start, end]（秒），
输出格式与 js/data-listen-timing.js 的 LISTEN_TIMING 一致；原版 100 篇时间轴不改。
"""
import asyncio, json, os, re
import edge_tts

VOICE = 'en-US-AnaNeural'
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
articles = json.load(open(os.path.join(ROOT, 'tools', 'listen_articles.json'), encoding='utf-8'))
new_only = [a for a in articles if a['n'] > 100]
merge = json.load(open(os.path.join(ROOT, 'tools', 'listen_merge.json'), encoding='utf-8')) if os.path.exists(os.path.join(ROOT, 'tools', 'listen_merge.json')) else {}

def sents(en, n):
    arr = [s.strip() for s in re.findall(r'[^.!?]+[.!?]*', en) if len(s.strip()) > 1]
    m = merge.get(str(n))
    if m:
        i, j = m
        arr = arr[:i] + [' '.join(arr[i:j + 1])] + arr[j + 1:]
    return arr

async def timing(a):
    words = []
    async for chunk in edge_tts.Communicate(a['en'], VOICE).stream():
        if chunk['type'] == 'WordBoundary':
            words.append((chunk['offset'] / 1e7, chunk['duration'] / 1e7, chunk['text']))
    expected = sents(a['en'], a['n'])
    groups, cur = [], []
    for w in words:
        cur.append(w)
        if re.search(r'[.!?]["\')]?$', w[2]):
            groups.append(cur)
            cur = []
    if cur:
        groups.append(cur)
    if len(groups) != len(expected):
        # 词边界分句与正则分句不一致时，按句长比例切分总时长，保证逐句 1:1
        total = (words[-1][0] + words[-1][1]) if words else 48.0
        lens = [max(6, len(s)) for s in expected]
        acc, out = 0.0, []
        for L in lens:
            st = acc / sum(lens) * total
            acc += L
            out.append([round(st, 2), round(acc / sum(lens) * total, 2)])
        return out
    return [[round(g[0][0], 2), round(g[-1][0] + g[-1][1], 2)] for g in groups]

async def main():
    if not new_only:
        print('no new books (>100), original timing untouched')
        return
    res = {}
    for a in new_only:
        res[str(a['n'])] = await timing(a)
        print(f"#{a['n']} {a['title']}: {len(res[str(a['n'])])} sentences ({VOICE})", flush=True)
    out = os.path.join(ROOT, 'tools', 'new_timing.json')
    json.dump(res, open(out, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    print('wrote', out)

asyncio.run(main())
