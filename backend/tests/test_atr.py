import math
import pandas as pd

from app.indicators.atr import ATR


class DummyBar:
    def __init__(self, h, l, c):
        self.h = h
        self.l = l
        self.c = c


def pandas_atr_from_ohlc(highs, lows, closes, period):
    h = pd.Series(highs)
    l = pd.Series(lows)
    c = pd.Series(closes)
    tr1 = h - l
    tr2 = (h - c.shift(1)).abs()
    tr3 = (l - c.shift(1)).abs()
    tr = pd.concat([tr1, tr2, tr3], axis=1).max(axis=1)
    # Compute ATR with Wilder smoothing: first ATR is simple mean of first N TRs,
    # then ATR_t = ((ATR_{t-1} * (N-1)) + TR_t) / N
    tr_list = tr.tolist()
    atr = [float("nan")] * len(tr_list)
    if len(tr_list) >= period:
        first = sum(tr_list[:period]) / period
        atr[period - 1] = first
        for i in range(period, len(tr_list)):
            prev = atr[i - 1]
            atr[i] = ((prev * (period - 1)) + tr_list[i]) / period
    return tr_list, atr


def test_atr_matches_pandas():
    highs = [10, 12, 11, 13, 14, 13, 15, 16, 15, 14, 13, 12, 11, 10, 11]
    lows = [9, 10, 9, 11, 12, 11, 13, 14, 13, 12, 11, 10, 9, 8, 9]
    closes = [9.5, 11, 10, 12, 13, 12, 14, 15, 14, 13, 12, 11, 10, 9, 10]
    period = 5

    tr_ref, atr_ref = pandas_atr_from_ohlc(highs, lows, closes, period)

    atr = ATR(period=period)
    bars = [DummyBar(h, l, c) for h, l, c in zip(highs, lows, closes)]

    for i, b in enumerate(bars):
        atr.on_new_bar(i, b)

    # Compare last N values allowing small numeric tolerance
    tr_vals = atr.tr.as_list()
    atr_vals = atr.atr.as_list()

    assert len(tr_vals) == len(tr_ref)
    assert len(atr_vals) == len(atr_ref)

    for i in range(len(tr_ref)):
        a = tr_vals[i]
        b = tr_ref[i]
        if b is None:
            assert a is None
        else:
            if isinstance(b, float) and math.isnan(b):
                assert isinstance(a, float) and math.isnan(a)
            else:
                assert a is not None
                assert abs(a - b) < 1e-9

    for i in range(len(atr_ref)):
        a = atr_vals[i]
        b = atr_ref[i]
        if b is None:
            assert a is None
        else:
            if isinstance(b, float) and math.isnan(b):
                assert isinstance(a, float) and math.isnan(a)
            else:
                assert a is not None
                # allow small tolerance
                assert abs(float(a) - float(b)) < 1e-6
