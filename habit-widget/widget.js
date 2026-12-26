// Habit tracker: several habits, each with a tick for the day and a streak. With one habit it shows that one large.
const settingsOf = ctx => ctx.settings ?? Object.fromEntries(Object.entries(widget.settings).map(([key, s]) => [key, s.default]));

const DAY = 86400000;
const dayAt = (year, month, day) => Date.UTC(year, month - 1, day) / DAY;
const FORMATS = new Map(), formatOf = (locale, options) => { const key = locale + JSON.stringify(options); if (!FORMATS.has(key)) FORMATS.set(key, new Intl.DateTimeFormat(locale, options)); return FORMATS.get(key); };
const dayOf = (when, zone) => {
  if (typeof when === "string" && /^\d{4}-\d{2}-\d{2}([T ][\d:.]+)?$/.test(when)) return dayAt(+when.slice(0, 4), +when.slice(5, 7), +when.slice(8, 10));
  if (typeof when === "number" && Math.abs(when) < 1e7) return when;
  const date = new Date(typeof when === "number" && when >= 1e9 && when < 4e9 ? when * 1000 : when ?? NaN), p = {};
  if (isNaN(date)) return NaN;
  for (const { type, value } of formatOf("en-US", { timeZone: zone, year: "numeric", month: "numeric", day: "numeric" }).formatToParts(date)) p[type] = +value;
  return dayAt(p.year, p.month, p.day);
};
const partsOf = day => { const d = new Date(day * DAY); return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, n: d.getUTCDate(), weekday: d.getUTCDay() }; };
const sayDay = (day, locale, options = { weekday: "short", month: "short", day: "numeric" }) => formatOf(locale, { ...options, timeZone: "UTC" }).format(new Date(day * DAY));
const daysFrom = (first, n) => Array.from({ length: n }, (_, i) => first + i);
const midnights = (now, n = 3) => Array.from({ length: n }, (_, i) => { const d = new Date(now); return { at: new Date(d.getFullYear(), d.getMonth(), d.getDate() + i + 1).getTime() + 1000, state: {} }; });
const weekOf = (day, firstWeekday = 0) => daysFrom(day - (partsOf(day).weekday - firstWeekday + 7) % 7, 7);
const streak = (markOf, today) => { if (markOf(today) === false) return 0; let n = 0; for (let day = markOf(today) ? today : today - 1; markOf(day) && n < 3660; day--) n++; return n; };
const bestStreak = (markOf, first, today) => { let best = 0, run = 0; for (let day = first; day <= today; day++) { run = markOf(day) ? run + 1 : 0; best = Math.max(best, run); } return best; };

const FULL = { maxWidth: "infinity", maxHeight: "infinity" };
const LEFT = { maxWidth: "infinity", frameAlign: "leading" };
const GROUND = { light: "#FFFFFF", dark: "#15171B" }, WELL = { light: "#E9ECEF", dark: "#2B2F36" }, INK = { light: "#16181D", dark: "#F1F3F5" };
const GRAY = { light: "#16181DB3", dark: "#F1F3F5B3" }, GREEN = { light: "#1A7F45", dark: "#3ECF7C" }, ORANGE = { light: "#B04A00", dark: "#FFA94D" };
const EVENING = 20;   // the hour from which the widget reminds of what is not done
const t = (s, font, weight = "regular", o = {}) => Text(String(s), { font, weight, color: INK, lineLimit: 1, ...o });
const second = (s, font = 13, o = {}) => t(s, font, "regular", { color: GRAY, ...o });

const plural = n => (n % 10 === 1 && n % 100 !== 11 ? "день" : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? "дня" : "дней");
const days = n => n + " " + plural(n);
const WEEKDAYS = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"];
const STEPS = [3, 7, 14, 21, 30, 45, 60, 75, 100, 125, 150, 200, 250, 300, 365, 500, 730, 1000, 1500, 2000, 3000, 4000, 5000];

// Each habit has a log of its own, under its name.
// "Спорт 3 раза в неделю" is the habit "Спорт" with 3 days a week. With no such words: each day.
const NUMBERS = ["один", "два", "три", "четыре", "пять", "шесть"];
const parse = text => {
  const m = text.match(/^(.+?)[\s:–-]+(?:([1-6]|один|два|три|четыре|пять|шесть)\s+)?раза?\s+в\s+неделю$/i), word = m?.[2]?.toLowerCase();
  return m ? { title: m[1], per: word ? +word || NUMBERS.indexOf(word) + 1 : 1 } : { title: text.replace(/[\s:–-]+(каждый день|ежедневно)$/i, ""), per: 7 };
};
const OLD = "Моя привычка", keyOf = name => name.trim().toLowerCase();
const namesOf = ctx => {
  const typed = settingsOf(ctx).habits, all = typed.split(/[,;\n]/).map(n => n.trim()).filter(Boolean).map(parse);
  if (typed === widget.settings.habits.default && ctx.state.logs[keyOf(OLD)]?.length) all.unshift(parse(OLD));   // ticks from the version with 1 habit
  const names = all.filter((n, i) => all.findIndex(m => keyOf(m.title) === keyOf(n.title)) === i).slice(0, 12);
  return names.length ? names : [parse(OLD)];
};
const look = (ctx, { title, per }) => {
  const { goal } = settingsOf(ctx), log = new Set(ctx.state.logs[keyOf(title)] ?? []), markOf = day => (log.has(day) ? true : undefined);
  const today = dayOf(ctx.now, ctx.timeZone), run = streak(markOf, today);
  return { title, key: keyOf(title), goal, log, today, run, done: log.has(today), late: new Date(ctx.now).getHours() >= EVENING, best: log.size ? bestStreak(markOf, Math.min(...log), today) : 0, per,
    inWeek: day => weekOf(day, 1).filter(d => log.has(d)).length };
};
// A daily habit is due until its tick. A weekly one is due only when each day that is left of its week is needed.
const due = (h, day) => !h.log.has(day) && (h.per === 7 || h.per - h.inWeek(day) === 7 - (partsOf(day).weekday + 6) % 7);
// Weeks in a row with enough days. This week counts once it has them.
const weeksInRow = h => { let n = 0, day = h.inWeek(h.today) >= h.per ? h.today : h.today - 7; while (h.inWeek(day) >= h.per && n < 520) { n++; day -= 7; } return n; };

// The streak. Before the first day it is the way to the goal.
const hero = (h, font, top = 0, size = font > 30 ? 15 : 13) => HStack({ spacing: 6, align: "center", padding: { top }, ...LEFT },
  t(h.run || h.goal, font, "bold", { contentTransition: "numericText", accentable: true, minScale: 0.7, height: Math.ceil(font * 1.2), color: h.run ? GREEN : INK }),
  VStack({ align: "leading", spacing: size > 13 ? 6 : 4 }, second(plural(h.run || h.goal), size, { fixedSize: true }), second(h.run ? "подряд" : "до цели", size, { fixedSize: true })));
const toGoal = h => (h.run >= h.goal ? "Цель достигнута" : h.run ? "До цели " + days(h.goal - h.run) : h.done ? "День 1" : "Сегодня — день 1");

// The main control. Done and open have the same slot.
const control = (h, height, icon = true) => h.done
  ? HStack({ spacing: 6, height, maxWidth: "infinity" }, icon ? Icon("check-circle", { font: 20, style: "fill", color: GREEN, effect: { value: h.run } }) : null, t("Сделано", 15, "semibold", { color: GREEN, ...LEFT }),
    Button({ action: "tick", args: { habit: h.key } }, Icon("arrow-bend-up-left", { font: 17, color: GRAY, label: "Отменить отметку", width: 32, height: 32, frameAlign: "trailing" })))
  : Button({ action: "tick", args: { habit: h.key }, margin: { horizontal: -4 }, maxWidth: "infinity" }, HStack({ spacing: 6, height, maxWidth: "infinity", background: INK, clip: "capsule" },
    Icon("check", { font: 17, weight: "semibold", color: GROUND }), t("Отметить", 15, "semibold", { color: GROUND, padding: { trailing: 4 } })));

const bar = (h, width) => VStack({ spacing: 6, maxWidth: "infinity" },
  HStack({ maxWidth: "infinity" }, second(toGoal(h), 13, LEFT), h.best ? second("Рекорд " + days(h.best), 13, { fixedSize: true }) : null),
  ZStack({ align: "leading", height: 8, maxWidth: "infinity" }, Capsule({ fill: { color: INK, opacity: 0.15 }, height: 8, maxWidth: "infinity" }),
    h.run ? Capsule({ fill: GREEN, height: 8, width: Math.max(8, width * Math.min(1, h.run / h.goal)) }) : null));

// The past weeks, this one last. tile(day) says how a day looks and what its tap does.
const calendar = (today, weeks, width, cell, tile) => {
  const w = (width - 48) / 7, first = weekOf(today, 1)[0] - (weeks - 1) * 7;
  const square = day => {
    const ahead = day > today, c = ahead ? {} : tile(day);
    const face = t(partsOf(day).n, 13, c.bold ? "bold" : "regular", { width: w, height: cell, color: ahead ? GRAY : c.color ?? INK, monospacedDigit: true, cornerRadius: 10, background: ahead ? "clear" : c.fill, ...(c.ring ? { border: { color: c.ring, width: 2 } } : {}) });
    return ahead ? face : Button({ action: c.action, args: c.args, label: sayDay(day, "ru-RU", { day: "numeric", month: "long" }) + ", " + c.says }, face);
  };
  return VStack({ spacing: 8 }, HStack({ spacing: 8 }, WEEKDAYS.map(d => second(d, 13, { width: w, height: 14 }))),
    Array.from({ length: weeks }, (_, k) => HStack({ spacing: 8 }, daysFrom(first + k * 7, 7).map(square))));
};
// 1 habit: a tap ticks that day.
const tickTile = h => day => { const on = h.log.has(day), now = day === h.today; return { fill: on ? GREEN : WELL, color: on ? GROUND : INK, bold: on || now, ring: now && !on ? GREEN : null, says: on ? "сделано" : "не сделано", action: "tick", args: { habit: h.key, day } }; };
// Several: a tile shows how much of the day is done, and a tap opens that day in the list.
const dayTile = (all, shown) => day => {
  const n = all.filter(h => h.log.has(day)).length, full = n > 0 && !all.some(h => due(h, day));
  return { fill: full ? GREEN : n ? { color: GREEN, opacity: 0.3 } : WELL, color: full ? GROUND : INK, bold: day === shown, ring: day === shown ? INK : n && !full ? GREEN : null, says: "сделано " + n + " из " + all.length + (day === shown ? ", выбран" : ""), action: "pickDay", args: { day } };
};

// The habits of 1 day, each row a tick.
const habitList = (all, day, height, small) => {
  const today = all[0].today, left = all.filter(h => due(h, day)).length, any = all.some(h => h.log.has(day)), state = left ? "осталось " + left : any ? "всё сделано" : "день отдыха";
  const remind = left > 0 && day === today && all[0].late;
  const head = remind ? (small ? "Ещё " + left : "Не забудьте: " + left) : small ? (left ? "Сегодня" : any ? "Готово" : "Отдых") : day === today ? state[0].toUpperCase() + state.slice(1) : sayDay(day, "ru-RU", { day: "numeric", month: "short" }) + ": " + state;
  return List({ id: "habits", spacing: 0 }, Header({ height: small ? 32 : 38, spacing: 6 }, remind ? Icon("bell", { font: 17, style: "fill", color: ORANGE, label: "Напоминание" }) : null, t(head, small ? 15 : 17, "semibold", { color: remind ? ORANGE : left ? INK : GREEN, minScale: 0.8, ...LEFT })),
    all.map(h => {
      const on = h.log.has(day), daily = h.per === 7, got = h.inWeek(day), weeks = daily ? 0 : weeksInRow(h);
      const line = daily ? (small ? days(h.run) : h.run >= h.goal ? days(h.run) + ", цель взята" : h.run ? days(h.run) + " из " + h.goal : "Цель " + days(h.goal))
        : got + " из " + h.per + (small ? " за нед." : weeks ? ", серия " + weeks + " нед." : " за неделю");
      const name = t(h.title, 13, "semibold", LEFT), note = second(line, 13, { color: (daily ? h.run : got) ? GREEN : GRAY, ...LEFT });
      const mark = Icon(on ? "check-circle" : "circle", { font: small ? 17 : 20, style: on ? "fill" : "regular", color: on ? GREEN : remind && due(h, day) ? ORANGE : GRAY, label: on ? "Сделано" : "Не сделано", effect: { value: on ? 1 : 0 } });
      return Button({ action: "tick", args: { habit: h.key, ...(day === today ? {} : { day }) }, maxWidth: "infinity" }, small
        ? VStack({ align: "leading", spacing: 4, height, maxWidth: "infinity" }, name, HStack({ spacing: 4, height: 21, maxWidth: "infinity" }, note, mark))
        : HStack({ height, spacing: 8, maxWidth: "infinity" }, VStack({ align: "leading", spacing: 4, ...LEFT }, name, note),
          Dots({ data: daysFrom(today - 6, 7).map(d => (h.log.has(d) ? 1 : 0)), columns: 7, gap: 0.3, shape: "rounded", color: GREEN, today: day - today + 6, width: 98, height: 14, label: "Последние 7 дней" }), mark));
    }));
};
const several = (ctx, all, root) => {
  const W = ctx.width - 40, H = ctx.height - 40, f = ctx.family, n = all.length, today = all[0].today, pick = ctx.state.pick;
  if (f === "small" || f === "medium") return VStack({ ...root, padding: { horizontal: 4, bottom: 4 } }, habitList(all, today, (ctx.height - (f === "small" ? 68 : 74)) / 2, f === "small"));
  const day = pick && pick.at === today ? pick.day : today, tile = dayTile(all, day);
  if (f === "extraWide") {
    const half = (W - 32) / 2;
    return HStack({ ...root, spacing: 32 }, calendar(today, 6, half, (H - 62) / 6, tile), VStack({ width: half, maxHeight: "infinity" }, habitList(all, day, (H - 38) / Math.min(6, Math.max(4, n)))));
  }
  const xl = f === "extraLarge", rows = Math.min(n, xl ? 7 : 4), weeks = Math.min(6, Math.max(1, Math.floor((H - 68 - rows * (xl ? 52 : 42)) / 40)));
  return VStack({ ...root, spacing: 16 }, calendar(today, weeks, W, 32, tile), habitList(all, day, (H - 68 - weeks * 40) / rows));
};

// The next marks of the streak, with the date of each if no day is missed.
const ahead = (h, n, height) => {
  const next = [...new Set([...STEPS, h.goal])].filter(s => s > h.run).sort((a, b) => a - b).slice(0, n);
  return List({ id: "ahead", spacing: 0 }, Header({ height: 32 }, t("Впереди", 17, "semibold", LEFT)),
    next.map(s => HStack({ height, maxWidth: "infinity", spacing: 8 }, t(days(s) + (s === h.goal ? ", цель" : ""), 15, "semibold", { color: s === h.goal ? GREEN : INK, ...LEFT }),
      second(sayDay(h.today + s - h.run - (h.done ? 0 : 1), "ru-RU", { day: "numeric", month: "long", year: "numeric" }), 15, { fixedSize: true }))));
};

// For the Lock Screen: h only if there is 1 habit.
const brief = ctx => { const all = namesOf(ctx).map(n => look(ctx, n)); const n = all.filter(h => h.done).length; return { n, late: all[0].late && all.some(h => due(h, h.today)), of: n + all.filter(h => due(h, h.today)).length, h: all.length === 1 && all[0].per === 7 ? all[0] : null }; };

widget = {
  layout: 2,
  settings: {
    habits: { title: "Привычки", type: "text", default: "Спорт добавки, Спорт 3 раза в неделю, Медитация, Учёба" },
    goal: { title: "Цель", type: "number", min: 3, max: 365, step: 1, default: 30 },
  },
  initialState: { logs: {}, pick: null },
  refreshMinutes: 720,
  // A picture at each midnight and at each evening, when the reminder starts.
  timeline(ctx) {
    const d = new Date(ctx.now), evenings = [0, 1, 2].map(i => ({ at: new Date(d.getFullYear(), d.getMonth(), d.getDate() + i, EVENING).getTime() + 1000, state: {} }));
    return [...midnights(ctx.now), ...evenings].filter(e => e.at > ctx.now).sort((a, b) => a.at - b.at);
  },
  // In the evening iOS may bring the widget to the top of a Smart Stack.
  relevantNow(ctx) { return namesOf(ctx).map(n => look(ctx, n)).some(h => h.late && due(h, h.today)); },
  leftOut: { small: ["pickDay"], medium: ["pickDay"] },
  actions: {
    tick(ctx, { habit, day }) {   // on or off. With no day: today
      const today = dayOf(ctx.now, ctx.timeZone), at = Math.min(day ?? today, today), log = new Set(ctx.state.logs[habit] ?? []);
      if (!log.delete(at)) log.add(at);
      ctx.state.logs[habit] = [...log].sort((a, b) => a - b).slice(-800);
    },
    pickDay(ctx, { day }) { const today = dayOf(ctx.now, ctx.timeZone); ctx.state.pick = day < today ? { day, at: today } : null; },
  },
  render(ctx) {
    const all = namesOf(ctx).map(n => look(ctx, n)), h = all[0], W = ctx.width - 40, H = ctx.height - 40, f = ctx.family;
    const root = { containerBackground: { linear: [GROUND, GROUND] }, tint: GREEN, color: INK, padding: 4, align: "leading", spacing: 0, ...FULL };
    if (all.length > 1 || h.per < 7) return several(ctx, all, root);
    const name = font => t(h.title, font, "semibold", { minScale: 13 / font, ...LEFT }), gap = Spacer({ minLength: 0 });
    if (f === "small") return VStack(root, name(15), hero(h, 28, 4), gap,
      Dots({ data: daysFrom(h.today - 6, 7).map(d => (h.log.has(d) ? 1 : 0)), columns: 7, gap: 0.3, shape: "rounded", color: GREEN, today: 6, width: W, height: 15, label: "Последние 7 дней" }), Spacer({ minLength: 8 }), control(h, 36, false));
    if (f === "medium") {
      const right = 126, first = weekOf(h.today, 1)[0] - 28;
      return HStack({ ...root, spacing: 16 },
        VStack({ align: "leading", spacing: 0, ...FULL }, name(15), t(days(h.run || h.goal), (h.run || h.goal) > 99 ? 28 : 34, "bold", { contentTransition: "numericText", accentable: true, height: 41, color: h.run ? GREEN : INK, ...LEFT }),
          second(h.run ? "подряд, цель " + h.goal : "до цели", 15, LEFT), Spacer({ minLength: 8 }), control(h, 36)),
        VStack({ spacing: 4, width: right, maxHeight: "infinity" }, HStack({ spacing: 0 }, WEEKDAYS.map(d => second(d[0], 13, { width: right / 7, height: 16 }))), gap,
          Dots({ data: daysFrom(first, 35).map(d => (h.log.has(d) ? 1 : 0)), columns: 7, gap: 0.25, shape: "rounded", color: GREEN, today: h.today - first, width: right, height: right * 5 / 7, label: "Последние 5 недель" })));
    }
    const top = VStack({ align: "leading", spacing: 0, maxWidth: "infinity" }, name(17), HStack({ spacing: 8, maxWidth: "infinity" }, hero(h, 48), HStack({ width: 136 }, control(h, 40))));
    if (f === "extraWide") {
      const half = (W - 32) / 2;
      return HStack({ ...root, spacing: 32 }, VStack({ spacing: 16, width: half, maxHeight: "infinity" }, top, bar(h, half), ahead(h, 4, (H - 194) / 4)), calendar(h.today, 6, half, (H - 62) / 6, tickTile(h)));
    }
    if (f === "large") return VStack(root, top, gap, bar(h, W), gap, calendar(h.today, 4, W, 32, tickTile(h)));
    return VStack({ ...root, spacing: 16 }, top, bar(h, W), calendar(h.today, 4, W, 32, tickTile(h)), ahead(h, 4, (H - 380) / 4));
  },
  lockScreen: {
    circular: ctx => { const { of, n, h } = brief(ctx); return Gauge({ value: h ? Math.min(h.run, h.goal) : n, max: h ? h.goal : Math.max(1, of), valueLabel: String(h ? h.run : n), label: h ? "Дней подряд" : "Сделано сегодня", style: "circularCapacity" }); },
    rectangular: ctx => { const { of, n, h, late } = brief(ctx); return VStack({ align: "leading", spacing: h ? 0 : 3, ...LEFT }, Text(h ? h.title : late ? "Не забудьте" : "Привычки", { font: 15, weight: "semibold", lineLimit: 1 }),
      Text(h ? (h.run ? days(h.run) + " подряд" : "Цель: " + days(h.goal)) : (of ? "Сделано " + n + " из " + of : "День отдыха"), { font: 15, lineLimit: 1 }),
      h ? Text(h.done ? "Сегодня сделано" : "Сегодня ещё нет", { font: 15, lineLimit: 1, color: "secondary" }) : Progress({ value: n, total: Math.max(1, of) })); },
    inline: ctx => { const { of, n, h, late } = brief(ctx); return Text(!h ? (late ? "Осталось привычек: " + (of - n) : of ? "Привычки: " + n + " из " + of : "Привычки: отдых") : h.run ? "Привычка: " + days(h.run) : "Привычка: цель " + h.goal); },
  },
  extraWide: ctx => widget.render(ctx),
};
