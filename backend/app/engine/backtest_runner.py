# app/engine/backtest_runner.py

# whatever your current imports are…
# from .portfolio import ...
# from .analyzers import ...
# from app.strategies.sma_cross import SMACross  # if you use a class-based strategy

def run_sma_cross(params: dict) -> dict:
    """
    Adapter: runs an SMA crossover backtest and returns a dict shaped for the API layer.
    Expected keys in params:
      symbol, cash, fast, slow, commission_bps, stake, start, end
    """
    # 1) Build and run using your existing engine API.
    # Replace the below block with your real calls.

    # Example (pseudo) flow:
    # runner = BacktestRunner(
    #     cash=params["cash"],
    #     commission_bps=params.get("commission_bps", 0),
    # )
    # strat = SMACross(
    #     symbol=params["symbol"],
    #     fast=params["fast"],
    #     slow=params["slow"],
    #     stake=params.get("stake", 1),
    #     start=params.get("start"),
    #     end=params.get("end"),
    # )
    # result = runner.run(strategy=strat)  # should produce equity series + trades

    # Return shape expected by services/schemas:
    # return {
    #   "params": params,
    #   "equity": [{"ts": iso_dt, "equity": value}, ...],
    #   "trades": trades_list
    # }

    raise NotImplementedError("Wire this adapter to your actual engine calls.")
