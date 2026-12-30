"""Все настройки в одном месте. Доли: 0.01 = 1%."""
SYMBOLS = ["BTCUSDT", "ETHUSDT", "SOLUSDT"]
INTERVAL = "4h"
BAR_MS = 4 * 3600 * 1000
START_CASH = 1000.0          # виртуальные доллары

FEE = 0.001                  # комиссия биржи за одну сторону
SLIPPAGE = 0.0005            # проскальзывание

# Разведчик
BREAKOUT_BARS = 20
MIN_VOLUME_RATIO = 1.5
# Графики
STOP_ATR = 2.0
TARGET_ATR = 5.0
# Скептик
MIN_REWARD_RISK = 1.8        # уже после комиссий
MAX_RSI = 80
COOLDOWN_BARS = 6
# Риск
RISK_PER_TRADE = 0.01
MAX_POSITION = 0.30
MAX_POSITIONS = 3
MAX_DAY_LOSS = 0.03
MAX_DRAWDOWN = 0.20          # просадка от максимума: полная остановка
MIN_ORDER_USD = 10

# Новости
FEEDS = ["https://www.coindesk.com/arc/outboundfeeds/rss/", "https://cointelegraph.com/rss"]
NEWS_MAX_AGE_H = 12
NEWS_ALARM_COUNT = 3
BAD_NEWS = ["hack", "exploit", "stolen", "bankrupt", "insolven", "lawsuit", "crash",
            "plunge", "halts withdrawals", "liquidat", "depeg", "ban "]

WARMUP = 250                 # свечей на разгон индикаторов
