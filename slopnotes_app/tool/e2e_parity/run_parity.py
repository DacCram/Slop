"""CLI runner for SlopNotes Layer B live browser parity & multi-PDF suite."""

from __future__ import annotations

import argparse
import os
import sys
from datetime import datetime, timezone
from pathlib import Path

from playwright.sync_api import sync_playwright

# Allow running both as `python slopnotes_app/tool/e2e_parity/run_parity.py` and `-m`.
_HERE = Path(__file__).resolve().parent
if str(_HERE) not in sys.path:
    sys.path.insert(0, str(_HERE))

from compare import compare_images, write_reports  # noqa: E402
from drivers import FlutterDriver, LiveDriver, TargetReport  # noqa: E402
from scenarios import run_suite_for_driver  # noqa: E402
from server import LocalStaticServer  # noqa: E402

LIVE_URL = "https://slopnotes.pages.dev/"
CHROME_EXE = Path(r"C:\Program Files\Google\Chrome\Application\chrome.exe")


def _default_build_dir() -> Path:
    return Path(__file__).resolve().parents[2] / "build" / "web"


def _default_out_dir() -> Path:
    temp_root = Path(os.environ.get("TEMP") or os.environ.get("TMP") or ".")
    return temp_root / "slopnotes_e2e_parity"


def _default_pdfs_dir() -> Path:
    profile = Path(os.environ.get("USERPROFILE") or Path.home())
    return profile / "Downloads"


def _launch_browser(p, browser_choice: str, headless: bool):
    if browser_choice == "chrome":
        if not CHROME_EXE.is_file():
            raise FileNotFoundError(f"Google Chrome not found at {CHROME_EXE}")
        return p.chromium.launch(executable_path=str(CHROME_EXE), headless=headless)
    return p.chromium.launch(headless=headless)


def _target_passed(report: TargetReport) -> bool:
    if report.console_errors or report.page_errors:
        return False
    if not report.checks:
        return False
    return all(c.passed for c in report.checks)


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Run SlopNotes browser parity & multi-PDF E2E verification."
    )
    parser.add_argument(
        "--target",
        choices=["live", "flutter", "both"],
        default="both",
        help="Target(s) to execute (default: both)",
    )
    parser.add_argument(
        "--live-url",
        default=LIVE_URL,
        help=f"Live website URL (default: {LIVE_URL})",
    )
    parser.add_argument(
        "--build-dir",
        type=Path,
        default=_default_build_dir(),
        help="Flutter web build output directory (default: slopnotes_app/build/web)",
    )
    parser.add_argument(
        "--out-dir",
        type=Path,
        default=_default_out_dir(),
        help=r"Output directory for screenshots & reports (default: %TEMP%\slopnotes_e2e_parity)",
    )
    parser.add_argument(
        "--pdfs-dir",
        type=Path,
        default=_default_pdfs_dir(),
        help=r"Directory containing sample Downloads PDFs (default: %USERPROFILE%\Downloads)",
    )
    parser.add_argument(
        "--browser",
        choices=["chromium", "chrome"],
        default="chromium",
        help="Browser binary to launch (default: chromium)",
    )
    parser.add_argument(
        "--viewport",
        choices=["all", "desktop", "ipad-landscape", "ipad-portrait", "phone"],
        default="all",
        help="Viewport subset to run (default: all)",
    )
    parser.add_argument(
        "--scenario",
        default=None,
        help="Optional comma-separated scenario substring filter (e.g. multi_pdf,responsive)",
    )
    headless_group = parser.add_mutually_exclusive_group()
    headless_group.add_argument(
        "--headless",
        dest="headless",
        action="store_true",
        default=True,
        help="Run browser in headless mode (default)",
    )
    headless_group.add_argument(
        "--headed",
        dest="headless",
        action="store_false",
        help="Run browser with visible UI window",
    )
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv)
    out_dir = Path(args.out_dir).resolve()
    out_dir.mkdir(parents=True, exist_ok=True)
    pdfs_dir = Path(args.pdfs_dir).resolve()

    run_live = args.target in ("live", "both")
    run_flutter = args.target in ("flutter", "both")

    targets_data: dict[str, TargetReport] = {}
    comparisons = []

    with sync_playwright() as p:
        browser = _launch_browser(p, args.browser, args.headless)
        try:
            if run_live:
                print(f"\n=== Running LIVE target ({args.live_url}) ===", flush=True)
                live_driver = LiveDriver(
                    browser=browser,
                    url=args.live_url,
                    screenshot_dir=out_dir / "screenshots" / "live",
                    download_dir=out_dir / "downloads" / "live",
                )
                run_suite_for_driver(
                    live_driver,
                    pdfs_dir=pdfs_dir,
                    viewport_filter=args.viewport,
                    scenario_filter=args.scenario,
                )
                targets_data["live"] = live_driver.report

            if run_flutter:
                with LocalStaticServer(args.build_dir) as srv:
                    print(f"\n=== Running FLUTTER target ({srv.url}) ===", flush=True)
                    flutter_driver = FlutterDriver(
                        browser=browser,
                        url=srv.url,
                        screenshot_dir=out_dir / "screenshots" / "flutter",
                        download_dir=out_dir / "downloads" / "flutter",
                    )
                    run_suite_for_driver(
                        flutter_driver,
                        pdfs_dir=pdfs_dir,
                        viewport_filter=args.viewport,
                        scenario_filter=args.scenario,
                    )
                    targets_data["flutter"] = flutter_driver.report
        finally:
            browser.close()

    if "live" in targets_data and "flutter" in targets_data:
        live_shots = targets_data["live"].screenshots
        flutter_shots = targets_data["flutter"].screenshots
        common_keys = sorted(set(live_shots) & set(flutter_shots))
        for key in common_keys:
            comp = compare_images(
                shot_key=key,
                live_path=Path(live_shots[key]),
                flutter_path=Path(flutter_shots[key]),
                composite_out=out_dir / "side_by_side" / f"{key}_diff.png",
            )
            comparisons.append(comp.to_dict())

    overall_passed = bool(targets_data) and all(
        _target_passed(rep) for rep in targets_data.values()
    )

    summary = {
        "timestamp_utc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "target_mode": args.target,
        "browser": args.browser,
        "headless": args.headless,
        "viewport_filter": args.viewport,
        "viewports": (
            ["desktop", "ipad-landscape", "ipad-portrait", "phone"]
            if args.viewport == "all"
            else [args.viewport]
        ),
        "scenario_filter": args.scenario,
        "pdfs_dir": str(pdfs_dir),
        "out_dir": str(out_dir),
        "overall_passed": overall_passed,
        "targets": {k: v.to_dict() for k, v in targets_data.items()},
        "comparisons": comparisons,
    }

    json_path, md_path = write_reports(out_dir, summary)
    print(f"\nReport JSON: {json_path}", flush=True)
    print(f"Report MD:   {md_path}", flush=True)
    print(f"Overall:     {'PASS' if overall_passed else 'FAIL'}", flush=True)
    return 0 if overall_passed else 1


if __name__ == "__main__":
    raise SystemExit(main())
