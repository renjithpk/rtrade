# Backtesting UI Layout — Current Implementation (Controls in Left Column)

This document reflects the implemented Backtest UI layout as of Sep 2025. Controls live in the left column; charts and results stack on the right; no top bar.

---

## Overall Layout

- Layout direction: Vertical (column), full-viewport app
- Total height: 100vh
- Sections:
  1. Main Area (Two columns: Left = Controls + Results, Right = Charts + Metrics)
  2. Params Modal (Overlay, opened from “Edit” in Strategy Params)
  3. Optional Debug HUD (top-right) when `?debug=1`

---

## 1. Main Area (Two Columns)

- Height: 100vh
- Width: 100%
- Layout: Horizontal split → Left (≈40%) and Right (≈60%)

### 1a. Left Column (≈40%) — Controls + Results

- Flex: 1.6 (vs Right 2.4)
- Min/Max width: min 280px, max 520px
- Height: Full viewport height
- Internal stack (top-to-bottom):
  - Controls Block (top)
    - Height: auto
    - Contents: Symbol selector, Interval, Adjust, Start/End dates, Quick ranges, Strategy selector, Params preview + modal editor, Capital/Costs, Run/Stop
  - Results Block (fills remaining height)
    - Trade List (scrollable)
    - Note: Equity and Metrics are displayed on the Right column in this implementation

### 1b. Right Column (≈60%) — Chart + Results Stack

- Flex: 2.4
- Height: Full viewport height
- Vertical stack (approximate flex distribution):
  - Candlestick Chart + Overlays → ≈63%
  - Equity Curve → ≈17%
  - Metrics Strip (single-row tiles) → ≈10%
  - Parameter Sweep (placeholder) → ≈20%
- Notes:
  - Replay controls are not implemented in the current UI
  - Volume is a subplot under the candle panel when enabled

---

## 2. Params Modal (Overlay)

- Trigger: Backtest controls → Params “Edit” button
- Behavior: Centered overlay; form powered by JSON Schema (RJSF)
- Actions: Reset to defaults, Cancel, Save

---

## 3. Optional Debug HUD

- Activation: Add `?debug=1` to the page URL
- Position: Fixed, top-right; shows current filters, row counts, and error snippets

---

## Summary (Relative Distribution)

- Main Area only (no top bar)
- Left Column (≈40%): Controls (top) + Results (Trade List)
- Right Column (≈60%): Chart stack (Candles ~63%, Equity ~17%, Metrics ~10%, Sweep ~20%)

---

## Text-Based Layout Diagram (40:60, Controls in Left Column)

```text
+-------------------------------------------------------------------+
|                           Main Area (100vh)                       |
+------------------------------+------------------------------------+
| Left (40%): Controls+Results | Right (60%): Charts + Results      |
| +--------------------------+ | +-------------------------------+  |
| | Controls (top of left).  | | | Candlestick Chart + Volume    |  |
| +--------------------------+ | | (~63%)                        |  |
| | Results (remaining)      | | +-------------------------------+  |
| | + Trade List (scroll)    | | | Equity Curve (~17%)           |  |
| |                          | | +-------------------------------+  |
| |                          | | | Metrics Strip (~10%)          |  |
| |                          | | +-------------------------------+  |
| |                          | | | Sweep Placeholder (~20%)      |  |
| |                          | | +-------------------------------+  |
+------------------------------+------------------------------------+
```

---

Notes:

- Controls are not sticky in the current build; the entire left column scrolls. This can be changed later with `position: sticky` if needed.
- Replay controls were part of the earlier design but are not present now.
- Equity and metrics have been moved to the right to keep the left column focused on inputs and the trade list.
