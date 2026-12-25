{
  const $ = (i) => document.getElementById(i),
    esc = (s) => String(s).replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';');
  const HUE = [
    ['#ffd166', '#7a5600'],
    ['#9ad8f5', '#12587a'],
    ['#ffb3a0', '#8a3018'],
    ['#bfe39a', '#3f6414'],
    ['#e3b9f0', '#6d3480'],
    ['#a8c0ff', '#2b46a0'],
    ['#f7b7d0', '#872c55'],
    ['#a5e3d3', '#14634f'],
    ['#ddd2b5', '#5f5334'],
    ['#c9cede', '#454d68'],
  ];
  const hue = (c) => {
    const h =
      HUE[
        Math.max(
          0,
          S.mods.findIndex((m) => m.code === c),
        ) % HUE.length
      ];
    return `light-dark(${h[0]},${h[1]})`;
  };
  let S,
    R,
    sel,
    saving,
    dirty = false,
    week = 'all',
    editing = null,
    past = [],
    timer;
  const call = async (method, url, data) => {
    let r;
    try {
      r = await fetch(url, {
        method,
        headers: data ? { 'Content-Type': 'application/json' } : {},
        body: data && JSON.stringify(data),
      });
    } catch {
      throw Error("Can't reach the server. Check your connection and try again.");
    }
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(Error(j.error || 'Something went wrong.'), { status: r.status });
    return j;
  };
  const persist = () => {
    dirty = true;
    clearTimeout(saving);
    saving = setTimeout(flush, 500);
  };
  const flush = async () => {
    clearTimeout(saving);
    if (!dirty) return;
    dirty = false;
    try {
      await call('PUT', '/api/plan', S);
    } catch (e) {
      dirty = true;
      if (e.status === 401) {
        dirty = false;
        show('login');
        $('amsg').textContent = 'You were signed out. Sign in to carry on.';
      } else toast('Not saved: ' + e.message);
    }
  };
  addEventListener('beforeunload', (e) => {
    if (dirty) {
      flush();
      e.preventDefault();
    }
  });
  const fresh = () => ({
    mods: parseMods(SAMPLE).mods,
    prefs: { ...PREFS, days: [4] },
    saved: {},
    sample: true,
  });
  const toast = (t) => {
    $('toast').textContent = t;
    $('toast').hidden = false;
    clearTimeout(timer);
    timer = setTimeout(() => ($('toast').hidden = true), 3500);
  };
  const change = (f) => {
    past.push(JSON.stringify(S));
    if (past.length > 40) past.shift();
    f();
    recalc();
  };
  const recalc = () => {
    persist();
    compute();
  };
  const compute = () => {
    R = solve(S.mods, S.prefs);
    sel = R.plans[0]?.sel || null;
    draw();
  };
  const same = (a, b) =>
    a && b && Object.keys(a).length === Object.keys(b).length && Object.keys(a).every((k) => a[k] === b[k]);
  const chosen = (s) =>
    S.mods.filter((m) => s[m.code]).map((m) => ({ m, i: m.idx.find((i) => i.no === s[m.code]) }));
  const dayList = (d) => d.map((x) => DN[x]).join(', ');
  const hrs = (h) => (h < 0.05 ? 'no gaps' : Math.round(h * 10) / 10 + 'h gaps a week');
  function drawMods() {
    const on = S.mods.filter((m) => m.on),
      miss = on.some((m) => m.au == null);
    $('au').textContent =
      `${on.length} chosen, ${on.reduce((a, m) => a + (m.au || 0), 0)} AU${miss ? ' (some not given)' : ''}`;
    $('mods').innerHTML =
      S.mods
        .map((m, n) => {
          const full = m.idx.filter((i) => i.full).length;
          return `<div class="mod ${m.on ? '' : 'off'}"><input type="checkbox" id="on${n}" data-c="on" data-n="${n}" ${m.on ? 'checked' : ''} aria-label="Include ${esc(m.code)}"><label class="t" for="on${n}"><i class="sw" style="background:${hue(m.code)}"></i><b>${esc(m.code)}</b> ${esc(m.type)}<br><span class="soft">${esc(m.name)}${m.au == null ? '' : ', ' + m.au + ' AU'}${m.exam ? '' : ', no exam listed'}</span></label><span></span>
  <div class="ctl"><select id="pin${n}" data-c="pin" data-n="${n}" aria-label="Index for ${esc(m.code)}"><option value="">Any index</option>${m.idx.map((i) => `<option ${m.pin === i.no ? 'selected' : ''} value="${i.no}">Only ${i.no}${i.full ? ' (full)' : ''}</option>`).join('')}</select><button class="plain" id="ed${n}" data-a="edit" data-n="${n}" aria-label="Edit ${esc(m.code)}">Edit</button><button class="plain" id="rm${n}" data-a="remove" data-n="${n}" aria-label="Remove ${esc(m.code)}">Remove</button></div>
  ${
    full
      ? `<div class="ctl chips"><span class="soft">Marked full:</span>${m.idx
          .filter((i) => i.full)
          .map(
            (i) =>
              `<button data-a="unfull" data-code="${esc(m.code)}" data-no="${i.no}" aria-label="Mark ${i.no} as open again">${i.no} reopen</button>`,
          )
          .join('')}</div>`
      : ''
  }</div>`;
        })
        .join('') || '<p class="soft">No mods yet. Add the ones you plan to take.</p>';
  }
  function drawPrefs() {
    const p = S.prefs,
      s = (k, l) =>
        `<select id="p-${k}" data-c="pref" data-k="${k}" aria-label="How much this matters">${l.map((t, v) => `<option value="${v}" ${p[k] === v ? 'selected' : ''}>${t}</option>`).join('')}</select>`,
      must = ['Off', 'Prefer', 'Must'],
      lot = ['Off', 'Prefer', 'A lot'],
      tm = (k, from, to, lab) =>
        `<select id="p-${k}" data-c="pref" data-k="${k}" aria-label="${lab}">${Array.from(
          { length: (to - from) / 60 + 1 },
          (_, n) => from + n * 60,
        )
          .map((t) => `<option value="${t}" ${p[k] === t ? 'selected' : ''}>${clock(t)}</option>`)
          .join('')}</select>`;
    $('prefs').innerHTML =
      `<div class="pref"><span>Nothing before ${tm('from', 510, 690, 'Earliest start')}</span>${s('early', must)}</div><div class="pref"><span>Nothing after ${tm('till', 990, 1290, 'Latest finish')}</span>${s('late', must)}</div>
  <div class="pref"><span>Keep these days free</span>${s('free', must)}<div class="days">${[0, 1, 2, 3, 4].map((d) => `<button id="day${d}" data-a="day" data-n="${d}" aria-pressed="${p.days.includes(d)}">${DN[d]}</button>`).join('')}</div></div>
  <div class="pref"><span>Fewer days on campus</span>${s('few', lot)}</div><div class="pref"><span>Short gaps between classes</span>${s('gaps', lot)}</div><div class="pref"><span>An hour for lunch, 11:30am to 2pm</span>${s('lunch', lot)}</div>`;
  }
  function drawGrid() {
    const ev = chosen(sel).flatMap(({ m, i }) =>
        i.slots.filter((s) => week === 'all' || (s.w >> week) & 1).map((s) => ({ ...s, m })),
      ),
      every = chosen(sel).flatMap((x) => x.i.slots);
    const nd = every.some((s) => s.d === 5) ? 6 : 5,
      a = Math.floor((Math.min(...every.map((s) => s.s)) - 30) / 60) * 60 + 30,
      b = Math.max(...every.map((s) => s.e)),
      H = Math.ceil((b - a) / 60),
      px = 68 / 60;
    let h =
      '<div></div>' +
      DN.slice(0, nd)
        .map((d) => `<div class="dh">${d}</div>`)
        .join('') +
      `<div class="tm">${Array.from({ length: H }, (_, n) => `<span style="top:${n * 68 + 2}px">${hm(a + n * 60)}</span>`).join('')}</div>`;
    for (let d = 0; d < nd; d++) {
      const l = ev.filter((s) => s.d === d).sort((x, y) => x.s - y.s);
      let g = [],
        end = 0;
      const done = () => {
        const n = Math.max(...g.map((s) => s.l)) + 1;
        g.forEach((s) => (s.n = n));
      };
      for (const s of l) {
        if (g.length && s.s >= end) {
          done();
          g = [];
          end = 0;
        }
        let k = 0;
        while (g.some((o) => o.l === k && o.e > s.s)) k++;
        s.l = k;
        g.push(s);
        end = Math.max(end, s.e);
      }
      if (g.length) done();
      h += `<div class="col">${l.map((s) => `<div class="cls" style="top:${(s.s - a) * px}px;height:${(s.e - s.s) * px}px;left:${(s.l / s.n) * 100}%;width:${100 / s.n}%;background:${hue(s.m.code)}" title="${esc(`${s.m.code} ${s.k}, ${clock(s.s)} to ${clock(s.e)}, ${s.v} ${weekText(s.w)}`)}"><b>${esc(s.m.code)}</b>${esc(s.k)} ${esc(s.v)}${s.w === ALL ? '' : '<br>' + weekText(s.w)}</div>`).join('')}</div>`;
    }
    $('grid').innerHTML = `<div class="grid" style="--d:${nd};--h:${H * 68}px">${h}</div>`;
  }
  function drawIdx() {
    const c = chosen(sel);
    $('idx').innerHTML = c
      .map(({ m, i }) => {
        const rest = c.filter((x) => x.m !== m),
          k = sig(i),
          al = m.idx
            .filter(
              (x) => x !== i && usable({ ...m, pin: '' }, x, S.prefs) && !rest.some((r) => clash(r.i, x)),
            )
            .sort((x, y) => (sig(y) === k) - (sig(x) === k));
        return `<div class="idx"><span><i class="sw" style="background:${hue(m.code)}"></i><b>${esc(m.code)}</b> <span class="soft">${esc(m.name)}</span></span><span class="no">${i.no}</span><div class="chips">${al.length ? `<span class="soft">Backups:</span>${al.map((x) => `<button data-a="swap" data-code="${esc(m.code)}" data-no="${x.no}">${x.no}${sig(x) === k ? ' same times' : ''}</button>`).join('')}` : '<span class="soft">No backup fits this plan</span>'}</div><button data-a="full" data-code="${esc(m.code)}" data-no="${i.no}" aria-label="Mark index ${i.no} as full">Mark full</button></div>`;
      })
      .join('');
  }
  function drawSaved() {
    $('saved').innerHTML = ['A', 'B', 'C']
      .map((k) => {
        const s = S.saved[k];
        return `<div class="row" style="padding:4px 0"><b>Plan ${k}</b>${
          s
            ? `<span class="soft" style="flex:1 1 200px">${Object.entries(s)
                .map(([c, n]) => esc(c) + ' ' + esc(n))
                .join(
                  ', ',
                )}</span><button data-a="load" data-k="${k}" aria-label="View plan ${k}">View</button>`
            : '<span class="soft" style="flex:1">Empty</span>'
        }<button data-a="save" data-k="${k}" ${sel ? '' : 'disabled'} aria-label="Save current timetable as plan ${k}">${s ? 'Replace' : 'Save current'}</button></div>`;
      })
      .join('');
  }
  function drawPlan() {
    $('out').hidden = !sel;
    if (sel) {
      const at = R.plans.findIndex((p) => same(p.sel, sel));
      $('plans').innerHTML = R.plans
        .map(
          (p, n) =>
            `<button data-a="pick" data-n="${n}" aria-pressed="${n === at}"><b>${n + 1}. ${dayList(p.used) || 'Online only'}</b>${clock(p.first)} to ${clock(p.last)}<br>${hrs(p.gap)}</button>`,
        )
        .join('');
      const k = Object.keys(S.saved).find((k) => same(S.saved[k], sel));
      $('pt').textContent =
        (at < 0 ? 'Your own mix' : 'Timetable ' + (at + 1)) + (k ? `, saved as plan ${k}` : '');
      drawGrid();
      drawIdx();
    }
    drawSaved();
  }
  function draw() {
    const f = document.activeElement?.id;
    $('sample').hidden = !S.sample;
    $('undo').disabled = !past.length;
    $('sum').textContent = !S.mods.some((m) => m.on)
      ? 'Add mods to start'
      : R.total
        ? `${R.total.toLocaleString()}${R.complete ? '' : '+'} clash-free timetable${R.total > 1 ? 's' : ''}${R.plans.length < R.total ? `, best ${R.plans.length} shown` : ', best first'}${R.complete ? '' : ' from a partial search'}`
        : 'No clash-free timetable yet';
    $('why').hidden = !R.why.length;
    $('why').innerHTML =
      "<h2>These mods don't fit together yet</h2>" +
      R.why.map((w) => `<p>${esc(w)}</p>`).join('') +
      '<p class="soft">Try relaxing a preference, choosing “Any index”, or unticking a mod.</p>';
    drawMods();
    drawPrefs();
    drawPlan();
    if (f && document.activeElement?.id !== f) $(f)?.focus();
  }
  const copy = async (t, ok) => {
    try {
      await navigator.clipboard.writeText(t);
      toast(ok);
    } catch {
      open(null, t);
      $('dt').textContent = 'Copy this text';
      $('text').select();
    }
  };
  function open(n, t) {
    editing = n;
    $('dt').textContent = n == null ? 'Add mods' : 'Edit ' + S.mods[n].code;
    $('text').value = t;
    $('msg').textContent = '';
    if (!$('dlg').open) $('dlg').showModal();
  }
  const find = (e) => S.mods.find((m) => m.code === e.code)?.idx.find((i) => i.no === e.no);
  const act = {
    undo() {
      if (past.length) {
        S = JSON.parse(past.pop());
        recalc();
        toast('Undone');
      }
    },
    export() {
      copy(
        S.mods.map(toText).join('\n\n'),
        'Copied. Paste it into Add mods on another device, or send it to a friend.',
      );
    },
    clear() {
      change(() => {
        S.mods = [];
        S.saved = {};
        S.sample = false;
      });
      open(null, '');
    },
    add() {
      open(null, '');
    },
    edit(d) {
      open(+d.n, toText(S.mods[d.n]));
    },
    close() {
      $('dlg').close();
    },
    remove(d) {
      const c = S.mods[d.n].code;
      change(() => S.mods.splice(d.n, 1));
      toast(c + ' removed. Undo is at the top.');
    },
    day(d) {
      change(() => {
        const p = S.prefs,
          n = +d.n;
        p.days = p.days.includes(n) ? p.days.filter((x) => x !== n) : [...p.days, n];
      });
    },
    pick(d) {
      sel = R.plans[d.n].sel;
      const x = $('plans').parentNode.scrollLeft;
      drawPlan();
      $('plans').parentNode.scrollLeft = x;
    },
    swap(d) {
      sel = { ...sel, [d.code]: d.no };
      drawPlan();
    },
    full(d) {
      change(() => (find(d).full = true));
      toast(d.no + ' marked full. Showing the best timetable without it.');
    },
    unfull(d) {
      change(() => (find(d).full = false));
    },
    save(d) {
      past.push(JSON.stringify(S));
      S.saved[d.k] = { ...sel };
      persist();
      $('undo').disabled = false;
      drawPlan();
      toast('Saved as plan ' + d.k);
    },
    load(d) {
      const s = S.saved[d.k],
        c = chosen(s);
      if (c.length !== Object.keys(s).length || c.some((x) => !x.i))
        return toast('Plan ' + d.k + ' uses a mod or index you have since removed.');
      sel = { ...s };
      drawPlan();
      $('out').scrollIntoView();
      const bad = c.filter((x) => x.i.full).map((x) => x.i.no),
        cl = c.some((x, n) => c.slice(n + 1).some((y) => clash(x.i, y.i)));
      if (bad.length || cl)
        toast(
          cl
            ? 'This plan now has a clash, because its times changed.'
            : bad.join(', ') + ' in this plan is marked full.',
        );
    },
    copy() {
      copy(
        chosen(sel)
          .map(({ m, i }) => `${m.code}\t${i.no}\t${m.type}`)
          .join('\n'),
        'Index numbers copied',
      );
    },
  };
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-a]');
    if (b) act[b.dataset.a](b.dataset);
  });
  document.addEventListener('change', (e) => {
    const t = e.target,
      d = t.dataset;
    if (!d.c) return;
    if (d.c === 'week') {
      week = t.value === 'all' ? 'all' : +t.value;
      if (sel) drawGrid();
    } else
      change(() => {
        if (d.c === 'on') S.mods[d.n].on = t.checked;
        if (d.c === 'pin') S.mods[d.n].pin = t.value;
        if (d.c === 'pref') S.prefs[d.k] = +t.value;
      });
  });
  $('form').addEventListener('submit', (e) => {
    e.preventDefault();
    const r = parseMods($('text').value),
      bad = r.mods.filter((m) => !m.idx.length);
    if (!r.mods.length)
      return ($('msg').textContent = 'No mod found. Start with a line like: SM1234 Mod name 3 AU Core');
    if (bad.length)
      return ($('msg').textContent = `${bad[0].code} has no classes with an index, day and time.`);
    if (editing != null && r.mods.length > 1)
      return ($('msg').textContent = 'You are editing one mod. Use Add mods for several.');
    change(() => {
      for (const m of r.mods) {
        const n = editing != null ? editing : S.mods.findIndex((x) => x.code === m.code),
          old = S.mods[n];
        if (old) {
          m.on = old.on;
          m.pin = m.idx.some((i) => i.no === old.pin) ? old.pin : '';
          m.idx.forEach((i) => (i.full = !!old.idx.find((x) => x.no === i.no)?.full));
          S.mods[n] = m;
          S.mods = S.mods.filter((x, k) => k === n || x.code !== m.code);
        } else S.mods.push(m);
      }
      if (editing == null) S.sample = false;
    });
    $('dlg').close();
    toast(
      r.skipped.length
        ? `Saved, but ${r.skipped.length} line${r.skipped.length > 1 ? 's were' : ' was'} not understood: “${r.skipped[0].slice(0, 60)}”`
        : 'Saved',
    );
  });
  $('week').innerHTML =
    '<option value="all">All weeks</option>' +
    Array.from({ length: 13 }, (_, n) => `<option value="${n + 1}">Week ${n + 1}</option>`).join('');

  // Profile screens
  const VIEWS = {
    signup: ['Create your profile', ['name', 'email', 'pw'], 'Create profile'],
    login: ['Sign in', ['email', 'pw'], 'Sign in'],
    verify: ['Check your email', ['code'], 'Confirm email'],
    forgot: ['Forgot your password?', ['email'], 'Send a code'],
    reset: ['Choose a new password', ['code', 'pw'], 'Save password'],
  };
  let view, codeId;
  const drawRules = () =>
    ($('rules').innerHTML = PASSWORD_RULES.map(([t, f]) => {
      const ok = f($('apw').value);
      return `<li class="${ok ? 'ok' : ''}">${ok ? '✓' : '○'} ${esc(t)}<span class="sr">${ok ? ', done' : ', still needed'}</span></li>`;
    }).join(''));
  function show(v) {
    view = v;
    const [t, f, b] = VIEWS[v],
      make = v === 'signup' || v === 'reset';
    $('auth').hidden = false;
    $('app').hidden = true;
    $('ah').textContent = t;
    $('ago').textContent = b;
    $('amsg').textContent = '';
    for (const k of ['name', 'email', 'code', 'pw']) {
      $('f-' + k).hidden = !f.includes(k);
      $('a' + k).disabled = !f.includes(k);
    }
    $('apw').value = '';
    $('acode').value = '';
    $('apw').autocomplete = make ? 'new-password' : 'current-password';
    $('rules').hidden = $('warn').hidden = !make;
    drawRules();
    $('ahint').hidden = !$('f-code').offsetParent;
    $('ahint').textContent =
      `If ${$('aemail').value || 'your email'} can be used here, a 6-digit code is on its way. It works for 15 minutes, and may land in junk.`;
    $('links').innerHTML =
      (v === 'signup' || v === 'verify'
        ? '<button type="button" class="plain" data-v="login">I already have a profile</button>'
        : '<button type="button" class="plain" data-v="signup">Create a profile</button>') +
      (v === 'login'
        ? '<button type="button" class="plain" data-v="forgot">Forgot password</button>'
        : v === 'verify'
          ? '<button type="button" class="plain" data-v="signup">Start again</button>'
          : v === 'signup'
            ? ''
            : '<button type="button" class="plain" data-v="login">Back to sign in</button>');
    $('a' + f[0]).focus();
  }
  $('links').addEventListener('click', (e) => {
    const v = e.target.dataset.v;
    if (v) show(v);
  });
  $('apw').addEventListener('input', drawRules);
  $('peek').addEventListener('click', () => {
    const on = $('apw').type === 'password';
    $('apw').type = on ? 'text' : 'password';
    $('peek').textContent = on ? 'Hide' : 'Show';
  });
  $('aform').addEventListener('submit', async (e) => {
    e.preventDefault();
    const email = $('aemail').value.trim(),
      password = $('apw').value,
      code = $('acode').value,
      v = view,
      f = VIEWS[v][1];
    const bad =
      (f.includes('email') && checkEmail(email)) ||
      ((v === 'signup' || v === 'reset') && checkPassword(password));
    if (bad) return ($('amsg').textContent = bad);
    $('ago').disabled = true;
    $('amsg').textContent = '';
    try {
      if (v === 'signup') {
        codeId = (await call('POST', '/api/signup', { name: $('aname').value, email, password })).id;
        show('verify');
      } else if (v === 'forgot') {
        codeId = (await call('POST', '/api/forgot', { email })).id;
        show('reset');
      } else {
        await call(
          'POST',
          { verify: '/api/verify', login: '/api/login', reset: '/api/reset' }[v],
          v === 'login' ? { email, password } : { id: codeId, code, password },
        );
        await boot();
      }
    } catch (x) {
      $('amsg').textContent = x.message;
    } finally {
      $('ago').disabled = false;
    }
  });
  act.logout = async () => {
    try {
      await flush();
      await call('POST', '/api/logout', {});
      dirty = false;
      location.reload();
    } catch (e) {
      toast(e.message);
    }
  };
  act.account = () => {
    $('dpw').value = '';
    $('dmsg').textContent = '';
    $('acc').showModal();
  };
  act.accclose = () => $('acc').close();
  $('dform').addEventListener('submit', async (e) => {
    e.preventDefault();
    clearTimeout(saving);
    try {
      await call('POST', '/api/delete', { password: $('dpw').value });
      dirty = false;
      location.reload();
    } catch (x) {
      $('dmsg').textContent = x.message;
    }
  });
  async function boot() {
    let u;
    try {
      u = await call('GET', '/api/me');
    } catch (e) {
      show(e.status === 401 ? 'signup' : 'login');
      if (e.status !== 401) $('amsg').textContent = e.message;
      return;
    }
    $('auth').hidden = true;
    $('app').hidden = false;
    $('apw').value = '';
    $('who').textContent = u.name;
    $('acce').textContent = `${u.name}, ${u.email}`;
    past = [];
    S = u.plan || fresh();
    S.saved ||= {};
    compute();
  }
  boot();
}
