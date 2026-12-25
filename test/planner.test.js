const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../public/logic.js');
const { checkPassword, checkEmail } = require('../public/rules.js');

const mods = () => L.parseMods(L.SAMPLE).mods;

// Counts timetables the slow way, by filling in every 10 minutes of every week.
function countSlowly(list) {
  const choices = list.map((m) => [...new Map(m.idx.map((i) => [L.sig(i), i])).values()]);
  let count = 0;
  (function pick(k, chosen) {
    if (k < choices.length) return choices[k].forEach((i) => pick(k + 1, [...chosen, i]));
    const taken = new Set();
    for (const i of chosen)
      for (const s of i.slots)
        for (let w = 1; w <= 13; w++)
          if ((s.w >> w) & 1)
            for (let t = s.s; t < s.e; t += 10) {
              const key = `${w},${s.d},${t}`;
              if (taken.has(key)) return;
              taken.add(key);
            }
    count++;
  })(0, []);
  return count;
}

test('finds exactly the timetables a slow count finds', () => {
  assert.equal(L.solve(mods(), L.PREFS).total, countSlowly(mods()));
});

test('a mod survives being written out and read back', () => {
  assert.deepEqual(L.parseMods(mods().map(L.toText).join('\n')).mods, mods());
});

test('odd and even week classes can share a time', () => {
  const at = (w) => ({ slots: [{ d: 0, s: 570, e: 680, w }] });
  assert.equal(L.clash(at(L.ODD), at(L.EVEN)), false);
  assert.equal(L.clash(at(L.ODD), at(L.ODD)), true);
});

test('overlapping exams are reported', () => {
  const list = mods();
  list[1].exam = list[0].exam;
  assert.match(L.solve(list, L.PREFS).why[0], /exams .* overlap/);
});

test('an index marked full is never used', () => {
  const list = mods();
  list[0].idx[0].full = true;
  const no = list[0].idx[0].no;
  assert.ok(L.solve(list, L.PREFS).plans.every((p) => p.sel[list[0].code] !== no));
});

test('sign-up rules', () => {
  assert.equal(checkEmail('john@e.ntu.edu.sg'), '');
  for (const e of ['john@gmail.com', 'john@ntu.edu.sg', 'john@e.ntu.edu.sg.evil.com', 'a@b@e.ntu.edu.sg'])
    assert.notEqual(checkEmail(e), '', e);
  assert.equal(checkPassword('Abc12!'), '');
  for (const p of ['Ab1!x', 'abc12!', 'ABC12!', 'Abcde!', 'Abc123']) assert.notEqual(checkPassword(p), '', p);
});
