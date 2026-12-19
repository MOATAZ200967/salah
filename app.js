/* سلاتي — المنطق */
(function () {
  'use strict';

  var PT = window.PrayerTimes;
  var TZ = 'Africa/Cairo';
  var KEY = 'salah.v1';
  var START = '2026-12-20';   // العدّ بيبدأ من هنا — اللي قبله متحسبش
  var AR_DIGITS = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];
  var PRAYERS = PT.PRAYERS;                       // fajr dhuhr asr maghrib isha
  var NAMES = PT.NAMES;

  /* ---------- أدوات ---------- */
  function ar(n) { return String(n); } // أرقام لاتينية: أوضح في العدّاد
  function pad(n) { return n < 10 ? '0' + n : '' + n; }
  function $(s) { return document.querySelector(s); }
  function el(tag, cls, txt) { var e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; }

  var dayFmt = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
  function dayKey(date) {
    var p = dayFmt.formatToParts(date), o = {};
    p.forEach(function (x) { o[x.type] = x.value; });
    return o.year + '-' + o.month + '-' + o.day;
  }
  function keyToParts(k) { var a = k.split('-').map(Number); return { y: a[0], m: a[1], d: a[2] }; }
  function addDays(k, n) {
    var p = keyToParts(k);
    var d = new Date(Date.UTC(p.y, p.m - 1, p.d + n));
    return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate());
  }
  function diffDays(a, b) { // b - a بالأيام
    var pa = keyToParts(a), pb = keyToParts(b);
    return Math.round((Date.UTC(pb.y, pb.m - 1, pb.d) - Date.UTC(pa.y, pa.m - 1, pa.d)) / 864e5);
  }

  var timeFmt = new Intl.DateTimeFormat('en-US', { timeZone: TZ, hour: 'numeric', minute: '2-digit', hour12: true });
  function fmtTime(d) {
    if (!d) return '—';
    var t = timeFmt.format(d).replace('AM', 'ص').replace('PM', 'م');
    return t.replace(/\s+/g, ' ').trim();
  }
  var dateFmt = new Intl.DateTimeFormat('ar-EG-u-nu-latn', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long' });
  var hijriFmt;
  try { hijriFmt = new Intl.DateTimeFormat('ar-EG-u-nu-latn-ca-islamic-umalqura', { timeZone: TZ, day: 'numeric', month: 'long', year: 'numeric' }); } catch (e) { hijriFmt = null; }

  /* ---------- الحالة ---------- */
  function defaults() {
    return {
      settings: { lat: 31.2001, lng: 29.9187, method: 'egypt', place: 'إسكندرية',
        warnMin: 30, warn2: true, notify: false, quiet: true, ishaEnd: 'fajr' },
      days: {},
      since: dayKey(new Date()),
      installedAt: Date.now(),
      longest: 0
    };
  }
  var state;
  try { state = JSON.parse(localStorage.getItem(KEY)) || defaults(); } catch (e) { state = defaults(); }
  if (!state.settings) state = defaults();
  if (!state.days) state.days = {};
  if (!state.since) state.since = dayKey(new Date());
  if (!state.installedAt) state.installedAt = Date.now();

  function save() { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) {} }
  function getMark(dateK, prayer) {
    var d = state.days[dateK];
    return d && d[prayer] ? d[prayer].s : null;
  }
  function setMark(dateK, prayer, s) {
    if (!state.days[dateK]) state.days[dateK] = {};
    if (s === null) { delete state.days[dateK][prayer]; }
    else { state.days[dateK][prayer] = { s: s, t: Date.now() }; }
    if (!Object.keys(state.days[dateK]).length) delete state.days[dateK];
    save();
  }

  /* ---------- المواقيت ---------- */
  var tcache = {};
  function timesFor(k) {
    if (tcache[k]) return tcache[k];
    var p = keyToParts(k);
    var t = PT.compute(p, { lat: state.settings.lat, lng: state.settings.lng, method: state.settings.method });
    tcache[k] = t;
    return t;
  }
  function clearTimes() { tcache = {}; }

  function ishaEndFor(dateK, t) {
    var fajrNext = timesFor(addDays(dateK, 1)).fajr;
    if (state.settings.ishaEnd === 'midnight') {
      var magh = t.maghrib;
      return new Date(magh.getTime() + (fajrNext.getTime() - magh.getTime()) / 2);
    }
    return fajrNext;
  }

  function timeline(now) {
    var todayK = dayKey(now), yK = addDays(todayK, -1), tK = addDays(todayK, 1);
    var yT = timesFor(yK), tT = timesFor(todayK), mT = timesFor(tK);
    var seq = [];
    seq.push({ k: 'isha', dateK: yK, start: yT.isha, end: ishaEndFor(yK, yT) });
    seq.push({ k: 'fajr', dateK: todayK, start: tT.fajr, end: tT.sunrise });
    seq.push({ k: 'dhuhr', dateK: todayK, start: tT.dhuhr, end: tT.asr });
    seq.push({ k: 'asr', dateK: todayK, start: tT.asr, end: tT.maghrib });
    seq.push({ k: 'maghrib', dateK: todayK, start: tT.maghrib, end: tT.isha });
    seq.push({ k: 'isha', dateK: todayK, start: tT.isha, end: ishaEndFor(todayK, tT) });
    seq.push({ k: 'fajr', dateK: tK, start: mT.fajr, end: mT.sunrise });
    return seq;
  }

  /* ---------- الحسابات ---------- */
  function isDone(s) { return s === 'ontime' || s === 'qada'; }

  function dayState(dateK, now) {
    var t = timesFor(dateK);
    var todayK = dayKey(now);
    var out = {};
    PRAYERS.forEach(function (p) {
      var stored = getMark(dateK, p);
      if (stored) { out[p] = stored; return; }
      var end = (p === 'fajr') ? t.sunrise : (p === 'dhuhr' ? t.asr : p === 'asr' ? t.maghrib : p === 'maghrib' ? t.isha : ishaEndFor(dateK, t));
      if (end && now >= end && dateK >= START) out[p] = 'missed';
      else out[p] = null;
    });
    return out;
  }

  function missedList(now) {
    var out = [];
    var todayK = dayKey(now);
    var scan = START, guard = 0;
    while (scan <= todayK && guard++ < 400) {
      var st = dayState(scan, now);
      for (var i = 0; i < PRAYERS.length; i++) {
        if (st[PRAYERS[i]] === 'missed') out.push({ dateK: scan, k: PRAYERS[i] });
      }
      scan = addDays(scan, 1);
    }
    return out;
  }

  function streakInfo(now) {
    var todayK = dayKey(now);
    var cur = 0, d = todayK;
    var st = dayState(todayK, now);
    var todayComplete = PRAYERS.every(function (p) { return isDone(st[p]); });
    if (!todayComplete) d = addDays(todayK, -1);
    var guard = 0;
    while (guard++ < 400) {
      if (d < state.since) break;
      var s = dayState(d, now);
      var complete = PRAYERS.every(function (p) { return isDone(s[p]); });
      if (!complete) break;
      cur++;
      d = addDays(d, -1);
    }
    return { streak: cur, longest: Math.max(state.longest || 0, cur) };
  }

  /* ---------- العرض ---------- */
  var els = {
    dateLine: $('#dateLine'), hero: $('#hero'), heroLabel: $('#heroLabel'), heroWindow: $('#heroWindow'),
    heroName: $('#heroName'), heroClock: $('#heroClock'), countLabel: $('#countLabel'),
    countdown: $('#countdown'), countSub: $('#countSub'), ring: $('#ringFg'),
    btnPrayed: $('#btnPrayed'), btnQada: $('#btnQada'), heroHint: $('#heroHint'),
    warnStrip: $('#warnStrip'), warnText: $('#warnText'), warnPray: $('#warnPray'),
    nextName: $('#nextName'), nextTime: $('#nextTime'), nextIn: $('#nextIn'),
    prayerList: $('#prayerList'), todayScore: $('#todayScore'),
    streakNum: $('#streakNum'), weekRate: $('#weekRate'), longestNum: $('#longestNum'),
    debtCard: $('#debtCard'), debtInner: $('#debtInner'),
    weekGrid: $('#weekGrid'), streakNote: $('#streakNote'), footPlace: $('#footPlace')
  };

  var RING_LEN = 2 * Math.PI * 52;
  var ui = { active: null, next: null, mode: 'deadline', lastTickSec: -1, sheetPrayer: null };

  function fmtCountdown(ms) {
    if (ms < 0) ms = 0;
    var total = Math.floor(ms / 1000);
    var h = Math.floor(total / 3600), m = Math.floor((total % 3600) / 60), s = total % 60;
    if (h > 0) return ar(h) + ':' + ar(pad(m)) + ':' + ar(pad(s));
    return ar(pad(m)) + ':' + ar(pad(s));
  }
  function humanMin(n) {
    if (n <= 0) return 'أقل من دقيقة';
    if (n === 1) return 'دقيقة';
    if (n === 2) return 'دقيقتين';
    if (n <= 10) return n + ' دقايق';
    if (n < 60) return n + ' دقيقة';
    var h = Math.floor(n / 60), r = n % 60;
    var hs = h === 1 ? 'ساعة' : h === 2 ? 'ساعتين' : h + ' ساعات';
    return hs + (r ? ' و' + humanMin(r) : '');
  }
  function fmtShort(ms) {
    var min = Math.max(0, Math.round(ms / 60000));
    return humanMin(min);
  }

  var dateShortFmt = new Intl.DateTimeFormat('ar-EG-u-nu-latn', { timeZone: TZ, day: 'numeric', month: 'long' });
  var dayFullFmt = new Intl.DateTimeFormat('ar-EG-u-nu-latn', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long' });
  function dateShort(k) {
    var p = keyToParts(k);
    return dateShortFmt.format(new Date(Date.UTC(p.y, p.m - 1, p.d, 12)));
  }
  function dayFull(k) {
    var p = keyToParts(k);
    return dayFullFmt.format(new Date(Date.UTC(p.y, p.m - 1, p.d, 12)));
  }

  function renderDebt(now) {
    var list = missedList(now);
    var n = list.length;
    var box = els.debtInner;
    box.innerHTML = '';
    var main = el('div', 'debt-main');
    if (n > 0) {
      main.appendChild(el('span', 'debt-num', String(n)));
      main.appendChild(el('span', 'debt-lbl', n === 1 ? 'صلاة قضاء عليك' : 'صلوات قضاء عليك'));
    } else {
      main.appendChild(el('span', 'debt-check', '✓'));
      main.appendChild(el('span', 'debt-lbl zero', 'مفيش عليك قضاء'));
    }
    box.appendChild(main);

    var sub;
    if (n > 0) {
      var counts = {};
      PRAYERS.forEach(function (p) { counts[p] = 0; });
      list.forEach(function (it) { counts[it.k]++; });
      sub = PRAYERS.filter(function (p) { return counts[p] > 0; })
        .map(function (p) { return NAMES[p] + ' ' + counts[p]; }).join(' · ');
    } else if (dayKey(now) < START) {
      sub = 'العدّ بيبدأ بكرة، ' + dateShort(START);
    } else {
      sub = 'كمّل كده.';
    }
    box.appendChild(el('div', 'debt-break', sub));
    els.debtCard.classList.toggle('zero', n === 0);
  }

  function openDebt() {
    var now = new Date();
    var list = missedList(now);
    $('#debtSheetTitle').textContent = list.length ? 'عليك ' + list.length + ' صلوات قضاء' : 'القضاء';
    $('#debtSheetSub').textContent = list.length
      ? 'اضغط «قضيت» على اللي خلصته — كل واحدة بتنقص واحد.'
      : 'مفيش عليك حاجة دلوقتي.';
    var box = $('#debtList');
    box.innerHTML = '';
    $('#debtQuick').hidden = !list.length;
    var groups = {};
    list.forEach(function (it) { (groups[it.dateK] = groups[it.dateK] || []).push(it); });
    Object.keys(groups).sort().reverse().forEach(function (dk) {
      box.appendChild(el('div', 'dl-day', dayFull(dk)));
      groups[dk].forEach(function (it) {
        var row = el('div', 'dl-row');
        row.appendChild(el('span', 'dl-name', NAMES[it.k]));
        var b = el('button', 'dl-btn', 'قضيت');
        b.addEventListener('click', function () {
          setMark(it.dateK, it.k, 'qada');
          buzz(); render(); openDebt();
          toast('اتسجلت قضاء ' + NAMES[it.k]);
        });
        row.appendChild(b);
        box.appendChild(row);
      });
    });
    $('#debtSheet').hidden = false;
  }

  function renderHero(now) {
    var seq = timeline(now);
    var active = null, next = null;
    for (var i = 0; i < seq.length; i++) {
      if (now >= seq[i].start && now < seq[i].end) { active = seq[i]; }
      if (!next && seq[i].start > now) next = seq[i];
    }
    ui.active = active; ui.next = next;

    var activeMark = active ? getMark(active.dateK, active.k) : null;
    var showDeadline = active && !isDone(activeMark);
    var target, mode;

    if (showDeadline) {
      target = active.end; mode = 'deadline';
    } else if (next) {
      target = next.start; mode = 'next';
    } else {
      target = active ? active.end : now; mode = 'next';
    }
    ui.mode = mode;

    var remain = target - now;
    var mood = 'calm';
    if (mode === 'deadline') {
      var total = active.end - active.start;
      var ratio = Math.max(0, Math.min(1, remain / total));
      els.ring.style.strokeDasharray = RING_LEN;
      els.ring.style.strokeDashoffset = (RING_LEN * (1 - ratio)).toFixed(1);
      els.heroLabel.textContent = 'وقت ' + NAMES[active.k];
      els.heroName.textContent = NAMES[active.k];
      els.heroClock.textContent = fmtTime(active.start);
      els.heroWindow.textContent = fmtTime(active.start) + ' — ' + fmtTime(active.end);
      els.countLabel.textContent = 'فاضل على خروج الوقت';
      els.countSub.textContent = 'يقفل ' + fmtTime(active.end);
      els.btnPrayed.textContent = 'صليت ' + NAMES[active.k];
      els.btnPrayed.hidden = false;
      els.btnQada.hidden = true;
      var warnMs = state.settings.warnMin * 60000;
      if (remain <= 10 * 60000) mood = 'close';
      else if (remain <= warnMs) mood = 'soon';
      els.heroHint.textContent = remain <= warnMs
        ? (remain <= 10 * 60000 ? 'الوقت بيخلص. قوم صلّي دلوقتي.' : 'فاضل ' + fmtShort(remain) + ' ويخرج وقت ' + NAMES[active.k])
        : '';
      els.warnStrip.hidden = remain > warnMs;
      if (remain <= warnMs) {
        els.warnText.textContent = 'فاضل ' + fmtShort(remain) + ' ويخرج ' + NAMES[active.k];
        els.warnStrip.classList.toggle('hot', remain <= 10 * 60000);
      }
    } else {
      // بعد ما صلى، أو في الفترة اللي مفيش فيها وقت صلاة
      var show = next || active;
      els.ring.style.strokeDasharray = RING_LEN;
      els.ring.style.strokeDashoffset = '0';
      if (show) {
        els.heroLabel.textContent = active && isDone(activeMark) ? 'تم ✓' : 'الوقت الجاي';
        els.heroName.textContent = NAMES[show.k];
        els.heroClock.textContent = fmtTime(show.start);
        els.heroWindow.textContent = 'يدخل ' + fmtTime(show.start);
        els.countLabel.textContent = 'بعد';
        els.countSub.textContent = NAMES[show.k] + ' ' + fmtTime(show.start);
      }
      els.btnPrayed.hidden = true;
      els.btnQada.hidden = true;

      // لو فيه صلاة خرج وقتها ولسه مسجلش: اقترح القضاء
      var overdue = null;
      if (active && !isDone(activeMark) && now >= active.end) overdue = active;
      else if (!active) {
        for (var j = seq.length - 1; j >= 0; j--) {
          if (seq[j].end <= now && !isDone(getMark(seq[j].dateK, seq[j].k))) { overdue = seq[j]; break; }
        }
      }
      if (overdue) {
        mood = 'out';
        els.btnQada.hidden = false;
        els.btnQada.textContent = 'قضيت ' + NAMES[overdue.k];
        els.btnQada.dataset.k = overdue.k;
        els.btnQada.dataset.d = overdue.dateK;
        els.heroHint.textContent = 'وقت ' + NAMES[overdue.k] + ' خرج — تقضيه بلمسة.';
        els.heroLabel.textContent = 'خرج الوقت';
      } else if (active && isDone(activeMark)) {
        mood = 'done';
        els.heroHint.textContent = 'صليت ' + NAMES[active.k] + ' — ربنا يتقبل.';
      } else {
        els.heroHint.textContent = 'الوقت مفتوح، مفيش حاجة بتفوتك دلوقتي.';
      }
      els.warnStrip.hidden = true;
    }

    els.hero.dataset.mood = mood;
    var cdTxt = fmtCountdown(remain);
    els.countdown.textContent = cdTxt;
    els.countdown.classList.toggle('long', cdTxt.length > 5);

    // الصلاة الجاية
    var nx = next;
    if (nx) {
      els.nextName.textContent = NAMES[nx.k];
      els.nextTime.textContent = fmtTime(nx.start);
      els.nextIn.textContent = 'بعد ' + fmtShort(nx.start - now);
    } else {
      els.nextName.textContent = '—'; els.nextTime.textContent = '—'; els.nextIn.textContent = '';
    }
  }

  function renderList(now) {
    var todayK = dayKey(now);
    var t = timesFor(todayK);
    var st = dayState(todayK, now);
    els.prayerList.innerHTML = '';
    var done = 0;
    PRAYERS.forEach(function (p) {
      var s = st[p];
      var row = el('li', 'prow');
      if (s === 'ontime') { row.classList.add('done'); done++; }
      else if (s === 'qada') { row.classList.add('late'); done++; }
      else if (s === 'missed') { row.classList.add('missed'); }
      if (ui.active && ui.active.k === p && ui.active.dateK === todayK) row.classList.add('current');

      var ico = el('span', 'p-ico');
      ico.textContent = s === 'ontime' ? '✓' : s === 'qada' ? '↺' : s === 'missed' ? '!' : '·';
      row.appendChild(ico);
      row.appendChild(el('span', 'p-name', NAMES[p]));
      row.appendChild(el('span', 'p-time', fmtTime(t[p])));

      if (s === 'ontime') row.appendChild(el('span', 'p-tag', 'في وقتها'));
      else if (s === 'qada') row.appendChild(el('span', 'p-tag', 'قضاء'));
      else if (s === 'missed') {
        var b = el('button', 'p-qada', 'تقضي؟');
        b.addEventListener('click', function (ev) {
          ev.stopPropagation();
          setMark(todayK, p, 'qada');
          buzz(); toast('اتسجلت قضاء ' + NAMES[p]);
          render();
        });
        row.appendChild(b);
      }

      row.addEventListener('click', function () { openSheet(p, todayK); });
      els.prayerList.appendChild(row);
    });
    els.todayScore.textContent = ar(done) + ' / 5';
  }

  function renderStreak(now) {
    var info = streakInfo(now);
    els.streakNum.textContent = ar(info.streak);
    if (els.longestNum) els.longestNum.textContent = ar(Math.max(state.longest || 0, info.streak));
    if (info.streak > (state.longest || 0)) { state.longest = info.streak; save(); }

    var todayK = dayKey(now);
    var total = 0, done = 0;
    els.weekGrid.innerHTML = '';
    var dayLbls = ['ح', 'ن', 'ث', 'ر', 'خ', 'ج', 'س'];
    for (var i = 6; i >= 0; i--) {
      var dk = addDays(todayK, -i);
      var d = new Date(Date.UTC(keyToParts(dk).y, keyToParts(dk).m - 1, keyToParts(dk).d));
      var st = dayState(dk, now);
      var col = el('div', 'wday');
      if (i === 0) col.classList.add('today');
      col.appendChild(el('span', 'wday-lbl', dayLbls[d.getUTCDay()]));
      var dots = el('div', 'wdots');
      PRAYERS.forEach(function (p) {
        var dot = el('span', 'wdot');
        if (st[p] === 'ontime') { dot.classList.add('on'); done++; }
        else if (st[p] === 'qada') { dot.classList.add('q'); done++; }
        else if (st[p] === 'missed') { dot.classList.add('m'); }
        if (st[p] !== null) total++;
        dots.appendChild(dot);
      });
      col.appendChild(dots);
      els.weekGrid.appendChild(col);
    }
    var rate = total ? Math.round((done / total) * 100) : 0;
    els.weekRate.textContent = ar(rate) + '٪';

    var note;
    var best = state.longest || 0;
    if (info.streak >= 3) note = 'ماشي حالك، ' + info.streak + ' أيام ورا بعض.';
    else if (info.streak > 0) note = 'بداية كويسة. يوم بيوم.';
    else if (done > 0) note = 'لسه النهاردة مفتوح — كمّل.';
    else note = 'اضغط على أي صلاة صليتها وسجّلها.';
    if (best > info.streak && best > 1) note += ' أطول سلسلة: ' + best + ' أيام.';
    els.streakNote.textContent = note;
  }

  function render() {
    var now = new Date();
    var d = new Date(now);
    var line = dateFmt.format(d);
    if (hijriFmt) { try { line += ' • ' + hijriFmt.format(d); } catch (e) {} }
    els.dateLine.textContent = line;
    els.footPlace.textContent = state.settings.place || 'إسكندرية';
    renderDebt(now);
    renderHero(now);
    renderList(now);
    renderStreak(now);
  }

  /* ---------- التفاعل ---------- */
  function buzz(ms) { if (navigator.vibrate) { try { navigator.vibrate(ms || 18); } catch (e) {} } }
  var toastT;
  function toast(msg) {
    var t = $('#toast');
    t.textContent = msg; t.hidden = false;
    clearTimeout(toastT);
    toastT = setTimeout(function () { t.hidden = true; }, 2400);
  }

  function currentEntry() {
    var now = new Date();
    var seq = timeline(now);
    for (var i = 0; i < seq.length; i++) if (now >= seq[i].start && now < seq[i].end) return seq[i];
    return null;
  }

  function markPrayed(entry, status) {
    if (!entry) return;
    setMark(entry.dateK, entry.k, status);
    buzz(30);
    render();
    if (status === 'ontime' && state.settings.quiet) openQuiet(entry.k);
    else toast(status === 'qada' ? 'اتسجلت قضاء ' + NAMES[entry.k] : 'تم ✓ ' + NAMES[entry.k]);
  }

  els.btnPrayed.addEventListener('click', function () {
    var a = ui.active;
    if (!a) return;
    markPrayed(a, 'ontime');
  });

  els.warnPray.addEventListener('click', function () {
    var a = ui.active; if (a) markPrayed(a, 'ontime');
  });

  els.btnQada.addEventListener('click', function () {
    var k = els.btnQada.dataset.k, d = els.btnQada.dataset.d;
    if (k && d) { setMark(d, k, 'qada'); buzz(); toast('اتسجلت قضاء ' + NAMES[k]); render(); }
  });

  /* الشيت */
  function openSheet(p, dateK) {
    ui.sheetPrayer = { k: p, dateK: dateK };
    var t = timesFor(dateK);
    var end = p === 'fajr' ? t.sunrise : p === 'dhuhr' ? t.asr : p === 'asr' ? t.maghrib : p === 'maghrib' ? t.isha : ishaEndFor(dateK, t);
    $('#sheetTitle').textContent = NAMES[p];
    $('#sheetSub').textContent = 'وقته: ' + fmtTime(t[p]) + ' — ' + fmtTime(end);
    var cur = getMark(dateK, p);
    var btns = document.querySelectorAll('#sheet .sheet-btn');
    btns.forEach(function (b) { b.style.display = ''; });
    if (!cur) { var c = document.querySelector('#sheet [data-act="clear"]'); if (c) c.style.display = 'none'; }
    $('#sheet').hidden = false;
  }
  function closeSheet() { $('#sheet').hidden = true; }

  document.querySelectorAll('#sheet [data-act]').forEach(function (b) {
    b.addEventListener('click', function () {
      var act = b.dataset.act;
      var sp = ui.sheetPrayer;
      if (!sp) return;
      if (act === 'clear') setMark(sp.dateK, sp.k, null);
      else setMark(sp.dateK, sp.k, act);
      closeSheet(); buzz(); render();
      if (act === 'ontime' && state.settings.quiet) openQuiet(sp.k);
      else if (act !== 'clear') toast('اتسجلت ' + NAMES[sp.k]);
    });
  });

  document.querySelectorAll('[data-close]').forEach(function (b) {
    b.addEventListener('click', function () {
      closeSheet();
      $('#settings').hidden = true;
      $('#debtSheet').hidden = true;
    });
  });

  /* شاشة الأذان */
  var adhanEntry = null;
  function openAdhan(entry) {
    adhanEntry = entry;
    $('#adhanName').textContent = NAMES[entry.k];
    $('#adhanTime').textContent = fmtTime(entry.start);
    $('#adhanClose').textContent = fmtTime(entry.end);
    $('#adhanScreen').hidden = false;
    buzz([40, 60, 40]);
  }
  $('#adhanPray').addEventListener('click', function () {
    $('#adhanScreen').hidden = true;
    if (adhanEntry) markPrayed(adhanEntry, 'ontime');
  });
  $('#adhanLater').addEventListener('click', function () { $('#adhanScreen').hidden = true; });

  /* شاشة السكون */
  var quietT, quietEnd = 0;
  function openQuiet(k) {
    $('#quietName').textContent = NAMES[k] || '';
    $('#quietScreen').hidden = false;
    quietEnd = Date.now() + 4 * 60000;
    tickQuiet();
    clearInterval(quietT);
    quietT = setInterval(tickQuiet, 1000);
  }
  function tickQuiet() {
    var left = Math.max(0, quietEnd - Date.now());
    var m = Math.floor(left / 60000), s = Math.floor((left % 60000) / 1000);
    $('#quietTimer').textContent = ar(pad(m)) + ':' + ar(pad(s));
    if (left <= 0) { clearInterval(quietT); }
  }
  $('#quietDone').addEventListener('click', function () {
    clearInterval(quietT);
    $('#quietScreen').hidden = true;
    toast('تقبل الله');
  });

  /* الإعدادات */
  function openSettings() {
    var s = state.settings;
    $('#setWarn').value = String(s.warnMin);
    $('#setWarn2').checked = !!s.warn2;
    $('#setNotify').checked = !!s.notify;
    $('#setQuiet').checked = !!s.quiet;
    $('#setIshaEnd').value = s.ishaEnd || 'fajr';
    $('#setPlace').value = s.place || 'إسكندرية';
    $('#setCoords').textContent = s.lat.toFixed(2) + ', ' + s.lng.toFixed(2);
    var sel = $('#setMethod');
    sel.innerHTML = '';
    Object.keys(PT.METHODS).forEach(function (k) {
      var o = document.createElement('option');
      o.value = k; o.textContent = PT.METHODS[k].label;
      if (k === s.method) o.selected = true;
      sel.appendChild(o);
    });
    $('#settings').hidden = false;
  }
  $('#btnSettings').addEventListener('click', openSettings);
  els.debtCard.addEventListener('click', openDebt);
  els.debtCard.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDebt(); } });
  $('#debtQuick').addEventListener('click', function () {
    var list = missedList(new Date());
    if (!list.length) return;
    var it = list[0];
    setMark(it.dateK, it.k, 'qada');
    buzz(); render(); openDebt();
    toast('اتسجلت قضاء ' + NAMES[it.k]);
  });

  $('#setWarn').addEventListener('change', function (e) { state.settings.warnMin = +e.target.value; save(); render(); scheduleAll(); });
  $('#setWarn2').addEventListener('change', function (e) { state.settings.warn2 = e.target.checked; save(); scheduleAll(); });
  $('#setQuiet').addEventListener('change', function (e) { state.settings.quiet = e.target.checked; save(); });
  $('#setNotify').addEventListener('change', function (e) {
    var on = e.target.checked;
    if (on && 'Notification' in window && Notification.permission !== 'granted') {
      Notification.requestPermission().then(function (p) {
        state.settings.notify = (p === 'granted'); save(); e.target.checked = state.settings.notify;
        if (!state.settings.notify) toast('الإشعارات مقفولة من إعدادات المتصفح');
        scheduleAll();
      });
    } else { state.settings.notify = on; save(); scheduleAll(); }
  });
  $('#setIshaEnd').addEventListener('change', function (e) {
    state.settings.ishaEnd = e.target.value; save(); render(); scheduleAll();
  });
  $('#setMethod').addEventListener('change', function (e) {
    state.settings.method = e.target.value; save(); clearTimes(); render(); scheduleAll();
  });
  $('#setPlace').addEventListener('change', function (e) {
    state.settings.place = e.target.value.trim() || 'إسكندرية'; save(); els.footPlace.textContent = state.settings.place;
  });
  $('#btnGeo').addEventListener('click', function () {
    if (!navigator.geolocation) return toast('المتصفح مش بيدعم تحديد الموقع');
    toast('بجيب موقعك…');
    navigator.geolocation.getCurrentPosition(function (pos) {
      state.settings.lat = +pos.coords.latitude.toFixed(4);
      state.settings.lng = +pos.coords.longitude.toFixed(4);
      save(); clearTimes(); openSettings(); render(); scheduleAll();
      toast('اتحدث الموقع');
    }, function () { toast('مش عارف أجيب الموقع — سيبه إسكندرية'); }, { timeout: 10000 });
  });
  $('#btnExport').addEventListener('click', function () {
    var blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'salah-backup-' + dayKey(new Date()) + '.json';
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
    toast('اتنزلت النسخة');
  });
  $('#btnImport').addEventListener('click', function () { $('#fileImport').click(); });
  $('#fileImport').addEventListener('change', function (e) {
    var f = e.target.files[0]; if (!f) return;
    var r = new FileReader();
    r.onload = function () {
      try {
        var o = JSON.parse(r.result);
        if (o && o.days) {
          state = o; if (!state.settings) state.settings = defaults().settings;
          save(); clearTimes(); render(); openSettings(); toast('اتسترجع');
        } else toast('الملف مش صالح');
      } catch (err) { toast('الملف مش صالح'); }
    };
    r.readAsText(f);
  });
  $('#btnReset').addEventListener('click', function () {
    if (confirm('هتمسح كل التسجيلات والسلسلة. متأكد؟')) {
      state = defaults(); save(); clearTimes(); render(); $('#settings').hidden = true; toast('اتمسحت');
    }
  });

  /* ---------- الإشعارات والتنبيهات ---------- */
  var timers = [];
  function clearTimers() { timers.forEach(clearTimeout); timers = []; }
  function notify(title, body) {
    if (state.settings.notify && 'Notification' in window && Notification.permission === 'granted') {
      try { new Notification(title, { body: body, tag: 'salah', icon: 'icons/icon-192.png' }); } catch (e) {}
    }
  }
  function scheduleAll() {
    clearTimers();
    var now = Date.now();
    var seq = timeline(new Date());
    seq.forEach(function (e) {
      var mark = getMark(e.dateK, e.k);
      if (isDone(mark)) return;
      var start = e.start.getTime(), end = e.end.getTime();
      // دخول الوقت
      if (start > now) timers.push(setTimeout(function () { onAdhanFire(e); }, start - now));
      // تنبيه قبل خروج الوقت
      var wm = state.settings.warnMin * 60000;
      if (end - wm > now && start < now) {
        timers.push(setTimeout(function () {
          if (isDone(getMark(e.dateK, e.k))) return;
          notify('فاضل ' + state.settings.warnMin + ' دقيقة على خروج ' + NAMES[e.k], 'قوم صلّي ' + NAMES[e.k] + ' قبل ما الوقت يخرج.');
          render();
        }, end - wm - now));
      }
      if (state.settings.warn2 && end - 10 * 60000 > now && end - wm - now > 10 * 60000) {
        timers.push(setTimeout(function () {
          if (isDone(getMark(e.dateK, e.k))) return;
          notify('فاضل ١٠ دقايق على خروج ' + NAMES[e.k], 'الوقت بيخلص.');
          render();
        }, end - 10 * 60000 - now));
      }
    });
  }
  function onAdhanFire(entry) {
    if (isDone(getMark(entry.dateK, entry.k))) return;
    if (document.visibilityState === 'visible') openAdhan(entry);
    else notify('حان وقت ' + NAMES[entry.k], 'الوقت بيقفل ' + fmtTime(entry.end));
    render();
  }

  /* ---------- الدوران ---------- */
  var lastMinute = -1;
  function loop() {
    var now = new Date();
    renderHero(now);
    var m = now.getMinutes();
    if (m !== lastMinute) {
      lastMinute = m;
      renderList(now);
      renderStreak(now);
    }
  }
  setInterval(loop, 1000);
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible') { render(); scheduleAll(); }
  });

  /* ---------- التثبيت على الشاشة ---------- */
  var deferredPrompt = null;
  var btnInstall = document.getElementById('btnInstall');
  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault();
    deferredPrompt = e;
    if (btnInstall) btnInstall.hidden = false;
  });
  if (btnInstall) {
    btnInstall.addEventListener('click', function () {
      if (!deferredPrompt) { toast('من قائمة المتصفح: «إضافة إلى الشاشة الرئيسية»'); return; }
      deferredPrompt.prompt();
      deferredPrompt.userChoice.then(function (c) {
        if (c && c.outcome === 'accepted') { btnInstall.hidden = true; toast('اتثبت على الشاشة ✓'); }
        deferredPrompt = null;
      });
    });
  }
  window.addEventListener('appinstalled', function () { if (btnInstall) btnInstall.hidden = true; });

  /* ---------- التشغيل ---------- */
  render();
  scheduleAll();
  setInterval(scheduleAll, 5 * 60000);

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('sw.js').catch(function () {});
    });
  }
})();
