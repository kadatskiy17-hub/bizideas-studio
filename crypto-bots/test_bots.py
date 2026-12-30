import copy
import random
import unittest
from unittest import mock

import bots as B
import config as C
import engine
import report
import sources


def fake(seed, n=1500):
    r, p, out = random.Random(seed), 100.0, []
    for i in range(n):
        o, p = p, p * (1 + r.gauss(0.0006, 0.012))
        out.append(dict(t=i * C.BAR_MS, o=o, c=p, h=max(o, p) * 1.004, l=min(o, p) * 0.996,
                        v=r.uniform(50, 300)))
    return out


DATA = {"AAA": fake(1), "BBB": fake(2)}
PLAN = {"entry": 100.0, "stop": 95.0, "target": 115.0}
IND = {"fast": [90], "slow": [80], "rsi": [60], "atr": [2.5]}
QUIET = {"alarm": False}


class Tests(unittest.TestCase):
    def test_trades_and_money_adds_up(self):
        st = engine.new_state()
        engine.run(st, DATA)
        self.assertGreater(len(st["trades"]), 5)
        spent = sum(p["cost"] for p in st["positions"].values())
        self.assertAlmostEqual(st["cash"], C.START_CASH + sum(x["pnl"] for x in st["trades"]) - spent, 6)
        self.assertGreaterEqual(st["cash"], 0)

    def test_no_lookahead(self):
        """Если изменить будущее, прошлые решения не меняются."""
        cut, a, b = 900, engine.new_state(), engine.new_state()
        changed = copy.deepcopy(DATA)
        for cs in changed.values():
            for c in cs[cut + 1:]:
                for k in "ohlc":
                    c[k] *= 3
        engine.run(a, {s: cs[:cut + 1] for s, cs in DATA.items()})
        engine.run(b, changed)
        self.assertGreater(len(a["trades"]), 2)
        self.assertEqual(a["equity"], b["equity"][:len(a["equity"])])
        self.assertEqual(a["trades"], b["trades"][:len(a["trades"])])

    def test_live_in_pieces_equals_one_run(self):
        """Запуск по расписанию даёт тот же результат, повтор ничего не дублирует."""
        one, parts = engine.new_state(), engine.new_state()
        engine.run(one, DATA)
        for n in (400, 401, 401, 777, 1500):
            engine.run(parts, {s: cs[:n] for s, cs in DATA.items()})
        self.assertEqual(one["equity"], parts["equity"])
        self.assertEqual(one["trades"], parts["trades"])

    def test_skeptic(self):
        ok = lambda **k: B.skeptic_bot(**{**dict(plan=PLAN, ind=IND, i=0, news=QUIET, last_loss_bars=None), **k})["ok"]
        self.assertTrue(ok())
        self.assertFalse(ok(news={"alarm": True}))
        self.assertFalse(ok(last_loss_bars=1))
        self.assertFalse(ok(plan={**PLAN, "target": 105.0}))
        self.assertFalse(ok(ind={**IND, "rsi": [95]}))
        self.assertFalse(ok(ind={**IND, "slow": [120]}))
        self.assertFalse(ok(llm_objection=lambda: "плохо"))
        self.assertTrue(ok(llm_objection=lambda: None))
        self.assertFalse(ok(news={"alarm": True}, llm_objection=lambda: None))  # ИИ не отменяет запрет

    def test_risk(self):
        size = B.risk_bot(PLAN, 1000, 1000, 0, 0)["qty"]
        self.assertLessEqual(size * (PLAN["entry"] - PLAN["stop"]), 1000 * C.RISK_PER_TRADE)
        self.assertLessEqual(size * 100, 1000 * C.MAX_POSITION + 1e-9)
        self.assertEqual(B.risk_bot(PLAN, 1000, 1000, C.MAX_POSITIONS, 0)["qty"], 0)
        self.assertEqual(B.risk_bot(PLAN, 1000, 1000, 0, C.MAX_DAY_LOSS)["qty"], 0)

    def test_stop_wins_and_gap_is_paid(self):
        for o, expect in ((100, 95), (90, 90)):
            st = engine.new_state()
            st["positions"]["AAA"] = {"qty": 1, "entry": 100, "cost": 100, "stop": 95, "target": 115, "t": 0}
            c = dict(t=0, o=o, h=120, l=85, c=100, v=1)
            engine.step(st, 0, {"AAA": [c]}, {"AAA": {}}, {"AAA": 0}, {"AAA": 100})
            self.assertEqual(st["trades"][0]["reason"], "стоп")
            self.assertAlmostEqual(st["trades"][0]["exit"], expect * (1 - C.SLIPPAGE))

    def test_drawdown_halts(self):
        st = engine.new_state()
        st["peak"] = 2000
        engine.run(st, DATA)
        self.assertTrue(st["halted"])
        self.assertEqual(st["trades"], [])

    def test_llm_fails_closed(self):
        env = {"LLM_API_KEY": "k", "LLM_MODEL": "m"}
        reply = lambda s: ('{"choices":[{"message":{"content":%s}}]}' % s).encode()
        with mock.patch.dict("os.environ", env), mock.patch("sys.stderr"):
            ask = sources.llm_skeptic()
            for raw, blocked in ((reply(r'"{\"decision\":\"BUY\"}"'), False),
                                 (reply(r'"{\"decision\":\"SKIP\",\"reason\":\"x\"}"'), True),
                                 (reply('"не знаю"'), True), (b"oops", True)):
                with mock.patch("sources.http", return_value=raw):
                    self.assertEqual(ask("AAA", PLAN, []) is not None, blocked)
            with mock.patch("sources.http", side_effect=OSError):
                self.assertIsNotNone(ask("AAA", PLAN, []))

    def test_report_escapes_headlines(self):
        st = engine.new_state()
        engine.run(st, DATA)
        st["chat"].append({"t": 0, "who": "Новости", "symbol": "", "text": "<script>x</script>"})
        self.assertNotIn("<script>", report.html(st, "t"))


if __name__ == "__main__":
    unittest.main()
