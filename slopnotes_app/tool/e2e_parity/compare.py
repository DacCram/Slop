"""Pure-NumPy + PIL image parity comparison, pypdf validator, and report writers."""

from __future__ import annotations

import json
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Any

import numpy as np
from PIL import Image, ImageDraw
from pypdf import PdfReader


@dataclass
class ImageComparison:
    shot_key: str
    live_path: str
    flutter_path: str
    composite_path: str
    live_size: tuple[int, int]
    flutter_size: tuple[int, int]
    size_mismatch: bool
    ssim: float
    mae: float
    mae_norm: float
    rmse: float
    diff_percent: float

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


def _gaussian_kernel_1d(window: int = 11, sigma: float = 1.5) -> np.ndarray:
    half = window // 2
    coords = np.arange(-half, half + 1, dtype=np.float64)
    kernel = np.exp(-(coords ** 2) / (2.0 * sigma ** 2))
    kernel /= kernel.sum()
    return kernel


def _gaussian_blur_2d(arr: np.ndarray, window: int = 11, sigma: float = 1.5) -> np.ndarray:
    """Separable 2D Gaussian blur in pure NumPy using edge-replicated padding."""
    kernel = _gaussian_kernel_1d(window=window, sigma=sigma)
    pad = window // 2
    h, w = arr.shape

    # Vertical pass
    padded_y = np.pad(arr, ((pad, pad), (0, 0)), mode="edge")
    vert = np.zeros_like(arr, dtype=np.float64)
    for i, weight in enumerate(kernel):
        vert += weight * padded_y[i : i + h, :]

    # Horizontal pass
    padded_x = np.pad(vert, ((0, 0), (pad, pad)), mode="edge")
    out = np.zeros_like(arr, dtype=np.float64)
    for i, weight in enumerate(kernel):
        out += weight * padded_x[:, i : i + w]
    return out


def compute_ssim_luminance(img_a: np.ndarray, img_b: np.ndarray) -> float:
    """Compute Wang et al. (2004) windowed SSIM on ITU-R BT.601 luminance."""
    y1 = 0.299 * img_a[:, :, 0] + 0.587 * img_a[:, :, 1] + 0.114 * img_a[:, :, 2]
    y2 = 0.299 * img_b[:, :, 0] + 0.587 * img_b[:, :, 1] + 0.114 * img_b[:, :, 2]

    mu1 = _gaussian_blur_2d(y1)
    mu2 = _gaussian_blur_2d(y2)
    mu1_sq = mu1 * mu1
    mu2_sq = mu2 * mu2
    mu1_mu2 = mu1 * mu2

    sigma1_sq = np.maximum(0.0, _gaussian_blur_2d(y1 * y1) - mu1_sq)
    sigma2_sq = np.maximum(0.0, _gaussian_blur_2d(y2 * y2) - mu2_sq)
    sigma12 = _gaussian_blur_2d(y1 * y2) - mu1_mu2

    c1 = (0.01 * 255.0) ** 2
    c2 = (0.03 * 255.0) ** 2

    numerator = (2.0 * mu1_mu2 + c1) * (2.0 * sigma12 + c2)
    denominator = (mu1_sq + mu2_sq + c1) * (sigma1_sq + sigma2_sq + c2)
    ssim_map = numerator / np.maximum(denominator, 1e-12)
    return float(np.clip(np.mean(ssim_map), -1.0, 1.0))


def compare_images(
    shot_key: str,
    live_path: Path,
    flutter_path: Path,
    composite_out: Path,
    *,
    diff_threshold: int = 16,
) -> ImageComparison:
    """Compare Live vs Flutter screenshots and generate a 3-panel Live | Flutter | Diff PNG."""
    live_img = Image.open(live_path).convert("RGB")
    flutter_img = Image.open(flutter_path).convert("RGB")

    live_size = live_img.size
    flutter_size = flutter_img.size
    size_mismatch = live_size != flutter_size

    if size_mismatch:
        flutter_aligned = flutter_img.resize(live_size, Image.Resampling.BILINEAR)
    else:
        flutter_aligned = flutter_img

    a = np.asarray(live_img, dtype=np.float64)
    b = np.asarray(flutter_aligned, dtype=np.float64)

    abs_diff = np.abs(a - b)
    mae = float(np.mean(abs_diff))
    mae_norm = mae / 255.0
    rmse = float(np.sqrt(np.mean((a - b) ** 2)))
    max_channel_diff = np.max(abs_diff, axis=2)
    diff_mask = max_channel_diff > float(diff_threshold)
    diff_percent = float(np.mean(diff_mask) * 100.0)
    ssim = compute_ssim_luminance(a, b)

    # Build diff heatmap over dimmed grayscale base
    gray = 0.299 * a[:, :, 0] + 0.587 * a[:, :, 1] + 0.114 * a[:, :, 2]
    heat = np.stack([gray * 0.3, gray * 0.3, gray * 0.3], axis=2)
    intensity = np.clip(max_channel_diff * 3.0, 0.0, 255.0)
    heat[diff_mask, 0] = np.maximum(heat[diff_mask, 0], intensity[diff_mask])
    heat[diff_mask, 1] = heat[diff_mask, 1] * 0.25
    heat[diff_mask, 2] = np.maximum(heat[diff_mask, 2], intensity[diff_mask] * 0.35)
    diff_img = Image.fromarray(heat.astype(np.uint8), mode="RGB")

    # Compose 3-panel side-by-side image (scaled down to max 960px per panel width for crisp report readability)
    w, h = live_size
    panel_w = min(w, 960)
    scale = panel_w / float(w)
    panel_h = max(1, int(round(h * scale)))
    header_h = 36

    panels = [
        live_img.resize((panel_w, panel_h), Image.Resampling.LANCZOS),
        flutter_aligned.resize((panel_w, panel_h), Image.Resampling.LANCZOS),
        diff_img.resize((panel_w, panel_h), Image.Resampling.LANCZOS),
    ]
    labels = [
        f"LIVE ({shot_key})",
        f"FLUTTER ({shot_key})",
        f"DIFF | SSIM={ssim:.4f} MAE={mae:.1f} Diff={diff_percent:.2f}%",
    ]

    canvas = Image.new("RGB", (panel_w * 3, panel_h + header_h), (24, 24, 23))
    draw = ImageDraw.Draw(canvas)
    for idx, (panel, label) in enumerate(zip(panels, labels)):
        x0 = idx * panel_w
        canvas.paste(panel, (x0, header_h))
        draw.text((x0 + 12, 11), label, fill=(243, 244, 246))
        if idx > 0:
            draw.line([(x0, 0), (x0, panel_h + header_h)], fill=(75, 85, 99), width=2)

    composite_out.parent.mkdir(parents=True, exist_ok=True)
    canvas.save(composite_out, format="PNG")

    return ImageComparison(
        shot_key=shot_key,
        live_path=str(live_path),
        flutter_path=str(flutter_path),
        composite_path=str(composite_out),
        live_size=live_size,
        flutter_size=flutter_size,
        size_mismatch=size_mismatch,
        ssim=round(ssim, 5),
        mae=round(mae, 3),
        mae_norm=round(mae_norm, 5),
        rmse=round(rmse, 3),
        diff_percent=round(diff_percent, 3),
    )


def validate_exported_pdf(pdf_path: Path) -> dict[str, Any]:
    """Validate an exported PDF using magic header + pypdf.PdfReader."""
    path = Path(pdf_path)
    if not path.is_file():
        return {
            "path": str(path),
            "valid": False,
            "error": "Exported PDF file does not exist",
        }
    raw = path.read_bytes()
    header = raw[:8].decode("latin1", errors="replace")
    has_magic = raw.startswith(b"%PDF-")
    if not has_magic:
        return {
            "path": str(path),
            "size_bytes": len(raw),
            "header": header,
            "valid": False,
            "error": "Missing %PDF- magic header",
        }
    try:
        reader = PdfReader(str(path))
        page_count = len(reader.pages)
        dims = [
            {
                "width_pt": round(float(p.mediabox.width), 2),
                "height_pt": round(float(p.mediabox.height), 2),
            }
            for p in reader.pages[:5]
        ]
        return {
            "path": str(path),
            "filename": path.name,
            "size_bytes": len(raw),
            "header": header.strip(),
            "page_count": page_count,
            "sample_page_dimensions_pt": dims,
            "valid": page_count >= 1,
        }
    except Exception as exc:
        return {
            "path": str(path),
            "filename": path.name,
            "size_bytes": len(raw),
            "header": header.strip(),
            "valid": False,
            "error": str(exc),
        }


def write_reports(out_dir: Path, summary: dict[str, Any]) -> tuple[Path, Path]:
    """Write parity_report.json and parity_report.md to out_dir."""
    out_dir = Path(out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)

    json_path = out_dir / "parity_report.json"
    md_path = out_dir / "parity_report.md"

    with open(json_path, "w", encoding="utf-8") as f:
        json.dump(summary, f, indent=2)

    lines: list[str] = [
        "# SlopNotes Browser Parity & Multi-PDF Report",
        "",
        f"- **Timestamp (UTC)**: `{summary['timestamp_utc']}`",
        f"- **Target Mode**: `{summary['target_mode']}`",
        f"- **Browser**: `{summary['browser']}` (`headless={summary['headless']}`)",
        f"- **Viewports**: `{', '.join(summary['viewports'])}`",
        f"- **Overall Status**: **{'PASS' if summary['overall_passed'] else 'FAIL'}**",
        "",
        "## Error Gate (0 Console / 0 Page Errors Required)",
        "",
        "| Target | URL | Console Errors | Page Errors | Checks Passed | Checks Failed |",
        "|---|---|---:|---:|---:|---:|",
    ]

    for target_name, trep in summary.get("targets", {}).items():
        checks = trep.get("checks", [])
        passed = sum(1 for c in checks if c["passed"])
        failed = sum(1 for c in checks if not c["passed"])
        lines.append(
            f"| `{target_name}` | `{trep['url']}` | {len(trep['console_errors'])} | "
            f"{len(trep['page_errors'])} | {passed} | {failed} |"
        )

    for target_name, trep in summary.get("targets", {}).items():
        if trep["console_errors"] or trep["page_errors"]:
            lines.extend(["", f"### {target_name} Runtime Errors"])
            for err in trep["console_errors"]:
                lines.append(f"- `[console.error]` {err}")
            for err in trep["page_errors"]:
                lines.append(f"- `[pageerror]` {err}")

        if trep.get("pdfs"):
            lines.extend(
                [
                    "",
                    f"## Multi-PDF Verification Matrix (`{target_name}`)",
                    "",
                    "| PDF | Elapsed (s) | Page Indicator | Outline | Search | Canvases | Aspect |",
                    "|---|---:|---|---|---|---:|---|",
                ]
            )
            for pdf in trep["pdfs"]:
                aspect = f"{pdf['aspect_ratio']:.2f}" if pdf.get("aspect_ratio") else "n/a"
                lines.append(
                    f"| `{pdf['filename']}` | {pdf['elapsed_s']} | `{pdf['page_indicator']}` | "
                    f"`{pdf['outline_counts']}` ({pdf['outline_visible_rows']} rows) | "
                    f"`{pdf['search_count']}` | {pdf['canvas_count']} | {aspect} |"
                )

        if trep.get("exported_pdfs"):
            lines.extend(["", f"### Exported PDF Validation (`{target_name}`)"])
            for exp in trep["exported_pdfs"]:
                lines.append(
                    f"- `{exp.get('filename', exp.get('path'))}`: valid=`{exp.get('valid')}`, "
                    f"pages=`{exp.get('page_count')}`, size=`{exp.get('size_bytes')}` bytes, "
                    f"header=`{exp.get('header')}`"
                )

        lines.extend(
            [
                "",
                f"## Scenario Checks (`{target_name}`)",
                "",
                "| Scenario | Check | Status | Detail |",
                "|---|---|---|---|",
            ]
        )
        for c in trep.get("checks", []):
            status = "PASS" if c["passed"] else "**FAIL**"
            detail = str(c.get("detail", "")).replace("|", "\\|").replace("\n", " ")
            lines.append(f"| `{c.get('scenario', '')}` | {c['name']} | {status} | {detail} |")

    comparisons = summary.get("comparisons", [])
    if comparisons:
        lines.extend(
            [
                "",
                "## Visual Parity Side-by-Side (`Live | Flutter | Diff`)",
                "",
                "| Screenshot | SSIM | MAE | Diff % | Size Match | Composite PNG |",
                "|---|---:|---:|---:|:---:|---|",
            ]
        )
        for comp in comparisons:
            lines.append(
                f"| `{comp['shot_key']}` | {comp['ssim']:.4f} | {comp['mae']:.2f} | "
                f"{comp['diff_percent']:.2f}% | {'Yes' if not comp['size_mismatch'] else 'Resized'} | "
                f"`{comp['composite_path']}` |"
            )

    with open(md_path, "w", encoding="utf-8") as f:
        f.write("\n".join(lines) + "\n")

    return json_path, md_path
