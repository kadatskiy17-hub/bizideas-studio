"""python3 main.py live               один ход по живым ценам (запускать каждые 4 часа)
python3 main.py backtest 2022-01 2026-11   проверка на истории
"""
import json
import os
import sys

import config as C
import engine
import report
import sources

DATA = os.getenv("BOT_DATA_DIR") or os.path.join(os.path.dirname(os.path.abspath(__file__)), "data")


def months(a, b):
    y, m = map(int, a.split("-"))
    while f"{y}-{m:02d}" <= b:
        yield f"{y}-{m:02d}"
        y, m = (y, m + 1) if m < 12 else (y + 1, 1)


def show(state):
    s = report.stats(state)
    print(f"Счёт ${s['equity']:,.2f} ({s['ret']:+.1%}) | купил и держи {s['hold']:+.1%} | "
          f"просадка {s['dd']:.1%} против {s['hold_dd']:.1%} | сделок {s['trades']}, в плюс {s['win']:.0%}"
          + (" | ОСТАНОВЛЕНО" if state["halted"] else ""))


def live():
    os.makedirs(DATA, exist_ok=True)
    path = os.path.join(DATA, "state.json")
    data = {s: sources.live_candles(s) for s in C.SYMBOLS}
    if os.path.exists(path):
        with open(path, encoding="utf-8") as f:
            state = json.load(f)
    else:                                # первый запуск: торгуем с этого момента, не с прошлого
        state = engine.new_state()
        state["last_t"] = min(cs[-3]["t"] for cs in data.values())
    log, bars = engine.run(state, data, sources.headlines(), sources.llm_skeptic())
    if not state["equity"]:
        print("Новых закрытых свечей ещё нет.")
        return
    with open(path + ".tmp", "w", encoding="utf-8") as f:
        json.dump(state, f, ensure_ascii=False)
    os.replace(path + ".tmp", path)
    report.write(state, os.path.join(DATA, "report.html"), "Торговый отдел: живой учебный счёт")
    print(f"Новых свечей: {bars}")
    for m in log:
        print(f"[{m['who']}] {m['symbol']} {m['text']}")
    show(state)
    important = [m for m in log if m["who"] == "Исполнитель" or "СТОП ТОРГОВЛИ" in m["text"]]
    if important:
        sources.telegram("\n".join(f"{m['who']}: {m['symbol']} {m['text']}" for m in important)
                         + f"\nСчёт: ${state['equity'][-1][1]:,.2f} (виртуальный)")


def backtest(a, b):
    data = {s: sources.history(s, months(a, b), os.path.join(DATA, "cache")) for s in C.SYMBOLS}
    state = engine.new_state()
    # Сравнение с «купил и держи» начинаем там же, где боты уже могут торговать.
    state["last_t"] = max(cs[C.WARMUP - 1]["t"] for cs in data.values())
    engine.run(state, data)
    report.write(state, os.path.join(DATA, "backtest.html"), f"Проверка на истории {a} – {b}")
    show(state)
    return state


if __name__ == "__main__":
    if sys.argv[1:] == ["live"]:
        live()
    elif len(sys.argv) == 4 and sys.argv[1] == "backtest":
        backtest(*sys.argv[2:])
    else:
        sys.exit(__doc__)
