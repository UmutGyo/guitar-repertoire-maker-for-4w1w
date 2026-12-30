/* Tab Kayıt: mikrofondan tek tek çalınan notaları dinler, seçilen perdeden itibaren tab yazar */
(() => {
const $ = id => document.getElementById(id), NAMES = 'C C# D D# E F F# G G# A A# B'.split(' ');
const OPEN = [64, 59, 55, 50, 45, 40], LABEL = ['1 e', '2 B', '3 G', '4 D', '5 A', '6 E'];
const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };

document.head.insertAdjacentHTML('beforeend', `<style>
#trDlg{width:min(560px,94vw);max-height:92dvh;overflow:auto;padding:12px;background:var(--sec);color:var(--fg);border:1px solid var(--bd);border-radius:12px}
#trDlg[open]{display:flex;flex-direction:column;gap:8px}
#trDlg .r{display:flex;flex-wrap:wrap;gap:6px;align-items:center}
#trDlg button,#trDlg select{min-height:34px;padding:4px 10px}
#trMeter{height:6px;background:var(--bd);border-radius:3px;overflow:hidden}
#trLvl{display:block;height:100%;width:0;background:#22c55e}
#trOut{margin:0;min-height:120px;overflow-x:auto;font:13px/1.35 monospace!important;border:1px solid var(--bd);border-radius:8px;padding:8px}
</style>`);
document.body.insertAdjacentHTML('beforeend', `<dialog id="trDlg" aria-label="Tab Kayıt">
<div class="r"><b style="flex:1">🎙️ Tab Kayıt</b><button id="trClose">✕</button></div>
<div class="r"><button id="trMic"></button><span id="trState" role="status"></span></div>
<div id="trMeter"><i id="trLvl"></i></div>
<label class="r">Tabı şu perdeden itibaren yaz <select id="trMin">${Array.from({ length: 13 }, (_, i) => `<option value="${i}">${i ? i + '. perde' : 'Açık tel dahil'}</option>`).join('')}</select></label>
<pre id="trOut"></pre><small id="trWarn"></small>
<div class="r"><button id="trUndo">↶ Geri al</button><button id="trRedo">↷ İleri al</button><button id="trClear">Temizle</button><button id="trSave" style="margin-left:auto">Kaydet</button></div>
</dialog>`);

let key, notes = [], past = [], future = [], stream, ctx, raf, lock, run = 0;
const dlg = $('trDlg');

/* elin duracağı 5 perdelik bölgeyi seç, notaları o bölgede tellere yay */
function arrange(list, min) {
  let low = 0;
  const cands = list.map(m => {
    const all = OPEN.map((o, s) => ({ s, f: m - o })).filter(p => p.f >= 0 && p.f <= 22);
    const c = all.filter(p => p.f >= min);
    if (c.length) return c;
    low++; return [all.reduce((a, b) => Math.abs(b.f - min) < Math.abs(a.f - min) ? b : a)];
  });
  let win = null;
  for (let pos = min; list.length && pos <= Math.max(min, 18); pos++) {
    let paths = null;
    for (const c of cands) paths = c.map(p => {
      const out = Math.max(0, pos - p.f, p.f - pos - 4), own = (out ? 10 + out * 3 : 0) + (p.f - pos) * .05;
      if (!paths) return { cost: own, seq: [p] };
      let best;
      for (const q of paths) {
        const l = q.seq[q.seq.length - 1], cost = q.cost + own + Math.abs(p.f - l.f) * .2 + Math.abs(p.s - l.s) * .1;
        if (!best || cost < best.cost) best = { cost, seq: [...q.seq, p] };
      }
      return best;
    });
    const best = paths.reduce((a, b) => b.cost < a.cost ? b : a);
    const total = best.cost + pos * .2 * list.length; /* eşitlikte sapa yakın bölge */
    if (!win || total < win.total) win = { total, seq: best.seq };
  }
  return { low, seq: win ? win.seq : [] };
}
function text(seq) {
  const blocks = [];
  for (let i = 0; i < seq.length; i += 12) blocks.push(LABEL.map((n, s) =>
    n + '|-' + seq.slice(i, i + 12).map(p => (p.s === s ? String(p.f) : '').padEnd(3, '-')).join('') + '|').join('\n'));
  return blocks.join('\n\n');
}
function draw() {
  const min = +$('trMin').value, { seq, low } = arrange(notes, min);
  $('trOut').textContent = seq.length ? text(seq) : 'Notaları tek tek ve yavaşça çal. Tab burada oluşacak.';
  $('trWarn').textContent = low ? `${low} nota ${min}. perde ve üstünde çalınamayacak kadar kalın, daha aşağıda yazıldı.` : '';
  $('trUndo').disabled = !past.length; $('trRedo').disabled = !future.length;
  $('trClear').disabled = $('trSave').disabled = !notes.length;
}
function change(next) { past.push(notes); future = []; notes = next; write(key, notes); draw(); }

function pitch(b, sr) {
  const lo = sr / 1200 | 0, hi = Math.ceil(sr / 70), n = b.length - hi, r = [];
  let best = 0;
  for (let l = lo; l <= hi; l++) {
    let a = 0, p = 0;
    for (let i = 0; i < n; i += 2) { a += b[i] * b[i + l]; p += b[i] * b[i] + b[i + l] * b[i + l]; }
    r[l] = 2 * a / p; if (r[l] > best) best = r[l];
  }
  if (best < .8) return 0;
  let l = lo + 1;
  while (l < hi && !(r[l] > .9 * best && r[l] >= r[l - 1] && r[l] >= r[l + 1])) l++;
  const m = l < hi ? Math.round(69 + 12 * Math.log2(sr / l / 440)) : 0;
  return m >= 40 && m <= 86 ? m : 0;
}
function stop(msg = 'Mikrofon kapalı') {
  run++; cancelAnimationFrame(raf); stream?.getTracks().forEach(t => t.stop()); ctx?.close(); lock?.release().catch(() => {});
  stream = ctx = lock = null;
  $('trMic').textContent = '🎤 Dinlemeyi başlat'; $('trState').textContent = msg; $('trLvl').style.width = 0;
}
async function start() {
  stop('Mikrofon açılıyor…'); const id = run; let s;
  try { s = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } }); }
  catch { if (id === run) stop('Mikrofon açılamadı. Tarayıcıdan izin ver.'); return; }
  if (id !== run || !dlg.open) return s.getTracks().forEach(t => t.stop());
  stream = s; ctx = new AudioContext(); await ctx.resume();
  navigator.wakeLock?.request('screen').then(l => { if (id === run) lock = l; else l.release(); }).catch(() => {});
  const an = ctx.createAnalyser(); an.fftSize = 4096; ctx.createMediaStreamSource(stream).connect(an);
  const buf = new Float32Array(4096);
  let prev = 0, hold = 0, last = 0, floor = 1, at = 0;
  $('trMic').textContent = '⏹ Durdur'; $('trState').textContent = '● Dinliyor';
  const loop = now => {
    if (id !== run) return;
    raf = requestAnimationFrame(loop); an.getFloatTimeDomainData(buf);
    const level = Math.sqrt(buf.reduce((a, v) => a + v * v, 0) / buf.length);
    $('trLvl').style.width = Math.min(100, level * 600) + '%';
    if (level < .012) { prev = hold = last = 0; floor = 1; return; }
    /* aynı notaya tekrar vurma: ses sönüp yeniden yükselirse */
    floor = Math.min(floor, level);
    if (level > floor * 1.8 && now - at > 250) { last = hold = 0; floor = level; }
    const m = pitch(buf, ctx.sampleRate);
    hold = m && m === prev ? hold + 1 : 0; prev = m;
    if (hold >= 4 && m !== last) {
      last = m; at = now; floor = level; change([...notes, m]);
      $('trState').textContent = '● Duyulan: ' + NAMES[m % 12] + (Math.floor(m / 12) - 1);
    }
  };
  raf = requestAnimationFrame(loop);
}

$('bTabRec').onclick = () => {
  const song = window.currentSongId?.();
  if (!song) return window.showToast ? showToast('Önce bir şarkı seç') : alert('Önce bir şarkı seç');
  key = 'tabrec:' + song; notes = read(key, []); past = []; future = [];
  $('trMin').value = read('tabrec.min', 0); draw(); dlg.showModal(); start();
};
$('trMic').onclick = () => stream ? stop() : start();
$('trClose').onclick = () => dlg.close();
dlg.addEventListener('close', () => stop());
document.addEventListener('visibilitychange', () => { if (document.hidden && stream) stop(); });
$('trMin').onchange = () => { write('tabrec.min', +$('trMin').value); draw(); };
$('trUndo').onclick = () => { future.push(notes); notes = past.pop(); write(key, notes); draw(); };
$('trRedo').onclick = () => { past.push(notes); notes = future.pop(); write(key, notes); draw(); };
$('trClear').onclick = () => change([]);
$('trSave').onclick = () => {
  const tab = $('tab');
  if (tab.readOnly) { $('trState').textContent = 'Tab alanı şu an kilitli, kaydedilemedi.'; return; }
  tab.value += (tab.value ? '\n\n' : '') + text(arrange(notes, +$('trMin').value).seq) + '\n';
  tab.dispatchEvent(new Event('input', { bubbles: true }));
  notes = []; write(key, notes); dlg.close();
};
})();
