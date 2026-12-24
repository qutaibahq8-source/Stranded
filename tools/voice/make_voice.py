"""Voices every line in web/js/voice/script.json and packs them for the game.

  python -m venv .venv && .venv/bin/pip install kokoro-onnx scipy soundfile      (ffmpeg must be on PATH)
  # model files (Apache-2.0): https://github.com/thewh1teagle/kokoro-onnx/releases/tag/model-files-v1.0
  .venv/bin/python tools/voice/make_voice.py --model <folder with the two model files> --work <cache folder>

A line whose recording exists in tools/voice/takes/<id>.wav (or .mp3/.m4a/.ogg/.flac) uses that recording instead of the
synthetic voice, so any line can be re-recorded by an actor or another service: drop the clean, unprocessed file in and
run again. The radio, headset and distance effects are added here either way.

Outputs: web/assets/voice/lines.json   {id: base64 mp3}
         web/js/voice/set.js           which set is in use, for the credits
         web/js/voice/durations.json   {id: seconds}, which the cutscenes use for timing
         tools/voice/packs/<set>.json  both of the above, so tools/voice/use.mjs can switch between sets
Options: --only id,id   --shard i/n (voice a part of the script)   --pack (only rebuild the outputs)
         --set elevenlabs (default: the takes, and Kokoro for any line without one) or --set kokoro (no takes at all)
"""
import argparse, base64, hashlib, json, re, subprocess, sys
from pathlib import Path
import numpy as np
from scipy.signal import butter, sosfilt, resample_poly

ROOT = Path(__file__).resolve().parents[2]
SR = 24000
rng = np.random.default_rng(472)

def band(x, lo=None, hi=None, order=4):
    if lo: x = sosfilt(butter(order, lo, 'highpass', fs=SR, output='sos'), x)
    if hi: x = sosfilt(butter(order, hi, 'lowpass', fs=SR, output='sos'), x)
    return x

def peak_eq(x, f, gain_db, q=1.0):
    A = 10 ** (gain_db / 40); w = 2 * np.pi * f / SR; a = np.sin(w) / (2 * q)
    b = np.array([1 + a * A, -2 * np.cos(w), 1 - a * A]); d = np.array([1 + a / A, -2 * np.cos(w), 1 - a / A])
    return sosfilt(np.r_[b / d[0], d / d[0]][None], x)

def compress(x, thr_db=-22, ratio=3.0, att=0.004, rel=0.12):
    env = np.abs(x); out = np.empty_like(env); e = 0.0
    ka, kr = np.exp(-1 / (att * SR)), np.exp(-1 / (rel * SR))
    for i, v in enumerate(env): e = (ka if v > e else kr) * e + (1 - (ka if v > e else kr)) * v; out[i] = e
    over = np.maximum(0, 20 * np.log10(out + 1e-6) - thr_db)
    return x * 10 ** (-over * (1 - 1 / ratio) / 20)

def active_rms(x):
    n = int(SR * 0.03); f = x[: len(x) // n * n].reshape(-1, n); r = np.sqrt((f ** 2).mean(1))
    return float(np.sqrt((r[r > r.max() * 0.12] ** 2).mean())) if len(r) else 1e-3

def level(x, db):   # speech level by its loud parts, then a soft ceiling
    x = x * (10 ** (db / 20) / max(1e-4, active_rms(x)))
    return np.where(np.abs(x) > 0.7, np.sign(x) * (0.7 + 0.27 * np.tanh((np.abs(x) - 0.7) / 0.27)), x)

def trim(x, pad=0.05):
    n = int(SR * 0.01); f = np.abs(x[: len(x) // n * n]).reshape(-1, n).max(1); k = np.where(f > f.max() * 0.02)[0]
    a, b = max(0, k[0] * n - int(pad * SR)), min(len(x), (k[-1] + 1) * n + int(pad * 2 * SR))
    x = x[a:b].copy(); m = int(SR * 0.012); x[:m] *= np.linspace(0, 1, m); x[-m * 3:] *= np.linspace(1, 0, m * 3)
    return x

def room(x, sec, wet, lo, hi):   # small diffuse tail
    n = int(sec * SR); ir = rng.standard_normal(n) * np.exp(-np.linspace(0, 6.5, n)); ir = band(ir, lo, hi, 2); ir /= np.sqrt((ir ** 2).sum())
    L = len(x) + n; f = np.fft.rfft(x, L) * np.fft.rfft(ir, L); return np.r_[x, np.zeros(n)] + wet * np.fft.irfft(f, L)

def static(n, db, lo=500, hi=3000): return band(rng.standard_normal(n), lo, hi, 2) * 10 ** (db / 20)

def radio(x, noise_db, drive, breakup=False):
    x = level(band(x, 380, 2900), -14); x = np.tanh(x * drive) / np.tanh(drive)
    head, tail = int(0.09 * SR), int(0.16 * SR); x = np.r_[np.zeros(head), x, np.zeros(tail)]; t = np.arange(len(x)) / SR
    if breakup:   # the storm eats pieces of it
        g = np.clip(1.15 + np.sin(t * 9.1) * 0.5 + np.sin(t * 23.7 + 1) * 0.45 + np.sin(t * 4.3 + 2) * 0.4, 0.04, 1); g = band(g, None, 40, 1)
        x = x * g + static(len(x), noise_db + 9) * (1.25 - g)
    x = x + static(len(x), noise_db)
    for a, d in ((0, 0.05), (len(x) - int(0.07 * SR), 0.07)):   # squelch
        m = int(d * SR); x[a:a + m] += static(m, -10, 800, 4000)[: len(x[a:a + m])] * np.linspace(1, 0.1, m)[: len(x[a:a + m])]
    return x

FX = {
    # close, warm narration
    'vo':       lambda x: level(compress(peak_eq(peak_eq(band(x, 70), 170, 2.2, 0.8), 3600, 2.0, 0.9)), -18.5),
    'read':     lambda x: level(room(compress(peak_eq(band(x, 90), 3000, 1.5, 0.9)), 0.35, 0.16, 200, 5000), -19.5),
    # hurt or out of breath: chestier, a little rough
    'strain':   lambda x: level(np.tanh(compress(peak_eq(band(x, 85), 1500, 2.5, 0.8), -26, 4) * 1.8) / 1.8, -17.5),
    # the pilot through the aircraft's own intercom
    'headset':  lambda x: level(np.tanh(compress(peak_eq(band(x, 190, 5200, 2), 1900, 4, 0.8), -26, 4) * 2.2) / 2.2 + static(len(x), -56, 300, 4000), -17.5),
    'shout':    lambda x: level(np.tanh(compress(peak_eq(peak_eq(band(x, 210, 5600, 2), 1700, 5, 0.7), 3000, 3, 1), -28, 5) * 3.2) / 3.2 + static(len(x), -54, 300, 4000), -15.5),
    'radio':    lambda x: level(radio(x, -40, 2.6), -18),
    'broken':   lambda x: level(radio(x, -34, 3.2, True), -18),
    # voices carrying across water
    'far':      lambda x: level(room(band(x, 160, 3000, 2), 1.3, 0.7, 250, 2200), -20),
    'bark':     lambda x: level(np.tanh(compress(peak_eq(band(x, 180, 6500, 2), 1800, 4, 0.7), -26, 4) * 2.4) / 2.4, -16.5),
}
# raise the pitch of a shouted line a little, as a raised voice does (semitones)
PITCH = {'shout': 1.3, 'bark': 0.8, 'strain': 0.3}

def load_take(path):
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', str(path), '-ac', '1', '-ar', str(SR), '-f', 'f32le', '-'], capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.float32).astype(np.float64)

class Tts:
    def __init__(self, folder):
        from kokoro_onnx import Kokoro
        self.k = Kokoro(str(Path(folder) / 'kokoro-v1.0.onnx'), str(Path(folder) / 'voices-v1.0.bin'))
    def phon(self, text, lang):   # [[...]] is already phonetic
        out = []
        for i, part in enumerate(re.split(r'\[\[(.+?)\]\]', text)):
            if i % 2: out.append(part)
            elif part.strip():
                lead, trail = part[: len(part) - len(part.lstrip())], part[len(part.rstrip()):]
                body = part.strip()
                p = body if re.fullmatch(r'[.,!?… ]+', body) else self.k.tokenizer.phonemize(body, lang)
                if re.match(r'[.,!?]', body) and not re.match(r'[.,!?]', p): p = body[0] + ' ' + p
                out.append(lead + p + trail)
        return ''.join(out).replace('…', '...')
    def say(self, text, v, speed, semis):
        style = sum(self.k.get_voice_style(n) * w for n, w in v['mix'].items()).astype(np.float32)
        r = 2 ** (semis / 12)
        x, sr = self.k.create(self.phon(text, v['lang']), voice=style, speed=speed / r, lang=v['lang'], is_phonemes=True)
        assert sr == SR
        x = x.astype(np.float64)
        if semis: x = resample_poly(x, 200, int(round(200 * r)))
        return x

def main():
    ap = argparse.ArgumentParser(); ap.add_argument('--model'); ap.add_argument('--work', required=True)
    ap.add_argument('--only'); ap.add_argument('--shard', default='0/1'); ap.add_argument('--pack', action='store_true')
    ap.add_argument('--set', default='elevenlabs', choices=['elevenlabs', 'kokoro'])
    a = ap.parse_args(); work = Path(a.work); work.mkdir(parents=True, exist_ok=True)
    script = json.loads((ROOT / 'web/js/voice/script.json').read_text('utf8')); lines = script['lines']
    code = Path(__file__).read_text('utf8'); fxcode = code[code.index('def band'):code.index('def load_take')]
    si, sn = map(int, a.shard.split('/')); tts = None
    def files(l):
        take = None if a.set == 'kokoro' else next((p for e in ('wav', 'flac', 'mp3', 'm4a', 'ogg') if (p := ROOT / f'tools/voice/takes/{l["id"]}.{e}').exists()), None)
        key = hashlib.sha1(json.dumps([l.get('say') or l['text'], l['fx'], l.get('speed', 1), script['voices'][l['voice']], fxcode, take and take.stat().st_mtime]).encode()).hexdigest()[:10]
        return take, work / f'{l["id"]}.{key}.mp3'
    if not a.pack:
        for i, l in enumerate(lines):
            if i % sn != si or (a.only and l['id'] not in a.only.split(',')): continue
            take, out = files(l)
            if out.exists(): continue
            if take: x = load_take(take)
            else:
                tts = tts or Tts(a.model)
                x = tts.say(l.get('say') or l['text'], script['voices'][l['voice']], l.get('speed', 1), PITCH.get(l['fx'], 0))
            x = FX[l['fx']](trim(x))
            subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(SR), '-ac', '1', '-i', '-', '-c:a', 'libmp3lame', '-b:a', '56k', '-map_metadata', '-1', str(out)], input=np.asarray(x, np.float32).tobytes(), check=True)
            print(l['id'], f'{len(x) / SR:.1f}s', flush=True)
    if a.pack or sn == 1:
        pack, dur, missing = {}, {}, []
        for l in lines:
            _, out = files(l)
            if not out.exists(): missing.append(l['id']); continue
            pack[l['id']] = base64.b64encode(out.read_bytes()).decode()
            dur[l['id']] = round(len(load_take(out)) / SR, 2)
        if missing: sys.exit('not voiced yet: ' + ', '.join(missing))
        (ROOT / 'web/assets/voice').mkdir(parents=True, exist_ok=True)
        (ROOT / 'web/assets/voice/lines.json').write_text(json.dumps(pack, separators=(',', ':')))
        (ROOT / 'web/js/voice/durations.json').write_text(json.dumps(dur, separators=(',', ':')) + '\n')
        (ROOT / 'web/js/voice/set.js').write_text(f"export default '{a.set}';\n")
        (ROOT / 'tools/voice/packs').mkdir(exist_ok=True)
        (ROOT / f'tools/voice/packs/{a.set}.json').write_text(json.dumps({'durations': dur, 'lines': pack}, separators=(',', ':')))
        print(len(pack), 'lines', f'{sum(dur.values()) / 60:.1f} min', f'{(ROOT / "web/assets/voice/lines.json").stat().st_size / 1048576:.2f} MB')
main()
