// Habit tracker: the streak, one tap for today, and a calendar of the past weeks.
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
const GRAY = { light: "#16181DB3", dark: "#F1F3F5B3" }, GREEN = { light: "#1A7F45", dark: "#3ECF7C" };
const t = (s, font, weight = "regular", o = {}) => Text(String(s), { font, weight, color: INK, lineLimit: 1, ...o });
const second = (s, font = 13, o = {}) => t(s, font, "regular", { color: GRAY, ...o });

const plural = n => (n % 10 === 1 && n % 100 !== 11 ? "день" : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? "дня" : "дней");
const days = n => n + " " + plural(n);
const WEEKDAYS = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"];
const STEPS = [3, 7, 14, 21, 30, 45, 60, 75, 100, 125, 150, 200, 250, 300, 365, 500, 730, 1000, 1500, 2000, 3000, 4000, 5000];

// Each habit name has a log of its own, so 2 copies of the widget hold 2 habits.
const keyOf = ctx => settingsOf(ctx).title.trim().toLowerCase();
const look = ctx => {
  const { title, goal } = settingsOf(ctx), log = new Set(ctx.state.logs[keyOf(ctx)] ?? []), markOf = day => (log.has(day) ? true : undefined);
  const today = dayOf(ctx.now, ctx.timeZone), run = streak(markOf, today);
  return { title: title.trim() || "Моя привычка", goal, log, today, run, done: log.has(today), best: log.size ? bestStreak(markOf, Math.min(...log), today) : 0 };
};
const setDay = (ctx, day, on) => {
  const key = keyOf(ctx), log = new Set(ctx.state.logs[key] ?? []);
  if (on) log.add(day); else log.delete(day);
  ctx.state.logs[key] = [...log].sort((a, b) => a - b).slice(-1500);
};

// The streak. Before the first day it is the way to the goal.
const hero = (h, font, top = 0, size = font > 30 ? 15 : 13) => HStack({ spacing: 6, align: "center", padding: { top }, ...LEFT },
  t(h.run || h.goal, font, "bold", { contentTransition: "numericText", accentable: true, minScale: 0.7, height: Math.ceil(font * 1.2), color: h.run ? GREEN : INK }),
  VStack({ align: "leading", spacing: size > 13 ? 6 : 4 }, second(plural(h.run || h.goal), size, { fixedSize: true }), second(h.run ? "подряд" : "до цели", size, { fixedSize: true })));
const toGoal = h => (h.run >= h.goal ? "Цель достигнута" : h.run ? "До цели " + days(h.goal - h.run) : h.done ? "День 1" : "Сегодня — день 1");

// The main control. Done and open have the same slot.
const control = (h, height, icon = true) => h.done
  ? HStack({ spacing: 6, height, maxWidth: "infinity" }, icon ? Icon("check-circle", { font: 20, style: "fill", color: GREEN, effect: { value: h.run } }) : null, t("Сделано", 15, "semibold", { color: GREEN, ...LEFT }),
    Button({ action: "undo" }, Icon("arrow-bend-up-left", { font: 17, color: GRAY, label: "Отменить отметку", width: 32, height: 32, frameAlign: "trailing" })))
  : Button({ action: "mark", margin: { horizontal: -4 }, maxWidth: "infinity" }, HStack({ spacing: 6, height, maxWidth: "infinity", background: INK, clip: "capsule" },
    Icon("check", { font: 17, weight: "semibold", color: GROUND }), t("Отметить", 15, "semibold", { color: GROUND, padding: { trailing: 4 } })));

const bar = (h, width) => VStack({ spacing: 6, maxWidth: "infinity" },
  HStack({ maxWidth: "infinity" }, second(toGoal(h), 13, LEFT), h.best ? second("Рекорд " + days(h.best), 13, { fixedSize: true }) : null),
  ZStack({ align: "leading", height: 8, maxWidth: "infinity" }, Capsule({ fill: { color: INK, opacity: 0.15 }, height: 8, maxWidth: "infinity" }),
    h.run ? Capsule({ fill: GREEN, height: 8, width: Math.max(8, width * Math.min(1, h.run / h.goal)) }) : null));

// The past weeks, this one last. Each day up to today takes a tap, for a day that was forgotten.
const calendar = (h, weeks, width, cell) => {
  const w = (width - 48) / 7, first = weekOf(h.today, 1)[0] - (weeks - 1) * 7;
  const square = day => {
    const on = h.log.has(day), now = day === h.today, name = sayDay(day, "ru-RU", { day: "numeric", month: "long" });
    const face = t(partsOf(day).n, 13, on || now ? "bold" : "regular", { width: w, height: cell, color: on ? GROUND : day > h.today ? GRAY : INK, monospacedDigit: true, cornerRadius: 10,
      background: on ? GREEN : day > h.today ? "clear" : WELL, ...(now && !on ? { border: { color: GREEN, width: 2 } } : {}) });
    return day > h.today ? face : Button({ action: "toggleDay", args: { day }, label: name + (on ? ", сделано" : ", не сделано") }, face);
  };
  return VStack({ spacing: 8 }, HStack({ spacing: 8 }, WEEKDAYS.map(d => second(d, 13, { width: w, height: 14 }))),
    Array.from({ length: weeks }, (_, k) => HStack({ spacing: 8 }, daysFrom(first + k * 7, 7).map(square))));
};

// The next marks of the streak, with the date of each if no day is missed.
const ahead = (h, n, height) => {
  const next = [...new Set([...STEPS, h.goal])].filter(s => s > h.run).sort((a, b) => a - b).slice(0, n);
  return List({ id: "ahead", spacing: 0 }, Header({ height: 32 }, t("Впереди", 17, "semibold", LEFT)),
    next.map(s => HStack({ height, maxWidth: "infinity", spacing: 8 }, t(days(s) + (s === h.goal ? ", цель" : ""), 15, "semibold", { color: s === h.goal ? GREEN : INK, ...LEFT }),
      second(sayDay(h.today + s - h.run - (h.done ? 0 : 1), "ru-RU", { day: "numeric", month: "long", year: "numeric" }), 15, { fixedSize: true }))));
};

widget = {
  layout: 2,
  settings: {
    title: { title: "Название", type: "text", default: "Моя привычка" },
    goal: { title: "Цель", type: "number", min: 3, max: 365, step: 1, default: 30 },
  },
  initialState: { logs: {} },
  refreshMinutes: 720,
  timeline(ctx) { return midnights(ctx.now); },
  leftOut: { small: ["toggleDay"], medium: ["toggleDay"] },
  actions: {
    mark(ctx) { setDay(ctx, dayOf(ctx.now, ctx.timeZone), true); },
    undo(ctx) { setDay(ctx, dayOf(ctx.now, ctx.timeZone), false); },
    toggleDay(ctx, { day }) { if (day <= dayOf(ctx.now, ctx.timeZone)) setDay(ctx, day, !(ctx.state.logs[keyOf(ctx)] ?? []).includes(day)); },
  },
  render(ctx) {
    const h = look(ctx), W = ctx.width - 40, H = ctx.height - 40, f = ctx.family;
    const root = { containerBackground: { linear: [GROUND, GROUND] }, tint: GREEN, color: INK, padding: 4, align: "leading", spacing: 0, ...FULL };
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
      return HStack({ ...root, spacing: 32 }, VStack({ spacing: 16, width: half, maxHeight: "infinity" }, top, bar(h, half), ahead(h, 4, (H - 194) / 4)), calendar(h, 6, half, (H - 62) / 6));
    }
    if (f === "large") return VStack(root, top, gap, bar(h, W), gap, calendar(h, 4, W, 32));
    return VStack({ ...root, spacing: 16 }, top, bar(h, W), calendar(h, 4, W, 32), ahead(h, 4, (H - 380) / 4));
  },
  lockScreen: {
    circular: ctx => { const h = look(ctx); return Gauge({ value: Math.min(h.run, h.goal), max: h.goal, valueLabel: String(h.run), label: "Дней подряд", style: "circularCapacity" }); },
    rectangular: ctx => { const h = look(ctx); return VStack({ align: "leading", spacing: 0, ...LEFT }, Text(h.title, { font: 15, weight: "semibold", lineLimit: 1 }),
      Text(h.run ? days(h.run) + " подряд" : "Цель: " + days(h.goal), { font: 15, lineLimit: 1 }), Text(h.done ? "Сегодня сделано" : "Сегодня ещё нет", { font: 15, lineLimit: 1, color: "secondary" })); },
    inline: ctx => { const h = look(ctx); return Text(h.run ? "Привычка: " + days(h.run) : "Привычка: цель " + h.goal); },
  },
  extraWide: ctx => widget.render(ctx),
};
