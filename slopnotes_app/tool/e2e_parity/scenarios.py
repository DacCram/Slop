"""Canonical parity scenarios and multi-PDF printout matrix for SlopNotes."""

from __future__ import annotations

import time
from pathlib import Path
from typing import Callable

from compare import validate_exported_pdf
from drivers.base import PdfResult, SlopNotesDriver, VIEWPORTS

PDF_SPECS: list[dict[str, object]] = [
    {
        "filename": "AC116 Week 9 Class Test Practice Paper (30 MCQs).pdf",
        "shot": "25_pdf1_ac116_mcq",
        "contents_shot": "26_pdf1_contents_search",
        "search_query": "question",
        "expected_pages": "18",
        "orientation": "portrait",
        "min_outline_rows": 3,
        "expect_search_hits": True,
        "export_pdf": False,
    },
    {
        "filename": "My_Finance_Report_v4_UoR.pdf",
        "shot": "27_pdf2_finance_report",
        "contents_shot": None,
        "search_query": "finance",
        "expected_pages": "3",
        "orientation": "portrait",
        "min_outline_rows": 1,
        "expect_search_hits": True,
        "export_pdf": False,
    },
    {
        "filename": "Seminar materials_week 10.pdf",
        "shot": "28_pdf3_seminar_week10",
        "contents_shot": None,
        "search_query": None,
        "expected_pages": "20",
        "orientation": "landscape",
        "min_outline_rows": 0,
        "expect_search_hits": False,
        "export_pdf": False,
    },
    {
        "filename": "For printing_AC116 Course Notes 25-26.pdf",
        "shot": "29_pdf4_course_notes",
        "contents_shot": None,
        "search_query": "accounting",
        "expected_pages": "175",
        "orientation": "portrait",
        "min_outline_rows": 10,
        "expect_search_hits": True,
        "export_pdf": True,
    },
]


def _timed(
    driver: SlopNotesDriver,
    scenario_id: str,
    name: str,
    fn: Callable[[], tuple[bool, str]],
) -> bool:
    t0 = time.perf_counter()
    try:
        passed, detail = fn()
    except Exception as exc:
        elapsed = (time.perf_counter() - t0) * 1000.0
        driver.record_check(
            name,
            False,
            f"Exception: {exc}",
            scenario=scenario_id,
            duration_ms=elapsed,
        )
        return False
    elapsed = (time.perf_counter() - t0) * 1000.0
    driver.record_check(
        name, passed, detail, scenario=scenario_id, duration_ms=elapsed
    )
    return passed


def _ensure_desktop_ready(driver: SlopNotesDriver, state: dict) -> None:
    if not state.get("desktop_loaded"):
        driver.start_context(VIEWPORTS["desktop"])
        driver.goto_app()
        state["desktop_loaded"] = True
        state["in_editor"] = False
        state["notebooks_created"] = False


def _ensure_notebook_created(driver: SlopNotesDriver, state: dict) -> None:
    _ensure_desktop_ready(driver, state)
    if not state.get("notebooks_created"):
        driver.create_notebook(
            "AC116 Financial Accounting", code="AC116", folder="Year 1"
        )
        state["notebooks_created"] = True


def _ensure_in_editor(driver: SlopNotesDriver, state: dict) -> None:
    _ensure_notebook_created(driver, state)
    if not state.get("in_editor"):
        driver.open_first_notebook()
        state["in_editor"] = True


def scenario_dashboard_and_theme(
    driver: SlopNotesDriver, state: dict, pdfs_dir: Path
) -> None:
    del pdfs_dir
    sid = "dashboard_theme"
    _ensure_desktop_ready(driver, state)

    def _check_empty():
        meta = driver.read_initial_meta()
        empty = driver.is_empty_studio_visible()
        driver.screenshot("01_dashboard_empty_light")
        return empty, f"empty={empty}, meta={meta}"

    _timed(driver, sid, "Dashboard empty initial load", _check_empty)

    def _check_theme_picker():
        driver.open_theme_picker()
        driver.screenshot("02_theme_picker_popover")
        driver.select_surface_mode("dark")
        dark_app = driver.get_appearance()
        driver.close_overlay()
        driver.screenshot("03_dashboard_empty_dark")

        driver.open_theme_picker()
        driver.select_accent_preset("emerald")
        driver.select_font_mode("brutalist-mono")
        driver.select_surface_mode("system")
        driver.select_accent_preset("terracotta")
        driver.select_font_mode("sans")
        restored_app = driver.get_appearance()
        driver.close_overlay()
        ok = "dark" in dark_app.lower() or dark_app != restored_app
        return ok, f"dark={dark_app}, restored={restored_app}"

    _timed(driver, sid, "Theme picker surface/accent/font cycle", _check_theme_picker)

    def _check_utilities_and_settings():
        utilities_ok = driver.open_utilities_popover()
        driver.screenshot("04_dashboard_utilities_popover")
        driver.close_overlay()
        info = driver.open_settings_modal()
        driver.screenshot("05_settings_studio_modal")
        driver.close_overlay()
        settings_ok = info.get("visible") == "true" and bool(info.get("app_version"))
        return utilities_ok and settings_ok, f"utilities_ok={utilities_ok}, settings={info}"

    _timed(driver, sid, "Utilities popover & Settings modal", _check_utilities_and_settings)


def scenario_command_palette(
    driver: SlopNotesDriver, state: dict, pdfs_dir: Path
) -> None:
    del pdfs_dir
    sid = "command_palette"
    _ensure_desktop_ready(driver, state)

    def _check_palette():
        driver.open_command_palette()
        driver.screenshot("06_command_palette")
        shortcuts_ok = driver.toggle_command_palette_shortcuts()
        driver.screenshot("07_command_palette_shortcuts")
        driver.close_overlay()
        return shortcuts_ok, f"shortcuts_visible={shortcuts_ok}"

    _timed(driver, sid, "Command Palette (Ctrl+K) & Shortcuts", _check_palette)


def scenario_notebooks_and_library(
    driver: SlopNotesDriver, state: dict, pdfs_dir: Path
) -> None:
    del pdfs_dir
    sid = "notebooks_library"
    _ensure_desktop_ready(driver, state)

    def _check_notebooks():
        driver.create_notebook(
            "AC116 Financial Accounting", code="AC116", folder="Year 1"
        )
        driver.create_notebook(
            "LW1LBS Corporate Law", code="LW1LBS", folder="Year 1"
        )
        state["notebooks_created"] = True
        summary = driver.read_dashboard_summary()
        driver.screenshot("09_dashboard_populated_light")

        driver.toggle_dashboard_view_mode("list")
        driver.screenshot("10_dashboard_list_view")
        driver.toggle_dashboard_view_mode("grid")

        driver.open_theme_picker()
        driver.select_surface_mode("dark")
        driver.close_overlay()
        driver.screenshot("11_dashboard_populated_dark")
        driver.open_theme_picker()
        driver.select_surface_mode("system")
        driver.close_overlay()

        # Search created notebook via Ctrl+K
        driver.open_command_palette()
        found = driver.search_in_command_palette("AC116")
        driver.close_overlay()

        ok = ("2 notebook" in summary.lower() or "AC116" in summary) and found
        return ok, f"summary={summary!r}, palette_found_ac116={found}"

    _timed(driver, sid, "Create notebooks, Grid/List, Dark mode, Palette search", _check_notebooks)

    def _check_library():
        opened = driver.open_library()
        driver.screenshot("12_library_all_grid")
        tab_results: dict[str, bool] = {}
        for tab in ("favourites", "templates", "trash"):
            tab_results[tab] = driver.select_library_tab(tab)
            if tab == "trash":
                driver.screenshot("13_library_recycle_bin")
        returned = driver.back_to_dashboard_from_library()
        ok = opened and all(tab_results.values()) and returned
        return ok, f"opened={opened}, tabs={tab_results}, returned={returned}"

    _timed(driver, sid, "Library view tabs & return", _check_library)


def scenario_editor_tools_and_shapes(
    driver: SlopNotesDriver, state: dict, pdfs_dir: Path
) -> None:
    del pdfs_dir
    sid = "editor_tools"
    _ensure_in_editor(driver, state)
    driver.screenshot("14_editor_initial")

    def _check_ink_and_undo():
        driver.select_tool("pen")
        driver.draw_stroke(0.38, 0.32, 0.56, 0.34, zigzag=True)
        driver.select_tool("highlighter")
        driver.draw_stroke(0.38, 0.40, 0.58, 0.40, zigzag=False)

        driver.open_thickness_popover()
        driver.screenshot("15_editor_thickness_popover")
        driver.open_thickness_popover()  # toggle closed

        undo_ok, redo_ok = driver.verify_undo_redo()
        return undo_ok and redo_ok, f"undo={undo_ok}, redo={redo_ok}"

    _timed(driver, sid, "Pen, Highlighter, Thickness & Undo/Redo", _check_ink_and_undo)

    def _check_shapes_and_ruler():
        popover_ok = driver.open_shapes_popover()
        driver.screenshot("16_editor_shapes_accounting")
        t_acc_ok = driver.insert_t_account_typed()
        driver.screenshot("17_editor_t_account")

        ruler_on = driver.toggle_ruler()
        driver.screenshot("18_editor_ruler")
        ruler_after_off = driver.toggle_ruler()
        ruler_ok = ruler_on and (not ruler_after_off)
        ok = popover_ok and t_acc_ok and ruler_ok
        return ok, (
            f"popover={popover_ok}, t_account={t_acc_ok}, "
            f"ruler_on={ruler_on}, ruler_off={not ruler_after_off}"
        )

    _timed(driver, sid, "Shapes & Accounting T-Account + Ruler", _check_shapes_and_ruler)

    def _check_lasso():
        driver.select_tool("lasso-freeform")
        bar_visible = driver.draw_lasso_and_check_bar(0.34, 0.28, 0.62, 0.45)
        if bar_visible:
            driver.screenshot("24_editor_lasso_action_bar")
            driver.close_overlay()
        return bar_visible, f"lasso_action_bar_visible={bar_visible}"

    _timed(driver, sid, "Lasso selection & floating action bar", _check_lasso)


def scenario_page_studio_and_drawer(
    driver: SlopNotesDriver, state: dict, pdfs_dir: Path
) -> None:
    del pdfs_dir
    sid = "page_studio_drawer"
    _ensure_in_editor(driver, state)

    def _check_menus_and_obsidian():
        insert_ok = driver.open_insert_menu()
        driver.screenshot("19_editor_insert_popover")
        driver.close_overlay()

        studio_ok = driver.open_page_studio()
        driver.screenshot("20_editor_studio_popover")
        obsidian_state = driver.set_ruling_and_tone("grid", "obsidian")
        driver.close_overlay()
        driver.screenshot("21_editor_dark_paper_grid")

        studio_reopen_ok = driver.open_page_studio()
        ivory_state = driver.set_ruling_and_tone("blank", "ivory")
        driver.close_overlay()

        more_ok = driver.open_more_menu()
        driver.screenshot("22_editor_more_popover")
        driver.close_overlay()

        paper_changed = (
            bool(obsidian_state.get("active"))
            and bool(ivory_state.get("active"))
            and (
                not obsidian_state.get("stage_bg")
                or not ivory_state.get("stage_bg")
                or obsidian_state.get("stage_bg") != ivory_state.get("stage_bg")
            )
        )
        ok = insert_ok and studio_ok and studio_reopen_ok and paper_changed and more_ok
        return ok, (
            f"insert={insert_ok}, studio={studio_ok}/{studio_reopen_ok}, "
            f"obsidian={obsidian_state}, ivory={ivory_state}, more={more_ok}"
        )

    _timed(driver, sid, "Insert, Page Studio Obsidian tone & More menus", _check_menus_and_obsidian)

    def _check_drawer_and_zoom():
        driver.open_pages_drawer()
        driver.screenshot("23_editor_pages_drawer")
        driver.close_pages_drawer()

        zoomed, reset = driver.zoom_in_and_reset()
        ok = zoomed != "100%" and reset == "100%"
        return ok, f"zoomed={zoomed}, reset={reset}"

    _timed(driver, sid, "Pages drawer & Zoom reset", _check_drawer_and_zoom)


def scenario_multi_pdf_printouts(
    driver: SlopNotesDriver, state: dict, pdfs_dir: Path
) -> None:
    sid = "multi_pdf"
    _ensure_in_editor(driver, state)

    for spec in PDF_SPECS:
        fname = str(spec["filename"])
        fpath = pdfs_dir / fname

        def _run_one_pdf(spec=spec, fname=fname, fpath=fpath):
            if not fpath.is_file():
                return False, f"Missing PDF file: {fpath}"

            driver.create_new_page_in_drawer()
            info = driver.import_pdf(fpath)
            canvases = info.get("sample_canvases") or []
            canvas_count = int(info.get("canvas_count", 0))
            page_ind = str(info.get("page_indicator", ""))

            aspect_ratio = None
            if canvases:
                c0 = canvases[0]
                if c0.get("cssH", 0) > 0:
                    aspect_ratio = round(c0["cssW"] / float(c0["cssH"]), 3)

            # Pen annotation atop PDF
            driver.select_tool("pen")
            driver.draw_stroke(0.35, 0.25, 0.55, 0.31, zigzag=True)
            driver.screenshot(str(spec["shot"]))

            # Contents TOC check
            outline_counts, outline_rows = driver.open_contents_drawer()

            search_cnt = "n/a"
            if spec["search_query"]:
                search_cnt = driver.search_in_document(str(spec["search_query"]))
                if spec["contents_shot"]:
                    driver.screenshot(str(spec["contents_shot"]))
                driver.close_overlay()
                driver.close_overlay()

            driver.close_contents_drawer()

            exported_info = None
            if spec["export_pdf"]:
                exported_path = driver.export_page_pdf(f"{fpath.stem}_exported.pdf")
                exported_info = validate_exported_pdf(exported_path)
                driver.report.exported_pdfs.append(exported_info)
                driver.screenshot("30_pdf4_share_download")

            pdf_rec = PdfResult(
                filename=fname,
                path=str(fpath),
                elapsed_s=float(info.get("elapsed_s", 0.0)),
                page_indicator=page_ind,
                outline_counts=outline_counts,
                outline_visible_rows=outline_rows,
                search_count=search_cnt,
                canvas_count=canvas_count,
                sample_canvases=canvases,
                aspect_ratio=aspect_ratio,
                exported_pdf=exported_info,
            )
            driver.report.pdfs.append(pdf_rec)

            # Assertions
            expected_pages = str(spec["expected_pages"])
            pages_ok = bool(page_ind) and (expected_pages in page_ind)
            orient_ok = True
            if spec["orientation"] == "landscape":
                orient_ok = aspect_ratio is not None and aspect_ratio > 1.1
            elif spec["orientation"] == "portrait":
                orient_ok = aspect_ratio is not None and aspect_ratio < 1.0
            outline_ok = outline_rows >= int(spec["min_outline_rows"])
            search_ok = True
            if spec["expect_search_hits"]:
                search_ok = search_cnt not in ("", "0", "none")
            export_ok = exported_info["valid"] if exported_info is not None else True

            all_ok = (
                canvas_count > 0
                and pages_ok
                and orient_ok
                and outline_ok
                and search_ok
                and export_ok
            )
            detail = (
                f"pages={page_ind!r}, canvases={canvas_count}, aspect={aspect_ratio}, "
                f"outline={outline_counts!r} ({outline_rows} rows), search={search_cnt!r}, "
                f"export_valid={exported_info['valid'] if exported_info else 'n/a'}"
            )
            return all_ok, detail

        _timed(driver, sid, f"PDF workflow: {fname}", _run_one_pdf)


def scenario_responsive_viewports(
    driver: SlopNotesDriver,
    viewport_filter: str,
) -> None:
    sid = "responsive"

    if viewport_filter in ("all", "ipad-landscape"):
        def _run_ipad_landscape():
            driver.start_context(VIEWPORTS["ipad-landscape"])
            driver.goto_app()
            driver.create_notebook("iPad Landscape Study", code="AC116", folder="Year 1")
            driver.screenshot("31_ipad_landscape_dashboard")
            driver.open_first_notebook()
            pen_active = driver.is_tool_active("pen")
            driver.screenshot("32_ipad_landscape_editor")
            return pen_active, f"1024x768 has_touch=True, pen_default_active={pen_active}"

        _timed(driver, sid, "iPad Landscape (1024x768, touch) dashboard & pen default", _run_ipad_landscape)

    if viewport_filter in ("all", "ipad-portrait"):
        def _run_ipad_portrait():
            driver.start_context(VIEWPORTS["ipad-portrait"])
            driver.goto_app()
            driver.create_notebook("iPad Portrait Study", code="LW1LBS", folder="Year 1")
            driver.screenshot("33_ipad_portrait_dashboard")
            driver.open_first_notebook()
            driver.screenshot("34_ipad_portrait_editor")
            overlay_ok = driver.open_narrow_search_overlay()
            driver.screenshot("35_ipad_portrait_search_overlay")
            driver.close_overlay()
            return overlay_ok, f"768x1024 has_touch=True, narrow_search_overlay={overlay_ok}"

        _timed(driver, sid, "iPad Portrait (768x1024, touch) & search overlay", _run_ipad_portrait)

    if viewport_filter in ("all", "phone"):
        def _run_phone():
            driver.start_context(VIEWPORTS["phone"])
            driver.goto_app()
            info = driver.verify_mobile_shell()
            driver.screenshot("36_phone_mobile_shell")
            ok = (
                bool(info.get("has_companion_label"))
                and bool(info.get("has_notebooks_tab"))
                and bool(info.get("has_recent_tab"))
                and bool(info.get("has_search_tab"))
                and bool(info.get("has_todo_tab"))
                and not bool(info.get("horizontal_overflow"))
            )
            return ok, f"mobile_shell={info}"

        _timed(driver, sid, "Phone (390x844, touch) MobileShell companion", _run_phone)


DESKTOP_SCENARIOS: list[tuple[str, Callable[[SlopNotesDriver, dict, Path], None]]] = [
    ("dashboard_theme", scenario_dashboard_and_theme),
    ("command_palette", scenario_command_palette),
    ("notebooks_library", scenario_notebooks_and_library),
    ("editor_tools", scenario_editor_tools_and_shapes),
    ("page_studio_drawer", scenario_page_studio_and_drawer),
    ("multi_pdf", scenario_multi_pdf_printouts),
]


def run_suite_for_driver(
    driver: SlopNotesDriver,
    *,
    pdfs_dir: Path,
    viewport_filter: str = "all",
    scenario_filter: str | None = None,
) -> None:
    """Execute requested scenarios & viewports against a target driver."""
    filters = (
        [f.strip().lower() for f in scenario_filter.split(",") if f.strip()]
        if scenario_filter
        else []
    )

    def _matches(name: str) -> bool:
        if not filters:
            return True
        lname = name.lower()
        return any(f in lname for f in filters)

    state: dict = {}
    try:
        if viewport_filter in ("all", "desktop"):
            for sname, sfn in DESKTOP_SCENARIOS:
                if _matches(sname):
                    sfn(driver, state, pdfs_dir)

        if viewport_filter in ("all", "ipad-landscape", "ipad-portrait", "phone"):
            if _matches("responsive"):
                scenario_responsive_viewports(driver, viewport_filter)
    finally:
        driver.close_context()
