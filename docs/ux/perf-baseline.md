# Casual Mode Performance Baseline & Soak Report

> **Recorded**: 2026-10-12T02:14:03.108Z  
> **Status**: Reference Baseline for Storage Layer Refactor

## 1. Machine & Environment Specs

| Spec | Value |
| :--- | :--- |
| **Operating System** | Windows_NT 10.0.26200 (win32 x64) |
| **CPU Model** | AMD Ryzen 7 5700X 8-Core Processor              |
| **CPU Cores** | 16 |
| **System Memory** | 15.89 GB |
| **Browser Runtime** | Chromium 154.0.8037.98 |
| **Node.js** | v24.19.0 |
| **Viewport** | 390px × 844px (Mobile viewport, touch enabled) |

## 2. Methodology & Instrumentation

- **Deck Seeding**: Realistic accounting cards (IAS 16, IFRS 16, IFRS 15, IAS 2, IAS 37, £ figures, journal entries, multiline answers) injected directly into `localStorage` matching canonical `recall.data.v1` schema. Zero app code edits.
- **Input Drivers**:
  - **Keyboard Tap**: Alternating `ArrowRight` advances and `Space` card flips.
  - **Keyboard Hold**: Sustained keydown bursts simulating continuous wheel advancement.
  - **Mouse Drag**: Horizontal mouse gesture > 90px past `SWIPE_THRESHOLD_PX`.
  - **Touch Emulation**: Mobile touch swipe gestures on 390px viewport.
- **CPU Throttling**: Standard unthrottled (1x) vs Chrome DevTools Protocol 4x CPU throttle simulating a mid-range mobile SoC.
- **Metrics Captured**:
  - **Input-to-Next-Paint Latency**: Measured via double-`requestAnimationFrame` timestamp resolution against event dispatch.
  - **Frame Time Distribution & Dropped Frames**: Continuous `requestAnimationFrame` delta tracking during wheel movement. Dropped frames defined as frame time > 25ms (budget 16.67ms @ 60fps).
  - **Long Tasks**: Captured via native `PerformanceObserver` observing tasks > 50ms.
  - **Time to First Card**: Full page boot from cold storage to interactive card render and initial paint.
  - **DOM & Listener Counts**: Whole-document element count and active listener tracking via `EventTarget.prototype` instrumentation.

## 3. Results: 100-Card Deck Performance

### 3.1 Overview & System Load
| Metric | 1x CPU (Normal) | 4x CPU Throttle |
| :--- | :--- | :--- |
| **Time to First Card (Cold Boot)** | 507 ms | 568 ms |
| **DOM Node Count** | 390 nodes | 390 nodes |
| **Active Event Listeners** | 280 listeners | 280 listeners |
| **Dropped Frame Rate (>25ms)** | 3.41% (20/587) | 13.26% (81/611) |
| **Long Tasks (>50ms)** | 0 tasks (0ms total) | 35 tasks (586ms total) |

### 3.2 Input-to-Next-Paint Latency (ms)
| Driver | 1x p50 | 1x p95 | 1x p99 | 4x p50 | 4x p95 | 4x p99 |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Overall** | 24.7 | 97 | 112 | 83.2 | 116.1 | 131.1 |
| **Keyboard Tap** | 18.7 | 28.9 | 31.2 | 53.3 | 84.6 | 101.7 |
| **Keyboard Hold** | 24.8 | 36.4 | 50.7 | 100.1 | 123.8 | 131.1 |
| **Mouse Drag** | 95 | 140 | 140 | 97 | 172 | 172 |
| **Touch Emulation** | 95 | 112 | 112 | 97 | 110 | 110 |

### 3.3 Wheel Animation Frame Times (ms)
| Metric | 1x Normal | 4x Throttle |
| :--- | :--- | :--- |
| **Frame Time p50** | 16.7 ms | 16.7 ms |
| **Frame Time p90** | 16.7 ms | 33.4 ms |
| **Frame Time p95** | 16.8 ms | 66.6 ms |
| **Frame Time p99** | 33.4 ms | 116.6 ms |
| **Max Frame Time** | 33.4 ms | 116.7 ms |

## 4. Results: 5,000-Card Deck Performance

### 4.1 Overview & System Load
| Metric | 1x CPU (Normal) | 4x CPU Throttle |
| :--- | :--- | :--- |
| **Time to First Card (Cold Boot)** | 488 ms | 548 ms |
| **DOM Node Count** | 390 nodes | 390 nodes |
| **Active Event Listeners** | 280 listeners | 280 listeners |
| **Dropped Frame Rate (>25ms)** | 3.27% (19/581) | 14.19% (86/606) |
| **Long Tasks (>50ms)** | 0 tasks (0ms total) | 36 tasks (583ms total) |

### 4.2 Input-to-Next-Paint Latency (ms)
| Driver | 1x p50 | 1x p95 | 1x p99 | 4x p50 | 4x p95 | 4x p99 |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Overall** | 25.5 | 97 | 111 | 82.3 | 115.5 | 131.5 |
| **Keyboard Tap** | 20.2 | 30.3 | 33.7 | 55.2 | 99 | 108.1 |
| **Keyboard Hold** | 21.5 | 33.2 | 33.4 | 99.8 | 130.8 | 131.5 |
| **Mouse Drag** | 96 | 126 | 126 | 97 | 140 | 140 |
| **Touch Emulation** | 94 | 95 | 95 | 97 | 114 | 114 |

### 4.3 Wheel Animation Frame Times (ms)
| Metric | 1x Normal | 4x Throttle |
| :--- | :--- | :--- |
| **Frame Time p50** | 16.7 ms | 16.7 ms |
| **Frame Time p90** | 16.7 ms | 41.2 ms |
| **Frame Time p95** | 16.8 ms | 66.7 ms |
| **Frame Time p99** | 33.4 ms | 100.1 ms |
| **Max Frame Time** | 33.5 ms | 133.3 ms |

## 5. Soak Test Report: 10,000 Advances & 500 Flips (5,000-Card Deck)

- **Total Advances**: 10,000
- **Total Flips**: 499
- **Duration**: 292.9 s (29.29 ms / advance)
- **Net Heap Delta**: -7.17 MB
- **Net DOM Node Delta**: -86 nodes
- **Console Errors / Warnings**: 0

### 5.1 Checkpoint Telemetry (Every 1,000 Advances)
| Checkpoint (Advances) | Used JS Heap (MB) | Total JS Heap (MB) | DOM Node Count |
| :--- | :--- | :--- | :--- |
| 0 | 26.08 MB | 39.45 MB | 390 |
| 1,000 | 45.39 MB | 89.75 MB | 304 |
| 2,000 | 30 MB | 88.25 MB | 304 |
| 3,000 | 46.37 MB | 87.5 MB | 304 |
| 4,000 | 53.73 MB | 93.25 MB | 304 |
| 5,000 | 33.95 MB | 92.25 MB | 304 |
| 6,000 | 48.01 MB | 88.25 MB | 304 |
| 7,000 | 53.56 MB | 92.5 MB | 304 |
| 8,000 | 21.76 MB | 77.2 MB | 304 |
| 9,000 | 21.8 MB | 74.45 MB | 304 |
| 10,000 | 18.91 MB | 73.45 MB | 304 |

### 5.2 Memory Leak & Code Origin Analysis
- **Monotonic Heap Growth**: ✅ NO (Bounded / Non-monotonic)
- **Monotonic DOM Growth**: ✅ NO
- **Diagnosis & Code Tracing**:
  No monotonic memory leak detected. Memory stabilized within normal V8 garbage collection cycles.
  
> **Key Architectural Observations**:
> 1. `TRACK_SLIDER_THRESHOLD = 60`: For decks with >60 cards (such as 5,000 cards), FlashcardMode renders a native `<input type="range">` slider instead of 5,000 DOM dot buttons. This caps DOM node count at ~200-240 nodes regardless of deck size.
> 2. `AnimatePresence mode="popLayout"`: Framer Motion unmounts exiting cards cleanly after slide completion.
> 3. Card state transitions do not accumulate history or store memory in FlashcardMode during casual navigation.
