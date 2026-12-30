"""Шесть ботов. Каждый делает одно дело и пишет в общий чат.

Все решения принимаются по ЗАКРЫТЫМ свечам, сделка исполняется по цене
открытия следующей свечи, поэтому бот не может подсмотреть будущее.
"""
import config as C


# ---------- индикаторы (каждое значение зависит только от прошлого) ----------
def ema(xs, n):
    k, out = 2 / (n + 1), []
    for x in xs:
        out.append(x if not out else out[-1] + k * (x - out[-1]))
    return out


def atr(candles, n=14):
    out, prev = [], None
    for c in candles:
        tr = c["h"] - c["l"]
        if prev is not None:
            tr = max(tr, abs(c["h"] - prev), abs(c["l"] - prev))
        out.append(tr if not out else out[-1] + (tr - out[-1]) / n)
        prev = c["c"]
    return out


def rsi(xs, n=14):
    out, up, down = [50.0], 0.0, 0.0
    for a, b in zip(xs, xs[1:]):
        up += (max(b - a, 0) - up) / n
        down += (max(a - b, 0) - down) / n
        out.append(50.0 if up + down == 0 else 100 * up / (up + down))
    return out


def indicators(candles):
    closes = [c["c"] for c in candles]
    return {"fast": ema(closes, 50), "slow": ema(closes, 200),
            "atr": atr(candles), "rsi": rsi(closes)}


# ---------- боты ----------
def news_bot(headlines):
    """Считает тревожные заголовки. Нет новостей: оценка None, а не выдумка."""
    if not headlines:
        return {"alarm": None, "text": "Свежих новостей нет, оценку не даю."}
    bad = [h for h in headlines if any(w in h.lower() for w in C.BAD_NEWS)]
    alarm = len(bad) >= C.NEWS_ALARM_COUNT
    text = f"Прочитал {len(headlines)} заголовков, тревожных: {len(bad)}."
    if bad:
        text += f" Например: «{bad[0]}»"
    return {"alarm": alarm, "text": text}


def scout_bot(candles, ind, i):
    """Ловит пробой: закрытие выше максимума последних N свечей на объёме."""
    past = candles[i - C.BREAKOUT_BARS:i]
    top = max(c["h"] for c in past)
    volume = candles[i]["v"] / (sum(c["v"] for c in past) / len(past) or 1)
    if candles[i]["c"] > top and volume >= C.MIN_VOLUME_RATIO:
        return {"text": f"Пробой! Цена выше максимума за {C.BREAKOUT_BARS} свечей, "
                        f"объём x{volume:.1f} к среднему."}
    return None


def chart_bot(candles, ind, i):
    """Намечает вход, стоп и цель от текущей волатильности (ATR)."""
    entry, a = candles[i]["c"], ind["atr"][i]
    stop, target = entry - C.STOP_ATR * a, entry + C.TARGET_ATR * a
    return {"entry": entry, "stop": stop, "target": target,
            "text": f"Вход ≈{entry:,.2f}, стоп {stop:,.2f}, цель {target:,.2f}."}


def skeptic_bot(plan, ind, i, news, last_loss_bars, llm_objection=None):
    """Главный. Любого возражения достаточно, чтобы пропустить сделку."""
    no, entry = [], plan["entry"]
    cost = entry * 2 * (C.FEE + C.SLIPPAGE)
    risk, reward = entry - plan["stop"] + cost, plan["target"] - entry - cost
    if plan["stop"] <= 0 or reward / risk < C.MIN_REWARD_RISK:
        no.append(f"прибыль/риск с комиссиями всего {reward / risk:.2f}")
    if not (entry > ind["slow"][i] and ind["fast"][i] > ind["slow"][i]):
        no.append("большой тренд не вверх")
    if ind["rsi"][i] > C.MAX_RSI:
        no.append(f"перегрето, RSI {ind['rsi'][i]:.0f}")
    if news["alarm"]:
        no.append("тревожный новостной фон")
    if last_loss_bars is not None and last_loss_bars < C.COOLDOWN_BARS:
        no.append("недавно тут уже поймали стоп")
    if not no and llm_objection:          # ИИ может только запретить сделку
        objection = llm_objection()
        if objection:
            no.append("ИИ: " + objection)
    if no:
        return {"ok": False, "text": "ПРОПУСТИТЬ: " + "; ".join(no) + "."}
    return {"ok": True, "text": f"Возражений нет, прибыль/риск {reward / risk:.2f}. КУПИТЬ."}


def risk_bot(plan, equity, cash, open_count, day_loss):
    """Размер позиции. Может уменьшить или запретить, увеличить не может."""
    if open_count >= C.MAX_POSITIONS:
        return {"qty": 0, "text": "Лимит открытых позиций, не входим."}
    if day_loss >= C.MAX_DAY_LOSS:
        return {"qty": 0, "text": f"Дневной убыток {day_loss:.1%}, сегодня больше не торгуем."}
    unit_risk = plan["entry"] - plan["stop"] + plan["entry"] * 2 * (C.FEE + C.SLIPPAGE)
    usd = min(equity * C.RISK_PER_TRADE / unit_risk * plan["entry"],
              equity * C.MAX_POSITION, cash * 0.98)
    if usd < C.MIN_ORDER_USD:
        return {"qty": 0, "text": "Слишком маленькая сделка, пропускаем."}
    qty = usd / plan["entry"]
    return {"qty": qty, "text": f"Даю ${usd:,.0f}, рискуем примерно ${qty * unit_risk:,.0f}."}


def executor_buy(state, symbol, plan, qty, price, t):
    """Виртуальная покупка: с комиссией и проскальзыванием."""
    fill = price * (1 + C.SLIPPAGE)
    # Цена могла прыгнуть между решением и входом: не тратим больше, чем есть.
    qty = min(qty, state["cash"] / (fill * (1 + C.FEE)))
    cost = qty * fill * (1 + C.FEE)
    state["cash"] -= cost
    state["positions"][symbol] = {"qty": qty, "entry": fill, "cost": cost, "stop": plan["stop"],
                                  "target": plan["target"], "t": t}
    return f"Купил {symbol} на ${cost:,.0f} по {fill:,.2f} (виртуально)."


def executor_sell(state, symbol, price, t, reason):
    p = state["positions"].pop(symbol)
    fill = price * (1 - C.SLIPPAGE)
    got = p["qty"] * fill * (1 - C.FEE)
    state["cash"] += got
    pnl = got - p["cost"]
    state["trades"].append({"symbol": symbol, "in_t": p["t"], "out_t": t, "entry": p["entry"],
                            "exit": fill, "pnl": pnl, "reason": reason})
    return f"Продал {symbol} по {fill:,.2f}, {reason}. Итог {pnl:+,.2f}$."
