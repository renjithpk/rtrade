from fastapi import APIRouter
from pathlib import Path
import pandas as pd
from app.core.config import settings

router = APIRouter()

@router.get("/ohlcv/{symbol}")
def ohlcv(symbol: str):
    f = Path(settings.data_dir) / f"{symbol}.csv"
    df = pd.read_csv(f)
    df.columns = [c.lower() for c in df.columns]
    df["datetime"] = pd.to_datetime(df["datetime"])
    df = df.sort_values("datetime")
    return {
        "symbol": symbol,
        "bars": [
            {"t": r.datetime.isoformat(), "o": r.open, "h": r.high, "l": r.low, "c": r.close, "v": int(r.volume)}
            for r in df.itertuples(index=False)
        ]
    }
