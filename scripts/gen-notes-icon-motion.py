"""Generates src/notes/motion/iconMotion.css.

Usage: python scripts/gen-notes-icon-motion.py src/notes/motion/iconMotion.css

Every lucide icon in Slopnotes acts out what it does, once, when its button is hovered (mouse /
Pencil hover), tapped (data-sn-play, set by motionRuntime.ts) or becomes the active tool.
"""
import sys

OUT = sys.argv[1]

HOVER = ":where(button, a, [role='tab'], [role='menuitem'], [role='option']):hover"
PLAY = "[data-sn-play]"
ACTIVE = ":where(.lg-orb-active, .lg-orb-accent, [data-seg-active='true'])"

E_OUT = "cubic-bezier(0.22, 1, 0.36, 1)"
E_POP = "cubic-bezier(0.34, 1.56, 0.64, 1)"
E_IO = "cubic-bezier(0.65, 0, 0.35, 1)"

# (target selector inside the button, animation, transform-origin or None, extra declarations)
SPECS = [
    # ---- drawing tools ---------------------------------------------------------------
    (".lucide-hand", f"sn-wave 720ms {E_IO}", "60% 90%", ""),
    (".lucide-pen-line > :nth-child(2)", f"sn-write 680ms {E_IO}", "10% 90%", ""),
    (".lucide-pen-line > :nth-child(1)", f"sn-draw-10 680ms {E_OUT}", None, ""),
    (".lucide-pencil", f"sn-write 680ms {E_IO}", "10% 90%", ""),
    (".lucide-pen-tool", f"sn-write 680ms {E_IO}", "10% 10%", ""),
    (".lucide-highlighter", f"sn-swipe 640ms {E_IO}", "20% 90%", ""),
    (".lucide-eraser > :nth-child(1)", f"sn-rub 620ms {E_IO}", None, ""),
    (".lucide-eraser > :nth-child(2)", f"sn-erase-line 620ms {E_IO}", "100% 50%", ""),
    (".lucide-lasso", f"sn-lasso 760ms {E_IO}", "25% 85%", ""),
    (".lucide-lasso > :nth-child(2)", f"sn-lasso-loop 760ms {E_IO}", None, ""),
    (".lucide-type", f"sn-type 620ms {E_POP}", "50% 100%", ""),
    (".lucide-undo-2", f"sn-undo 620ms {E_POP}", None, ""),
    (".lucide-redo-2", f"sn-redo 620ms {E_POP}", None, ""),
    (".lucide-shapes > :nth-child(1)", f"sn-spin-120 760ms {E_IO}", None, ""),
    (".lucide-shapes > :nth-child(2)", f"sn-spin-90 760ms {E_IO} 60ms", None, ""),
    (".lucide-shapes > :nth-child(3)", f"sn-hop 760ms {E_POP} 120ms", None, ""),
    (".lucide-wand-sparkles > :nth-child(-n+2)", f"sn-cast 720ms {E_IO}", "0% 100%", ""),
    (".lucide-wand-sparkles > :nth-child(n+3)", f"sn-twinkle 720ms {E_POP}", None, ""),
    (".lucide-wand-sparkles > :nth-child(4)", None, None, "animation-delay: 80ms;"),
    (".lucide-wand-sparkles > :nth-child(5)", None, None, "animation-delay: 160ms;"),
    (".lucide-wand-sparkles > :nth-child(6)", None, None, "animation-delay: 120ms;"),
    (".lucide-wand-sparkles > :nth-child(7)", None, None, "animation-delay: 200ms;"),
    (".lucide-ruler", f"sn-slide-x 700ms {E_IO}", None, ""),
    (".lucide-ruler > :nth-child(n+2)", f"sn-tick 700ms {E_OUT}", None, ""),
    (".lucide-ruler > :nth-child(3)", None, None, "animation-delay: 70ms;"),
    (".lucide-ruler > :nth-child(4)", None, None, "animation-delay: 140ms;"),
    (".lucide-ruler > :nth-child(5)", None, None, "animation-delay: 210ms;"),
    (".lucide-square-check-big > :nth-child(2)", f"sn-draw-24 560ms {E_OUT}", None, ""),
    (".lucide-palette", f"sn-tilt 700ms {E_IO}", None, ""),
    (".lucide-palette > circle", f"sn-dot-pop 700ms {E_POP}", None, ""),
    (".lucide-palette > circle:nth-child(2)", None, None, "animation-delay: 70ms;"),
    (".lucide-palette > circle:nth-child(3)", None, None, "animation-delay: 140ms;"),
    (".lucide-palette > circle:nth-child(4)", None, None, "animation-delay: 210ms;"),
    # ---- navigation & arrows ---------------------------------------------------------
    (".lucide-chevron-down", f"sn-sink 560ms {E_POP}", None, ""),
    (".lucide-chevron-right", f"sn-nudge-r 560ms {E_POP}", None, ""),
    (".lucide-chevron-left", f"sn-nudge-l 560ms {E_POP}", None, ""),
    (".lucide-arrow-right", f"sn-nudge-r 560ms {E_POP}", None, ""),
    (".lucide-move-right", f"sn-nudge-r 560ms {E_POP}", None, ""),
    (".lucide-arrow-left", f"sn-nudge-l 560ms {E_POP}", None, ""),
    (".lucide-arrow-up", f"sn-rise 560ms {E_POP}", None, ""),
    (".lucide-arrow-down", f"sn-sink 560ms {E_POP}", None, ""),
    (".lucide-corner-down-left", f"sn-corner 560ms {E_POP}", None, ""),
    (".lucide-arrow-up-right", f"sn-launch 620ms {E_IO}", None, ""),
    (".lucide-external-link > :nth-child(-n+2)", f"sn-launch 620ms {E_IO}", None, ""),
    (".lucide-log-out > :nth-child(n+2)", f"sn-exit 620ms {E_IO}", None, ""),
    (".lucide-panel-left > :nth-child(2)", f"sn-panel 620ms {E_POP}", None, ""),
    (".lucide-maximize-2 > :nth-child(odd)", f"sn-out-ne 560ms {E_POP}", None, ""),
    (".lucide-maximize-2 > :nth-child(even)", f"sn-out-sw 560ms {E_POP}", None, ""),
    (".lucide-minimize-2", f"sn-squeeze 560ms {E_POP}", None, ""),
    (".lucide-move", f"sn-breathe 620ms {E_POP}", None, ""),
    (".lucide-grip-horizontal", f"sn-jiggle-x 480ms {E_IO}", None, ""),
    (".lucide-grip-vertical", f"sn-jiggle-y 480ms {E_IO}", None, ""),
    (".lucide-ellipsis > circle", f"sn-hop 540ms {E_POP}", None, ""),
    (".lucide-ellipsis > :nth-child(1)", None, None, "animation-delay: 80ms;"),
    (".lucide-ellipsis > :nth-child(2)", None, None, "animation-delay: 160ms;"),
    # ---- actions ---------------------------------------------------------------------
    (".lucide-plus", f"sn-spin-90 520ms {E_POP}", None, ""),
    (".lucide-x", f"sn-spin-90 520ms {E_POP}", None, ""),
    (".lucide-minus", f"sn-stretch 520ms {E_POP}", None, ""),
    (".lucide-check", f"sn-draw-24 520ms {E_OUT}", None, ""),
    (".lucide-circle-check > :nth-child(2)", f"sn-draw-24 560ms {E_OUT} 80ms", None, ""),
    (".lucide-circle-check > :nth-child(1)", f"sn-pulse 560ms {E_POP}", None, ""),
    (".lucide-trash-2 > :nth-child(1), .lucide-trash-2 > :nth-child(3)", f"sn-lid 640ms {E_POP}", "0% 100%", ""),
    (".lucide-copy > :nth-child(1)", f"sn-copy-front 600ms {E_POP}", None, ""),
    (".lucide-copy > :nth-child(2)", f"sn-copy-back 600ms {E_POP}", None, ""),
    (".lucide-star", f"sn-star 680ms {E_POP}", None, ""),
    (".lucide-pin", f"sn-pin 640ms {E_POP}", "50% 100%", ""),
    (".lucide-pin-off", f"sn-shake 480ms {E_IO}", None, ""),
    (".lucide-search", f"sn-scan 760ms {E_IO}", None, ""),
    (".lucide-settings > :nth-child(1)", f"sn-spin-180 820ms {E_IO}", None, ""),
    (".lucide-sliders-horizontal > :nth-child(7)", f"sn-knob-r 700ms {E_IO}", None, ""),
    (".lucide-sliders-horizontal > :nth-child(8)", f"sn-knob-l 700ms {E_IO} 60ms", None, ""),
    (".lucide-sliders-horizontal > :nth-child(9)", f"sn-knob-r 700ms {E_IO} 120ms", None, ""),
    (".lucide-share-2 > circle", f"sn-pulse 560ms {E_POP}", None, ""),
    (".lucide-share-2 > :nth-child(2)", None, None, "animation-delay: 0ms;"),
    (".lucide-share-2 > :nth-child(1)", None, None, "animation-delay: 110ms;"),
    (".lucide-share-2 > :nth-child(3)", None, None, "animation-delay: 220ms;"),
    (".lucide-refresh-cw, .lucide-rotate-cw, .lucide-repeat", f"sn-spin-360 760ms {E_IO}", None, ""),
    (".lucide-rotate-ccw", f"sn-spin-360-ccw 760ms {E_IO}", None, ""),
    (".lucide-history > :nth-child(-n+2)", f"sn-rewind 760ms {E_IO}", None, "transform-box: view-box; transform-origin: 12px 12px;"),
    (".lucide-history > :nth-child(3)", f"sn-spin-360-ccw 760ms {E_IO}", None, "transform-box: view-box; transform-origin: 12px 12px;"),
    (".lucide-download > :nth-child(n+2)", f"sn-drop-in 620ms {E_POP}", None, ""),
    (".lucide-upload > :nth-child(n+2)", f"sn-lift-out 620ms {E_POP}", None, ""),
    (".lucide-file-up > :nth-child(n+3)", f"sn-lift-out 620ms {E_POP}", None, ""),
    (".lucide-file-plus-2 > :nth-child(n+3)", f"sn-spin-90 560ms {E_POP}", None, "transform-box: view-box; transform-origin: 6px 15px;"),
    (".lucide-file-text > :nth-child(n+3)", f"sn-type-line 620ms {E_OUT}", "0% 50%", ""),
    (".lucide-file-text > :nth-child(4)", None, None, "animation-delay: 80ms;"),
    (".lucide-file-text > :nth-child(5)", None, None, "animation-delay: 160ms;"),
    (".lucide-bookmark-plus", f"sn-sink 560ms {E_POP}", None, ""),
    (".lucide-bookmark-plus > :nth-child(n+2)", f"sn-spin-90 560ms {E_POP}", None, "transform-box: view-box; transform-origin: 12px 10px;"),
    (".lucide-list-plus > :nth-child(n+4)", f"sn-spin-90 560ms {E_POP}", None, "transform-box: view-box; transform-origin: 18px 12px;"),
    (".lucide-list-plus > :nth-child(-n+3)", f"sn-type-line 560ms {E_OUT}", "0% 50%", ""),
    (".lucide-folder-plus > :nth-child(-n+2)", f"sn-spin-90 560ms {E_POP}", None, "transform-box: view-box; transform-origin: 12px 13px;"),
    (".lucide-folder, .lucide-folder-open, .lucide-folder-plus", f"sn-folder 620ms {E_POP}", "50% 100%", ""),
    (".lucide-folder-input > :nth-child(-n+2)", f"sn-file-in 620ms {E_IO}", None, ""),
    (".lucide-link-2 > :nth-child(1)", f"sn-link-l 600ms {E_POP}", None, ""),
    (".lucide-link-2 > :nth-child(2)", f"sn-link-r 600ms {E_POP}", None, ""),
    (".lucide-lock > :nth-child(2)", f"sn-shackle 620ms {E_POP}", None, ""),
    (".lucide-key", f"sn-key 680ms {E_IO}", "30% 65%", ""),
    # ---- documents, lists, misc ------------------------------------------------------
    (".lucide-book-open > :nth-child(2)", f"sn-pages 640ms {E_IO}", "50% 50%", ""),
    (".lucide-book-open > :nth-child(1)", f"sn-stretch-y 640ms {E_IO}", None, ""),
    (".lucide-list > :nth-child(n+4)", f"sn-type-line 560ms {E_OUT}", "0% 50%", ""),
    (".lucide-list > :nth-child(5)", None, None, "animation-delay: 80ms;"),
    (".lucide-list > :nth-child(6)", None, None, "animation-delay: 160ms;"),
    (".lucide-list-tree > :nth-child(-n+3)", f"sn-type-line 560ms {E_OUT}", "0% 50%", ""),
    (".lucide-list-tree > :nth-child(2)", None, None, "animation-delay: 80ms;"),
    (".lucide-list-tree > :nth-child(3)", None, None, "animation-delay: 160ms;"),
    (".lucide-grid-3x3", f"sn-spin-90 640ms {E_POP}", None, ""),
    (".lucide-table-2", f"sn-tilt 640ms {E_IO}", None, ""),
    (".lucide-layers > :nth-child(1)", f"sn-float 640ms {E_POP}", None, ""),
    (".lucide-layers > :nth-child(2)", f"sn-float-half 640ms {E_POP} 60ms", None, ""),
    (".lucide-calendar > :nth-child(-n+2)", f"sn-hop 560ms {E_POP}", None, ""),
    (".lucide-calendar > :nth-child(2)", None, None, "animation-delay: 90ms;"),
    (".lucide-calendar-clock > :nth-child(5)", f"sn-spin-360 760ms {E_IO}", None, "transform-box: view-box; transform-origin: 16px 16px;"),
    (".lucide-clock > :nth-child(2)", f"sn-spin-360 820ms {E_IO}", None, "transform-box: view-box; transform-origin: 12px 12px;"),
    (".lucide-cloud", f"sn-drift 900ms {E_IO}", None, ""),
    (".lucide-wifi-off", f"sn-flicker 700ms linear", None, ""),
    (".lucide-hard-drive > :nth-child(n+2):nth-child(-n+3)", f"sn-blink 640ms linear", None, ""),
    (".lucide-hard-drive > :nth-child(3)", None, None, "animation-delay: 160ms;"),
    (".lucide-globe > :nth-child(2)", f"sn-meridian 900ms {E_IO}", None, ""),
    (".lucide-image > :nth-child(2)", f"sn-sunrise 720ms {E_POP}", None, ""),
    (".lucide-keyboard > :nth-child(-n+6), .lucide-keyboard > :nth-child(8)", f"sn-keypress 420ms {E_OUT}", None, ""),
    (".lucide-keyboard > :nth-child(2)", None, None, "animation-delay: 60ms;"),
    (".lucide-keyboard > :nth-child(3)", None, None, "animation-delay: 120ms;"),
    (".lucide-keyboard > :nth-child(4)", None, None, "animation-delay: 180ms;"),
    (".lucide-keyboard > :nth-child(5)", None, None, "animation-delay: 240ms;"),
    (".lucide-keyboard > :nth-child(6)", None, None, "animation-delay: 300ms;"),
    (".lucide-mic > :nth-child(1)", f"sn-hop 560ms {E_POP}", None, ""),
    (".lucide-mic > :nth-child(2)", f"sn-pulse 560ms {E_POP} 80ms", None, ""),
    (".lucide-moon", f"sn-rock 760ms {E_IO}", None, ""),
    (".lucide-sun", f"sn-spin-45 760ms {E_POP}", None, ""),
    (".lucide-sparkles > :nth-child(1)", f"sn-spin-90 760ms {E_POP}", None, ""),
    (".lucide-sparkles > :nth-child(n+2)", f"sn-twinkle 640ms {E_POP} 120ms", None, ""),
    (".lucide-flag > :nth-child(1)", f"sn-flutter 720ms {E_IO}", "0% 50%", ""),
    (".lucide-tag", f"sn-swing 720ms {E_IO}", "18% 18%", ""),
    (".lucide-circle-alert, .lucide-triangle-alert", f"sn-shake 480ms {E_IO}", None, ""),
    (".lucide-circle", f"sn-pulse 520ms {E_POP}", None, ""),
    (".lucide-square", f"sn-spin-90 560ms {E_POP}", None, ""),
    (".lucide-diamond", f"sn-spin-90 560ms {E_POP}", None, ""),
    (".lucide-triangle", f"sn-hop 520ms {E_POP}", None, ""),
]

KEYFRAMES = """
@keyframes sn-wave { 0%,100% { transform: rotate(0) } 20% { transform: rotate(-16deg) } 40% { transform: rotate(12deg) } 60% { transform: rotate(-8deg) } 80% { transform: rotate(4deg) } }
@keyframes sn-write { 0%,100% { transform: translate(0,0) rotate(0) } 22% { transform: translate(1.6px,-1.2px) rotate(-7deg) } 46% { transform: translate(-1px,0.6px) rotate(5deg) } 70% { transform: translate(1.2px,0.4px) rotate(-3deg) } }
@keyframes sn-draw-10 { 0% { stroke-dasharray: 10; stroke-dashoffset: 10 } 100% { stroke-dasharray: 10; stroke-dashoffset: 0 } }
@keyframes sn-draw-24 { 0% { stroke-dasharray: 24; stroke-dashoffset: 24 } 100% { stroke-dasharray: 24; stroke-dashoffset: 0 } }
@keyframes sn-swipe { 0%,100% { transform: translate(0,0) rotate(0) } 30% { transform: translate(-2px,1px) rotate(-12deg) } 68% { transform: translate(2.5px,-0.5px) rotate(7deg) } }
@keyframes sn-rub { 0%,100% { transform: translateX(0) } 14% { transform: translateX(-2.2px) } 32% { transform: translateX(2.2px) } 50% { transform: translateX(-1.6px) } 68% { transform: translateX(1.2px) } 84% { transform: translateX(-0.5px) } }
@keyframes sn-erase-line { 0%,100% { transform: scaleX(1); opacity: 1 } 45% { transform: scaleX(0.15); opacity: 0.25 } 70% { transform: scaleX(0.15); opacity: 0 } }
@keyframes sn-lasso { 0%,100% { transform: rotate(0) } 30% { transform: rotate(-26deg) } 60% { transform: rotate(12deg) } 82% { transform: rotate(-4deg) } }
@keyframes sn-lasso-loop { 0%,100% { transform: scale(1) } 40% { transform: scale(1.14, 0.9) } 70% { transform: scale(0.95, 1.05) } }
@keyframes sn-type { 0%,100% { transform: translateY(0) scale(1) } 30% { transform: translateY(-3px) scale(0.94, 1.08) } 56% { transform: translateY(0) scale(1.1, 0.86) } 76% { transform: translateY(0) scale(0.97, 1.03) } }
@keyframes sn-undo { 0%,100% { transform: rotate(0) translateX(0) } 45% { transform: rotate(-42deg) translateX(-1px) } 72% { transform: rotate(9deg) } }
@keyframes sn-redo { 0%,100% { transform: rotate(0) translateX(0) } 45% { transform: rotate(42deg) translateX(1px) } 72% { transform: rotate(-9deg) } }
@keyframes sn-spin-45 { 0% { transform: rotate(0) scale(1) } 60% { transform: rotate(50deg) scale(1.12) } 100% { transform: rotate(45deg) scale(1) } }
@keyframes sn-spin-90 { 0% { transform: rotate(0) scale(1) } 60% { transform: rotate(100deg) scale(1.12) } 100% { transform: rotate(90deg) scale(1) } }
@keyframes sn-spin-120 { 0% { transform: rotate(0) } 100% { transform: rotate(120deg) } }
@keyframes sn-spin-180 { 0% { transform: rotate(0) } 100% { transform: rotate(180deg) } }
@keyframes sn-spin-360 { 0% { transform: rotate(0) } 100% { transform: rotate(360deg) } }
@keyframes sn-spin-360-ccw { 0% { transform: rotate(0) } 100% { transform: rotate(-360deg) } }
@keyframes sn-rewind { 0%,100% { transform: rotate(0) } 50% { transform: rotate(-40deg) } }
@keyframes sn-hop { 0%,100% { transform: translateY(0) } 35% { transform: translateY(-2.6px) } 62% { transform: translateY(0.6px) } 82% { transform: translateY(-0.6px) } }
@keyframes sn-cast { 0%,100% { transform: rotate(0) } 35% { transform: rotate(-18deg) } 65% { transform: rotate(8deg) } }
@keyframes sn-twinkle { 0%,100% { transform: scale(1); opacity: 1 } 30% { transform: scale(0); opacity: 0 } 65% { transform: scale(1.5); opacity: 1 } }
@keyframes sn-slide-x { 0%,100% { transform: translateX(0) } 35% { transform: translateX(-2px) } 70% { transform: translateX(2px) } }
@keyframes sn-tick { 0%,100% { transform: scale(1) } 40% { transform: scale(1.6) } }
@keyframes sn-tilt { 0%,100% { transform: rotate(0) } 30% { transform: rotate(-12deg) } 65% { transform: rotate(8deg) } }
@keyframes sn-dot-pop { 0%,100% { transform: scale(1) } 45% { transform: scale(2.2) } }
@keyframes sn-sink { 0%,100% { transform: translateY(0) } 35% { transform: translateY(2.5px) } 62% { transform: translateY(-0.8px) } 82% { transform: translateY(0.8px) } }
@keyframes sn-rise { 0%,100% { transform: translateY(0) } 35% { transform: translateY(-3px) } 62% { transform: translateY(0.8px) } }
@keyframes sn-nudge-r { 0%,100% { transform: translateX(0) } 30% { transform: translateX(3px) } 55% { transform: translateX(-0.6px) } 78% { transform: translateX(1.4px) } }
@keyframes sn-nudge-l { 0%,100% { transform: translateX(0) } 30% { transform: translateX(-3px) } 55% { transform: translateX(0.6px) } 78% { transform: translateX(-1.4px) } }
@keyframes sn-corner { 0%,100% { transform: translate(0,0) } 40% { transform: translate(-2.5px,1.5px) } }
@keyframes sn-launch { 0%,100% { transform: translate(0,0); opacity: 1 } 42% { transform: translate(5px,-5px); opacity: 0 } 43% { transform: translate(-5px,5px); opacity: 0 } }
@keyframes sn-exit { 0%,100% { transform: translateX(0); opacity: 1 } 45% { transform: translateX(5px); opacity: 0 } 46% { transform: translateX(-4px); opacity: 0 } }
@keyframes sn-panel { 0%,100% { transform: translateX(0) } 40% { transform: translateX(4px) } 70% { transform: translateX(-0.8px) } }
@keyframes sn-out-ne { 0%,100% { transform: translate(0,0) } 40% { transform: translate(1.8px,-1.8px) } }
@keyframes sn-out-sw { 0%,100% { transform: translate(0,0) } 40% { transform: translate(-1.8px,1.8px) } }
@keyframes sn-squeeze { 0%,100% { transform: scale(1) } 40% { transform: scale(0.78) } 70% { transform: scale(1.06) } }
@keyframes sn-breathe { 0%,100% { transform: scale(1) } 40% { transform: scale(1.18) } 70% { transform: scale(0.96) } }
@keyframes sn-jiggle-x { 0%,100% { transform: translateX(0) } 25% { transform: translateX(-1.5px) } 50% { transform: translateX(1.5px) } 75% { transform: translateX(-0.8px) } }
@keyframes sn-jiggle-y { 0%,100% { transform: translateY(0) } 25% { transform: translateY(-1.5px) } 50% { transform: translateY(1.5px) } 75% { transform: translateY(-0.8px) } }
@keyframes sn-stretch { 0%,100% { transform: scaleX(1) } 40% { transform: scaleX(1.45) } 70% { transform: scaleX(0.9) } }
@keyframes sn-stretch-y { 0%,100% { transform: scaleY(1) } 45% { transform: scaleY(1.18) } }
@keyframes sn-pulse { 0%,100% { transform: scale(1) } 40% { transform: scale(1.18) } 70% { transform: scale(0.96) } }
@keyframes sn-lid { 0%,100% { transform: translateY(0) rotate(0) } 35% { transform: translateY(-2.6px) rotate(-16deg) } 65% { transform: translateY(-1.4px) rotate(-6deg) } 85% { transform: translateY(0.3px) rotate(1deg) } }
@keyframes sn-copy-front { 0%,100% { transform: translate(0,0) } 45% { transform: translate(-2px,-2px) } }
@keyframes sn-copy-back { 0%,100% { transform: translate(0,0) } 45% { transform: translate(1.2px,1.2px) } }
@keyframes sn-star { 0% { transform: rotate(0) scale(1) } 55% { transform: rotate(80deg) scale(1.28) } 100% { transform: rotate(72deg) scale(1) } }
@keyframes sn-pin { 0%,100% { transform: translateY(0) rotate(0) } 32% { transform: translateY(-3.5px) rotate(-10deg) } 62% { transform: translateY(0.8px) rotate(0) } 80% { transform: translateY(-0.6px) } }
@keyframes sn-shake { 0%,100% { transform: rotate(0) } 18% { transform: rotate(-10deg) } 36% { transform: rotate(9deg) } 54% { transform: rotate(-6deg) } 72% { transform: rotate(4deg) } }
@keyframes sn-scan { 0%,100% { transform: translate(0,0) rotate(0) } 25% { transform: translate(-1.6px,-1px) rotate(-8deg) } 50% { transform: translate(1px,-1.6px) rotate(0) } 75% { transform: translate(1.6px,1px) rotate(8deg) } }
@keyframes sn-knob-r { 0%,100% { transform: translateX(0) } 45% { transform: translateX(3px) } }
@keyframes sn-knob-l { 0%,100% { transform: translateX(0) } 45% { transform: translateX(-3px) } }
@keyframes sn-drop-in { 0% { transform: translateY(0) } 30% { transform: translateY(-4px); opacity: 0 } 31% { transform: translateY(-6px); opacity: 0 } 75% { transform: translateY(1px); opacity: 1 } 100% { transform: translateY(0) } }
@keyframes sn-lift-out { 0% { transform: translateY(0) } 35% { transform: translateY(-5px); opacity: 0 } 36% { transform: translateY(4px); opacity: 0 } 80% { transform: translateY(-0.6px); opacity: 1 } 100% { transform: translateY(0) } }
@keyframes sn-type-line { 0% { transform: scaleX(1) } 25% { transform: scaleX(0); opacity: 0.3 } 100% { transform: scaleX(1); opacity: 1 } }
@keyframes sn-folder { 0%,100% { transform: skewX(0) scaleY(1) } 40% { transform: skewX(-8deg) scaleY(0.9) } 70% { transform: skewX(2deg) scaleY(1.03) } }
@keyframes sn-file-in { 0%,100% { transform: translateX(0); opacity: 1 } 40% { transform: translateX(-6px); opacity: 0 } 41% { transform: translateX(-6px); opacity: 0 } }
@keyframes sn-link-l { 0%,100% { transform: translateX(0) } 40% { transform: translateX(-2px) } 70% { transform: translateX(0.6px) } }
@keyframes sn-link-r { 0%,100% { transform: translateX(0) } 40% { transform: translateX(2px) } 70% { transform: translateX(-0.6px) } }
@keyframes sn-shackle { 0%,100% { transform: translateY(0) } 40% { transform: translateY(-2.6px) } 70% { transform: translateY(0.5px) } }
@keyframes sn-key { 0%,100% { transform: rotate(0) } 40% { transform: rotate(-34deg) } 70% { transform: rotate(8deg) } }
@keyframes sn-pages { 0%,100% { transform: scale(1) } 35% { transform: scale(0.82, 1.04) } 65% { transform: scale(1.05, 0.98) } }
@keyframes sn-float { 0%,100% { transform: translateY(0) } 40% { transform: translateY(-2.4px) } 70% { transform: translateY(0.4px) } }
@keyframes sn-float-half { 0%,100% { transform: translateY(0) } 40% { transform: translateY(-1.2px) } }
@keyframes sn-drift { 0%,100% { transform: translateX(0) } 35% { transform: translateX(2px) } 70% { transform: translateX(-1.4px) } }
@keyframes sn-flicker { 0%,100% { opacity: 1 } 20% { opacity: 0.2 } 30% { opacity: 1 } 45% { opacity: 0.3 } 60% { opacity: 1 } }
@keyframes sn-blink { 0%,100% { opacity: 1 } 30% { opacity: 0 } 60% { opacity: 1 } }
@keyframes sn-meridian { 0%,100% { transform: scaleX(1) } 25% { transform: scaleX(0.1) } 50% { transform: scaleX(-1) } 75% { transform: scaleX(0.1) } }
@keyframes sn-sunrise { 0%,100% { transform: translateY(0) } 30% { transform: translateY(3px); opacity: 0.2 } 70% { transform: translateY(-1px); opacity: 1 } }
@keyframes sn-keypress { 0%,100% { transform: translateY(0) } 40% { transform: translateY(1.4px) } }
@keyframes sn-rock { 0%,100% { transform: rotate(0) } 35% { transform: rotate(-28deg) } 70% { transform: rotate(10deg) } }
@keyframes sn-flutter { 0%,100% { transform: skewY(0) } 25% { transform: skewY(-9deg) } 55% { transform: skewY(7deg) } 80% { transform: skewY(-3deg) } }
@keyframes sn-swing { 0%,100% { transform: rotate(0) } 25% { transform: rotate(-16deg) } 55% { transform: rotate(11deg) } 80% { transform: rotate(-4deg) } }
"""


def expand(target: str, prefix: str) -> str:
    return ", ".join(f"{prefix} {t.strip()}" for t in target.split(","))


rules_hover = []
rules_now = []
for target, anim, origin, extra in SPECS:
    decl = []
    if anim:
        decl.append(f"animation: {anim};")
    if origin:
        decl.append(f"transform-origin: {origin};")
    if extra:
        decl.append(extra)
    if not decl:
        continue
    body = " ".join(decl)
    rules_hover.append(f"  {expand(target, HOVER)} {{ {body} }}")
    rules_now.append(f"{expand(target, PLAY)},\n{expand(target, ACTIVE)} {{ {body} }}")

css = f"""/* Generated by scripts/gen-notes-icon-motion.py: each icon acts out its job once on hover, tap, or activation. */

svg.lucide {{
  overflow: visible;
}}
svg.lucide > * {{
  transform-box: fill-box;
  transform-origin: center;
}}
{KEYFRAMES}
@media (hover: hover) {{
{chr(10).join(rules_hover)}
}}

{chr(10).join(rules_now)}

/* Colour moments that only make sense with a hovering pointer */
@media (hover: hover) {{
  {HOVER} .lucide-star {{ fill: var(--sn-accent); stroke: var(--sn-accent); transition: fill 240ms ease, stroke 240ms ease; }}
  {HOVER} .lucide-palette > circle:nth-child(1) {{ fill: #e5484d; stroke: #e5484d; }}
  {HOVER} .lucide-palette > circle:nth-child(2) {{ fill: #3e63dd; stroke: #3e63dd; }}
  {HOVER} .lucide-palette > circle:nth-child(3) {{ fill: #30a46c; stroke: #30a46c; }}
  {HOVER} .lucide-palette > circle:nth-child(4) {{ fill: #f5a524; stroke: #f5a524; }}
  {HOVER} .lucide-trash-2 {{ color: #e5484d; transition: color 200ms ease; }}
}}
"""
open(OUT, "w", newline="\n", encoding="utf-8").write(css)
print("wrote", OUT, len(css), "bytes,", len(rules_now), "rules")
