"""煙火的發射、爆炸、遠處煙火音效：用 Freesound 上 CC0 的真實錄音剪接（來源與授權見 assets/audio/來源.md）。
重做：python tools/audio/make_firework.py <放原始錄音的資料夾，檔名是 Freesound 編號.mp3> <暫存資料夾>（要有 ffmpeg、numpy、scipy）"""
import os, subprocess, sys
import numpy as np
from scipy.io import wavfile
from scipy.signal import butter, sosfilt

SR = 44100
src, tmp = sys.argv[1], sys.argv[2]
dst = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'assets', 'audio')


def loud(x, w=.1):
    """最大聲的 0.1 秒有多大聲"""
    n = int(w * SR)
    return np.sqrt(np.convolve(x ** 2, np.ones(n) / n).max())


def cut(i, a, n, fade, pitch=1.0, low=35, high=15000, attack=.001):
    """從第 a 秒取 n 秒（播出來的長度），音量拉到一樣；pitch 小於 1 會變低、變慢"""
    b = subprocess.run(['ffmpeg', '-v', 'error', '-i', os.path.join(src, f'{i}.mp3'), '-ac', '1', '-af', f'aresample=48000,asetrate={int(48000 * pitch)},aresample={SR}', '-f', 'f32le', '-'], capture_output=True, check=True).stdout
    x = np.frombuffer(b, 'f4').astype('f8')
    x = sosfilt(butter(2, [low, high], 'band', fs=SR, output='sos'), x)
    s = int(a / pitch * SR)
    x = x[s:s + int(n * SR)].copy()
    assert len(x) > n * SR * .95, f'{i} 不夠長'
    t = np.arange(len(x)) / SR
    x *= np.minimum(1, t / attack) * np.clip((len(x) / SR - t) / fade, 0, 1) ** 1.5
    return x / loud(x)


def mix(*parts):
    """每一份是（聲音, 音量, 晚幾秒）"""
    out = np.zeros(max(len(x) + int(d * SR) for x, _, d in parts))
    for x, v, d in parts:
        s = int(d * SR)
        out[s:s + len(x)] += x * v
    return out


BAND = [20, 150, 500, 2000, 6000, 14000]


def shape(x, want, most=16, sec=.35):
    """調音色：讓五個頻段（<150、150～500、500～2k、2k～6k、6k～14k）的比例變成 want（dB），每段最多調 most dB"""
    P = abs(np.fft.rfft(x[:int(sec * SR)], SR)) ** 2
    f = np.fft.rfftfreq(SR, 1 / SR)
    have = np.array([10 * np.log10(P[(f >= a) & (f < b)].sum() + 1e-12) for a, b in zip(BAND, BAND[1:])])
    g = np.array(want) - have
    g = np.clip(g - np.median(g), -most, most)
    mid = [70, 280, 1000, 3500, 9000]
    F = np.fft.rfftfreq(len(x), 1 / SR)
    y = np.fft.irfft(np.fft.rfft(x) * 10 ** (np.interp(np.log(F + 1), np.log(mid), g) / 20), len(x))
    y[:int(.001 * SR)] *= np.linspace(0, 1, int(.001 * SR))
    return y / loud(y)


def carve(x, *pts):
    """照指定的大小變化重新塑形。pts 是（秒, dB）；原本太快消失的餘音最多拉高 26 dB"""
    n = int(.025 * SR)
    e = 20 * np.log10(np.sqrt(np.convolve(x ** 2, np.ones(n) / n, 'same')) + 1e-6)
    g = np.interp(np.arange(len(x)) / SR, *zip(*pts)) - e
    g = np.convolve(np.minimum(g, 26), np.ones(n) / n, 'same')
    return x * 10 ** (g / 20)


def dim(x, db=15, t=.08):
    """真的爆炸是高音先散掉：2 kHz 以上在開頭 t 秒內降 db，開頭的「啪」才會突出，也把位置讓給後面的散花"""
    hi = sosfilt(butter(2, 2000, 'high', fs=SR, output='sos'), x)
    k = np.interp(np.arange(len(x)) / SR, [0, .02, t], [0, 0, 1])
    return x - hi * k * (1 - 10 ** (-db / 20))


def snap(x, p=1.3):
    """讓一顆一顆的劈啪更分明：比周圍突然大聲的地方再放大，中間的沙沙聲壓低"""
    e = lambda w: np.sqrt(np.convolve(x ** 2, np.ones(int(w * SR)) / int(w * SR), 'same')) + 1e-4
    return x * np.clip(e(.002) / e(.06), .1, 4) ** p


def soft(x, drive):
    """柔和飽和：drive 越大越滿"""
    return np.tanh(x / np.percentile(abs(x[:int(.3 * SR)]), 95) * drive)


def crack(i, a, pitch=1.0, n=.07):
    """爆開最前面那一下「啪！」：只取幾十毫秒、1.2 kHz 以上，最後疊上去，不經過飽和"""
    x = cut(i, a, n, n * .3, pitch, low=1200, high=16000, attack=.0003)
    x = carve(x, (0, 0), (.012, 0), (.03, -12), (n, -40))
    x = np.tanh(x * 1.6)   # 錄音裡的尖峰只有 1～2 毫秒，太短聽不出來；撐滿 12 毫秒才有「啪」
    return x / abs(x).max()


def save(name, x, rate='96k', top=.94):
    """尖峰壓圓後拉到最高點 top"""
    x = x / np.percentile(abs(x), 99.97) * top
    x = np.where(abs(x) > .7, np.sign(x) * (.7 + (top - .7) * np.tanh((abs(x) - .7) / (top - .7))), x)
    n = int(.03 * SR); x[-n:] *= np.linspace(1, 0, n)
    p, o = os.path.join(tmp, name + '.wav'), os.path.join(dst, name + '.mp3')
    wavfile.write(p, SR, (x * 32767).astype('i2'))
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', p, '-map_metadata', '-1', '-c:a', 'libmp3lame', '-b:a', rate, '-ac', '1', o], check=True)
    r = lambda a, b: 20 * np.log10(np.sqrt((x[int(a * SR):int(b * SR)] ** 2).mean()) + 1e-6)
    print(f'{name}: {len(x) / SR:.2f} 秒，{os.path.getsize(o)} 位元組，RMS：0～30 毫秒 {r(0, .03):.1f}、30～150 {r(.03, .15):.1f}、150～400 {r(.15, .4):.1f}、0.4～0.8 秒 {r(.4, .8):.1f} dB')


def scatter(at, second, fade=.55, n=1.0):
    """散花的劈啪聲（嘩啦嘩啦）：一串鞭炮的連續劈啪打底，疊煙火散花，全部調高、播快，顆粒才會又細又密"""
    t = np.arange(int(n * SR)) / SR
    a = cut(376656, at, n, .2, 2.0, low=1200, high=17000, attack=.004)
    b = mix((cut(588198, 1.3, .5, .2, 1.7, low=1200, high=17000, attack=.004), 1, 0), (cut(750682, .1, .5, .3, second, low=1200, high=17000, attack=.02), .8, .3))
    x = mix((a, .8, 0), (b, 1, 0))[:len(t)]
    x = snap(shape(x, [-60, -45, -6, -2.5, -4], sec=.8), 1.5)
    x *= np.clip((n - t[:len(x)]) / fade, 0, 1) ** 1.3
    return np.tanh(x / np.percentile(abs(x), 98.5) * 1.1)


def hiss(start, n, *pts):
    """嘶嘶聲：近距離的仙女棒（亮、有火花）疊引線燃燒，1.5 kHz 以下全部切掉"""
    x = mix((cut(102264, start, n, .1, low=1500, high=17000, attack=.004), 1, 0), (cut(372186, 1.2 + start % 1, n, .1, 1.25, low=1500, high=17000, attack=.004), .8, 0))
    x = sosfilt(butter(4, 1500, 'high', fs=SR, output='sos'), x)
    return np.tanh(carve(x, *pts) * 1.2)


# 全部比原本的錄音高 5～8 個半音（pitch 1.35～1.6），播得也比較快；180 Hz 以下切掉
BRIGHT = [-40, -17, -4.5, -3, -6]
NEAR = (0, -5), (.012, -4), (.03, 0), (.12, -2), (.22, -9), (.38, -24), (.5, -50)
body = lambda i, a, pitch, pts=NEAR, n=.5, want=BRIGHT: dim(soft(carve(shape(cut(i, a, n, .15, pitch, low=180, high=17000), want, sec=.2), *pts), 1.4), 7, .06)
save('sk_boom1', mix((body(212684, 0, 1.45), .9, .001), (crack(212684, 0, 1.4), 1, 0)))                                   # 很近、很脆的一聲
save('sk_boom2', mix((body(325668, 1.612, 1.55), .9, .001), (crack(325668, 1.612, 1.6), 1, 0)))                            # 炸開比較寬的一聲
save('sk_boom3', mix((body(336011, 0, 1.5), .9, .001), (crack(336011, 0, 1.6), 1, 0), (crack(212684, 0, 1.5), .7, .05)))   # 啪啪連著兩下
save('sk_big', mix((body(14742, 9.29, 1.35, ((0, -5), (.012, -3), (.03, 0), (.2, -1), (.32, -8), (.5, -24), (.65, -50)), .65, [-36, -13, -4, -3.5, -7]), .95, .001), (crack(212684, 0, 1.25, .09), 1, 0), (crack(336011, 0, 1.4), .8, .07)))   # 大顆：啪啪兩下、比較長，只比一般略低
for i, (at, second) in enumerate([(1.0, 1.35), (6.2, 1.5), (11.4, 1.25)], 1):
    save(f'sk_crackle{i}', scatter(at, second), '112k')                                                               # 散花
save('sk_throw', hiss(20.3, .5, (0, -14), (.1, -8), (.4, -2), (.5, -2)), top=.7)                                       # 點火：越來越大聲的嘶嘶，接到發射
save('sk_rocket', hiss(30.2, .42, (0, -2), (.02, 0), (.15, -2), (.3, -10), (.42, -30)), top=.8)                        # 發射：清亮的嘶一聲
FAR = (0, 0), (.08, -2), (.25, -8), (.5, -20), (.8, -50)
save('sky_boom1', mix((body(552699, .055, 1.45, FAR, .8), .8, .001), (crack(212684, 0, 1.3), .7, 0)))                    # 遠處：城市裡的回音
save('sky_boom2', mix((body(552403, 24.86, 1.5, FAR, .8), .8, .001), (crack(336011, 0, 1.4), .7, 0)))                    # 遠處：爆開
