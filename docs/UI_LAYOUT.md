# Backtesting UI Layout — Panel Dimensions (Controls in Left Column)

This document defines the height and width allocations for each panel in the backtesting UI design, with controls moved into the left column and no top bar.

---

## Overall Layout

- Layout direction: Vertical (column), full-viewport app
- Total height: 100vh
- Sections:
  1. Main Area (Two columns: Left = Controls + Results, Right = Chart)
  2. Log Modal (Overlay)

---

## 1. Main Area (Two Columns)

- Height: 100vh
- Width: 100%
- Layout: Horizontal split → Left (≈30%) and Right (≈70%)

### 1a. Left Column (≈30%) — Controls + Results

- Width: ≈30% (flex: 1.2)
- Height: Full viewport height
- Internal stack (top-to-bottom):
  - Controls Block (top)
    - Height: auto (typically 140–200px depending on rows)
    - Contents: Symbol selector, Interval, Adjust, Start/End dates, Quick ranges, Strategy selector, Capital, Run/Stop, etc.
  - Results Block (fills remaining height)
    - Metrics cards → ≈15% of Left Column height (or ~100px)
    - Equity curve → ≈20% of Left Column height (or ~150px)
    - Trade List → ≈65% of Left Column height (scrollable)

### 1b. Right Column (≈70%) — Chart Area

- Width: ≈70% (flex: 3)
- Height: Full viewport height
- Vertical split:
  - Candlestick Chart + Overlays → ≈70%
  - Replay Controls → ≈10%
  - Parameter Sweep → ≈20% (≈200–250px)
- Notes: Sweep panel is part of the Chart stack.

---

## 2. Log Modal (Overlay)

- Size: 70% width × 60% height of viewport
- Behavior: Centered overlay; does not affect main layout

---

## Summary (Relative Distribution)

- Main Area only (no top bar)
- Left Column (≈30%): Controls (top) + Results (Metrics 15%, Equity 20%, Trade List 65% of column height)
- Right Column (≈70%): Chart stack (Candles 70%, Replay 10%, Sweep 20%)

---

## Text-Based Layout Diagram (30:70, Controls in Left Column)

```text
+-------------------------------------------------------------------+
|                           Main Area (100vh)                       |
+------------------------------+------------------------------------+
| Left (30%): Controls+Results | Right (70%): Chart Stack           |
| +--------------------------+ | +-------------------------------+  |
| | Controls (top of left).  | | | Candlestick Chart + Overlays  |  |
| +--------------------------+ | | (~70%)                        |  |
| | Results (remaining)      | | +-------------------------------+  |
| | + Metrics (~15%)         | | | Replay (~10%)                 |  |
| | + Equity (~20%)          | | +-------------------------------+  |
| | + Trade List (~65%)      | | | Sweep (~20%)                  |  |
| |   (scrollable)           | | +-------------------------------+  |
+------------------------------+------------------------------------+
```

---

Notes:

- Controls have been removed from the top bar and integrated into the Left column.
- If needed, the Controls block can be made sticky within the Left column (position: sticky; top: 0) while the Results Block scrolls.
