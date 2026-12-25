// The planner's brain: reads class schedules and finds clash-free timetables.
// Times are minutes after midnight. Weeks are stored as bits, so bit 3 on means week 3.

const DAYS = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'],
  DN = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
  ALL = (1 << 14) - 2;
const mins = (s) => +s.slice(0, 2) * 60 + +s.slice(2),
  hm = (m) => String((m / 60) | 0).padStart(2, '0') + String(m % 60).padStart(2, '0'),
  clock = (m) => {
    const h = (m / 60) | 0;
    return (h % 12 || 12) + ':' + String(m % 60).padStart(2, '0') + (h < 12 ? 'am' : 'pm');
  };
const ODD = [1, 3, 5, 7, 9, 11, 13].reduce((a, w) => a | (1 << w), 0),
  EVEN = ALL & ~ODD;

// Turns 'Wk2-13' or 'odd weeks' into week bits. No mention of weeks means every week.
function weeksOf(s) {
  if (/\bodd\b/i.test(s)) return ODD;
  if (/\beven\b/i.test(s)) return EVEN;
  const m = s.match(/\b(?:wks?|weeks?)\.?\s*(\d[\d,\-\s]*)/i);
  if (!m) return ALL;
  let k = 0;
  for (const p of m[1].replace(/\s+/g, '').split(',')) {
    if (!p) continue;
    const [a, b] = p.split('-').map(Number);
    for (let w = a; w <= (b || a); w++) if (w > 0 && w < 14) k |= 1 << w;
  }
  return k || ALL;
}

// The reverse of weeksOf: week bits back to text.
function weekText(k) {
  if (k === ALL) return '';
  if (k === ODD) return 'odd weeks';
  if (k === EVEN) return 'even weeks';
  const o = [];
  for (let w = 1; w < 14; w++)
    if ((k >> w) & 1) {
      let e = w;
      while (e < 13 && (k >> (e + 1)) & 1) e++;
      o.push(e > w ? w + '-' + e : '' + w);
      w = e;
    }
  return 'Wk' + o.join(',');
}
const TIME = /\b([0-2]\d[0-5]\d)\s*(?:-|–|to)\s*([0-2]\d[0-5]\d)\b/i;

// Reads pasted text into mods. Lines it can't understand come back in 'skipped'.
function parseMods(text) {
  const mods = [],
    skipped = [];
  let m = null,
    ix = null;
  for (const raw of text.split(/\r?\n/)) {
    const l = raw.replace(/\s+/g, ' ').trim();
    if (!l || /^index\b.*\btype\b/i.test(l)) continue;
    const ex = l.match(/^exam:?\s+(\d{4}-\d\d-\d\d)\s+(.*)/i),
      t = l.match(TIME);
    if (ex) {
      const e = ex[2].match(TIME);
      if (m && e && mins(e[1]) < mins(e[2])) m.exam = { date: ex[1], s: mins(e[1]), e: mins(e[2]) };
      else skipped.push(l);
      continue;
    }
    const h = !(t && /^\d/.test(l)) && l.match(/^([A-Z]{2,3}\d{3,4}[A-Z]?)\b\s*(.*)$/i);
    if (h && !t) {
      const a = h[2].match(/(\d+(?:\.\d+)?)\s*AU\b/i),
        ty = h[2].match(/\b(Core|MPE|ICC|BDE)\s*$/i);
      const name = (a ? h[2].slice(0, a.index) : h[2].replace(/\b(Core|MPE|ICC|BDE)\s*$/i, ''))
        .replace(/[*^#]+/g, '')
        .trim();
      m = {
        code: h[1].toUpperCase(),
        name,
        au: a ? +a[1] : null,
        type: ty ? { core: 'Core' }[ty[1].toLowerCase()] || ty[1].toUpperCase() : 'Core',
        on: true,
        pin: '',
        exam: null,
        idx: [],
      };
      mods.push(m);
      ix = null;
      continue;
    }
    const n = l.match(/^(\d{4,6})(?=\s|$)(?!\s*(?:-|–|to)\s*\d{4}\b)/i);
    if (n && m) {
      ix = m.idx.find((x) => x.no === n[1]);
      if (!ix) m.idx.push((ix = { no: n[1], full: false, slots: [] }));
    }
    const rest = n ? l.slice(n[0].length).trim() : l;
    if (!rest && n) continue;
    const d = rest.match(/\b(MON|TUE|WED|THU|FRI|SAT)[A-Z]*\b/i),
      q = rest.match(TIME);
    if (!m || !ix || !d || !q || mins(q[1]) >= mins(q[2])) {
      skipped.push(l);
      continue;
    }
    const after = rest.slice(q.index + q[0].length);
    ix.slots.push({
      k: (rest.slice(0, d.index).trim().split(' ')[0] || 'CLASS').toUpperCase(),
      d: DAYS.indexOf(d[1].toUpperCase()),
      s: mins(q[1]),
      e: mins(q[2]),
      w: weeksOf(after),
      v: after
        .replace(/(teaching\s*)?\b(wks?|weeks?)\.?\s*\d[\d,\-\s]*/i, '')
        .replace(/\b(odd|even)\b(\s*weeks?)?/i, '')
        .trim(),
    });
  }
  for (const x of mods) x.idx = x.idx.filter((i) => i.slots.length);
  return { mods, skipped };
}

// Writes a mod back out in the format that parseMods reads.
const toText = (m) =>
  [
    [m.code, m.name, m.au == null ? '' : m.au + ' AU', m.type].filter(Boolean).join(' '),
    m.exam ? `Exam ${m.exam.date} ${hm(m.exam.s)}-${hm(m.exam.e)}` : '',
    ...m.idx.flatMap((i) =>
      i.slots.map((s) =>
        [i.no, s.k, DAYS[s.d], hm(s.s) + '-' + hm(s.e), s.v, weekText(s.w)].filter(Boolean).join(' '),
      ),
    ),
  ]
    .filter(Boolean)
    .join('\n');

// Two classes clash if they share a day, their times overlap and they share a week.
const hit = (a, b) => a.d === b.d && a.s < b.e && b.s < a.e && (a.w & b.w) !== 0;
const clash = (x, y) => x.slots.some((a) => y.slots.some((b) => hit(a, b)));
const examClash = (a, b) =>
  a.exam && b.exam && a.exam.date === b.exam.date && a.exam.s < b.exam.e && b.exam.s < a.exam.e;

// Is this index allowed by the full list, the fixed index and the 'Must' preferences?
const usable = (m, i, p) =>
  !i.full &&
  (!m.pin || m.pin === i.no) &&
  i.slots.every(
    (s) =>
      !(p.early === 2 && s.s < p.from) &&
      !(p.late === 2 && s.e > p.till) &&
      !(p.free === 2 && p.days.includes(s.d)),
  );

// A fingerprint of an index's times. Indexes with the same one are interchangeable.
const sig = (i) =>
  i.slots
    .map((s) => [s.d, s.s, s.e, s.w, /online/i.test(s.v)].join())
    .sort()
    .join('|');

// The indexes of one mod worth trying, with only one kept for each set of times.
function options(m, p) {
  const g = new Map();
  for (const i of m.idx)
    if (usable(m, i, p) && !i.slots.some((a, n) => i.slots.some((b, k) => k > n && hit(a, b)))) {
      const k = sig(i);
      if (!g.has(k)) g.set(k, i);
    }
  return [...g.values()];
}

// Measures a timetable, averaged over the 13 teaching weeks: days, gaps and lunches.
function measure(list) {
  const by = [[], [], [], [], [], []];
  let first = 1440,
    last = 0;
  for (const i of list)
    for (const s of i.slots) {
      by[s.d].push(s);
      if (s.s < first) first = s.s;
      if (s.e > last) last = s.e;
    }
  let days = 0,
    gap = 0,
    nolunch = 0;
  const used = [];
  by.forEach((b, d) => {
    if (!b.length) return;
    b.sort((x, y) => x.s - y.s);
    const c = b.filter((s) => !/online/i.test(s.v));
    if (c.length) used.push(d);
    for (let w = 1; w < 14; w++) {
      let end = 0,
        any = false,
        free = 690,
        lunch = false;
      for (const s of c)
        if ((s.w >> w) & 1) {
          if (any && s.s > end) gap += s.s - end;
          any = true;
          if (s.e > end) end = s.e;
          if (Math.min(s.s, 840) - free >= 60) lunch = true;
          if (s.e > free) free = s.e;
        }
      if (any) {
        days++;
        if (!lunch && 840 - free < 60) nolunch++;
      }
    }
  });
  return { first, last, days: days / 13, used, gap: gap / 13 / 60, nolunch: nolunch / 13, by };
}

// Turns measurements and preferences into one number. Lower is better. Tune the weights here.
function score(list, p) {
  const m = measure(list);
  let e = 0,
    l = 0,
    f = 0;
  m.by.forEach((b, d) => {
    if (b.length && p.days.includes(d)) f++;
    for (const s of b) {
      if (s.s < p.from) e++;
      if (s.e > p.till) l++;
    }
  });
  m.score =
    (p.early ? e * 3 : 0) +
    (p.late ? l * 3 : 0) +
    (p.free ? f * 7 : 0) +
    p.few * m.days * 3 +
    p.gaps * m.gap * 1.5 +
    p.lunch * m.nolunch * 2.5;
  delete m.by;
  return m;
}

// Tries one index per mod and backs up as soon as two clash.
function search(mods, p, max, leaf) {
  // depth-first, fewest options first; returns false when the limit stops it
  const o = mods
      .map((m) => ({ m, o: options(m, p).sort((a, b) => score([a], p).score - score([b], p).score) }))
      .sort((a, b) => a.o.length - b.o.length),
    pick = [];
  let n = 0,
    ok = true;
  (function go(k) {
    if (k === o.length) return leaf(pick, o) !== false;
    for (const i of o[k].o) {
      if (++n > max) {
        ok = false;
        return false;
      }
      if (pick.some((x) => clash(x, i))) continue;
      pick.push(i);
      const r = go(k + 1);
      pick.pop();
      if (!r) return false;
    }
    return true;
  })(0);
  return ok;
}

// Main entry: returns the best 40 timetables, or the reasons why none fit.
function solve(all, p) {
  const mods = all.filter((m) => m.on),
    why = [];
  if (!mods.length) return { plans: [], total: 0, why: [], complete: true };
  mods.forEach((a, i) =>
    mods.slice(i + 1).forEach((b) => {
      if (examClash(a, b)) why.push(`The exams for ${a.code} and ${b.code} overlap.`);
    }),
  );
  if (why.length) return { plans: [], total: 0, why, complete: true };
  let plans = [],
    total = 0;
  const complete = search(mods, p, 150000, (pick, o) => {
    total++;
    const m = score(pick, p);
    if (plans.length < 40 || m.score < plans[plans.length - 1].score) {
      m.sel = Object.fromEntries(o.map((x, k) => [x.m.code, pick[k].no]));
      plans.push(m);
      if (plans.length >= 400) {
        plans.sort((a, b) => a.score - b.score);
        plans.length = 40;
      }
    }
  });
  plans.sort((a, b) => a.score - b.score);
  plans = plans.slice(0, 40);
  if (!total) {
    for (const m of mods)
      if (!options(m, p).length)
        why.push(`No index of ${m.code} fits your must-haves, fixed index or full list.`);
    if (!why.length)
      mods.forEach((a, i) =>
        mods.slice(i + 1).forEach((b) => {
          const A = options(a, p),
            B = options(b, p);
          if (A.every((x) => B.every((y) => clash(x, y))))
            why.push(`Every index of ${a.code} clashes with every index of ${b.code}.`);
        }),
      );
    if (!why.length) {
      const drop = mods
        .filter((m) => {
          let f = false;
          search(
            mods.filter((x) => x !== m),
            p,
            20000,
            () => {
              f = true;
              return false;
            },
          );
          return f;
        })
        .map((m) => m.code);
      why.push(
        complete
          ? 'These mods clash as a group, though each pair can fit.'
          : 'The search stopped before finding a timetable that fits.',
      );
      if (drop.length) why.push('It works if you leave out ' + drop.join(' or ') + '.');
    }
  }
  return { plans, total, why, complete };
}

// Made-up mods shown to new users.
const SAMPLE = `SM1001 Programming basics 3 AU Core
Exam 2027-04-27 0900-1100
10101 LEC MON 1030-1220 LT1
10101 LAB TUE 0830-1020 LAB1 even weeks
10102 LEC MON 1030-1220 LT1
10102 LAB WED 1330-1520 LAB1 even weeks
10103 LEC MON 1030-1220 LT1
10103 LAB THU 1330-1520 LAB2 odd weeks
10104 LEC MON 1030-1220 LT1
10104 LAB THU 1330-1520 LAB3 odd weeks
SM1002 Discrete maths 3 AU Core
Exam 2027-04-30 1300-1500
10201 LEC TUE 1030-1220 LT2
10201 TUT MON 0830-0920 TR4 Wk2-13
10202 LEC TUE 1030-1220 LT2
10202 TUT THU 1030-1120 TR4 Wk2-13
10203 LEC TUE 1030-1220 LT2
10203 TUT MON 1330-1420 TR6 Wk2-13
SM2003 Data structures 4 AU Core
Exam 2027-05-04 0900-1130
20301 LEC THU 0830-1020 LT1
20301 LAB THU 1330-1520 LAB4 even weeks
20302 LEC THU 0830-1020 LT1
20302 LAB FRI 1030-1220 LAB4 even weeks
20303 LEC WED 1530-1720 LT5
20303 LAB THU 1330-1520 LAB5 even weeks
20304 LEC WED 1530-1720 LT5
20304 LAB MON 1530-1720 LAB5 odd weeks
SM3101 Interface design 3 AU MPE
31001 SEM TUE 1330-1620 STUDIO1
31002 SEM FRI 0930-1220 STUDIO1
31003 SEM THU 1530-1820 STUDIO2
SM0001 Inquiry and writing 2 AU ICC
50001 TUT MON 1330-1520 HIVE1
50002 TUT TUE 1330-1520 HIVE2
50003 TUT WED 1030-1220 HIVE1
50004 TUT THU 1130-1320 HIVE3
SM9001 Everyday psychology 3 AU BDE
Exam 2027-05-06 1300-1500
90001 LEC WED 1830-2020 ONLINE
90001 TUT TUE 1630-1720 TR9 Wk3-12
90002 LEC WED 1830-2020 ONLINE
90002 TUT MON 1430-1520 TR9 Wk3-12`;
const PREFS = { early: 1, from: 570, late: 1, till: 1110, free: 1, days: [4], few: 1, gaps: 1, lunch: 1 };

if (typeof module !== 'undefined')
  module.exports = { SAMPLE, PREFS, parseMods, toText, solve, clash, sig, weeksOf, weekText, ODD, EVEN };
