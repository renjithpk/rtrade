import math

import pandas as pd

from app.indicators.sma import SMA


def approx(a, b, tol=1e-9):
    if a is None or b is None:
        return a == b
    if math.isnan(a) and math.isnan(b):
        return True
    return abs(a - b) <= tol


def test_sma_against_pandas():
    data = [float(i) for i in range(1, 21)]  # 1..20
    period = 5
    sma = SMA(data, period=period)

    pd_sma = pd.Series(data).rolling(period).mean().tolist()

    # compare element-wise
    for i, expected in enumerate(pd_sma):
        got = sma.sma[i]
        if (isinstance(expected, float) and math.isnan(expected)):
            assert got is not None and math.isnan(got)
        else:
            assert approx(got, expected)


def test_sma_indexing_and_warmup():
    data = [1.0, 2.0, 3.0]
    period = 3
    sma = SMA(period=period)

    # not ready until 3 values appended
    assert not sma.is_ready()

    sma.on_new_bar(0, 1.0)
    v0 = sma.sma[0]
    assert v0 is not None and math.isnan(v0)
    assert not sma.is_ready()

    sma.on_new_bar(1, 2.0)
    assert not sma.is_ready()

    sma.on_new_bar(2, 3.0)
    assert sma.is_ready()
    # now latest should be mean(1,2,3)=2.0
    assert approx(sma[0], 2.0)
    # previous values should be nan until warm-up complete
    v_first = sma.sma[0]
    assert v_first is not None and math.isnan(v_first)
