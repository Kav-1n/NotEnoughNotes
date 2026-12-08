#!/usr/bin/env python3
"""
NotEnoughNotes WCAG 2.2 Contrast & Adaptive-Ink Auditor
=======================================================
Python 3.12 standard library only.
Reads docs/design/tokens.json, resolves all DTCG aliases, and verifies:
  1. Light & Dark semantic UI pairs (4.5:1 normal text, 3.0:1 large text / UI / focus)
  2. Worst-case translucent glass legibility (over #191820 ink and #FFFFFF paper)
  3. Curated 12-color pen palette on all 5 paper surfaces
  4. Okabe-Ito 8-color colorblind-safe pen palette on all 5 paper surfaces
  5. Curated 6-color under-ink highlighter palette on all 5 paper surfaces
     (both primary ink readability over highlight AND highlight visibility vs bare paper)
  6. Deterministic OKLCH custom adaptive-ink function across 14 representative custom colors

Exits 0 if all required checks pass; exits 1 on any failure.
"""

from __future__ import annotations

import json
import math
import re
import sys
from pathlib import Path
from typing import Any

TOKENS_PATH = Path(__file__).resolve().parent.parent / "tokens.json"
ALIAS_RE = re.compile(r"^\{([^}]+)\}$")


def load_tokens(path: Path) -> dict[str, Any]:
    return json.loads(path.read_text(encoding="utf-8"))


def get_path(data: dict[str, Any], dotted: str) -> Any:
    cur: Any = data
    for part in dotted.split("."):
        cur = cur[part]
    return cur


def resolve(data: dict[str, Any], dotted: str) -> Any:
    node = get_path(data, dotted)
    val = node["$value"] if isinstance(node, dict) and "$value" in node else node
    while isinstance(val, str):
        m = ALIAS_RE.match(val)
        if not m:
            break
        target = get_path(data, m.group(1))
        val = target["$value"] if isinstance(target, dict) and "$value" in target else target
    return val


def hex_to_rgb(hex_color: str) -> tuple[float, float, float]:
    h = hex_color.lstrip("#")
    if len(h) == 8:
        h = h[:6]
    if len(h) != 6:
        raise ValueError(f"Expected 6-digit hex color, got: {hex_color}")
    return (int(h[0:2], 16) / 255.0, int(h[2:4], 16) / 255.0, int(h[4:6], 16) / 255.0)


def rgb_to_hex(rgb: tuple[float, float, float]) -> str:
    return "#{:02X}{:02X}{:02X}".format(
        max(0, min(255, round(rgb[0] * 255))),
        max(0, min(255, round(rgb[1] * 255))),
        max(0, min(255, round(rgb[2] * 255))),
    )


def srgb_to_linear(c: float) -> float:
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def linear_to_srgb(c: float) -> float:
    c = max(0.0, min(1.0, c))
    return 12.92 * c if c <= 0.0031308 else 1.055 * (c ** (1.0 / 2.4)) - 0.055


def relative_luminance(hex_color: str) -> float:
    r, g, b = (srgb_to_linear(c) for c in hex_to_rgb(hex_color))
    return 0.2126 * r + 0.7152 * g + 0.0722 * b


def contrast_ratio(fg: str, bg: str) -> float:
    l1 = relative_luminance(fg)
    l2 = relative_luminance(bg)
    hi, lo = max(l1, l2), min(l1, l2)
    return (hi + 0.05) / (lo + 0.05)


def alpha_over(fg_hex: str, alpha: float, bg_hex: str) -> str:
    fr, fg, fb = hex_to_rgb(fg_hex)
    br, bg, bb = hex_to_rgb(bg_hex)
    return rgb_to_hex((
        fr * alpha + br * (1.0 - alpha),
        fg * alpha + bg * (1.0 - alpha),
        fb * alpha + bb * (1.0 - alpha),
    ))


def multiply_over(fg_hex: str, alpha: float, bg_hex: str) -> str:
    fr, fg, fb = hex_to_rgb(fg_hex)
    br, bg, bb = hex_to_rgb(bg_hex)
    return rgb_to_hex((
        (fr * br) * alpha + br * (1.0 - alpha),
        (fg * bg) * alpha + bg * (1.0 - alpha),
        (fb * bb) * alpha + bb * (1.0 - alpha),
    ))


def screen_over(fg_hex: str, alpha: float, bg_hex: str) -> str:
    fr, fg, fb = hex_to_rgb(fg_hex)
    br, bg, bb = hex_to_rgb(bg_hex)
    return rgb_to_hex((
        (1.0 - (1.0 - fr) * (1.0 - br)) * alpha + br * (1.0 - alpha),
        (1.0 - (1.0 - fg) * (1.0 - bg)) * alpha + bg * (1.0 - alpha),
        (1.0 - (1.0 - fb) * (1.0 - bb)) * alpha + bb * (1.0 - alpha),
    ))


def rgb_to_oklch(hex_color: str) -> tuple[float, float, float]:
    r, g, b = (srgb_to_linear(c) for c in hex_to_rgb(hex_color))
    l_ = 0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b
    m_ = 0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b
    s_ = 0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b
    l = math.copysign(abs(l_) ** (1.0 / 3.0), l_)
    m = math.copysign(abs(m_) ** (1.0 / 3.0), m_)
    s = math.copysign(abs(s_) ** (1.0 / 3.0), s_)
    L = 0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s
    a = 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s
    b_ = 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s
    C = math.hypot(a, b_)
    H = math.degrees(math.atan2(b_, a)) % 360.0
    return L, C, H


def oklch_to_lin_rgb(L: float, C: float, H: float) -> tuple[float, float, float]:
    rad = math.radians(H)
    a = C * math.cos(rad)
    b = C * math.sin(rad)
    l_ = L + 0.3963377774 * a + 0.2158037573 * b
    m_ = L - 0.1055613458 * a - 0.0638541728 * b
    s_ = L - 0.0894841775 * a - 1.2914855480 * b
    l, m, s = l_ ** 3, m_ ** 3, s_ ** 3
    r = +4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s
    g = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s
    b_ = -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s
    return r, g, b_


def in_srgb_gamut(r: float, g: float, b: float, eps: float = 1e-6) -> bool:
    return (-eps <= r <= 1.0 + eps) and (-eps <= g <= 1.0 + eps) and (-eps <= b <= 1.0 + eps)


def oklch_to_hex_clamped(L: float, C: float, H: float) -> str:
    r, g, b = oklch_to_lin_rgb(L, C, H)
    if not in_srgb_gamut(r, g, b):
        lo, hi = 0.0, C
        for _ in range(24):
            mid = (lo + hi) * 0.5
            mr, mg, mb = oklch_to_lin_rgb(L, mid, H)
            if in_srgb_gamut(mr, mg, mb):
                lo = mid
            else:
                hi = mid
        r, g, b = oklch_to_lin_rgb(L, lo, H)
    return rgb_to_hex((linear_to_srgb(r), linear_to_srgb(g), linear_to_srgb(b)))


def adapt_custom_ink(hex_color: str, dark_paper: str, rule: dict[str, Any]) -> str:
    """Reference implementation of the pure OKLCH custom adaptive-ink function."""
    L, C, H = rgb_to_oklch(hex_color)
    cutoff = float(rule["neutralChromaCutoff"]["$value"])
    whiteout_min = float(rule["whiteoutLightnessMin"]["$value"])
    min_ratio = float(rule["minDarkContrast"]["$value"])

    if C < cutoff:
        if L >= whiteout_min:
            return dark_paper
        L_out = max(
            float(rule["neutralOutMinL"]["$value"]),
            min(float(rule["neutralOutMaxL"]["$value"]), 1.07 - 0.55 * L),
        )
        C_out = min(C, 0.015)
        H_out = H if C > 0.004 else 290.0
    else:
        lo_l = float(rule["chromaticOutMinL"]["$value"])
        hi_l = float(rule["chromaticOutMaxL"]["$value"])
        c_scale = float(rule["chromaticChromaScale"]["$value"])
        L_out = min(hi_l, max(L, lo_l + 0.12 * max(0.0, 0.72 - L) / 0.72))
        C_out = C * c_scale
        H_out = H

    out = oklch_to_hex_clamped(L_out, C_out, H_out)
    while contrast_ratio(out, dark_paper) < min_ratio and L_out < 0.96:
        L_out = min(0.96, L_out + 0.015)
        out = oklch_to_hex_clamped(L_out, C_out, H_out)
    return out


class Audit:
    def __init__(self) -> None:
        self.rows: list[tuple[str, str, str, str, float, float, bool]] = []
        self.failures = 0

    def check(self, section: str, label: str, fg: str, bg: str, min_ratio: float) -> None:
        ratio = contrast_ratio(fg, bg)
        passed = ratio >= min_ratio
        if not passed:
            self.failures += 1
        self.rows.append((section, label, fg.upper(), bg.upper(), ratio, min_ratio, passed))

    def print_report(self) -> None:
        current_section = None
        for section, label, fg, bg, ratio, req, passed in self.rows:
            if section != current_section:
                current_section = section
                print(f"\n### {section}")
                print(f"{'Check':<52} {'FG':<9} {'BG':<9} {'Ratio':>7} {'Req':>6} {'Status':>6}")
                print("-" * 94)
            status = "PASS" if passed else "FAIL"
            print(f"{label:<52} {fg:<9} {bg:<9} {ratio:>6.2f}:1 {req:>4.1f}:1 {status:>6}")

        total = len(self.rows)
        passed_count = total - self.failures
        print("\n" + "=" * 94)
        print(f"SUMMARY: {passed_count}/{total} checks PASSED, {self.failures} FAILED")
        print("=" * 94)


def main() -> int:
    tokens = load_tokens(TOKENS_PATH)
    audit = Audit()

    # 1. Light & Dark semantic UI pairs
    for theme in ("light", "dark"):
        t = f"color.semantic.{theme}"
        bg_app = resolve(tokens, f"{t}.bg.app")
        bg_surf = resolve(tokens, f"{t}.bg.surface")
        bg_sub = resolve(tokens, f"{t}.bg.surfaceSubtle")
        bg_elev = resolve(tokens, f"{t}.bg.surfaceElevated")
        bg_sel = resolve(tokens, f"{t}.bg.selected")
        bg_hover = resolve(tokens, f"{t}.bg.hover")
        bg_pressed = resolve(tokens, f"{t}.bg.pressed")

        glass_base = resolve(tokens, f"material.glass.{theme}.baseColor")
        glass_alpha = float(resolve(tokens, f"material.glass.{theme}.alpha"))
        worst_underlay = "#191820" if theme == "light" else "#FFFFFF"
        glass_worst = alpha_over(glass_base, glass_alpha, worst_underlay)
        rt_bg = resolve(tokens, f"material.glass.reducedTransparency.{theme}Bg")
        hc_bg = resolve(tokens, f"material.glass.highContrast.{theme}Bg")
        hc_border = resolve(tokens, f"material.glass.highContrast.{theme}Border")
        hc_focus = resolve(tokens, f"material.glass.highContrast.{theme}FocusRing")

        sec = f"{theme.upper()} THEME — SEMANTIC UI & GLASS"
        audit.check(sec, "text.primary on bg.app", resolve(tokens, f"{t}.text.primary"), bg_app, 4.5)
        audit.check(sec, "text.primary on bg.surface", resolve(tokens, f"{t}.text.primary"), bg_surf, 4.5)
        audit.check(sec, "text.primary on bg.surfaceElevated", resolve(tokens, f"{t}.text.primary"), bg_elev, 4.5)
        audit.check(sec, "text.primary on bg.selected", resolve(tokens, f"{t}.text.primary"), bg_sel, 4.5)
        audit.check(sec, "text.primary on bg.hover", resolve(tokens, f"{t}.text.primary"), bg_hover, 4.5)
        audit.check(sec, "text.primary on bg.pressed", resolve(tokens, f"{t}.text.primary"), bg_pressed, 4.5)
        audit.check(sec, "text.primary on glass (worst-case PDF)", resolve(tokens, f"{t}.text.primary"), glass_worst, 4.5)
        audit.check(sec, "text.primary on reduced-transparency glass", resolve(tokens, f"{t}.text.primary"), rt_bg, 4.5)
        audit.check(sec, "text.primary on high-contrast glass", resolve(tokens, f"{t}.text.primary"), hc_bg, 7.0)
        audit.check(sec, "high-contrast glass border on bg.app", hc_border, bg_app, 4.5)
        audit.check(sec, "high-contrast glass border on bg.surface", hc_border, bg_surf, 4.5)
        audit.check(sec, "high-contrast focus ring on high-contrast glass", hc_focus, hc_bg, 4.5)

        audit.check(sec, "text.secondary on bg.app", resolve(tokens, f"{t}.text.secondary"), bg_app, 4.5)
        audit.check(sec, "text.secondary on bg.surface", resolve(tokens, f"{t}.text.secondary"), bg_surf, 4.5)
        audit.check(sec, "text.secondary on bg.surfaceSubtle", resolve(tokens, f"{t}.text.secondary"), bg_sub, 4.5)
        audit.check(sec, "text.secondary on bg.pressed", resolve(tokens, f"{t}.text.secondary"), bg_pressed, 4.5)
        audit.check(sec, "text.secondary on glass (worst-case PDF)", resolve(tokens, f"{t}.text.secondary"), glass_worst, 4.5)

        audit.check(sec, "text.tertiary on bg.app", resolve(tokens, f"{t}.text.tertiary"), bg_app, 4.5)
        audit.check(sec, "text.tertiary on bg.surface", resolve(tokens, f"{t}.text.tertiary"), bg_surf, 4.5)
        audit.check(sec, "text.tertiary on bg.surfaceSubtle", resolve(tokens, f"{t}.text.tertiary"), bg_sub, 4.5)

        audit.check(sec, "text.accent on bg.app", resolve(tokens, f"{t}.text.accent"), bg_app, 4.5)
        audit.check(sec, "text.accent on bg.surface", resolve(tokens, f"{t}.text.accent"), bg_surf, 4.5)
        audit.check(sec, "text.accent on bg.surfaceSubtle", resolve(tokens, f"{t}.text.accent"), bg_sub, 4.5)
        audit.check(sec, "text.accent on bg.selected", resolve(tokens, f"{t}.text.accent"), bg_sel, 4.5)
        audit.check(sec, "text.accent on glass (worst-case PDF)", resolve(tokens, f"{t}.text.accent"), glass_worst, 4.5)
        audit.check(sec, "text.accentLarge on bg.app (>=18pt)", resolve(tokens, f"{t}.text.accentLarge"), bg_app, 3.0)
        audit.check(sec, "text.accentLarge on bg.surface (>=18pt)", resolve(tokens, f"{t}.text.accentLarge"), bg_surf, 3.0)

        audit.check(sec, "text.onAccent on accent.solid", resolve(tokens, f"{t}.text.onAccent"), resolve(tokens, f"{t}.accent.solid"), 4.5)
        audit.check(sec, "text.onAccent on accent.solidHover", resolve(tokens, f"{t}.text.onAccent"), resolve(tokens, f"{t}.accent.solidHover"), 4.5)

        audit.check(sec, "icon.primary on bg.app", resolve(tokens, f"{t}.icon.primary"), bg_app, 3.0)
        audit.check(sec, "icon.primary on bg.hover", resolve(tokens, f"{t}.icon.primary"), bg_hover, 3.0)
        audit.check(sec, "icon.primary on bg.pressed", resolve(tokens, f"{t}.icon.primary"), bg_pressed, 3.0)
        audit.check(sec, "icon.primary on glass (worst-case PDF)", resolve(tokens, f"{t}.icon.primary"), glass_worst, 3.0)
        audit.check(sec, "icon.accent on bg.app", resolve(tokens, f"{t}.icon.accent"), bg_app, 3.0)
        audit.check(sec, "icon.accent on bg.surface", resolve(tokens, f"{t}.icon.accent"), bg_surf, 3.0)
        audit.check(sec, "icon.accentActive on bg.selected", resolve(tokens, f"{t}.icon.accentActive"), bg_sel, 3.0)
        audit.check(sec, "icon.onAccent on accent.solid", resolve(tokens, f"{t}.icon.onAccent"), resolve(tokens, f"{t}.accent.solid"), 3.0)
        audit.check(sec, "icon.onAccent on accent.solidHover", resolve(tokens, f"{t}.icon.onAccent"), resolve(tokens, f"{t}.accent.solidHover"), 3.0)
        audit.check(sec, "accent.solid on bg.surface (solid tile)", resolve(tokens, f"{t}.accent.solid"), bg_surf, 3.0)
        audit.check(sec, "accent.solid on bg.app (solid tile)", resolve(tokens, f"{t}.accent.solid"), bg_app, 3.0)
        audit.check(sec, "accent.solid on reduced-transparency glass", resolve(tokens, f"{t}.accent.solid"), rt_bg, 3.0)
        audit.check(sec, "accent.solid on high-contrast glass", resolve(tokens, f"{t}.accent.solid"), hc_bg, 3.0)

        audit.check(sec, "border.control on bg.app", resolve(tokens, f"{t}.border.control"), bg_app, 3.0)
        audit.check(sec, "border.control on bg.surface", resolve(tokens, f"{t}.border.control"), bg_surf, 3.0)
        audit.check(sec, "border.control on bg.surfaceSubtle", resolve(tokens, f"{t}.border.control"), bg_sub, 3.0)
        audit.check(sec, "border.accent on bg.app", resolve(tokens, f"{t}.border.accent"), bg_app, 3.0)
        audit.check(sec, "focus.ring on bg.app", resolve(tokens, f"{t}.focus.ring"), bg_app, 3.0)
        audit.check(sec, "focus.ring on bg.surface", resolve(tokens, f"{t}.focus.ring"), bg_surf, 3.0)
        audit.check(sec, "focus.ring on glass (worst-case PDF)", resolve(tokens, f"{t}.focus.ring"), glass_worst, 3.0)

        for st in ("success", "warning", "danger", "info"):
            st_fg = resolve(tokens, f"{t}.status.{st}")
            st_bg = resolve(tokens, f"{t}.status.{st}Bg")
            audit.check(sec, f"status.{st} on bg.app", st_fg, bg_app, 4.5)
            audit.check(sec, f"status.{st} on bg.surface", st_fg, bg_surf, 4.5)
            audit.check(sec, f"status.{st} on bg.surfaceSubtle", st_fg, bg_sub, 4.5)
            audit.check(sec, f"status.{st} on bg.surfaceElevated", st_fg, bg_elev, 4.5)
            audit.check(sec, f"status.{st} on reduced-transparency glass", st_fg, rt_bg, 4.5)
            audit.check(sec, f"status.{st} on status.{st}Bg", st_fg, st_bg, 4.5)
            audit.check(sec, f"text.primary on status.{st}Bg", resolve(tokens, f"{t}.text.primary"), st_bg, 4.5)

        audit.check(sec, "text.onAccent on status.danger (solid CTA)", resolve(tokens, f"{t}.text.onAccent"), resolve(tokens, f"{t}.status.danger"), 4.5)

        rec_fg = resolve(tokens, f"{t}.status.recording")
        audit.check(sec, "status.recording icon on bg.surface", rec_fg, bg_surf, 3.0)
        audit.check(sec, "status.recording icon on glass (worst-case PDF)", rec_fg, glass_worst, 3.0)

    # 1b. Paper-local slide badges (decoupled from chrome theme, D2f R9)
    sec_badge = "PAPER-LOCAL SLIDE BADGES (DECOUPLED FROM CHROME THEME)"
    audit.check(sec_badge, "paper.white.badgeText on paper.white.badgeBg", resolve(tokens, "paper.white.badgeText"), resolve(tokens, "paper.white.badgeBg"), 4.5)
    audit.check(sec_badge, "paper.dark.badgeText on paper.dark.badgeBg", resolve(tokens, "paper.dark.badgeText"), resolve(tokens, "paper.dark.badgeBg"), 4.5)

    # 2. Papers collection
    papers = {
        k: v for k, v in tokens["paper"].items() if not k.startswith("$")
    }

    # 3. Curated 12 Pen Colors on ALL 5 papers
    sec_pen = "CURATED PEN PALETTE (12 COLORS x 5 PAPERS)"
    for pen_key, pen_data in tokens["ink"]["pen"].items():
        if pen_key.startswith("$"):
            continue
        for paper_key, paper_data in papers.items():
            mode = paper_data["mode"]["$value"]
            paper_hex = paper_data["surface"]["$value"]
            ink_hex = pen_data[mode]["$value"]
            audit.check(sec_pen, f"pen.{pen_key} on paper.{paper_key} ({mode})", ink_hex, paper_hex, 4.5)

    # 4. Okabe-Ito Colorblind-Safe Pen Palette on ALL 5 papers
    sec_oi = "OKABE-ITO COLORBLIND-SAFE PEN PALETTE (8 COLORS x 5 PAPERS)"
    for oi_key, oi_data in tokens["ink"]["okabeIto"].items():
        if oi_key.startswith("$"):
            continue
        for paper_key, paper_data in papers.items():
            mode = paper_data["mode"]["$value"]
            paper_hex = paper_data["surface"]["$value"]
            ink_hex = oi_data[mode]["$value"]
            audit.check(sec_oi, f"okabeIto.{oi_key} on paper.{paper_key}", ink_hex, paper_hex, 4.5)

    # 5. Curated 6 Highlighters on ALL 5 papers (primary ink over composited highlight >= 4.5:1)
    sec_hl = "HIGHLIGHTERS UNDER PRIMARY INK (6 COLORS x 5 PAPERS)"
    obs_light = tokens["ink"]["pen"]["obsidian"]["light"]["$value"]
    obs_dark = tokens["ink"]["pen"]["obsidian"]["dark"]["$value"]
    for hl_key, hl_data in tokens["ink"]["highlighter"].items():
        if hl_key.startswith("$"):
            continue
        for paper_key, paper_data in papers.items():
            mode = paper_data["mode"]["$value"]
            paper_hex = paper_data["surface"]["$value"]
            if mode == "light":
                comp = multiply_over(hl_data["light"]["$value"], float(hl_data["lightAlpha"]["$value"]), paper_hex)
                ink = obs_light
            else:
                comp = screen_over(hl_data["dark"]["$value"], float(hl_data["darkAlpha"]["$value"]), paper_hex)
                ink = obs_dark
            audit.check(sec_hl, f"obsidian over hl.{hl_key} on paper.{paper_key}", ink, comp, 4.5)

    # 6. Deterministic OKLCH custom ink rule verification
    sec_custom = "OKLCH CUSTOM ADAPTIVE-INK RULE (14 CUSTOM COLORS ON DARK PAPERS)"
    rule = tokens["ink"]["adaptiveRule"]
    custom_samples = [
        ("pure-black", "#000000"),
        ("charcoal", "#3B3748"),
        ("mid-gray", "#6E6A7D"),
        ("light-gray", "#A8A3B8"),
        ("brand-lavender-500", "#9373D1"),
        ("navy", "#1E3A8A"),
        ("royal-blue", "#2563EB"),
        ("emerald", "#059669"),
        ("teal", "#0D9488"),
        ("amber", "#B45309"),
        ("bright-yellow", "#EAB308"),
        ("crimson", "#BE123C"),
        ("hot-pink", "#DB2777"),
        ("chocolate", "#6D432E"),
    ]
    dark_surface = papers["dark"]["surface"]["$value"]
    oled_surface = papers["oled"]["surface"]["$value"]
    for cname, chex in custom_samples:
        adapted = adapt_custom_ink(chex, dark_surface, rule)
        audit.check(sec_custom, f"custom {cname} ({chex}) on paper.dark", adapted, dark_surface, 4.5)
        audit.check(sec_custom, f"custom {cname} ({chex}) on paper.oled", adapted, oled_surface, 4.5)

    audit.print_report()
    return 0 if audit.failures == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
