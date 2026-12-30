"""Общий чат ботов: один и тот же код для истории и для живых цен."""
from datetime import datetime, timezone

import bots as B
import config as C


def new_state():
    return {"cash": C.START_CASH, "positions": {}, "trades": [], "equity": [], "chat": [],
            "last_t": None, "peak": C.START_CASH, "day": None, "day_equity": C.START_CASH,
            "halted": False, "hold": None}


def day_of(t):
    return datetime.fromtimestamp(t / 1000, timezone.utc).strftime("%Y-%m-%d")


def equity_of(state, prices):
    return state["cash"] + sum(p["qty"] * prices[s] for s, p in state["positions"].items())


def step(state, t, data, inds, idx, next_open, headlines=None, ask_llm=None):
    """Один ход после закрытия свечи t. idx: номер этой свечи для каждой монеты."""
    now = t + C.BAR_MS
    log = []

    def say(who, text, symbol=""):
        log.append({"t": now, "who": who, "symbol": symbol, "text": text})

    bar = {s: data[s][idx[s]] for s in data}

    # 1. Исполнитель проверяет стопы и цели. Задело оба: считаем худшее, стоп.
    for s in list(state["positions"]):
        p, c = state["positions"][s], bar[s]
        if c["l"] <= p["stop"]:
            say("Исполнитель", B.executor_sell(state, s, min(c["o"], p["stop"]), now, "стоп"), s)
        elif c["h"] >= p["target"]:
            say("Исполнитель", B.executor_sell(state, s, max(c["o"], p["target"]), now, "цель"), s)

    # 2. Счёт и общие предохранители.
    prices = {s: bar[s]["c"] for s in data}
    equity = equity_of(state, prices)
    if state["hold"] is None:            # с чем сравниваем: купил поровну и держи
        share = C.START_CASH / len(data)
        state["hold"] = {s: share / (next_open[s] * (1 + C.SLIPPAGE) * (1 + C.FEE)) for s in data}
        hold = C.START_CASH
    else:
        hold = sum(q * prices[s] for s, q in state["hold"].items())
    if state["day"] != day_of(t):
        state["day"] = day_of(t)
        state["day_equity"] = state["equity"][-1][1] if state["equity"] else equity
    state["peak"] = max(state["peak"], equity)
    state["equity"].append([now, round(equity, 2), round(hold, 2)])
    if not state["halted"] and equity <= state["peak"] * (1 - C.MAX_DRAWDOWN):
        state["halted"] = True
        say("Риск", f"СТОП ТОРГОВЛИ: просадка больше {C.MAX_DRAWDOWN:.0%}. Нужен человек.")

    # 3. Поиск новых сделок.
    news = None
    if not state["halted"]:
        for s in data:
            i = idx[s]
            if s in state["positions"] or i < C.WARMUP:
                continue
            found = B.scout_bot(data[s], inds[s], i)
            if not found:
                continue
            say("Разведчик", found["text"], s)
            if news is None:
                news = B.news_bot(headlines)
                if headlines is not None:
                    say("Новости", news["text"])
            plan = B.chart_bot(data[s], inds[s], i)
            say("Графики", plan["text"], s)
            losses = [x["out_t"] for x in state["trades"] if x["symbol"] == s and x["pnl"] < 0]
            ago = (now - losses[-1]) / C.BAR_MS if losses else None
            llm = (lambda: ask_llm(s, plan, headlines or [])) if ask_llm else None
            verdict = B.skeptic_bot(plan, inds[s], i, news, ago, llm)
            say("Скептик", verdict["text"], s)
            if not verdict["ok"]:
                continue
            day_loss = max(0.0, 1 - equity / state["day_equity"])
            size = B.risk_bot(plan, equity, state["cash"], len(state["positions"]), day_loss)
            say("Риск", size["text"], s)
            if size["qty"] <= 0:
                continue
            if not plan["stop"] < next_open[s] < plan["target"]:
                say("Исполнитель", "Цена уже ушла за стоп или цель, вход отменён.", s)
                continue
            say("Исполнитель", B.executor_buy(state, s, plan, size["qty"], next_open[s], now), s)

    state["last_t"] = t
    state["chat"] = (state["chat"] + log)[-300:]
    return log


def run(state, data, headlines=None, ask_llm=None):
    """Прогоняет все новые закрытые свечи. Последняя свеча каждой монеты нужна
    только ради цены открытия, поэтому сама ещё не обрабатывается."""
    inds = {s: B.indicators(cs) for s, cs in data.items()}
    pos = {s: {c["t"]: i for i, c in enumerate(cs)} for s, cs in data.items()}
    times = sorted(set.intersection(*(set(p) for p in pos.values())))
    todo = [t for t in times if (state["last_t"] is None or t > state["last_t"])
            and all(pos[s][t] + 1 < len(data[s]) for s in data)]
    log = []
    for t in todo:
        idx = {s: pos[s][t] for s in data}
        fresh = t == todo[-1]            # новости и ИИ относятся только к текущему моменту
        log += step(state, t, data, inds, idx, {s: data[s][idx[s] + 1]["o"] for s in data},
                    headlines if fresh else None, ask_llm if fresh else None)
    return log, len(todo)
