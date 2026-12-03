"""Playwright driver for Flutter Web CanvasKit builds (slopnotes_app/build/web)."""

from __future__ import annotations

import time
from pathlib import Path
from typing import Any

from playwright.sync_api import Locator, TimeoutError as PlaywrightTimeoutError

from .base import SlopNotesDriver


class FlutterDriver(SlopNotesDriver):
    """Drives Flutter Web CanvasKit using flt-semantics-identifier + accessible fallbacks."""

    target_name = "flutter"

    def ensure_semantics(self) -> None:
        """Activate Flutter CanvasKit semantic DOM tree if not already populated."""
        page = self.require_page()
        has_nodes = page.evaluate(
            """() => {
                const host = document.querySelector('flt-semantics-host');
                return Boolean(host && host.querySelector('flt-semantics'));
            }"""
        )
        if has_nodes:
            return

        placeholder = page.locator(
            'flt-semantics-placeholder, [aria-label="Enable accessibility"]'
        )
        if placeholder.count() > 0:
            try:
                placeholder.first.evaluate("el => el.click()")
            except Exception:
                placeholder.first.click(force=True)
            page.wait_for_function(
                """() => {
                    const host = document.querySelector('flt-semantics-host');
                    return Boolean(host && host.querySelector('flt-semantics'));
                }""",
                timeout=8000,
            )
            page.wait_for_timeout(200)

    def _find(
        self,
        *,
        identifier: str | None = None,
        role: str | None = None,
        name: str | None = None,
        text: str | None = None,
        exact: bool = False,
    ) -> Locator:
        page = self.require_page()
        self.ensure_semantics()
        if identifier:
            loc = page.locator(f'[flt-semantics-identifier="{identifier}"]')
            if loc.count() > 0:
                return loc.first
        if role and name:
            loc = page.get_by_role(role, name=name, exact=exact)
            if loc.count() > 0:
                return loc.first
        if name:
            loc = page.get_by_label(name, exact=exact)
            if loc.count() > 0:
                return loc.first
        if text:
            loc = page.get_by_text(text, exact=exact)
            if loc.count() > 0:
                return loc.first
        # Return identifier locator cleanly so callers can see meaningful timeout message
        if identifier:
            return page.locator(f'[flt-semantics-identifier="{identifier}"]').first
        if role and name:
            return page.get_by_role(role, name=name, exact=exact).first
        return page.get_by_text(text or name or "", exact=exact).first

    def _has_semantic_text(self, needle: str) -> bool:
        page = self.require_page()
        self.ensure_semantics()
        return bool(
            page.evaluate(
                """(n) => {
                    const host = document.querySelector('flt-semantics-host');
                    const domText = (host?.innerText || '') + ' ' +
                        Array.from(document.querySelectorAll('flt-semantics'))
                            .map(e => e.getAttribute('aria-label') || e.textContent || '')
                            .join(' ');
                    return domText.toLowerCase().includes(n.toLowerCase());
                }""",
                needle,
            )
        )

    def _all_semantic_texts(self) -> str:
        page = self.require_page()
        self.ensure_semantics()
        return str(
            page.evaluate(
                """() => Array.from(document.querySelectorAll('flt-semantics, flt-semantics *'))
                    .map(e => e.getAttribute('aria-label') || e.textContent || '')
                    .filter(Boolean)
                    .join(' ')"""
            )
        )

    def _dismiss_legacy_migration_if_present(self) -> None:
        """Handles pre-parity build/web auto-launching MigrationWizard if present."""
        page = self.require_page()
        self.ensure_semantics()
        for label in ("Start Fresh", "Skip", "Continue locally", "Close"):
            btn = page.get_by_role("button", name=label, exact=False)
            if btn.count() > 0 and btn.first.is_visible():
                btn.first.click()
                page.wait_for_timeout(350)
                return

    def goto_app(self) -> None:
        page = self.require_page()
        page.goto(self.url, wait_until="networkidle", timeout=45000)
        page.wait_for_function(
            """() => {
                // Flutter 3.50 CanvasKit paints into the glass pane's shadow
                // DOM without a light-DOM <canvas>; wait for a sized view and
                // the accessibility placeholder instead.
                const fv = document.querySelector('flutter-view');
                if (!fv) return false;
                const r = fv.getBoundingClientRect();
                const ready = document.querySelector(
                    'flt-semantics-placeholder, flt-semantics-host flt-semantics');
                return r.width > 0 && r.height > 0 && Boolean(ready);
            }""",
            timeout=30000,
        )
        page.wait_for_timeout(1000)
        self.ensure_semantics()
        self._dismiss_legacy_migration_if_present()

    def read_initial_meta(self) -> dict[str, Any]:
        page = self.require_page()
        self.ensure_semantics()
        return page.evaluate(
            """() => ({
                title: document.title,
                viewport: document.querySelector('meta[name="viewport"]')?.content,
                themeColor: document.querySelector('meta[name="theme-color"]')?.content,
                renderer: 'canvaskit',
                semanticsActive: Boolean(document.querySelector('flt-semantics-host flt-semantics')),
            })"""
        )

    def is_empty_studio_visible(self) -> bool:
        return self._has_semantic_text("Your quiet studio awaits")

    def open_theme_picker(self) -> None:
        self._find(
            identifier="btn-toggle-appearance",
            role="button",
            name="Theme",
            text="Theme",
        ).click()
        self.require_page().wait_for_timeout(300)

    def select_surface_mode(self, mode: str) -> None:
        label_map = {
            "system": "Auto",
            "aubergine": "Grape",
            "oled": "OLED",
        }
        label = label_map.get(mode, mode.capitalize())
        self._find(
            identifier=f"notes-theme-mode-{mode}",
            role="button",
            name=label,
            text=label,
            exact=True,
        ).click()
        self.require_page().wait_for_timeout(300)

    def select_accent_preset(self, preset: str) -> None:
        label_map = {
            "terracotta": "Coral",
            "editorial": "Glass",
            "emerald": "Sage",
            "indigo": "Indigo",
            "cyan": "Cyber",
            "apricot": "Apricot",
            "rose": "Ruby",
            "monochrome": "Mono",
        }
        label = label_map.get(preset, preset.capitalize())
        self._find(
            identifier=f"notes-theme-preset-{preset}",
            role="button",
            name=label,
            text=label,
        ).click()
        self.require_page().wait_for_timeout(250)

    def select_font_mode(self, font_mode: str) -> None:
        label_map = {
            "default": "Newsreader",
            "sans": "Plus Jakarta",
            "mono": "JetBrains",
            "brutalist-mono": "Space Mono",
        }
        label = label_map.get(font_mode, font_mode)
        self._find(
            identifier=f"notes-font-mode-{font_mode}",
            role="button",
            name=label,
            text=label,
        ).click()
        self.require_page().wait_for_timeout(250)

    def close_overlay(self) -> None:
        page = self.require_page()
        page.keyboard.press("Escape")
        page.wait_for_timeout(250)

    def get_appearance(self) -> str:
        page = self.require_page()
        self.ensure_semantics()
        # Infer from meta/body or semantic state when theme-boot/Flutter updates CSS
        return str(
            page.evaluate(
                """() => {
                    const attr = document.documentElement.dataset.appearance;
                    if (attr) return attr;
                    const bg = getComputedStyle(document.body).backgroundColor || '';
                    return bg;
                }"""
            )
        )

    def open_utilities_popover(self) -> bool:
        page = self.require_page()
        self._find(
            identifier="btn-dashboard-utilities",
            role="button",
            name="Utilities",
        ).click()
        page.wait_for_timeout(300)
        self.ensure_semantics()
        return page.locator(
            '[flt-semantics-identifier="dashboard-utilities-popover"]'
        ).count() > 0 or (
            self._has_semantic_text("OneNote, PDF, Office")
            and self._has_semantic_text("Restore or export")
            and self._has_semantic_text("Recycle Bin")
        )

    def open_settings_modal(self) -> dict[str, str]:
        page = self.require_page()
        self._find(
            identifier="btn-dashboard-settings",
            role="button",
            name="Settings",
        ).click()
        try:
            page.wait_for_function(
                """() => {
                    if (document.querySelector('[flt-semantics-identifier="notes-settings-modal"]')) {
                        return true;
                    }
                    const host = document.querySelector('flt-semantics-host');
                    if (!host) return false;
                    const txt = Array.from(host.querySelectorAll('flt-semantics'))
                        .map(e => e.getAttribute('aria-label') || e.textContent || '')
                        .join(' ');
                    return txt.includes('Settings & Studio') &&
                        (txt.includes('App Version') || txt.includes('Save Settings'));
                }""",
                timeout=5000,
            )
        except PlaywrightTimeoutError:
            pass

        self.ensure_semantics()
        info = page.evaluate(
            r"""() => {
                const modal = document.querySelector('[flt-semantics-identifier="notes-settings-modal"]');
                const nodes = Array.from(document.querySelectorAll('flt-semantics-host flt-semantics'));
                const texts = nodes
                    .map(e => (e.getAttribute('aria-label') || e.textContent || '').trim())
                    .filter(Boolean);
                const joined = texts.join(' ');
                const visible = Boolean(modal) || (
                    joined.includes('Settings & Studio') &&
                    (joined.includes('App Version') || joined.includes('Save Settings'))
                );
                const readId = (ident) => {
                    const el = document.querySelector(`[flt-semantics-identifier="${ident}"]`);
                    return el ? (el.getAttribute('aria-label') || el.textContent || '').trim() : '';
                };
                let appVer = readId('settings-app-version');
                if (!appVer && visible) {
                    const m = joined.match(/v\d+\.\d+\.\d+(?:-[^\s]+)?/);
                    appVer = m ? m[0] : '';
                }
                const workerVer = readId('settings-worker-version');
                return {
                    visible: visible ? 'true' : 'false',
                    app_version: appVer,
                    worker_version: workerVer,
                };
            }"""
        )
        return info

    def open_command_palette(self) -> None:
        page = self.require_page()
        page.keyboard.press("Control+k")
        page.wait_for_timeout(300)
        if not self._has_semantic_text("Quick Note"):
            self._find(
                identifier="btn-dashboard-search",
                role="button",
                name="Search",
            ).click()
            page.wait_for_timeout(300)

    def toggle_command_palette_shortcuts(self) -> bool:
        self._find(
            identifier="command-palette-shortcuts-toggle",
            role="button",
            name="Shortcuts",
            text="Shortcuts",
        ).click()
        self.require_page().wait_for_timeout(250)
        return self._has_semantic_text("Shortcut")

    def search_in_command_palette(self, query: str) -> bool:
        page = self.require_page()
        self.ensure_semantics()
        inp = page.locator("flt-semantics input, input").first
        inp.fill(query)
        page.wait_for_timeout(250)
        return self._has_semantic_text(query)

    def create_notebook(self, title: str, code: str = "", folder: str = "") -> None:
        page = self.require_page()
        self._find(
            identifier="btn-new-notebook-open",
            role="button",
            name="New Notebook",
            text="New Notebook",
        ).click()
        page.wait_for_timeout(300)
        self.ensure_semantics()
        inputs = page.locator("flt-semantics input, flt-semantics textarea")
        if inputs.count() > 0:
            inputs.nth(0).fill(title)
        if code and inputs.count() > 1:
            inputs.nth(1).fill(code)
        if folder and inputs.count() > 2:
            inputs.nth(2).fill(folder)
        self._find(
            identifier="btn-create-notebook-submit",
            role="button",
            name="Create Notebook",
            text="Create Notebook",
        ).click()
        page.wait_for_timeout(450)

    def read_dashboard_summary(self) -> str:
        loc = self._find(identifier="dashboard-summary-line")
        if loc.count() > 0:
            return (loc.get_attribute("aria-label") or loc.inner_text() or "").strip()
        return self._all_semantic_texts()

    def toggle_dashboard_view_mode(self, mode: str) -> None:
        label = "Index list view" if mode == "list" else "Grid view"
        ident = "btn-dashboard-list-view" if mode == "list" else "btn-dashboard-grid-view"
        self._find(identifier=ident, role="button", name=label).click()
        self.require_page().wait_for_timeout(250)

    def open_library(self) -> bool:
        page = self.require_page()
        self._find(
            identifier="btn-open-library",
            role="button",
            name="Library",
            text="Library",
        ).click()
        page.wait_for_timeout(350)
        self.ensure_semantics()
        return page.locator('[flt-semantics-identifier="library-view"]').count() > 0 or (
            self._has_semantic_text("Library")
            and self._has_semantic_text("Favourites")
            and self._has_semantic_text("Templates")
            and self._has_semantic_text("Recycle Bin")
        )

    def select_library_tab(self, tab: str) -> bool:
        page = self.require_page()
        label_map = {
            "all": "All",
            "favourites": "Favourites",
            "templates": "Templates",
            "trash": "Recycle Bin",
        }
        label = label_map.get(tab, tab.capitalize())
        self._find(
            identifier=f"library-tab-{tab}",
            role="button",
            name=label,
            text=label,
        ).click()
        page.wait_for_timeout(250)
        self.ensure_semantics()

        loc = page.locator(f'[flt-semantics-identifier="library-tab-{tab}"]')
        tab_selected = False
        if loc.count() > 0:
            tab_selected = bool(
                loc.first.evaluate(
                    """el => el.getAttribute('aria-selected') === 'true' ||
                             el.getAttribute('aria-pressed') === 'true' ||
                             el.getAttribute('aria-checked') === 'true'"""
                )
            )
        if tab == "templates":
            return (
                tab_selected
                or self._has_semantic_text("No custom templates saved yet")
                or page.locator('[flt-semantics-identifier^="template-card-"]').count() > 0
            )
        if tab == "trash":
            return (
                tab_selected
                or page.locator('[flt-semantics-identifier="recycle-bin-view"]').count() > 0
                or self._has_semantic_text("Recycle Bin is empty")
            )
        if tab == "favourites":
            return tab_selected or (
                self._has_semantic_text("Filter notebooks")
                and not self._has_semantic_text("AC116")
            )
        return tab_selected

    def back_to_dashboard_from_library(self) -> bool:
        page = self.require_page()
        self._find(
            identifier="btn-back-to-notebooks",
            role="button",
            name="Back to Notebooks",
            text="Back to Notebooks",
        ).click()
        page.wait_for_timeout(300)
        self.ensure_semantics()
        return page.locator('[flt-semantics-identifier="dashboard-view"]').count() > 0 or (
            self._has_semantic_text("Notebooks")
            and (
                self._has_semantic_text("On your desk")
                or self._has_semantic_text("Your quiet studio awaits")
            )
        )

    def open_first_notebook(self) -> None:
        page = self.require_page()
        self.ensure_semantics()
        cards = page.locator('[flt-semantics-identifier^="notebook-card-"]')
        if cards.count() > 0:
            cards.first.click()
        else:
            page.get_by_text("AC116", exact=False).first.click()
        page.wait_for_timeout(500)

    def select_tool(self, tool: str) -> None:
        label_map = {
            "pan": "Pan",
            "pen": "Pen",
            "highlighter": "Highlighter",
            "eraser": "Eraser",
            "lasso-freeform": "Lasso",
            "text": "Text",
        }
        self._find(
            identifier=f"tool-{tool}",
            role="button",
            name=label_map.get(tool, tool),
        ).click()
        self.require_page().wait_for_timeout(150)

    def is_tool_active(self, tool: str) -> bool:
        loc = self._find(identifier=f"tool-{tool}")
        if loc.count() == 0:
            return False
        return bool(
            loc.evaluate(
                """el => el.getAttribute('aria-pressed') === 'true' ||
                         el.getAttribute('aria-selected') === 'true'"""
            )
        )

    def _stage_box(self) -> dict[str, float]:
        page = self.require_page()
        self.ensure_semantics()
        stage = page.locator('[flt-semantics-identifier="continuous-page-stage"]')
        if stage.count() > 0:
            box = stage.first.bounding_box()
            if box and box["width"] > 0 and box["height"] > 0:
                return box
        canvas = page.locator("flutter-view canvas, flt-glass-pane canvas").first
        box = canvas.bounding_box()
        if not box:
            raise RuntimeError("Flutter canvas bounding box unavailable")
        return box

    def draw_stroke(
        self,
        rel_x1: float,
        rel_y1: float,
        rel_x2: float,
        rel_y2: float,
        *,
        zigzag: bool = False,
    ) -> None:
        page = self.require_page()
        box = self._stage_box()
        x1 = box["x"] + box["width"] * rel_x1
        y1 = box["y"] + box["height"] * rel_y1
        x2 = box["x"] + box["width"] * rel_x2
        y2 = box["y"] + box["height"] * rel_y2
        steps = 14
        page.mouse.move(x1, y1)
        page.mouse.down()
        for i in range(1, steps + 1):
            t = i / steps
            px = x1 + (x2 - x1) * t
            py = y1 + (y2 - y1) * t
            if zigzag:
                py += 10 if i % 2 == 0 else -8
            page.mouse.move(px, py)
        page.mouse.up()
        page.wait_for_timeout(250)

    def open_thickness_popover(self) -> None:
        self._find(identifier="thickness-control", role="button", name="Thickness").click()
        self.require_page().wait_for_timeout(250)

    def open_shapes_popover(self) -> bool:
        page = self.require_page()
        self._find(identifier="tool-shapes", role="button", name="Shapes").click()
        page.wait_for_timeout(250)
        self.ensure_semantics()
        return (
            page.locator('[flt-semantics-identifier="shapes-accounting-popover"]').count() > 0
            or page.locator('[flt-semantics-identifier="insert-accounting-t-keyboard"]').count() > 0
            or self._has_semantic_text("T-Account")
        )

    def insert_t_account_typed(self) -> bool:
        page = self.require_page()
        self.ensure_semantics()
        before = page.locator('[flt-semantics-identifier^="accounting-shape-"]').count()
        had_tacc_ui = (
            self._has_semantic_text("Bal & Totals")
            or self._has_semantic_text("+ Dr Row")
        )
        self._find(
            identifier="insert-accounting-t-keyboard",
            role="button",
            name="T-Account",
            text="T-Account",
        ).click()
        page.wait_for_timeout(300)
        self.ensure_semantics()
        after = page.locator('[flt-semantics-identifier^="accounting-shape-"]').count()
        return after > before or (
            not had_tacc_ui
            and self._has_semantic_text("Dr")
            and self._has_semantic_text("Cr")
        )

    def toggle_ruler(self) -> bool:
        page = self.require_page()
        self._find(identifier="tool-ruler", role="button", name="Ruler").click()
        page.wait_for_timeout(220)
        self.ensure_semantics()
        return (
            page.locator('[flt-semantics-identifier="canvas-ruler"]').count() > 0
            or self._has_semantic_text("15° SNAP")
            or self._has_semantic_text("DRAW ALONG EDGE")
            or self._has_semantic_text("520px")
        )

    def verify_undo_redo(self) -> tuple[bool, bool]:
        page = self.require_page()
        undo_btn = self._find(identifier="btn-undo", role="button", name="Undo")
        undo_enabled = undo_btn.is_enabled()
        if undo_enabled:
            undo_btn.click()
            page.wait_for_timeout(200)
        redo_btn = self._find(identifier="btn-redo", role="button", name="Redo")
        redo_enabled = redo_btn.is_enabled()
        return undo_enabled, redo_enabled

    def draw_lasso_and_check_bar(
        self, rel_x1: float, rel_y1: float, rel_x2: float, rel_y2: float
    ) -> bool:
        page = self.require_page()
        box = self._stage_box()
        x1 = box["x"] + box["width"] * rel_x1
        y1 = box["y"] + box["height"] * rel_y1
        x2 = box["x"] + box["width"] * rel_x2
        y2 = box["y"] + box["height"] * rel_y2
        page.mouse.move(x1, y1)
        page.mouse.down()
        page.mouse.move(x2, y1)
        page.mouse.move(x2, y2)
        page.mouse.move(x1, y2)
        page.mouse.move(x1, y1)
        page.mouse.up()
        page.wait_for_timeout(300)
        self.ensure_semantics()
        return (
            page.locator('[flt-semantics-identifier="lasso-action-bar"]').count() > 0
            or (
                self._has_semantic_text("Duplicate")
                and self._has_semantic_text("Tidy")
            )
        )

    def open_insert_menu(self) -> bool:
        page = self.require_page()
        self._find(identifier="btn-editor-insert-menu", role="button", name="Insert").click()
        page.wait_for_timeout(250)
        self.ensure_semantics()
        return page.locator('[flt-semantics-identifier="editor-insert-popover"]').count() > 0 or (
            self._has_semantic_text("PDF") and self._has_semantic_text("Text Box")
        )

    def open_page_studio(self) -> bool:
        page = self.require_page()
        self._find(identifier="btn-editor-studio-menu", role="button", name="Page Studio").click()
        page.wait_for_timeout(250)
        self.ensure_semantics()
        return page.locator('[flt-semantics-identifier="editor-studio-popover"]').count() > 0 or (
            self._has_semantic_text("Page Studio")
            and (
                self._has_semantic_text("Obsidian")
                or page.locator('[flt-semantics-identifier="paper-tone-obsidian"]').count() > 0
            )
        )

    def set_ruling_and_tone(self, ruling: str, tone: str) -> dict[str, Any]:
        page = self.require_page()
        ruling_loc = self._find(
            identifier=f"ruling-{ruling}",
            role="button",
            name=ruling,
            text=ruling,
        )
        ruling_loc.click()

        tone_ident = f"paper-tone-{tone}"
        if tone == "obsidian":
            if page.locator('[flt-semantics-identifier="paper-tone-obsidian"]').count() > 0:
                tone_loc = page.locator('[flt-semantics-identifier="paper-tone-obsidian"]').first
            elif page.locator('[flt-semantics-identifier="toggle-dark-paper"]').count() > 0:
                tone_ident = "toggle-dark-paper"
                tone_loc = page.locator('[flt-semantics-identifier="toggle-dark-paper"]').first
            else:
                tone_loc = self._find(
                    identifier="paper-tone-obsidian",
                    role="button",
                    name="Obsidian",
                    text="Obsidian",
                )
        else:
            tone_loc = self._find(
                identifier=tone_ident,
                role="button",
                name=tone,
                text=tone,
            )
        tone_loc.click()
        page.wait_for_timeout(250)
        self.ensure_semantics()

        def _is_selected(ident: str, fallback_loc: Locator) -> bool:
            by_id = page.locator(f'[flt-semantics-identifier="{ident}"]')
            target = by_id.first if by_id.count() > 0 else fallback_loc
            if target.count() == 0:
                return False
            return bool(
                target.evaluate(
                    """el => el.getAttribute('aria-selected') === 'true' ||
                             el.getAttribute('aria-pressed') === 'true' ||
                             el.getAttribute('aria-checked') === 'true'"""
                )
            )

        ruling_active = _is_selected(f"ruling-{ruling}", ruling_loc)
        tone_active = _is_selected(tone_ident, tone_loc)
        stage_loc = page.locator('[flt-semantics-identifier="continuous-page-stage"]')
        stage_state = ""
        if stage_loc.count() > 0:
            stage_state = (
                stage_loc.first.get_attribute("aria-label")
                or stage_loc.first.get_attribute("aria-valuetext")
                or ""
            ).strip()
        return {
            "ruling": ruling,
            "tone": tone,
            "active": ruling_active and tone_active,
            "stage_bg": stage_state,
        }

    def open_more_menu(self) -> bool:
        page = self.require_page()
        self._find(identifier="btn-editor-more-menu", role="button", name="More").click()
        page.wait_for_timeout(250)
        self.ensure_semantics()
        return (
            page.locator('[flt-semantics-identifier="editor-more-popover"]').count() > 0
            or self._has_semantic_text("Download PDF")
        )

    def open_pages_drawer(self) -> None:
        self._find(
            identifier="btn-pages-drawer",
            role="button",
            name="Toggle page overview",
        ).click()
        self.require_page().wait_for_timeout(300)

    def close_pages_drawer(self) -> None:
        self._find(
            identifier="btn-pages-drawer",
            role="button",
            name="Toggle page overview",
        ).click()
        self.require_page().wait_for_timeout(200)

    def create_new_page_in_drawer(self) -> None:
        self.open_pages_drawer()
        self._find(
            identifier="sidebar-add-page",
            role="button",
            name="New Page",
            text="New Page",
        ).click()
        self.require_page().wait_for_timeout(350)
        self.close_pages_drawer()

    def zoom_in_and_reset(self) -> tuple[str, str]:
        page = self.require_page()
        zoom_in = self._find(identifier="btn-zoom-in", role="button", name="Zoom in")
        if zoom_in.count() > 0:
            zoom_in.click()
            page.wait_for_timeout(200)
        reset_btn = self._find(identifier="btn-zoom-reset", role="button", name="%")
        zoomed = (reset_btn.get_attribute("aria-label") or reset_btn.inner_text() or "").strip()
        reset_btn.click()
        page.wait_for_timeout(200)
        reset = (reset_btn.get_attribute("aria-label") or reset_btn.inner_text() or "").strip()
        return zoomed, reset

    def import_pdf(self, pdf_path: Path) -> dict[str, Any]:
        page = self.require_page()
        self.ensure_semantics()
        prev_tile_count = page.locator('[flt-semantics-identifier^="pdf-page-tile-"]').count()
        t0 = time.time()
        self.open_insert_menu()
        with page.expect_file_chooser(timeout=10000) as fc_info:
            self._find(
                identifier="btn-insert-pdf",
                role="button",
                name="PDF / Office Printout",
                text="PDF",
            ).click()
        fc_info.value.set_files(str(pdf_path))

        try:
            page.wait_for_function(
                """(prevTiles) => {
                    const host = document.querySelector('flt-semantics-host');
                    if (!host) return false;
                    const nodes = Array.from(host.querySelectorAll('flt-semantics'));
                    const importing = nodes.some(el =>
                        (el.getAttribute('aria-label') || el.textContent || '').includes('Importing ')
                    );
                    if (importing) return false;
                    const ind = document.querySelector('[flt-semantics-identifier="btn-page-indicator"]');
                    const indText = ind
                        ? (ind.getAttribute('aria-label') || ind.textContent || '').trim()
                        : '';
                    if (!indText) return false;
                    const tiles = Array.from(
                        document.querySelectorAll('[flt-semantics-identifier^="pdf-page-tile-"]')
                    ).filter(el => {
                        const r = el.getBoundingClientRect();
                        return r.width > 0 && r.height > 0;
                    });
                    return tiles.length > prevTiles || (prevTiles === 0 && tiles.length > 0);
                }""",
                arg=prev_tile_count,
                timeout=30000,
            )
            page.wait_for_timeout(500)
        except PlaywrightTimeoutError:
            pass

        elapsed = round(time.time() - t0, 2)
        self.ensure_semantics()

        ind_loc = page.locator('[flt-semantics-identifier="btn-page-indicator"]')
        page_ind = ""
        if ind_loc.count() > 0:
            page_ind = (
                ind_loc.first.get_attribute("aria-label")
                or ind_loc.first.inner_text()
                or ""
            ).replace("\n", " ").strip()

        tile_boxes = page.evaluate(
            """() => {
                const dpr = window.devicePixelRatio || 1;
                return Array.from(
                    document.querySelectorAll('[flt-semantics-identifier^="pdf-page-tile-"]')
                )
                    .map(el => {
                        const r = el.getBoundingClientRect();
                        return {
                            w: Math.round(r.width * dpr),
                            h: Math.round(r.height * dpr),
                            cssW: Math.round(r.width),
                            cssH: Math.round(r.height),
                        };
                    })
                    .filter(b => b.cssW > 0 && b.cssH > 0);
            }"""
        )

        return {
            "elapsed_s": elapsed,
            "page_indicator": page_ind,
            "canvas_count": len(tile_boxes),
            "sample_canvases": tile_boxes[:4],
        }

    def open_contents_drawer(self) -> tuple[str, int]:
        page = self.require_page()
        self._find(
            identifier="btn-contents-outline",
            role="button",
            name="Contents",
            text="Contents",
        ).click()
        page.wait_for_timeout(350)
        self.ensure_semantics()
        counts = ""
        cnt_loc = page.locator('[flt-semantics-identifier="outline-counts"]')
        if cnt_loc.count() > 0:
            counts = (
                cnt_loc.first.get_attribute("aria-label")
                or cnt_loc.first.inner_text()
                or ""
            ).strip()
        rows = page.locator('[flt-semantics-identifier^="outline-entry-"]').count()
        return counts, rows

    def close_contents_drawer(self) -> None:
        page = self.require_page()
        self.ensure_semantics()
        is_open = (
            page.locator('[flt-semantics-identifier="contents-outline-drawer"]').count() > 0
            or page.locator('[flt-semantics-identifier="outline-counts"]').count() > 0
            or page.locator('[flt-semantics-identifier^="outline-entry-"]').count() > 0
            or self._has_semantic_text("No chapters detected yet")
        )
        if not is_open:
            return
        close_btn = page.get_by_role("button", name="Close Contents", exact=False)
        if close_btn.count() > 0 and close_btn.first.is_visible():
            close_btn.first.click()
        else:
            self._find(
                identifier="btn-contents-outline",
                role="button",
                name="Contents",
                text="Contents",
            ).click()
        page.wait_for_timeout(200)

    def search_in_document(self, query: str) -> str:
        page = self.require_page()
        self.ensure_semantics()
        inp = self._find(identifier="editor-search-input")
        if inp.count() > 0:
            inp.click()
            inp.fill(query)
        else:
            page.keyboard.press("Control+f")
            page.wait_for_timeout(200)
            page.locator("flt-semantics input").first.fill(query)
        page.wait_for_timeout(600)
        cnt_loc = page.locator('[flt-semantics-identifier="editor-search-count"]')
        if cnt_loc.count() > 0:
            return (
                cnt_loc.first.get_attribute("aria-label")
                or cnt_loc.first.inner_text()
                or ""
            ).strip()
        return "0"

    def export_page_pdf(self, filename_hint: str = "exported_page.pdf") -> Path:
        page = self.require_page()
        with page.expect_download(timeout=30000) as dl_info:
            self._find(
                identifier="btn-editor-share",
                role="button",
                name="Share",
            ).click()
            page.wait_for_timeout(400)
            dl_btn = page.locator('[flt-semantics-identifier="share-download-pdf"]')
            if dl_btn.count() > 0:
                dl_btn.first.click()
        dl = dl_info.value
        dest = self.download_dir / (dl.suggested_filename or filename_hint)
        dl.save_as(str(dest))
        return dest

    def back_to_dashboard_from_editor(self) -> None:
        self._find(identifier="btn-editor-back", role="button", name="Back").click()
        self.require_page().wait_for_timeout(400)

    def open_narrow_search_overlay(self) -> bool:
        self._find(identifier="btn-editor-search", role="button", name="Search").click()
        self.require_page().wait_for_timeout(300)
        return self._has_semantic_text("This document") or self._has_semantic_text("All notes")

    def verify_mobile_shell(self) -> dict[str, Any]:
        page = self.require_page()
        page.wait_for_timeout(500)
        self.ensure_semantics()
        info = page.evaluate(
            """() => {
                const vw = window.innerWidth;
                const vh = window.innerHeight;
                const docOverflow = document.documentElement.scrollWidth > vw;
                const nodes = Array.from(document.querySelectorAll('flt-semantics-host flt-semantics'));
                const overflowNodes = [];
                for (const el of nodes) {
                    const st = getComputedStyle(el);
                    if (st.display === 'none' || st.visibility === 'hidden') continue;
                    if (el.getAttribute('aria-hidden') === 'true') continue;
                    const r = el.getBoundingClientRect();
                    if (r.width <= 0 || r.height <= 0) continue;
                    if (r.left < -2 || r.right > vw + 2) {
                        overflowNodes.push({
                            label: (el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 60),
                            left: Math.round(r.left),
                            right: Math.round(r.right),
                            vw,
                        });
                    }
                }
                const findBounds = (needle) => {
                    const lower = needle.toLowerCase();
                    const matches = [];
                    for (const el of nodes) {
                        const st = getComputedStyle(el);
                        if (st.display === 'none' || st.visibility === 'hidden') continue;
                        const lbl = (el.getAttribute('aria-label') || el.textContent || '').trim();
                        if (!lbl.toLowerCase().includes(lower)) continue;
                        const r = el.getBoundingClientRect();
                        if (r.width <= 0 || r.height <= 0) continue;
                        if (r.width >= vw - 2 && r.height >= vh - 2) continue;
                        matches.push({ el, r, area: r.width * r.height });
                    }
                    matches.sort((a, b) => a.area - b.area);
                    if (matches.length === 0) {
                        return { found: false, in_bounds: false, rect: null };
                    }
                    const r = matches[0].r;
                    return {
                        found: true,
                        in_bounds: r.left >= -2 && r.right <= vw + 2 && r.bottom <= vh + 2,
                        rect: {
                            left: Math.round(r.left),
                            right: Math.round(r.right),
                            top: Math.round(r.top),
                            bottom: Math.round(r.bottom),
                        },
                    };
                };
                const companion = findBounds('READ-ONLY COMPANION');
                const notebooks = findBounds('Notebooks');
                const recent = findBounds('Recent');
                const search = findBounds('Search');
                const todo = findBounds('To-Do');
                return {
                    has_companion_label: companion.found && companion.in_bounds,
                    has_notebooks_tab: notebooks.found && notebooks.in_bounds,
                    has_recent_tab: recent.found && recent.in_bounds,
                    has_search_tab: search.found && search.in_bounds,
                    has_todo_tab: todo.found && todo.in_bounds,
                    horizontal_overflow: docOverflow || overflowNodes.length > 0,
                    doc_overflow: docOverflow,
                    semantic_overflow_count: overflowNodes.length,
                    semantic_overflow_samples: overflowNodes.slice(0, 5),
                    inner_width: vw,
                    bounds: { companion, notebooks, recent, search, todo },
                };
            }"""
        )
        return info
