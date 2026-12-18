"""核对磨耳朵音频是否齐全（音频来源：项目自带的原版固定童声 MP3 文件）。

- 原版 100 篇 listen/audio/NN.mp3 是现成的固定音频文件，不是实时 TTS 合成，
  也不是运行时由浏览器语音生成；本脚本**绝不覆盖、绝不重新生成**它们。
- 默认行为：只检查每篇绘本是否已有对应的固定音频文件，缺失则列出清单提示补齐。
- 只有显式传入 --tts 且设置环境变量 ELSA_TTS_VOICE 时，才用 edge-tts 补生成
  （仅用于你确认要采用 TTS 音色的新增绘本；音色由你自己指定，脚本不预设）。

用法：
    python tools/gen_audio.py            # 只核对，不写任何音频
    python tools/gen_audio.py --tts      # 显式补齐（需 ELSA_TTS_VOICE）
"""
import asyncio, json, os, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'listen', 'audio')
articles = json.load(open(os.path.join(ROOT, 'tools', 'listen_articles.json'), encoding='utf-8'))


def audio_path(n):
    return os.path.join(OUT, f"{n:02d}.mp3")


def check():
    missing = []
    for a in articles:
        p = audio_path(a['n'])
        if not (os.path.exists(p) and os.path.getsize(p) > 1000):
            missing.append((a['n'], p))
    total = len(articles)
    print(f"固定音频核对：{total - len(missing)}/{total} 篇已有 listen/audio/NN.mp3")
    if missing:
        print("缺少固定音频文件（请自行放入对应 MP3，脚本不会自动生成）：")
        for n, p in missing:
            print(f"  #{n:02d} -> {p}")
        return 1
    print("全部齐全，未改动任何音频文件。")
    return 0


async def gen_tts(voice):
    import edge_tts
    sem = asyncio.Semaphore(4)
    lock = asyncio.Lock()
    done = [0]

    async def gen(a):
        n = a['n']
        out = audio_path(n)
        if os.path.exists(out) and os.path.getsize(out) > 1000:
            return True
        async with sem:
            for attempt in range(3):
                try:
                    await edge_tts.Communicate(a['en'], voice).save(out)
                    async with lock:
                        done[0] += 1
                        print(f"[{done[0]}] #{n} generated ({voice})", flush=True)
                    return True
                except Exception as e:
                    print(f"#{n} attempt {attempt + 1} failed: {e}", flush=True)
                    await asyncio.sleep(2 + attempt * 3)
            return False

    results = await asyncio.gather(*[gen(a) for a in articles])
    print(f"DONE {sum(1 for r in results if r)}/{len(articles)} ({voice})", flush=True)
    return 0 if all(results) else 1


if '--tts' in sys.argv:
    voice = os.environ.get('ELSA_TTS_VOICE', '').strip()
    if not voice:
        print('使用 --tts 前请设置环境变量 ELSA_TTS_VOICE 指定音色；默认只用固定音频文件。')
        sys.exit(2)
    sys.exit(asyncio.run(gen_tts(voice)))
sys.exit(check())
