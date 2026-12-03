"""Playwright driver for the authoritative live React website (https://slopnotes.pages.dev/)."""

from __future__ import annotations

import time
from pathlib import Path
from typing import Any

from .base import SlopNotesDriver


class LiveDriver(SlopNotesDriver):
    """Drives https://slopnotes.pages.dev/ via data-testid selectors and real DOM events."""

    target_name = "live"

    def goto_app(self) -> None:
        page = self.require_page()
        page.goto(self.url, wait_until="networkidle", timeout=45000)
        if self.current_viewport and self.current_viewport.name == "phone":
            page.wait_for_function(
                """() => Boolean(
                    document.querySelector('[data-testid="mobile-shell"]') ||
                    document.body.innerText.includes('READ-ONLY COMPANION') ||
                    document.querySelector('[data-testid="dashboard-view"]')
                )""",
                timeout=20000,
            )
        else:
            page.wait_for_selector('[data-testid="dashboard-view"]', timeout=20000)
        page.wait_for_timeout(900)

    def read_initial_meta(self) -> dict[str, Any]:
        page = self.require_page()
        return page.evaluate(
            """() => ({
                title: document.title,
                viewport: document.querySelector('meta[name="viewport"]')?.content,
                themeColor: document.querySelector('meta[name="theme-color"]')?.content,
                appearance: document.documentElement.dataset.appearance,
                surfaceMode: document.documentElement.dataset.surfaceMode,
                themePreset: document.documentElement.dataset.theme,
                fontMode: document.documentElement.dataset.fontMode,
                device: document.documentElement.dataset.device,
            })"""
        )

    def is_empty_studio_visible(self) -> bool:
        page = self.require_page()
        return page.get_by_text("Your quiet studio awaits").is_visible()

    def open_theme_picker(self) -> None:
        page = self.require_page()
        page.get_by_test_id("btn-toggle-appearance").click()
        page.wait_for_selector('[data-testid="notes-theme-picker-popover"]', timeout=8000)
        page.wait_for_timeout(250)

    def select_surface_mode(self, mode: str) -> None:
        page = self.require_page()
        tid = f"notes-theme-mode-{mode}"
        loc = page.get_by_test_id(tid)
        if loc.count() > 0:
            loc.first.click()
        else:
            page.get_by_test_id("notes-theme-picker-popover").get_by_role(
                "button", name=mode, exact=False
            ).first.click()
        page.wait_for_timeout(300)

    def select_accent_preset(self, preset: str) -> None:
        page = self.require_page()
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
        for tid in (f"notes-theme-preset-{preset}", f"notes-accent-{preset}"):
            loc = page.get_by_test_id(tid)
            if loc.count() > 0:
                loc.first.click()
                page.wait_for_timeout(250)
                return
        pop = page.get_by_test_id("notes-theme-picker-popover")
        label = label_map.get(preset, preset)
        btn = pop.get_by_role("button", name=label, exact=False)
        if btn.count() > 0:
            btn.first.click()
        else:
            pop.get_by_text(label, exact=False).first.click()
        page.wait_for_timeout(250)

    def select_font_mode(self, font_mode: str) -> None:
        page = self.require_page()
        label_map = {
            "default": "Newsreader",
            "sans": "Plus Jakarta",
            "mono": "JetBrains",
            "brutalist-mono": "Space Mono",
        }
        for tid in (f"notes-theme-font-{font_mode}", f"notes-font-mode-{font_mode}"):
            loc = page.get_by_test_id(tid)
            if loc.count() > 0:
                loc.first.click()
                page.wait_for_timeout(250)
                return
        pop = page.get_by_test_id("notes-theme-picker-popover")
        label = label_map.get(font_mode, font_mode)
        btn = pop.get_by_role("button", name=label, exact=False)
        if btn.count() > 0:
            btn.first.click()
        else:
            pop.get_by_text(label, exact=False).first.click()
        page.wait_for_timeout(250)

    def close_overlay(self) -> None:
        page = self.require_page()
        page.keyboard.press("Escape")
        page.wait_for_timeout(200)

    def get_appearance(self) -> str:
        page = self.require_page()
        return str(page.evaluate("() => document.documentElement.dataset.appearance || ''"))

    def open_utilities_popover(self) -> bool:
        page = self.require_page()
        page.get_by_test_id("btn-dashboard-utilities").click()
        page.wait_for_selector('[data-testid="dashboard-utilities-popover"]', timeout=8000)
        page.wait_for_timeout(250)
        pop = page.get_by_test_id("dashboard-utilities-popover")
        return (
            pop.is_visible()
            and pop.get_by_text("OneNote, PDF, Office", exact=False).count() > 0
            and pop.get_by_text("Recycle Bin", exact=False).count() > 0
        )

    def open_settings_modal(self) -> dict[str, str]:
        page = self.require_page()
        page.get_by_test_id("btn-dashboard-settings").click()
        page.wait_for_selector('[data-testid="notes-settings-modal"]', timeout=8000)
        page.wait_for_timeout(450)
        app_ver = ""
        worker_ver = ""
        if page.locator('[data-testid="settings-app-version"]').count() > 0:
            app_ver = page.get_by_test_id("settings-app-version").inner_text().strip()
        if page.locator('[data-testid="settings-worker-version"]').count() > 0:
            worker_ver = page.get_by_test_id("settings-worker-version").inner_text().strip()
        modal = page.get_by_test_id("notes-settings-modal")
        visible = (
            modal.is_visible()
            and modal.get_by_text("Settings & Studio", exact=False).count() > 0
        )
        return {
            "visible": "true" if visible else "false",
            "app_version": app_ver,
            "worker_version": worker_ver,
        }

    def open_command_palette(self) -> None:
        page = self.require_page()
        page.keyboard.press("Control+k")
        try:
            page.wait_for_selector('[data-testid="notes-command-palette"]', timeout=3000)
        except Exception:
            page.get_by_test_id("btn-dashboard-search").click()
            page.wait_for_selector('[data-testid="notes-command-palette"]', timeout=8000)
        page.wait_for_timeout(250)

    def toggle_command_palette_shortcuts(self) -> bool:
        page = self.require_page()
        page.get_by_test_id("command-palette-shortcuts-toggle").click()
        page.wait_for_selector('[data-testid="command-palette-shortcuts"]', timeout=8000)
        page.wait_for_timeout(250)
        return page.get_by_test_id("command-palette-shortcuts").is_visible()

    def search_in_command_palette(self, query: str) -> bool:
        page = self.require_page()
        inp = page.locator('[data-testid="notes-command-palette"] input').first
        inp.fill(query)
        page.wait_for_timeout(250)
        return page.locator('[data-testid="notes-command-palette"]').get_by_text(
            query, exact=False
        ).count() > 0

    def create_notebook(self, title: str, code: str = "", folder: str = "") -> None:
        page = self.require_page()
        page.get_by_test_id("btn-new-notebook-open").click()
        page.wait_for_selector('[data-modal-backdrop="true"]', timeout=8000)
        page.wait_for_timeout(250)
        page.locator('input[placeholder*="Architecture Studio"]').fill(title)
        if code:
            page.locator('input[placeholder*="AC113"]').fill(code)
        if folder:
            page.locator('input[placeholder*="University"]').fill(folder)
        page.wait_for_timeout(150)
        page.locator('[data-modal-backdrop="true"]').get_by_role(
            "button", name="Create Notebook"
        ).click()
        page.wait_for_timeout(450)

    def read_dashboard_summary(self) -> str:
        page = self.require_page()
        return page.get_by_test_id("dashboard-summary-line").inner_text().strip()

    def toggle_dashboard_view_mode(self, mode: str) -> None:
        page = self.require_page()
        label = "Index list view" if mode == "list" else "Grid view"
        page.get_by_role("button", name=label).click()
        page.wait_for_timeout(250)

    def open_library(self) -> bool:
        page = self.require_page()
        page.get_by_test_id("btn-open-library").click()
        page.wait_for_selector('[data-testid="library-view"]', timeout=8000)
        page.wait_for_timeout(300)
        tabs_ok = all(
            page.locator(f'[data-testid="library-tab-{t}"]').count() > 0
            for t in ("all", "favourites", "templates", "trash")
        )
        return page.get_by_test_id("library-view").is_visible() and tabs_ok

    def select_library_tab(self, tab: str) -> bool:
        page = self.require_page()
        btn = page.get_by_test_id(f"library-tab-{tab}")
        btn.click()
        page.wait_for_timeout(250)
        selected = bool(
            btn.evaluate(
                """el => el.getAttribute('aria-selected') === 'true' ||
                         el.getAttribute('data-seg-active') === 'true'"""
            )
        )
        if tab == "trash":
            return selected and page.get_by_test_id("recycle-bin-view").is_visible()
        return selected

    def back_to_dashboard_from_library(self) -> bool:
        page = self.require_page()
        page.get_by_role("button", name="Back to Notebooks").click()
        page.wait_for_selector('[data-testid="dashboard-view"]', timeout=8000)
        page.wait_for_timeout(250)
        return page.get_by_test_id("dashboard-view").is_visible()

    def open_first_notebook(self) -> None:
        page = self.require_page()
        page.locator('[data-testid^="notebook-card-"]').first.click()
        page.wait_for_selector('[data-testid="editor-view"]', timeout=10000)
        page.wait_for_timeout(500)

    def select_tool(self, tool: str) -> None:
        page = self.require_page()
        tid = f"tool-{tool}"
        page.get_by_test_id(tid).click()
        page.wait_for_timeout(150)

    def is_tool_active(self, tool: str) -> bool:
        page = self.require_page()
        loc = page.get_by_test_id(f"tool-{tool}")
        if loc.count() == 0:
            return False
        return bool(
            loc.first.evaluate(
                """el => {
                    const pressed = el.getAttribute('aria-pressed');
                    const active = el.getAttribute('data-active') || el.getAttribute('data-selected');
                    const cls = el.className || '';
                    return pressed === 'true' || active === 'true' ||
                        cls.includes('lg-orb-active') || cls.includes('sn-active');
                }"""
            )
        )

    def _stage_box(self) -> dict[str, float]:
        page = self.require_page()
        stage = page.get_by_test_id("continuous-page-stage")
        box = stage.bounding_box()
        if not box:
            raise RuntimeError("continuous-page-stage bounding box unavailable")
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
        page = self.require_page()
        page.get_by_test_id("thickness-control").click()
        page.wait_for_timeout(250)

    def open_shapes_popover(self) -> bool:
        page = self.require_page()
        page.get_by_test_id("tool-shapes").click()
        page.wait_for_selector('[data-testid="shapes-accounting-popover"]', timeout=8000)
        page.wait_for_timeout(250)
        return page.get_by_test_id("shapes-accounting-popover").is_visible()

    def insert_t_account_typed(self) -> bool:
        page = self.require_page()
        before = page.locator('[data-testid^="accounting-shape-"]').count()
        page.get_by_test_id("insert-accounting-t-keyboard").click()
        page.wait_for_timeout(300)
        after = page.locator('[data-testid^="accounting-shape-"]').count()
        return after > before

    def toggle_ruler(self) -> bool:
        page = self.require_page()
        page.get_by_test_id("tool-ruler").click()
        page.wait_for_timeout(220)
        ruler = page.locator('[data-testid="canvas-ruler"]')
        return ruler.count() > 0 and ruler.first.is_visible()

    def verify_undo_redo(self) -> tuple[bool, bool]:
        page = self.require_page()
        undo_btn = page.get_by_test_id("btn-undo")
        undo_enabled = not undo_btn.is_disabled()
        if undo_enabled:
            undo_btn.click()
            page.wait_for_timeout(200)
        redo_btn = page.get_by_test_id("btn-redo")
        redo_enabled = not redo_btn.is_disabled()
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
        return page.locator('[data-testid="lasso-action-bar"]').count() > 0

    def open_insert_menu(self) -> bool:
        page = self.require_page()
        page.get_by_test_id("btn-editor-insert-menu").click()
        page.wait_for_selector('[data-testid="editor-insert-popover"]', timeout=8000)
        page.wait_for_timeout(250)
        pop = page.get_by_test_id("editor-insert-popover")
        return pop.is_visible() and pop.get_by_test_id("btn-insert-pdf").is_visible()

    def open_page_studio(self) -> bool:
        page = self.require_page()
        page.get_by_test_id("btn-editor-studio-menu").click()
        page.wait_for_selector('[data-testid="editor-studio-popover"]', timeout=8000)
        page.wait_for_timeout(250)
        return page.get_by_test_id("editor-studio-popover").is_visible()

    def set_ruling_and_tone(self, ruling: str, tone: str) -> dict[str, Any]:
        page = self.require_page()
        studio = page.get_by_test_id("editor-studio-popover")
        ruling_btn = studio.get_by_role("button", name=ruling, exact=True)
        ruling_btn.click()
        tone_btn = (
            page.get_by_test_id("toggle-dark-paper")
            if tone == "obsidian"
            else page.get_by_test_id(f"paper-tone-{tone}")
        )
        tone_btn.click()
        page.wait_for_timeout(250)
        ruling_active = bool(
            ruling_btn.evaluate("el => (el.className || '').includes('sn-active-bg')")
        )
        tone_active = bool(
            tone_btn.evaluate("el => (el.className || '').includes('ring-2')")
        )
        stage_bg = str(
            page.evaluate(
                """() => {
                    const st = document.querySelector('[data-testid="continuous-page-stage"]');
                    return st ? getComputedStyle(st).backgroundColor : '';
                }"""
            )
        )
        return {
            "ruling": ruling,
            "tone": tone,
            "active": ruling_active and tone_active,
            "stage_bg": stage_bg,
        }

    def open_more_menu(self) -> bool:
        page = self.require_page()
        page.get_by_test_id("btn-editor-more-menu").click()
        page.wait_for_selector('[data-testid="editor-more-popover"]', timeout=8000)
        page.wait_for_timeout(250)
        pop = page.get_by_test_id("editor-more-popover")
        return pop.is_visible() and pop.get_by_text("Download PDF", exact=False).count() > 0

    def open_pages_drawer(self) -> None:
        page = self.require_page()
        if page.locator('[data-testid="sidebar-add-page"]').count() == 0 or not page.get_by_test_id("sidebar-add-page").is_visible():
            page.get_by_role("button", name="Toggle page overview").click()
            page.wait_for_timeout(300)

    def close_pages_drawer(self) -> None:
        page = self.require_page()
        if page.locator('[data-testid="sidebar-add-page"]').count() > 0 and page.get_by_test_id("sidebar-add-page").is_visible():
            close_btn = page.get_by_role("button", name="Close overview")
            if close_btn.count() > 0:
                close_btn.first.click()
            else:
                page.get_by_role("button", name="Toggle page overview").click()
            page.wait_for_timeout(200)

    def create_new_page_in_drawer(self) -> None:
        page = self.require_page()
        self.open_pages_drawer()
        page.get_by_test_id("sidebar-add-page").click()
        page.wait_for_timeout(350)
        self.close_pages_drawer()

    def zoom_in_and_reset(self) -> tuple[str, str]:
        page = self.require_page()
        page.get_by_test_id("btn-zoom-in").click()
        page.wait_for_timeout(200)
        zoomed = page.get_by_test_id("btn-zoom-reset").inner_text().strip()
        page.get_by_test_id("btn-zoom-reset").click()
        page.wait_for_timeout(200)
        reset = page.get_by_test_id("btn-zoom-reset").inner_text().strip()
        return zoomed, reset

    def import_pdf(self, pdf_path: Path) -> dict[str, Any]:
        page = self.require_page()
        t0 = time.time()
        file_input = page.locator('input[type="file"][accept=".pdf,.pptx,.docx,.xlsx"]')
        if file_input.count() > 0:
            file_input.first.set_input_files(str(pdf_path))
        else:
            self.open_insert_menu()
            with page.expect_file_chooser(timeout=8000) as fc_info:
                page.get_by_test_id("btn-insert-pdf").click()
            fc_info.value.set_files(str(pdf_path))

        # Wait for async PDF import toast to finish (important for 175-page PDF) and canvases to paint
        page.wait_for_function(
            """() => {
                const body = document.body.innerText || '';
                const importing = body.includes('Importing ');
                const stage = document.querySelector('[data-testid="continuous-page-stage"]');
                const canvases = stage ? stage.querySelectorAll('canvas').length : 0;
                return !importing && canvases > 0;
            }""",
            timeout=30000,
        )
        page.wait_for_timeout(800)
        elapsed = round(time.time() - t0, 2)

        page_ind = ""
        if page.locator('[data-testid="btn-page-indicator"]').count() > 0:
            page_ind = (
                page.get_by_test_id("btn-page-indicator")
                .inner_text()
                .replace("\n", " ")
                .strip()
            )

        canvas_info = page.evaluate(
            """() => {
                const stage = document.querySelector('[data-testid="continuous-page-stage"]');
                const allCanvases = Array.from(stage?.querySelectorAll('canvas') || []);
                const tileCanvases = Array.from(
                    stage?.querySelectorAll('[data-stage-world="true"] canvas') || []
                );
                const toMeta = (c) => ({
                    w: c.width,
                    h: c.height,
                    cssW: Math.round(c.getBoundingClientRect().width),
                    cssH: Math.round(c.getBoundingClientRect().height),
                });
                const tiles = tileCanvases.length > 0
                    ? tileCanvases.map(toMeta)
                    : allCanvases.map(toMeta).filter(c => c.cssW > 0 && c.cssW < window.innerWidth - 40);
                return {
                    total_count: allCanvases.length,
                    tiles: tiles.length > 0 ? tiles : allCanvases.map(toMeta),
                };
            }"""
        )

        return {
            "elapsed_s": elapsed,
            "page_indicator": page_ind,
            "canvas_count": len(canvas_info["tiles"]),
            "total_canvas_count": canvas_info["total_count"],
            "sample_canvases": canvas_info["tiles"][:4],
        }

    def open_contents_drawer(self) -> tuple[str, int]:
        page = self.require_page()
        page.get_by_test_id("btn-contents-outline").click()
        page.wait_for_selector('[data-testid="contents-outline-drawer"]', timeout=8000)
        page.wait_for_timeout(350)
        counts = page.get_by_test_id("outline-counts").inner_text().strip()
        rows = page.locator('[data-testid^="outline-entry-"]').count()
        return counts, rows

    def close_contents_drawer(self) -> None:
        page = self.require_page()
        if page.locator('[data-testid="contents-outline-drawer"]').count() > 0:
            page.get_by_test_id("btn-contents-outline").click()
            page.wait_for_timeout(200)

    def search_in_document(self, query: str) -> str:
        page = self.require_page()
        inp = page.get_by_test_id("editor-search-input")
        inp.click()
        inp.fill(query)
        page.wait_for_timeout(600)
        cnt = "0"
        if page.locator('[data-testid="editor-search-count"]').count() > 0:
            cnt = page.get_by_test_id("editor-search-count").inner_text().strip()
        return cnt

    def export_page_pdf(self, filename_hint: str = "exported_page.pdf") -> Path:
        page = self.require_page()
        with page.expect_download(timeout=30000) as dl_info:
            page.get_by_test_id("btn-editor-share").click()
            # Some versions open a popover with Download Page PDF; handle gracefully if direct download doesn't fire
            page.wait_for_timeout(500)
            if page.locator('[data-testid="share-download-pdf"]').count() > 0:
                page.get_by_test_id("share-download-pdf").click()
        dl = dl_info.value
        dest = self.download_dir / (dl.suggested_filename or filename_hint)
        dl.save_as(str(dest))
        return dest

    def back_to_dashboard_from_editor(self) -> None:
        page = self.require_page()
        page.get_by_test_id("btn-editor-back").click()
        page.wait_for_selector('[data-testid="dashboard-view"]', timeout=10000)
        page.wait_for_timeout(400)

    def open_narrow_search_overlay(self) -> bool:
        page = self.require_page()
        page.get_by_test_id("btn-editor-search").click()
        page.wait_for_selector('[data-testid="editor-search-overlay"]', timeout=8000)
        page.wait_for_timeout(250)
        return page.get_by_test_id("editor-search-overlay").is_visible()

    def verify_mobile_shell(self) -> dict[str, Any]:
        page = self.require_page()
        page.wait_for_timeout(500)
        info = page.evaluate(
            """() => {
                const txt = document.body.innerText || '';
                return {
                    has_companion_label: txt.includes('READ-ONLY COMPANION'),
                    has_notebooks_tab: txt.includes('Notebooks'),
                    has_recent_tab: txt.includes('Recent'),
                    has_search_tab: txt.includes('Search'),
                    has_todo_tab: txt.includes('To-Do'),
                    horizontal_overflow: document.documentElement.scrollWidth > window.innerWidth,
                    scroll_width: document.documentElement.scrollWidth,
                    inner_width: window.innerWidth,
                };
            }"""
        )
        return info
