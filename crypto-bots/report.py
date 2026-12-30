"""Страница с общим чатом, счётом и графиком."""
from datetime import datetime, timezone
from html import escape

import config as C

COLORS = {"Новости": "#5b9bd5", "Разведчик": "#2fae9b", "Графики": "#d29a2e",
          "Скептик": "#9a78d8", "Риск": "#e0679a", "Исполнитель": "#8a8f98"}


def when(t):
    return datetime.fromtimestamp(t / 1000, timezone.utc).strftime("%d.%m.%Y %H:%M")


def stats(state):
    eq = state["equity"]
    peak, dd, hpeak, hdd = 0, 0, 0, 0
    for _, e, h in eq:
        peak, hpeak = max(peak, e), max(hpeak, h)
        dd, hdd = max(dd, 1 - e / peak), max(hdd, 1 - h / hpeak)
    wins = sum(x["pnl"] > 0 for x in state["trades"])
    n = len(state["trades"])
    return {"equity": eq[-1][1], "ret": eq[-1][1] / C.START_CASH - 1, "hold": eq[-1][2] / C.START_CASH - 1,
            "dd": dd, "hold_dd": hdd, "trades": n, "win": wins / n if n else 0}


def chart(eq):
    pts = eq[::max(1, len(eq) // 500)] + [eq[-1]]
    lo = min(min(e, h) for _, e, h in pts)
    hi = max(max(e, h) for _, e, h in pts)
    span = hi - lo or 1

    def line(k, color):
        xy = " ".join(f"{i / max(1, len(pts) - 1) * 800:.1f},{210 - (p[k] - lo) / span * 200:.1f}"
                      for i, p in enumerate(pts))
        return f'<polyline points="{xy}" fill="none" stroke="{color}" stroke-width="2"/>'
    return (f'<svg viewBox="0 0 800 220" role="img" aria-label="Счёт ботов и купил-и-держи">'
            f'{line(2, "#8a8f98")}{line(1, "#2fae9b")}</svg>'
            f'<p class="m"><b style="color:#2fae9b">━ боты</b> &nbsp; <b style="color:#8a8f98">━ купил и держи</b>'
            f' &nbsp; от ${lo:,.0f} до ${hi:,.0f}, {when(eq[0][0])} – {when(eq[-1][0])} UTC</p>')


def html(state, title):
    s = stats(state)
    cards = "".join(f'<div class="c"><span>{a}</span><b>{b}</b></div>' for a, b in [
        ("Счёт (виртуальный)", f"${s['equity']:,.2f}"), ("Боты", f"{s['ret']:+.1%}"),
        ("Купил и держи", f"{s['hold']:+.1%}"), ("Макс. просадка ботов", f"-{s['dd']:.1%}"),
        ("Просадка «держи»", f"-{s['hold_dd']:.1%}"), ("Сделок / в плюс", f"{s['trades']} / {s['win']:.0%}")])
    pos = "".join(f"<tr><td>{escape(k)}<td>{p['entry']:,.2f}<td>{p['stop']:,.2f}<td>{p['target']:,.2f}"
                  f"<td>${p['cost']:,.0f}" for k, p in state["positions"].items())
    pos = (f"<div class=x><table><tr><th>Монета<th>Вход<th>Стоп<th>Цель<th>Вложено{pos}</table></div>"
           if pos else "<p class=m>Сейчас открытых позиций нет.</p>")
    trades = "".join(f"<tr><td>{when(x['out_t'])}<td>{escape(x['symbol'])}<td>{x['entry']:,.2f}<td>{x['exit']:,.2f}"
                     f"<td>{x['reason']}<td class={'g' if x['pnl'] > 0 else 'r'}>{x['pnl']:+,.2f}$"
                     for x in reversed(state["trades"][-20:]))
    trades = (f"<div class=x><table><tr><th>Закрыта<th>Монета<th>Вход<th>Выход<th>Причина<th>Итог{trades}</table></div>"
              if trades else "<p class=m>Закрытых сделок ещё нет.</p>")
    chat = "".join(f'<div class="msg" style="border-color:{COLORS[m["who"]]}"><b style="color:{COLORS[m["who"]]}">'
                   f'{m["who"]}</b> <span class=m>{escape(m["symbol"])} {when(m["t"])}</span><br>{escape(m["text"])}</div>'
                   for m in reversed(state["chat"][-60:]))
    chat = chat or "<p class=m>Пока тихо: Разведчик не нашёл ни одного пробоя.</p>"
    halt = "<p class=halt>Торговля остановлена предохранителем по просадке.</p>" if state["halted"] else ""
    return f"""<!DOCTYPE html><html lang="ru"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>{escape(title)}</title><style>
:root{{color-scheme:light dark;--b:#f6f7f9;--f:#1b1f24;--p:#fff;--l:#dfe3e8}}
@media(prefers-color-scheme:dark){{:root{{--b:#12161b;--f:#e8ebef;--p:#1b2128;--l:#303842}}}}
body{{font:16px/1.5 system-ui,sans-serif;background:var(--b);color:var(--f);max-width:860px;margin:auto;padding:20px 16px}}
h1{{font-size:26px}}h2{{font-size:19px;margin-top:32px}}.m{{color:#7d8590;font-size:14px}}
.g{{color:#219653}}.r{{color:#d9534f}}.halt{{color:#d9534f;font-weight:700}}
.cs{{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px}}
.c,.msg{{background:var(--p);border:1px solid var(--l);border-radius:10px;padding:12px}}
.c span{{display:block;font-size:13px;color:#7d8590}}.c b{{font-size:21px}}
.msg{{border-left-width:4px;margin:8px 0}}svg{{width:100%;margin-top:18px}}.x{{overflow-x:auto}}
table{{border-collapse:collapse;width:100%;font-size:14px}}td,th{{text-align:left;padding:7px;border-bottom:1px solid var(--l)}}
</style><h1>{escape(title)}</h1><p class="m">Деньги виртуальные. Не инвестиционная рекомендация.</p>{halt}
<div class="cs">{cards}</div>{chart(state["equity"])}<h2>Открытые позиции</h2>{pos}
<h2>Последние сделки</h2>{trades}<h2>Общий чат</h2>{chat}</html>"""


def write(state, path, title):
    with open(path, "w", encoding="utf-8") as f:
        f.write(html(state, title))
