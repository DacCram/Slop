"""Abstract Playwright driver interface and shared data structures."""

from __future__ import annotations

from abc import ABC, abstractmethod
from dataclasses import asdict, dataclass, field
from pathlib import Path
from typing import Any

from playwright.sync_api import Browser, BrowserContext, Page


@dataclass(frozen=True)
class ViewportSpec:
    name: str
    width: int
    height: int
    has_touch: bool
    device_scale_factor: int = 2


VIEWPORTS: dict[str, ViewportSpec] = {
    "desktop": ViewportSpec(
        name="desktop",
        width=1440,
        height=900,
        has_touch=False,
        device_scale_factor=2,
    ),
    "ipad-landscape": ViewportSpec(
        name="ipad-landscape",
        width=1024,
        height=768,
        has_touch=True,
        device_scale_factor=2,
    ),
    "ipad-portrait": ViewportSpec(
        name="ipad-portrait",
        width=768,
        height=1024,
        has_touch=True,
        device_scale_factor=2,
    ),
    "phone": ViewportSpec(
        name="phone",
        width=390,
        height=844,
        has_touch=True,
        device_scale_factor=2,
    ),
}


@dataclass
class CheckResult:
    name: str
    passed: bool
    detail: str = ""
    scenario: str = ""
    target: str = ""
    duration_ms: float = 0.0

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


@dataclass
class PdfResult:
    filename: str
    path: str
    elapsed_s: float
    page_indicator: str
    outline_counts: str
    outline_visible_rows: int
    search_count: str
    canvas_count: int
    sample_canvases: list[dict[str, Any]]
    aspect_ratio: float | None = None
    exported_pdf: dict[str, Any] | None = None

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


@dataclass
class TargetReport:
    target: str
    url: str
    console_errors: list[str] = field(default_factory=list)
    page_errors: list[str] = field(default_factory=list)
    checks: list[CheckResult] = field(default_factory=list)
    screenshots: dict[str, str] = field(default_factory=dict)
    pdfs: list[PdfResult] = field(default_factory=list)
    exported_pdfs: list[dict[str, Any]] = field(default_factory=list)

    def to_dict(self) -> dict[str, Any]:
        return {
            "target": self.target,
            "url": self.url,
            "console_errors": self.console_errors,
            "page_errors": self.page_errors,
            "checks": [c.to_dict() for c in self.checks],
            "screenshots": self.screenshots,
            "pdfs": [p.to_dict() for p in self.pdfs],
            "exported_pdfs": self.exported_pdfs,
        }


class SlopNotesDriver(ABC):
    """Common opaque-box automation contract for live React and Flutter Web targets."""

    target_name: str

    def __init__(
        self,
        browser: Browser,
        url: str,
        screenshot_dir: Path,
        download_dir: Path,
    ) -> None:
        self.browser = browser
        self.url = url
        self.screenshot_dir = Path(screenshot_dir)
        self.download_dir = Path(download_dir)
        self.screenshot_dir.mkdir(parents=True, exist_ok=True)
        self.download_dir.mkdir(parents=True, exist_ok=True)

        self.report = TargetReport(target=self.target_name, url=url)
        self.context: BrowserContext | None = None
        self.page: Page | None = None
        self.current_viewport: ViewportSpec | None = None

    def start_context(self, viewport: ViewportSpec) -> Page:
        """Create a fresh isolated browser context with strict SW blocking & error listeners."""
        self.close_context()
        self.current_viewport = viewport
        self.context = self.browser.new_context(
            viewport={"width": viewport.width, "height": viewport.height},
            device_scale_factor=viewport.device_scale_factor,
            has_touch=viewport.has_touch,
            accept_downloads=True,
            service_workers="block",
        )
        self.page = self.context.new_page()
        self.page.on("console", self._on_console)
        self.page.on("pageerror", self._on_pageerror)
        return self.page

    def close_context(self) -> None:
        if self.context is not None:
            try:
                self.context.close()
            finally:
                self.context = None
                self.page = None

    def _on_console(self, msg) -> None:
        if msg.type == "error":
            self.report.console_errors.append(msg.text)

    def _on_pageerror(self, err) -> None:
        self.report.page_errors.append(str(err))

    def require_page(self) -> Page:
        if self.page is None:
            raise RuntimeError("Driver page is not initialized; call start_context() first.")
        return self.page

    def screenshot(self, shot_key: str) -> Path:
        page = self.require_page()
        out_path = self.screenshot_dir / f"{shot_key}.png"
        page.screenshot(path=str(out_path))
        self.report.screenshots[shot_key] = str(out_path)
        return out_path

    def record_check(
        self,
        name: str,
        passed: bool,
        detail: str = "",
        *,
        scenario: str = "",
        duration_ms: float = 0.0,
    ) -> CheckResult:
        res = CheckResult(
            name=name,
            passed=passed,
            detail=detail,
            scenario=scenario,
            target=self.target_name,
            duration_ms=round(duration_ms, 2),
        )
        self.report.checks.append(res)
        status = "PASS" if passed else "FAIL"
        print(f"  [{self.target_name}][{status}] {name}: {detail}", flush=True)
        return res

    # ---- Navigation & Dashboard ----

    @abstractmethod
    def goto_app(self) -> None:
        ...

    @abstractmethod
    def read_initial_meta(self) -> dict[str, Any]:
        ...

    @abstractmethod
    def is_empty_studio_visible(self) -> bool:
        ...

    @abstractmethod
    def open_theme_picker(self) -> None:
        ...

    @abstractmethod
    def select_surface_mode(self, mode: str) -> None:
        ...

    @abstractmethod
    def select_accent_preset(self, preset: str) -> None:
        ...

    @abstractmethod
    def select_font_mode(self, font_mode: str) -> None:
        ...

    @abstractmethod
    def close_overlay(self) -> None:
        ...

    @abstractmethod
    def get_appearance(self) -> str:
        ...

    @abstractmethod
    def open_utilities_popover(self) -> bool:
        ...

    @abstractmethod
    def open_settings_modal(self) -> dict[str, str]:
        ...

    @abstractmethod
    def open_command_palette(self) -> None:
        ...

    @abstractmethod
    def toggle_command_palette_shortcuts(self) -> bool:
        ...

    @abstractmethod
    def search_in_command_palette(self, query: str) -> bool:
        ...

    @abstractmethod
    def create_notebook(self, title: str, code: str = "", folder: str = "") -> None:
        ...

    @abstractmethod
    def read_dashboard_summary(self) -> str:
        ...

    @abstractmethod
    def toggle_dashboard_view_mode(self, mode: str) -> None:
        ...

    @abstractmethod
    def open_library(self) -> bool:
        ...

    @abstractmethod
    def select_library_tab(self, tab: str) -> bool:
        ...

    @abstractmethod
    def back_to_dashboard_from_library(self) -> bool:
        ...

    # ---- Editor, Ink, Shapes, Studio & PDFs ----

    @abstractmethod
    def open_first_notebook(self) -> None:
        ...

    @abstractmethod
    def select_tool(self, tool: str) -> None:
        ...

    @abstractmethod
    def is_tool_active(self, tool: str) -> bool:
        ...

    @abstractmethod
    def draw_stroke(self, rel_x1: float, rel_y1: float, rel_x2: float, rel_y2: float, *, zigzag: bool = False) -> None:
        ...

    @abstractmethod
    def open_thickness_popover(self) -> None:
        ...

    @abstractmethod
    def open_shapes_popover(self) -> bool:
        ...

    @abstractmethod
    def insert_t_account_typed(self) -> bool:
        ...

    @abstractmethod
    def toggle_ruler(self) -> bool:
        ...

    @abstractmethod
    def verify_undo_redo(self) -> tuple[bool, bool]:
        ...

    @abstractmethod
    def draw_lasso_and_check_bar(self, rel_x1: float, rel_y1: float, rel_x2: float, rel_y2: float) -> bool:
        ...

    @abstractmethod
    def open_insert_menu(self) -> bool:
        ...

    @abstractmethod
    def open_page_studio(self) -> bool:
        ...

    @abstractmethod
    def set_ruling_and_tone(self, ruling: str, tone: str) -> dict[str, Any]:
        ...

    @abstractmethod
    def open_more_menu(self) -> bool:
        ...

    @abstractmethod
    def open_pages_drawer(self) -> None:
        ...

    @abstractmethod
    def close_pages_drawer(self) -> None:
        ...

    @abstractmethod
    def create_new_page_in_drawer(self) -> None:
        ...

    @abstractmethod
    def zoom_in_and_reset(self) -> tuple[str, str]:
        ...

    @abstractmethod
    def import_pdf(self, pdf_path: Path) -> dict[str, Any]:
        ...

    @abstractmethod
    def open_contents_drawer(self) -> tuple[str, int]:
        ...

    @abstractmethod
    def close_contents_drawer(self) -> None:
        ...

    @abstractmethod
    def search_in_document(self, query: str) -> str:
        ...

    @abstractmethod
    def export_page_pdf(self, filename_hint: str = "exported_page.pdf") -> Path:
        ...

    @abstractmethod
    def back_to_dashboard_from_editor(self) -> None:
        ...

    @abstractmethod
    def open_narrow_search_overlay(self) -> bool:
        ...

    @abstractmethod
    def verify_mobile_shell(self) -> dict[str, Any]:
        ...
