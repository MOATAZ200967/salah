/* حساب مواقيت الصلاة على الجهاز — من غير أي إنترنت.
   الطريقة: خوارزمية PrayTimes (حميد ضرابي زاده)، محسوبة بالـUTC وبتتعرض بتوقيت القاهرة. */
(function (global) {
  'use strict';

  var DEG = Math.PI / 180;
  function sin(d) { return Math.sin(d * DEG); }
  function cos(d) { return Math.cos(d * DEG); }
  function tan(d) { return Math.tan(d * DEG); }
  function arcsin(x) { return Math.asin(x) / DEG; }
  function arccos(x) { return Math.acos(x) / DEG; }
  function arctan2(y, x) { return Math.atan2(y, x) / DEG; }
  function arccot(x) { return Math.atan(1 / x) / DEG; }
  function fixAngle(a) { a = a - 360 * Math.floor(a / 360); return a < 0 ? a + 360 : a; }
  function fixHour(a) { a = a - 24 * Math.floor(a / 24); return a < 0 ? a + 24 : a; }

  function julian(y, m, d) {
    if (m <= 2) { y -= 1; m += 12; }
    var A = Math.floor(y / 100);
    var B = 2 - A + Math.floor(A / 4);
    return Math.floor(365.25 * (y + 4716)) + Math.floor(30.6001 * (m + 1)) + d + B - 1524.5;
  }

  function sunPosition(jd) {
    var D = jd - 2451545.0;
    var g = fixAngle(357.529 + 0.98560028 * D);
    var q = fixAngle(280.459 + 0.98564736 * D);
    var L = fixAngle(q + 1.915 * sin(g) + 0.020 * sin(2 * g));
    var e = 23.439 - 0.00000036 * D;
    var RA = arctan2(cos(e) * sin(L), cos(L)) / 15;
    var eqt = q / 15 - fixHour(RA);
    var decl = arcsin(sin(e) * sin(L));
    return { declination: decl, equation: eqt };
  }

  function midDay(jd, t) {
    return fixHour(12 - sunPosition(jd + t).equation);
  }

  function sunAngleTime(jd, angle, t, direction, lat) {
    var decl = sunPosition(jd + t).declination;
    var noon = midDay(jd, t);
    var num = -sin(angle) - sin(decl) * sin(lat);
    var den = cos(decl) * cos(lat);
    var r = num / den;
    if (r > 1 || r < -1) return null; // الشمس مش بتغيب/تطلع في اليوم ده
    var v = arccos(r) / 15;
    return noon + (direction === 'ccw' ? -v : v);
  }

  function asrTime(jd, factor, t, lat) {
    var decl = sunPosition(jd + t).declination;
    var angle = -arccot(factor + tan(Math.abs(lat - decl)));
    return sunAngleTime(jd, angle, t, 'cw', lat);
  }

  var METHODS = {
    egypt:   { id: 'egypt',   label: 'الهيئة المصرية العامة للمساحة', fajr: 19.5, isha: 17.5 },
    mwl:     { id: 'mwl',     label: 'رابطة العالم الإسلامي',        fajr: 18,   isha: 17 },
    umm:     { id: 'umm',     label: 'أم القرى (مكة)',                fajr: 18.5, isha: '90min' },
    karachi: { id: 'karachi', label: 'كراتشي',                        fajr: 18,   isha: 18 },
    dubai:   { id: 'dubai',   label: 'الإمارات',                      fajr: 18.2, isha: 18.2 },
    isna:    { id: 'isna',    label: 'أمريكا الشمالية (ISNA)',         fajr: 15,   isha: 15 }
  };

  var NAMES = {
    fajr: 'الفجر', sunrise: 'الشروق', dhuhr: 'الظهر', asr: 'العصر',
    maghrib: 'المغرب', isha: 'العشاء'
  };

  var PRAYERS = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'];

  /* بيرجّع كائن فيه كل المواقيت كـDate (لحظات UTC حقيقية).
     dateParts: {y, m, d} بالتاريخ المحلي اللي عايزين نحسب له. */
  function compute(dateParts, opts) {
    opts = opts || {};
    var lat = opts.lat != null ? opts.lat : 31.2001;
    var lng = opts.lng != null ? opts.lng : 29.9187;
    var method = METHODS[opts.method] || METHODS.egypt;
    var y = dateParts.y, m = dateParts.m, d = dateParts.d;

    var jdBase = julian(y, m, d) - lng / (15 * 24);
    var raw = {};
    raw.fajr = sunAngleTime(jdBase, method.fajr, 5 / 24, 'ccw', lat);
    raw.sunrise = sunAngleTime(jdBase, 0.833, 6 / 24, 'ccw', lat);
    raw.dhuhr = midDay(jdBase, 12 / 24);
    raw.asr = asrTime(jdBase, 1, 13 / 24, lat);
    raw.sunset = sunAngleTime(jdBase, 0.833, 18 / 24, 'cw', lat);
    raw.maghrib = raw.sunset;
    raw.isha = (method.isha === '90min')
      ? (raw.maghrib != null ? raw.maghrib + 1.5 : null)
      : sunAngleTime(jdBase, method.isha, 18 / 24, 'cw', lat);

    var base = Date.UTC(y, m - 1, d);
    var out = {};
    Object.keys(raw).forEach(function (k) {
      if (raw[k] == null) { out[k] = null; return; }
      var utcHours = raw[k] - lng / 15;
      // نقرّب لأقرب دقيقة (زي جداول المواقيت المعتمدة)
      var ms = base + utcHours * 3600 * 1000;
      out[k] = new Date(Math.round(ms / 60000) * 60000);
    });
    out.method = method.id;
    return out;
  }

  var api = { compute: compute, METHODS: METHODS, NAMES: NAMES, PRAYERS: PRAYERS };
  global.PrayerTimes = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
