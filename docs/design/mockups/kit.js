/*
 * NotEnoughNotes D2 Mockup Runtime & Icon Sprite (kit.js)
 * =======================================================
 * Self-contained, zero-network helper for D2 HTML mockups:
 *   1. Injects inline SVG sprite: 119 verified Lucide v1.88.0 (ISC)
 *      icons (#ic-*) + 8 original custom glyphs (#cg-*).
 *   2. Reads URL query parameters (?theme, ?state, ?dock, ?hand, ?paper, ?tinted)
 *      and applies data-* attributes before paint.
 *   3. Provides lightweight interactive state/theme toggles for live previewing.
 */
(function () {
  "use strict";

  var SPRITE_HTML = "<svg xmlns=\"http://www.w3.org/2000/svg\" style=\"display:none\" aria-hidden=\"true\"><defs><symbol id=\"ic-pencil\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z\"/><path d=\"m15 5 4 4\"/></symbol><symbol id=\"ic-pen\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z\"/></symbol><symbol id=\"ic-highlighter\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"m9 11-6 6v3h9l3-3\"/><path d=\"m22 12-4.6 4.6a2 2 0 0 1-2.8 0l-5.2-5.2a2 2 0 0 1 0-2.8L14 4\"/></symbol><symbol id=\"ic-eraser\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M21 21H8a2 2 0 0 1-1.42-.587l-3.994-3.999a2 2 0 0 1 0-2.828l10-10a2 2 0 0 1 2.829 0l5.999 6a2 2 0 0 1 0 2.828L12.834 21\"/><path d=\"m5.082 11.09 8.828 8.828\"/></symbol><symbol id=\"ic-lasso\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M3.704 14.467a10 8 0 1 1 3.115 2.375\"/><path d=\"M7 22a5 5 0 0 1-2-3.994\"/><circle cx=\"5\" cy=\"16\" r=\"2\"/></symbol><symbol id=\"ic-lasso-select\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M7 22a5 5 0 0 1-2-4\"/><path d=\"M7 16.93c.96.43 1.96.74 2.99.91\"/><path d=\"M3.34 14A6.8 6.8 0 0 1 2 10c0-4.42 4.48-8 10-8s10 3.58 10 8a7.2 7.2 0 0 1-.33 2\"/><path d=\"M5 18a2 2 0 1 0 0-4 2 2 0 0 0 0 4\"/><path d=\"M14.33 22h-.09a.35.35 0 0 1-.24-.32v-10a.34.34 0 0 1 .33-.34c.08 0 .15.03.21.08l7.34 6a.33.33 0 0 1-.21.59h-4.49l-2.57 3.85a.35.35 0 0 1-.28.14\"/></symbol><symbol id=\"ic-shapes\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M8.3 10a.7.7 0 0 1-.626-1.079L11.4 3a.7.7 0 0 1 1.198-.043L16.3 8.9a.7.7 0 0 1-.572 1.1Z\"/><rect x=\"3\" y=\"14\" width=\"7\" height=\"7\" rx=\"1\"/><circle cx=\"17.5\" cy=\"17.5\" r=\"3.5\"/></symbol><symbol id=\"ic-type\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M12 4v16\"/><path d=\"M4 7V5a1 1 0 0 1 1-1h14a1 1 0 0 1 1 1v2\"/><path d=\"M9 20h6\"/></symbol><symbol id=\"ic-ruler\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M21.3 15.3a2.4 2.4 0 0 1 0 3.4l-2.6 2.6a2.4 2.4 0 0 1-3.4 0L2.7 8.7a2.41 2.41 0 0 1 0-3.4l2.6-2.6a2.41 2.41 0 0 1 3.4 0Z\"/><path d=\"m14.5 12.5 2-2\"/><path d=\"m11.5 9.5 2-2\"/><path d=\"m8.5 6.5 2-2\"/><path d=\"m17.5 15.5 2-2\"/></symbol><symbol id=\"ic-hand\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M18 11V6a2 2 0 0 0-2-2 2 2 0 0 0-2 2\"/><path d=\"M14 10V4a2 2 0 0 0-2-2 2 2 0 0 0-2 2v2\"/><path d=\"M10 10.5V6a2 2 0 0 0-2-2 2 2 0 0 0-2 2v8\"/><path d=\"M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-5.99-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15\"/></symbol><symbol id=\"ic-image-plus\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M16 5h6\"/><path d=\"M19 2v6\"/><path d=\"M21 11.5V19a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h7.5\"/><path d=\"m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21\"/><circle cx=\"9\" cy=\"9\" r=\"2\"/></symbol><symbol id=\"ic-camera\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M13.997 4a2 2 0 0 1 1.76 1.05l.486.9A2 2 0 0 0 18.003 7H20a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2h1.997a2 2 0 0 0 1.759-1.048l.489-.904A2 2 0 0 1 10.004 4z\"/><circle cx=\"12\" cy=\"13\" r=\"3\"/></symbol><symbol id=\"ic-pipette\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"m12 9-8.414 8.414A2 2 0 0 0 3 18.828v1.344a2 2 0 0 1-.586 1.414A2 2 0 0 1 3.828 21h1.344a2 2 0 0 0 1.414-.586L15 12\"/><path d=\"m18 9 .4.4a1 1 0 1 1-3 3l-3.8-3.8a1 1 0 1 1 3-3l.4.4 3.4-3.4a1 1 0 1 1 3 3z\"/><path d=\"m2 22 .414-.414\"/></symbol><symbol id=\"ic-palette\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M12 22a1 1 0 0 1 0-20 10 9 0 0 1 10 9 5 5 0 0 1-5 5h-2.25a1.75 1.75 0 0 0-1.4 2.8l.3.4a1.75 1.75 0 0 1-1.4 2.8z\"/><circle cx=\"13.5\" cy=\"6.5\" r=\".5\" fill=\"currentColor\"/><circle cx=\"17.5\" cy=\"10.5\" r=\".5\" fill=\"currentColor\"/><circle cx=\"6.5\" cy=\"12.5\" r=\".5\" fill=\"currentColor\"/><circle cx=\"8.5\" cy=\"7.5\" r=\".5\" fill=\"currentColor\"/></symbol><symbol id=\"ic-sparkles\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M11.017 2.814a1 1 0 0 1 1.966 0l1.051 5.558a2 2 0 0 0 1.594 1.594l5.558 1.051a1 1 0 0 1 0 1.966l-5.558 1.051a2 2 0 0 0-1.594 1.594l-1.051 5.558a1 1 0 0 1-1.966 0l-1.051-5.558a2 2 0 0 0-1.594-1.594l-5.558-1.051a1 1 0 0 1 0-1.966l5.558-1.051a2 2 0 0 0 1.594-1.594z\"/><path d=\"M20 2v4\"/><path d=\"M22 4h-4\"/><circle cx=\"4\" cy=\"20\" r=\"2\"/></symbol><symbol id=\"ic-zoom-in\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><circle cx=\"11\" cy=\"11\" r=\"8\"/><line x1=\"21\" x2=\"16.65\" y1=\"21\" y2=\"16.65\"/><line x1=\"11\" x2=\"11\" y1=\"8\" y2=\"14\"/><line x1=\"8\" x2=\"14\" y1=\"11\" y2=\"11\"/></symbol><symbol id=\"ic-zoom-out\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><circle cx=\"11\" cy=\"11\" r=\"8\"/><line x1=\"21\" x2=\"16.65\" y1=\"21\" y2=\"16.65\"/><line x1=\"8\" x2=\"14\" y1=\"11\" y2=\"11\"/></symbol><symbol id=\"ic-undo-2\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M9 14 4 9l5-5\"/><path d=\"M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5 5.5 5.5 0 0 1-5.5 5.5H11\"/></symbol><symbol id=\"ic-redo-2\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"m15 14 5-5-5-5\"/><path d=\"M20 9H9.5A5.5 5.5 0 0 0 4 14.5 5.5 5.5 0 0 0 9.5 20H13\"/></symbol><symbol id=\"ic-copy\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><rect width=\"14\" height=\"14\" x=\"8\" y=\"8\" rx=\"2\" ry=\"2\"/><path d=\"M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2\"/></symbol><symbol id=\"ic-clipboard-paste\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M12 14h8\"/><path d=\"M16 4h2a2 2 0 0 1 2 2v2.37\"/><path d=\"m17 17 3-3-3-3\"/><path d=\"M8 4H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-.37\"/><rect x=\"8\" y=\"2\" width=\"8\" height=\"4\" rx=\"1\"/></symbol><symbol id=\"ic-scissors\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><circle cx=\"6\" cy=\"6\" r=\"3\"/><path d=\"M8.12 8.12 12 12\"/><path d=\"M20 4 8.12 15.88\"/><circle cx=\"6\" cy=\"18\" r=\"3\"/><path d=\"M14.8 14.8 20 20\"/></symbol><symbol id=\"ic-trash\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M10 11v6\"/><path d=\"M14 11v6\"/><path d=\"M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6\"/><path d=\"M3 6h18\"/><path d=\"M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2\"/></symbol><symbol id=\"ic-rotate-cw\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8\"/><path d=\"M21 3v5h-5\"/></symbol><symbol id=\"ic-rotate-ccw\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8\"/><path d=\"M3 3v5h5\"/></symbol><symbol id=\"ic-layers\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83z\"/><path d=\"M2 12a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 12\"/><path d=\"M2 17a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 17\"/></symbol><symbol id=\"ic-lock\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><rect width=\"18\" height=\"11\" x=\"3\" y=\"11\" rx=\"2\" ry=\"2\"/><path d=\"M7 11V7a5 5 0 0 1 10 0v4\"/></symbol><symbol id=\"ic-lock-open\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><rect width=\"18\" height=\"11\" x=\"3\" y=\"11\" rx=\"2\" ry=\"2\"/><path d=\"M7 11V7a5 5 0 0 1 9.9-1\"/></symbol><symbol id=\"ic-pin\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M12 17v5\"/><path d=\"M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z\"/></symbol><symbol id=\"ic-crop\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M6 2v14a2 2 0 0 0 2 2h14\"/><path d=\"M18 22V8a2 2 0 0 0-2-2H2\"/></symbol><symbol id=\"ic-arrow-left-right\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M8 3 4 7l4 4\"/><path d=\"M4 7h16\"/><path d=\"m16 21 4-4-4-4\"/><path d=\"M20 17H4\"/></symbol><symbol id=\"ic-arrow-up\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"m5 12 7-7 7 7\"/><path d=\"M12 19V5\"/></symbol><symbol id=\"ic-arrow-down\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M12 5v14\"/><path d=\"m19 12-7 7-7-7\"/></symbol><symbol id=\"ic-move\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M12 2v20\"/><path d=\"m15 19-3 3-3-3\"/><path d=\"m19 9 3 3-3 3\"/><path d=\"M2 12h20\"/><path d=\"m5 9-3 3 3 3\"/><path d=\"m9 5 3-3 3 3\"/></symbol><symbol id=\"ic-bold\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M6 12h9a4 4 0 0 1 0 8H7a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h7a4 4 0 0 1 0 8\"/></symbol><symbol id=\"ic-italic\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><line x1=\"19\" x2=\"10\" y1=\"4\" y2=\"4\"/><line x1=\"14\" x2=\"5\" y1=\"20\" y2=\"20\"/><line x1=\"15\" x2=\"9\" y1=\"4\" y2=\"20\"/></symbol><symbol id=\"ic-underline\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M6 4v6a6 6 0 0 0 12 0V4\"/><line x1=\"4\" x2=\"20\" y1=\"20\" y2=\"20\"/></symbol><symbol id=\"ic-strikethrough\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M16 4H9a3 3 0 0 0-2.83 4\"/><path d=\"M14 12a4 4 0 0 1 0 8H6\"/><line x1=\"4\" x2=\"20\" y1=\"12\" y2=\"12\"/></symbol><symbol id=\"ic-list\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M3 5h.01\"/><path d=\"M3 12h.01\"/><path d=\"M3 19h.01\"/><path d=\"M8 5h13\"/><path d=\"M8 12h13\"/><path d=\"M8 19h13\"/></symbol><symbol id=\"ic-list-checks\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M13 5h8\"/><path d=\"M13 12h8\"/><path d=\"M13 19h8\"/><path d=\"m3 17 2 2 4-4\"/><path d=\"m3 7 2 2 4-4\"/></symbol><symbol id=\"ic-heading-1\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M4 12h8\"/><path d=\"M4 18V6\"/><path d=\"M12 18V6\"/><path d=\"m17 12 3-2v8\"/></symbol><symbol id=\"ic-heading-2\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M4 12h8\"/><path d=\"M4 18V6\"/><path d=\"M12 18V6\"/><path d=\"M21 18h-4c0-4 4-3 4-6 0-1.5-2-2.5-4-1\"/></symbol><symbol id=\"ic-align-left\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M21 5H3\"/><path d=\"M15 12H3\"/><path d=\"M17 19H3\"/></symbol><symbol id=\"ic-align-center\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M21 5H3\"/><path d=\"M17 12H7\"/><path d=\"M19 19H5\"/></symbol><symbol id=\"ic-mic\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M12 19v3\"/><path d=\"M19 10v2a7 7 0 0 1-14 0v-2\"/><rect x=\"9\" y=\"2\" width=\"6\" height=\"13\" rx=\"3\"/></symbol><symbol id=\"ic-mic-off\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M12 19v3\"/><path d=\"M15 9.34V5a3 3 0 0 0-5.68-1.33\"/><path d=\"M16.95 16.95A7 7 0 0 1 5 12v-2\"/><path d=\"M18.89 13.23A7 7 0 0 0 19 12v-2\"/><path d=\"m2 2 20 20\"/><path d=\"M9 9v3a3 3 0 0 0 5.12 2.12\"/></symbol><symbol id=\"ic-play\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M5 5a2 2 0 0 1 3.008-1.728l11.997 6.998a2 2 0 0 1 .003 3.458l-12 7A2 2 0 0 1 5 19z\"/></symbol><symbol id=\"ic-pause\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><rect x=\"14\" y=\"3\" width=\"5\" height=\"18\" rx=\"1\"/><rect x=\"5\" y=\"3\" width=\"5\" height=\"18\" rx=\"1\"/></symbol><symbol id=\"ic-square\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><rect width=\"18\" height=\"18\" x=\"3\" y=\"3\" rx=\"2\"/></symbol><symbol id=\"ic-audio-lines\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M2 10v3\"/><path d=\"M6 6v11\"/><path d=\"M10 3v18\"/><path d=\"M14 8v7\"/><path d=\"M18 5v13\"/><path d=\"M22 10v3\"/></symbol><symbol id=\"ic-skip-back\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M17.971 4.285A2 2 0 0 1 21 6v12a2 2 0 0 1-3.029 1.715l-9.997-5.998a2 2 0 0 1-.003-3.432z\"/><path d=\"M3 20V4\"/></symbol><symbol id=\"ic-skip-forward\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M21 4v16\"/><path d=\"M6.029 4.285A2 2 0 0 0 3 6v12a2 2 0 0 0 3.029 1.715l9.997-5.998a2 2 0 0 0 .003-3.432z\"/></symbol><symbol id=\"ic-share\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M12 2v13\"/><path d=\"m16 6-4-4-4 4\"/><path d=\"M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8\"/></symbol><symbol id=\"ic-download\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M12 15V3\"/><path d=\"M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4\"/><path d=\"m7 10 5 5 5-5\"/></symbol><symbol id=\"ic-upload\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M12 3v12\"/><path d=\"m17 8-5-5-5 5\"/><path d=\"M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4\"/></symbol><symbol id=\"ic-file-plus\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z\"/><path d=\"M14 2v5a1 1 0 0 0 1 1h5\"/><path d=\"M9 15h6\"/><path d=\"M12 18v-6\"/></symbol><symbol id=\"ic-file-text\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z\"/><path d=\"M14 2v5a1 1 0 0 0 1 1h5\"/><path d=\"M10 9H8\"/><path d=\"M16 13H8\"/><path d=\"M16 17H8\"/></symbol><symbol id=\"ic-file-search\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z\"/><path d=\"M14 2v5a1 1 0 0 0 1 1h5\"/><circle cx=\"11.5\" cy=\"14.5\" r=\"2.5\"/><path d=\"M13.3 16.3 15 18\"/></symbol><symbol id=\"ic-printer\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2\"/><path d=\"M6 9V3a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v6\"/><rect x=\"6\" y=\"14\" width=\"12\" height=\"8\" rx=\"1\"/></symbol><symbol id=\"ic-bookmark\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M17 3a2 2 0 0 1 2 2v15a1 1 0 0 1-1.496.868l-4.512-2.578a2 2 0 0 0-1.984 0l-4.512 2.578A1 1 0 0 1 5 20V5a2 2 0 0 1 2-2z\"/></symbol><symbol id=\"ic-bookmark-check\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M17 3a2 2 0 0 1 2 2v15a1 1 0 0 1-1.496.868l-4.512-2.578a2 2 0 0 0-1.984 0l-4.512 2.578A1 1 0 0 1 5 20V5a2 2 0 0 1 2-2z\"/><path d=\"m9 10 2 2 4-4\"/></symbol><symbol id=\"ic-link\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"m11 6 1.5-1.5a5 5 0 0 1 8.415 3.51A5 5 0 0 1 19.5 11.5L18 13\"/><path d=\"m13 18-1.5 1.5a5 5 0 0 1-8.415-3.51A5 5 0 0 1 4.5 12.5L6 11\"/><path d=\"m9 15 6-6\"/></symbol><symbol id=\"ic-external-link\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M15 3h6v6\"/><path d=\"M10 14 21 3\"/><path d=\"M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6\"/></symbol><symbol id=\"ic-eye\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0\"/><circle cx=\"12\" cy=\"12\" r=\"3\"/></symbol><symbol id=\"ic-eye-off\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M10.733 5.076a10.744 10.744 0 0 1 11.205 6.575 1 1 0 0 1 0 .696 10.8 10.8 0 0 1-1.444 2.49\"/><path d=\"M14.084 14.158a3 3 0 0 1-4.242-4.242\"/><path d=\"M17.479 17.499a10.75 10.75 0 0 1-15.417-5.151 1 1 0 0 1 0-.696 10.75 10.75 0 0 1 4.446-5.143\"/><path d=\"m2 2 20 20\"/></symbol><symbol id=\"ic-folder\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z\"/></symbol><symbol id=\"ic-folder-plus\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M12 10v6\"/><path d=\"M9 13h6\"/><path d=\"M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z\"/></symbol><symbol id=\"ic-folder-open\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"m6 14 1.5-2.9A2 2 0 0 1 9.24 10H20a2 2 0 0 1 1.94 2.5l-1.54 6a2 2 0 0 1-1.95 1.5H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H18a2 2 0 0 1 2 2v2\"/></symbol><symbol id=\"ic-notebook\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M2 6h4\"/><path d=\"M2 10h4\"/><path d=\"M2 14h4\"/><path d=\"M2 18h4\"/><rect width=\"16\" height=\"20\" x=\"4\" y=\"2\" rx=\"2\"/><path d=\"M16 2v20\"/></symbol><symbol id=\"ic-notebook-pen\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M13.4 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7.4\"/><path d=\"M2 6h4\"/><path d=\"M2 10h4\"/><path d=\"M2 14h4\"/><path d=\"M2 18h4\"/><path d=\"M21.378 5.626a1 1 0 1 0-3.004-3.004l-5.01 5.012a2 2 0 0 0-.506.854l-.837 2.87a.5.5 0 0 0 .62.62l2.87-.837a2 2 0 0 0 .854-.506z\"/></symbol><symbol id=\"ic-book-open\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M12 5v16\"/><path d=\"M20.001 19A2 2 0 0 0 22 17V5a2 2 0 0 0-1.999-2L16 3.002A5 5 0 0 0 12 5a5 5 0 0 0-4-2H4a2 2 0 0 0-2 2v12a2 2 0 0 0 1.999 2H8a5 5 0 0 1 4 2 5 5 0 0 1 4-2z\"/></symbol><symbol id=\"ic-panel-left\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><rect width=\"18\" height=\"18\" x=\"3\" y=\"3\" rx=\"2\"/><path d=\"M9 3v18\"/></symbol><symbol id=\"ic-panel-left-close\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><rect width=\"18\" height=\"18\" x=\"3\" y=\"3\" rx=\"2\"/><path d=\"M9 3v18\"/><path d=\"m16 15-3-3 3-3\"/></symbol><symbol id=\"ic-panel-right\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><rect width=\"18\" height=\"18\" x=\"3\" y=\"3\" rx=\"2\"/><path d=\"M15 3v18\"/></symbol><symbol id=\"ic-columns-2\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><rect width=\"18\" height=\"18\" x=\"3\" y=\"3\" rx=\"2\"/><path d=\"M12 3v18\"/></symbol><symbol id=\"ic-dock\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M2 8h20\"/><rect width=\"20\" height=\"16\" x=\"2\" y=\"4\" rx=\"2\"/><path d=\"M6 16h12\"/></symbol><symbol id=\"ic-layout-grid\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><rect width=\"7\" height=\"7\" x=\"3\" y=\"3\" rx=\"1\"/><rect width=\"7\" height=\"7\" x=\"14\" y=\"3\" rx=\"1\"/><rect width=\"7\" height=\"7\" x=\"14\" y=\"14\" rx=\"1\"/><rect width=\"7\" height=\"7\" x=\"3\" y=\"14\" rx=\"1\"/></symbol><symbol id=\"ic-search\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"m21 21-4.34-4.34\"/><circle cx=\"11\" cy=\"11\" r=\"8\"/></symbol><symbol id=\"ic-sliders-horizontal\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M10 5H3\"/><path d=\"M12 19H3\"/><path d=\"M14 3v4\"/><path d=\"M16 17v4\"/><path d=\"M21 12h-9\"/><path d=\"M21 19h-5\"/><path d=\"M21 5h-7\"/><path d=\"M8 10v4\"/><path d=\"M8 12H3\"/></symbol><symbol id=\"ic-list-filter\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M2 5h20\"/><path d=\"M6 12h12\"/><path d=\"M9 19h6\"/></symbol><symbol id=\"ic-arrow-up-down\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"m21 16-4 4-4-4\"/><path d=\"M17 20V4\"/><path d=\"m3 8 4-4 4 4\"/><path d=\"M7 4v16\"/></symbol><symbol id=\"ic-tag\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M12.586 2.586A2 2 0 0 0 11.172 2H4a2 2 0 0 0-2 2v7.172a2 2 0 0 0 .586 1.414l8.704 8.704a2.426 2.426 0 0 0 3.42 0l6.58-6.58a2.426 2.426 0 0 0 0-3.42z\"/><circle cx=\"7.5\" cy=\"7.5\" r=\".5\" fill=\"currentColor\"/></symbol><symbol id=\"ic-tags\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M13.172 2a2 2 0 0 1 1.414.586l6.71 6.71a2.4 2.4 0 0 1 0 3.408l-4.592 4.592a2.4 2.4 0 0 1-3.408 0l-6.71-6.71A2 2 0 0 1 6 9.172V3a1 1 0 0 1 1-1z\"/><path d=\"M2 7v6.172a2 2 0 0 0 .586 1.414l6.71 6.71a2.4 2.4 0 0 0 3.191.193\"/><circle cx=\"10.5\" cy=\"6.5\" r=\".5\" fill=\"currentColor\"/></symbol><symbol id=\"ic-star\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M11.525 2.295a.53.53 0 0 1 .95 0l2.31 4.679a2.12 2.12 0 0 0 1.595 1.16l5.166.756a.53.53 0 0 1 .294.904l-3.736 3.638a2.12 2.12 0 0 0-.611 1.878l.882 5.14a.53.53 0 0 1-.771.56l-4.618-2.428a2.12 2.12 0 0 0-1.973 0L6.396 21.01a.53.53 0 0 1-.77-.56l.881-5.139a2.12 2.12 0 0 0-.611-1.879L2.16 9.795a.53.53 0 0 1 .294-.906l5.165-.755a2.12 2.12 0 0 0 1.597-1.16z\"/></symbol><symbol id=\"ic-clock\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><circle cx=\"12\" cy=\"12\" r=\"10\"/><path d=\"M12 6v6l4 2\"/></symbol><symbol id=\"ic-chevron-left\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"m15 18-6-6 6-6\"/></symbol><symbol id=\"ic-chevron-right\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"m9 18 6-6-6-6\"/></symbol><symbol id=\"ic-chevron-down\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"m6 9 6 6 6-6\"/></symbol><symbol id=\"ic-chevron-up\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"m18 15-6-6-6 6\"/></symbol><symbol id=\"ic-ellipsis\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><circle cx=\"12\" cy=\"12\" r=\"1\"/><circle cx=\"19\" cy=\"12\" r=\"1\"/><circle cx=\"5\" cy=\"12\" r=\"1\"/></symbol><symbol id=\"ic-ellipsis-vertical\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><circle cx=\"12\" cy=\"12\" r=\"1\"/><circle cx=\"12\" cy=\"5\" r=\"1\"/><circle cx=\"12\" cy=\"19\" r=\"1\"/></symbol><symbol id=\"ic-plus\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M5 12h14\"/><path d=\"M12 5v14\"/></symbol><symbol id=\"ic-minus\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M5 12h14\"/></symbol><symbol id=\"ic-x\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M18 6 6 18\"/><path d=\"m6 6 12 12\"/></symbol><symbol id=\"ic-check\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M20 6 9 17l-5-5\"/></symbol><symbol id=\"ic-grip-vertical\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><circle cx=\"9\" cy=\"12\" r=\"1\"/><circle cx=\"9\" cy=\"5\" r=\"1\"/><circle cx=\"9\" cy=\"19\" r=\"1\"/><circle cx=\"15\" cy=\"12\" r=\"1\"/><circle cx=\"15\" cy=\"5\" r=\"1\"/><circle cx=\"15\" cy=\"19\" r=\"1\"/></symbol><symbol id=\"ic-grip-horizontal\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><circle cx=\"12\" cy=\"9\" r=\"1\"/><circle cx=\"19\" cy=\"9\" r=\"1\"/><circle cx=\"5\" cy=\"9\" r=\"1\"/><circle cx=\"12\" cy=\"15\" r=\"1\"/><circle cx=\"19\" cy=\"15\" r=\"1\"/><circle cx=\"5\" cy=\"15\" r=\"1\"/></symbol><symbol id=\"ic-cloud-check\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"m17 15-5.5 5.5L9 18\"/><path d=\"M5.516 16.07A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 3.501 7.327\"/></symbol><symbol id=\"ic-refresh-cw\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8\"/><path d=\"M21 3v5h-5\"/><path d=\"M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16\"/><path d=\"M8 16H3v5\"/></symbol><symbol id=\"ic-cloud-off\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M10.94 5.274A7 7 0 0 1 15.71 10h1.79a4.5 4.5 0 0 1 4.222 6.057\"/><path d=\"M18.796 18.81A4.5 4.5 0 0 1 17.5 19H9A7 7 0 0 1 5.79 5.78\"/><path d=\"m2 2 20 20\"/></symbol><symbol id=\"ic-cloud-exclamation-point\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M12 12v4\"/><path d=\"M12 20h.01\"/><path d=\"M8.128 16.949A7 7 0 1 1 15.71 8h1.79a1 1 0 0 1 0 9h-1.642\"/></symbol><symbol id=\"ic-cloud-backup\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M21 15.251A4.5 4.5 0 0 0 17.5 8h-1.79A7 7 0 1 0 3 13.607\"/><path d=\"M7 11v4h4\"/><path d=\"M8 19a5 5 0 0 0 9-3 4.5 4.5 0 0 0-4.5-4.5 4.82 4.82 0 0 0-3.41 1.41L7 15\"/></symbol><symbol id=\"ic-rotate-ccw-clock\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8\"/><path d=\"M3 3v5h5\"/><path d=\"M12 7v5l4 2\"/></symbol><symbol id=\"ic-circle-check\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><circle cx=\"12\" cy=\"12\" r=\"10\"/><path d=\"m16 9-5.5 5.5L8 12\"/></symbol><symbol id=\"ic-triangle-exclamation-point\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3\"/><path d=\"M12 9v4\"/><path d=\"M12 17h.01\"/></symbol><symbol id=\"ic-circle-exclamation-point\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><circle cx=\"12\" cy=\"12\" r=\"10\"/><line x1=\"12\" x2=\"12\" y1=\"8\" y2=\"12\"/><line x1=\"12\" x2=\"12.01\" y1=\"16\" y2=\"16\"/></symbol><symbol id=\"ic-info\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><circle cx=\"12\" cy=\"12\" r=\"10\"/><path d=\"M12 16v-4\"/><path d=\"M12 8h.01\"/></symbol><symbol id=\"ic-circle-question-mark\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><circle cx=\"12\" cy=\"12\" r=\"10\"/><path d=\"M9 9.5a3 2.5 0 0 1 6 0c0 2-2 2-3 3.5\"/><path d=\"M12 17h.01\"/></symbol><symbol id=\"ic-keyboard\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M10 8h.01\"/><path d=\"M12 12h.01\"/><path d=\"M14 8h.01\"/><path d=\"M16 12h.01\"/><path d=\"M18 8h.01\"/><path d=\"M6 8h.01\"/><path d=\"M7 16h10\"/><path d=\"M8 12h.01\"/><rect width=\"20\" height=\"16\" x=\"2\" y=\"4\" rx=\"2\"/></symbol><symbol id=\"ic-settings\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M9.671 4.136a2.34 2.34 0 0 1 4.659 0 2.34 2.34 0 0 0 3.319 1.915 2.34 2.34 0 0 1 2.33 4.033 2.34 2.34 0 0 0 0 3.831 2.34 2.34 0 0 1-2.33 4.033 2.34 2.34 0 0 0-3.319 1.915 2.34 2.34 0 0 1-4.659 0 2.34 2.34 0 0 0-3.32-1.915 2.34 2.34 0 0 1-2.33-4.033 2.34 2.34 0 0 0 0-3.831A2.34 2.34 0 0 1 6.35 6.051a2.34 2.34 0 0 0 3.319-1.915\"/><circle cx=\"12\" cy=\"12\" r=\"3\"/></symbol><symbol id=\"ic-sun\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><circle cx=\"12\" cy=\"12\" r=\"4\"/><path d=\"M12 2v2\"/><path d=\"M12 20v2\"/><path d=\"m4.93 4.93 1.41 1.41\"/><path d=\"m17.66 17.66 1.41 1.41\"/><path d=\"M2 12h2\"/><path d=\"M20 12h2\"/><path d=\"m6.34 17.66-1.41 1.41\"/><path d=\"m19.07 4.93-1.41 1.41\"/></symbol><symbol id=\"ic-moon\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M20.985 12.486a9 9 0 1 1-9.473-9.472c.405-.022.617.46.402.803a6 6 0 0 0 8.268 8.268c.344-.215.825-.004.803.401\"/></symbol><symbol id=\"ic-monitor\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><rect width=\"20\" height=\"14\" x=\"2\" y=\"3\" rx=\"2\"/><line x1=\"8\" x2=\"16\" y1=\"21\" y2=\"21\"/><line x1=\"12\" x2=\"12\" y1=\"17\" y2=\"21\"/></symbol><symbol id=\"ic-contrast\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><circle cx=\"12\" cy=\"12\" r=\"10\"/><path d=\"M12 18a6 6 0 0 0 0-12z\"/></symbol><symbol id=\"ic-circle-person-arms-spread\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"m15 17-3-3\"/><path d=\"M8 10s2 1 4 1 4-1 4-1\"/><path d=\"m9 17 3-3v-3\"/><circle cx=\"12\" cy=\"12\" r=\"10\"/><circle cx=\"12\" cy=\"7\" r=\".5\" fill=\"currentColor\"/></symbol><symbol id=\"ic-hard-drive\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M10 16h.01\"/><path d=\"M2.212 11.577a2 2 0 0 0-.212.896V18a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-5.527a2 2 0 0 0-.212-.896L18.55 5.11A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z\"/><path d=\"M21.946 12.013H2.054\"/><path d=\"M6 16h.01\"/></symbol><symbol id=\"ic-shield-check\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z\"/><path d=\"m9 12 2 2 4-4\"/></symbol><symbol id=\"ic-file-archive\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M13.659 22H18a2 2 0 0 0 2-2V8a2.4 2.4 0 0 0-.706-1.706l-3.588-3.588A2.4 2.4 0 0 0 14 2H6a2 2 0 0 0-2 2v11.5\"/><path d=\"M14 2v5a1 1 0 0 0 1 1h5\"/><path d=\"M8 12v-1\"/><path d=\"M8 18v-2\"/><path d=\"M8 7V6\"/><circle cx=\"8\" cy=\"20\" r=\"2\"/></symbol><symbol id=\"ic-check-check\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M18 6 7 17l-5-5\"/><path d=\"m22 10-7.5 7.5L13 16\"/></symbol><symbol id=\"cg-calligraphy-nib\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M14.5 3.5 20.5 9.5 11.5 18.5 5.5 12.5 14.5 3.5Z\" /> <path d=\"M5.5 12.5 3.25 18.75 7.25 20.75 11.5 18.5\" /> <path d=\"M11.5 6.5 17.5 12.5\" /> <path d=\"M5.25 19.75 9.5 15.5\" /> <path d=\"M16 20.5h4.5\" /></symbol><symbol id=\"cg-focus-mode\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M3.5 8V5.5a2 2 0 0 1 2-2H8\" /> <path d=\"M16 3.5h2.5a2 2 0 0 1 2 2V8\" /> <path d=\"M20.5 16v2.5a2 2 0 0 1-2 2H16\" /> <path d=\"M8 20.5H5.5a2 2 0 0 1-2-2V16\" /> <rect x=\"7.5\" y=\"7\" width=\"9\" height=\"10\" rx=\"1.75\" /> <path d=\"M10 10.5h4\" /> <path d=\"M10 13.5h2.5\" /></symbol><symbol id=\"cg-fountain-pen\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M12.5 5.5 18.5 11.5\" /> <path d=\"M14.5 3.5a1.5 1.5 0 0 1 2.12 0l3.88 3.88a1.5 1.5 0 0 1 0 2.12l-2 2-6-6 2-2Z\" /> <path d=\"M12.5 5.5 6.8 8.3a2 2 0 0 0-1.02 1.24L3.5 20.5l10.96-2.28a2 2 0 0 0 1.24-1.02l2.8-5.7\" /> <path d=\"M3.5 20.5 10.6 13.4\" /> <circle cx=\"11.75\" cy=\"12.25\" r=\"1.25\" /></symbol><symbol id=\"cg-partial-eraser\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M11.5 15.5 6.8 10.8a1.8 1.8 0 0 1 0-2.55l4.45-4.45a1.8 1.8 0 0 1 2.55 0l4.7 4.7a1.8 1.8 0 0 1 0 2.55L14 15.5h-2.5Z\" /> <path d=\"M9.5 8.5 14.5 13.5\" /> <path d=\"M3 19.5h5\" /> <path d=\"M16 19.5h5\" /> <path d=\"M11 19.5h2\" stroke-dasharray=\"1.5 2\" /></symbol><symbol id=\"cg-pencil-only\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M13.5 3.8a1.7 1.7 0 0 1 2.4 0l1.3 1.3a1.7 1.7 0 0 1 0 2.4L7.7 17 3.5 18.2 4.7 14l8.8-10.2Z\" /> <path d=\"M11.8 5.8 15.2 9.2\" /> <circle cx=\"17.5\" cy=\"17.5\" r=\"3.5\" /> <path d=\"m15 15 5 5\" /></symbol><symbol id=\"cg-stroke-eraser\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M11.5 15.5 6.8 10.8a1.8 1.8 0 0 1 0-2.55l4.45-4.45a1.8 1.8 0 0 1 2.55 0l4.7 4.7a1.8 1.8 0 0 1 0 2.55L14 15.5h-2.5Z\" /> <path d=\"M9.5 8.5 14.5 13.5\" /> <path d=\"M3 19.5c3-2.5 6-2.5 9 0s6 2.5 9 0\" stroke-dasharray=\"2.2 2.4\" /></symbol><symbol id=\"cg-study-tape\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M3 8.5 4.2 7.5 3 6.5h18l-1.2 1 1.2 1-1.2 1 1.2 1-1.2 1 1.2 1-1.2 1 1.2 1-1.2 1 1.2 1H3l1.2-1-1.2-1 1.2-1-1.2-1 1.2-1-1.2-1 1.2-1-1.2-1Z\" /> <path d=\"M8.5 7 6.5 17\" /> <path d=\"M13 7l-2 10\" /> <path d=\"M17.5 7l-2 10\" /></symbol><symbol id=\"cg-zoom-window\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><rect x=\"3\" y=\"3.5\" width=\"8\" height=\"5.5\" rx=\"1.5\" /> <rect x=\"3\" y=\"12.5\" width=\"18\" height=\"8\" rx=\"2\" /> <path d=\"M6.5 17.5h11\" /> <path d=\"M8 16.5c1-1.6 2-1.6 3 0s2 1.6 3 0\" /> <path d=\"M14 6.25h4.5a1.5 1.5 0 0 1 1.5 1.5V9.5\" /> <path d=\"m18 7.75 2 1.75 2-1.75\" /></symbol></defs></svg>";

  function applyParams() {
    var params = new URLSearchParams(window.location.search);
    var root = document.documentElement;
    var theme = params.get("theme");
    if (theme === "dark" || theme === "light") {
      root.setAttribute("data-theme", theme);
    } else if (!root.getAttribute("data-theme")) {
      root.setAttribute("data-theme", "light");
    }

    var state = params.get("state");
    if (state) {
      root.setAttribute("data-state", state);
    }

    var syncState = params.get("sync");
    if (syncState) {
      root.setAttribute("data-sync", syncState);
    } else if (!root.getAttribute("data-sync")) {
      root.setAttribute("data-sync", "synced");
    }

    var dock = params.get("dock");
    if (dock === "top" || dock === "bottom" || dock === "left" || dock === "right") {
      root.setAttribute("data-dock", dock);
    } else if (!root.getAttribute("data-dock")) {
      root.setAttribute("data-dock", "top");
    }

    var hand = params.get("hand");
    if (hand === "left" || hand === "right") {
      root.setAttribute("data-hand", hand);
    } else if (!root.getAttribute("data-hand")) {
      root.setAttribute("data-hand", "right");
    }

    var paper = params.get("paper");
    if (paper) {
      root.setAttribute("data-paper", paper);
    } else if (!root.getAttribute("data-paper")) {
      root.setAttribute("data-paper", root.getAttribute("data-theme") === "dark" ? "dark" : "white");
    }

    if (params.get("reduceTransparency") === "true" || params.get("rt") === "true" || params.get("tinted") === "true") {
      root.setAttribute("data-reduce-transparency", "true");
    }

    if (params.get("contrast") === "more" || params.get("hc") === "true") {
      root.setAttribute("data-contrast", "more");
    }

    if (params.get("penActive") === "true") {
      root.setAttribute("data-pen-active", "true");
    }

    var dir = params.get("dir");
    if (dir === "rtl" || dir === "ltr") {
      root.setAttribute("dir", dir);
    }

    var textScale = params.get("textScale") || params.get("zoom");
    if (textScale) {
      var pct = parseInt(textScale, 10);
      if (pct >= 100 && pct <= 300) {
        root.style.fontSize = pct + "%";
        root.setAttribute("data-text-scale", String(pct));
      }
    }

    var customTitle = params.get("title");
    if (customTitle) {
      root.setAttribute("data-title", customTitle);
    }

    updateWidthAndTextAttrs();
  }

  function computeWidthClass(w) {
    if (w <= 506) return "compact";
    if (w <= 743) return "medium";
    if (w <= 1023) return "regular";
    if (w <= 1365) return "expanded";
    return "wide";
  }

  // Exact mirror of docs/design/toolbar-rows.json (verified 1:1 by gate_d2f_layout.py)
  var TOOLBAR_GEOMETRY = {
    leftInset: 80,
    rightInset: 20,
    compactEdgeInset: 20,
    target: 44,
    undoRedoGap: 8,
    separator: 5,
    verticalSeparator: 7,
    islandChrome: 10,
    compactIslandChrome: 6,
    islandGap: 6,
    titleMin: 64,
    syncChipShortMax: 116,
    syncChipWideMax: 190
  };

  var HORIZONTAL_ROWS = [
    {
      id: "compact-320", layout: "unified", minWidth: 320, maxWidth: 374,
      syncPresentation: "moreBadge", syncLabelStyle: "none",
      left: [], center: ["back", "pen", "eraser", "lasso", "undo", "more"], right: [],
      bottomCorner: ["pagePill"],
      moreItems: ["highlighter", "shapes", "text", "image", "previousTool", "preset1", "preset2", "preset3", "preset4", "redo", "record", "addPage", "pageNavigator", "share", "focus"]
    },
    {
      id: "compact-375", layout: "unified", minWidth: 375, maxWidth: 413,
      syncPresentation: "moreBadge", syncLabelStyle: "none",
      left: [], center: ["back", "pen", "highlighter", "eraser", "lasso", "undo", "more"], right: [],
      bottomCorner: ["pagePill"],
      moreItems: ["shapes", "text", "image", "previousTool", "preset1", "preset2", "preset3", "preset4", "redo", "record", "addPage", "pageNavigator", "share", "focus"]
    },
    {
      id: "compact-414", layout: "unified", minWidth: 414, maxWidth: 506,
      syncPresentation: "moreBadge", syncLabelStyle: "none",
      left: [], center: ["back", "pen", "highlighter", "eraser", "lasso", "undo", "redo", "more"], right: [],
      bottomCorner: ["pagePill"],
      moreItems: ["shapes", "text", "image", "previousTool", "preset1", "preset2", "preset3", "preset4", "record", "addPage", "pageNavigator", "share", "focus"]
    },
    {
      id: "medium-507", layout: "unified", minWidth: 507, maxWidth: 523,
      syncPresentation: "icon", syncLabelStyle: "none",
      left: [], center: ["back", "sync", "pen", "eraser", "lasso", "separator", "undo", "redo", "more"], right: [],
      bottomCorner: ["pagePill"],
      moreItems: ["highlighter", "shapes", "text", "image", "previousTool", "preset1", "preset2", "preset3", "preset4", "record", "addPage", "pageNavigator", "share", "focus"]
    },
    {
      id: "medium-524", layout: "unified", minWidth: 524, maxWidth: 572,
      syncPresentation: "icon", syncLabelStyle: "none",
      left: [], center: ["back", "sync", "separator", "pen", "highlighter", "eraser", "lasso", "separator", "undo", "redo", "more"], right: [],
      bottomCorner: ["pagePill"],
      moreItems: ["shapes", "text", "image", "previousTool", "preset1", "preset2", "preset3", "preset4", "record", "addPage", "pageNavigator", "share", "focus"]
    },
    {
      id: "medium-573", layout: "unified", minWidth: 573, maxWidth: 616,
      syncPresentation: "icon", syncLabelStyle: "none",
      left: [], center: ["back", "sync", "separator", "pen", "highlighter", "eraser", "lasso", "separator", "previousTool", "separator", "undo", "redo", "more"], right: [],
      bottomCorner: ["pagePill"],
      moreItems: ["shapes", "text", "image", "preset1", "preset2", "preset3", "preset4", "record", "addPage", "pageNavigator", "share", "focus"]
    },
    {
      id: "medium-617", layout: "unified", minWidth: 617, maxWidth: 660,
      syncPresentation: "icon", syncLabelStyle: "none",
      left: [], center: ["back", "sync", "separator", "pen", "highlighter", "eraser", "lasso", "shapes", "separator", "previousTool", "separator", "undo", "redo", "more"], right: [],
      bottomCorner: ["pagePill"],
      moreItems: ["text", "image", "preset1", "preset2", "preset3", "preset4", "record", "addPage", "pageNavigator", "share", "focus"]
    },
    {
      id: "medium-661", layout: "unified", minWidth: 661, maxWidth: 704,
      syncPresentation: "icon", syncLabelStyle: "none",
      left: [], center: ["back", "sync", "separator", "pen", "highlighter", "eraser", "lasso", "shapes", "separator", "previousTool", "preset1", "separator", "undo", "redo", "more"], right: [],
      bottomCorner: ["pagePill"],
      moreItems: ["text", "image", "preset2", "preset3", "preset4", "record", "addPage", "pageNavigator", "share", "focus"]
    },
    {
      id: "medium-705", layout: "unified", minWidth: 705, maxWidth: 743,
      syncPresentation: "icon", syncLabelStyle: "none",
      left: [], center: ["back", "sync", "separator", "pen", "highlighter", "eraser", "lasso", "shapes", "separator", "previousTool", "preset1", "separator", "undo", "redo", "record", "more"], right: [],
      bottomCorner: ["pagePill"],
      moreItems: ["text", "image", "preset2", "preset3", "preset4", "addPage", "pageNavigator", "share", "focus"]
    },
    {
      id: "regular-744", layout: "three-island", minWidth: 744, maxWidth: 775,
      syncPresentation: "icon", syncLabelStyle: "none",
      left: ["back", "sync"], center: ["pen", "highlighter", "eraser", "lasso", "shapes", "separator", "previousTool", "preset1", "separator", "undo", "redo"], right: ["record", "more"],
      bottomCorner: ["pagePill", "addPage"],
      moreItems: ["text", "image", "preset2", "preset3", "preset4", "pageNavigator", "share", "focus"]
    },
    {
      id: "regular-776", layout: "three-island", minWidth: 776, maxWidth: 911,
      syncPresentation: "icon", syncLabelStyle: "none",
      left: ["back", "sync"], center: ["pen", "highlighter", "eraser", "lasso", "shapes", "separator", "previousTool", "preset1", "preset2", "separator", "undo", "redo"], right: ["record", "more"],
      bottomCorner: ["pagePill", "addPage"],
      moreItems: ["text", "image", "preset3", "preset4", "pageNavigator", "share", "focus"]
    },
    {
      id: "regular-912", layout: "three-island", minWidth: 912, maxWidth: 955,
      syncPresentation: "chip", syncLabelStyle: "short",
      left: ["back", "title", "sync"], center: ["pen", "highlighter", "eraser", "lasso", "shapes", "separator", "previousTool", "preset1", "preset2", "separator", "undo", "redo"], right: ["record", "more"],
      bottomCorner: ["pagePill", "addPage"],
      moreItems: ["text", "image", "preset3", "preset4", "pageNavigator", "share", "focus"]
    },
    {
      id: "regular-956", layout: "three-island", minWidth: 956, maxWidth: 999,
      syncPresentation: "chip", syncLabelStyle: "short",
      left: ["back", "title", "sync"], center: ["pen", "highlighter", "eraser", "lasso", "shapes", "text", "separator", "previousTool", "preset1", "preset2", "separator", "undo", "redo"], right: ["record", "more"],
      bottomCorner: ["pagePill", "addPage"],
      moreItems: ["image", "preset3", "preset4", "pageNavigator", "share", "focus"]
    },
    {
      id: "row-1000", layout: "three-island", minWidth: 1000, maxWidth: 1043,
      syncPresentation: "chip", syncLabelStyle: "short",
      left: ["back", "title", "sync"], center: ["pen", "highlighter", "eraser", "lasso", "shapes", "text", "separator", "previousTool", "preset1", "preset2", "preset3", "separator", "undo", "redo"], right: ["record", "more"],
      bottomCorner: ["pagePill", "addPage"],
      moreItems: ["image", "preset4", "pageNavigator", "share", "focus"]
    },
    {
      id: "expanded-1044", layout: "three-island", minWidth: 1044, maxWidth: 1087,
      syncPresentation: "chip", syncLabelStyle: "short",
      left: ["back", "title", "sync"], center: ["pen", "highlighter", "eraser", "lasso", "shapes", "text", "image", "separator", "previousTool", "preset1", "preset2", "preset3", "separator", "undo", "redo"], right: ["record", "more"],
      bottomCorner: ["pagePill", "addPage"],
      moreItems: ["preset4", "pageNavigator", "share", "focus"]
    },
    {
      id: "expanded-1088", layout: "three-island", minWidth: 1088, maxWidth: 1179,
      syncPresentation: "chip", syncLabelStyle: "short",
      left: ["back", "title", "sync"], center: ["pen", "highlighter", "eraser", "lasso", "shapes", "text", "image", "separator", "previousTool", "preset1", "preset2", "preset3", "separator", "undo", "redo"], right: ["record", "addPage", "more"],
      bottomCorner: ["pagePill"],
      moreItems: ["preset4", "pageNavigator", "share", "focus"]
    },
    {
      id: "expanded-1180", layout: "three-island", minWidth: 1180, maxWidth: 1365,
      syncPresentation: "chip", syncLabelStyle: "short",
      left: ["back", "title", "sync"], center: ["pen", "highlighter", "eraser", "lasso", "shapes", "text", "image", "separator", "previousTool", "preset1", "preset2", "preset3", "separator", "undo", "redo"], right: ["record", "addPage", "share", "focus", "more"],
      bottomCorner: ["pagePill"],
      moreItems: ["preset4", "pageNavigator"]
    },
    {
      id: "wide-1366", layout: "three-island", minWidth: 1366, maxWidth: null,
      syncPresentation: "chip", syncLabelStyle: "full",
      left: ["back", "title", "sync"], center: ["pen", "highlighter", "eraser", "lasso", "shapes", "text", "image", "separator", "previousTool", "preset1", "preset2", "preset3", "preset4", "separator", "undo", "redo"], right: ["record", "addPage", "pageNavigator", "share", "focus", "more"],
      bottomCorner: ["pagePill"],
      moreItems: []
    }
  ];

  var VERTICAL_ROWS = [
    { id: "vertical-409", minHeight: 409, maxHeight: 547, items: ["pen", "highlighter", "eraser", "lasso", "separator", "undo", "redo"], moreItems: ["shapes", "text", "image", "previousTool", "preset1", "preset2", "preset3", "preset4"] },
    { id: "vertical-548", minHeight: 548, maxHeight: 591, items: ["pen", "highlighter", "eraser", "lasso", "shapes", "separator", "previousTool", "preset1", "separator", "undo", "redo"], moreItems: ["text", "image", "preset2", "preset3", "preset4"] },
    { id: "vertical-592", minHeight: 592, maxHeight: 635, items: ["pen", "highlighter", "eraser", "lasso", "shapes", "separator", "previousTool", "preset1", "preset2", "separator", "undo", "redo"], moreItems: ["text", "image", "preset3", "preset4"] },
    { id: "vertical-636", minHeight: 636, maxHeight: 679, items: ["pen", "highlighter", "eraser", "lasso", "shapes", "text", "separator", "previousTool", "preset1", "preset2", "separator", "undo", "redo"], moreItems: ["image", "preset3", "preset4"] },
    { id: "vertical-680", minHeight: 680, maxHeight: 723, items: ["pen", "highlighter", "eraser", "lasso", "shapes", "text", "separator", "previousTool", "preset1", "preset2", "preset3", "separator", "undo", "redo"], moreItems: ["image", "preset4"] },
    { id: "vertical-724", minHeight: 724, maxHeight: 767, items: ["pen", "highlighter", "eraser", "lasso", "shapes", "text", "image", "separator", "previousTool", "preset1", "preset2", "preset3", "separator", "undo", "redo"], moreItems: ["preset4"] },
    { id: "vertical-768", minHeight: 768, maxHeight: null, items: ["pen", "highlighter", "eraser", "lasso", "shapes", "text", "image", "separator", "previousTool", "preset1", "preset2", "preset3", "preset4", "separator", "undo", "redo"], moreItems: [] }
  ];

  function getActiveToolbarRow(w) {
    var width = typeof w === "number" ? w : (window.innerWidth || 1180);
    for (var i = HORIZONTAL_ROWS.length - 1; i >= 0; i--) {
      if (width >= HORIZONTAL_ROWS[i].minWidth) return HORIZONTAL_ROWS[i];
    }
    return HORIZONTAL_ROWS[0];
  }

  function getActiveVerticalRow(h) {
    var height = typeof h === "number" ? h : (window.innerHeight || 820);
    for (var i = VERTICAL_ROWS.length - 1; i >= 0; i--) {
      if (height >= VERTICAL_ROWS[i].minHeight) return VERTICAL_ROWS[i];
    }
    return VERTICAL_ROWS[0];
  }

  function measureItemsWidth(items, isCompact) {
    var g = TOOLBAR_GEOMETRY;
    var w = isCompact ? g.compactIslandChrome : g.islandChrome;
    var hasUndo = items.indexOf("undo") >= 0;
    var hasRedo = items.indexOf("redo") >= 0;
    for (var i = 0; i < items.length; i++) {
      w += items[i] === "separator" ? g.separator : g.target;
    }
    if (hasUndo && hasRedo) w += g.undoRedoGap;
    return w;
  }

  var _lastToolbarMount = null;

  function updateWidthAndTextAttrs() {
    var root = document.documentElement;
    var w = window.innerWidth || 1180;
    var row = getActiveToolbarRow(w);
    root.setAttribute("data-width", computeWidthClass(w));
    root.setAttribute("data-toolbar-row", row.id);
    root.setAttribute("data-bottom-add-page", row.bottomCorner.indexOf("addPage") >= 0 ? "true" : "false");
    var fs = parseFloat(window.getComputedStyle(root).fontSize) || 16;
    if (fs >= 24) {
      root.setAttribute("data-large-text", "true");
    } else {
      root.removeAttribute("data-large-text");
    }
    if (_lastToolbarMount) {
      renderEditorToolbar(_lastToolbarMount.container, _lastToolbarMount.opts);
    }
  }

  function getSyncMeta(syncState, labelStyle) {
    var shortStyle = labelStyle === "short";
    var map = {
      off:       { icon: "",                              cls: "",           label: "",                                              aria: "" },
      syncing:   { icon: "#ic-refresh-cw",                cls: "st-info",    label: "Syncing…",                                      aria: "Syncing…, sync details" },
      synced:    { icon: "#ic-cloud-check",               cls: "st-success", label: "Synced",                                        aria: "Synced, sync details" },
      offline:   { icon: "#ic-cloud-off",                 cls: "st-warning", label: "Offline",                                       aria: "Offline · 4 changes saved on this iPad, sync details" },
      reconnect: {
        icon: "#ic-cloud-exclamation-point",
        cls: "st-warning",
        label: shortStyle ? "Reconnect" : "Reconnect Google Drive",
        aria: shortStyle ? "Reconnect, Google Drive" : "Reconnect Google Drive"
      },
      error: {
        icon: "#ic-triangle-exclamation-point",
        cls: "st-danger",
        label: shortStyle ? "Sync issue" : "Sync needs attention",
        aria: shortStyle ? "Sync issue, sync needs attention, sync details" : "Sync needs attention, sync details"
      }
    };
    return map[syncState] || map.synced;
  }

  function escapeHtml(s) {
    return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  function renderEditorToolbar(container, opts) {
    if (!container) return;
    opts = opts || {};
    _lastToolbarMount = { container: container, opts: opts };

    var root = document.documentElement;
    var w = window.innerWidth || 1180;
    var h = window.innerHeight || 820;
    var dock = root.getAttribute("data-dock") || "top";
    var isVertical = (dock === "left" || dock === "right") && w >= 744;
    var row = getActiveToolbarRow(w);
    var vrow = isVertical ? getActiveVerticalRow(h) : null;

    var syncState = opts.syncState || root.getAttribute("data-sync") || "synced";
    var title = root.getAttribute("data-title") || opts.title || "MATH 204";
    var activeTool = opts.activeTool || "pen";
    var popoverExpanded = opts.syncExpanded ? "true" : "false";
    var moreExpanded = opts.moreExpanded ? "true" : "false";
    var sm = getSyncMeta(syncState, row.syncLabelStyle);
    var showMoreBadge = (row.syncPresentation === "moreBadge") && (syncState === "reconnect" || syncState === "error");
    var moreBadgeHtml = showMoreBadge
      ? '<span class="more-sync-badge ' + (syncState === "error" ? "is-danger" : "is-warning") + '" aria-hidden="true"></span>'
      : '';
    var moreAria = showMoreBadge ? ("More options, " + getSyncMeta(syncState, "full").label) : "More options";

    root.setAttribute("data-toolbar-row", row.id);
    root.setAttribute("data-bottom-add-page", row.bottomCorner.indexOf("addPage") >= 0 ? "true" : "false");
    container.setAttribute("data-toolbar-row", row.id);
    if (vrow) {
      container.setAttribute("data-vertical-row", vrow.id);
    } else {
      container.removeAttribute("data-vertical-row");
    }
    container.classList.toggle("is-unified", row.layout === "unified");
    container.classList.toggle("is-compact", row.minWidth < 507);

    function renderItem(id) {
      switch (id) {
        case "back":
          return '<button class="nen-tool-btn nen-focusable" data-item-id="back" data-hit aria-label="Back to Library" title="Back to Library"><svg class="ico ico-directional" width="20" height="20" aria-hidden="true"><use href="#ic-chevron-left"/></svg></button>';
        case "title":
          return '<span class="doc-title-label" id="doc-title-label" data-item-id="title">' + escapeHtml(title) + '</span>';
        case "sync":
          if (syncState === "off") return "";
          if (row.syncPresentation === "chip") {
            return '<button class="nen-sync-chip ' + sm.cls + ' nen-focusable" data-item-id="sync" data-hit aria-expanded="' + popoverExpanded + '" aria-label="' + escapeHtml(sm.aria) + '"><svg class="ico" width="16" height="16" aria-hidden="true"><use href="' + sm.icon + '"/></svg><span class="sync-chip-text">' + escapeHtml(sm.label) + '</span></button>';
          }
          return '<button class="nen-tool-btn nen-sync-icon-btn ' + sm.cls + ' nen-focusable" data-item-id="sync" data-hit aria-expanded="' + popoverExpanded + '" aria-label="' + escapeHtml(sm.aria) + '"><svg class="ico" width="18" height="18" aria-hidden="true"><use href="' + sm.icon + '"/></svg></button>';
        case "pen": {
          var sel = activeTool === "pen";
          return '<button id="tool-pen" class="nen-tool-btn ' + (sel ? 'is-selected ' : '') + 'nen-focusable" data-item-id="pen" data-hit aria-pressed="' + sel + '" aria-label="Pen, Lavender, 2 pt — tap again for options"><svg class="ico" width="20" height="20" aria-hidden="true"><use href="#cg-fountain-pen"/></svg><span class="nen-ink-bar" style="background:var(--ink-lavender)"></span></button>';
        }
        case "highlighter": {
          var sel = activeTool === "hl" || activeTool === "highlighter";
          return '<button id="tool-hl" class="nen-tool-btn ' + (sel ? 'is-selected ' : '') + 'nen-focusable" data-item-id="highlighter" data-hit aria-pressed="' + sel + '" aria-label="Highlighter (H)"><svg class="ico" width="20" height="20" aria-hidden="true"><use href="#ic-highlighter"/></svg><span class="nen-ink-bar" style="background:var(--hl-yellow)"></span></button>';
        }
        case "eraser": {
          var sel = activeTool === "eraser";
          return '<button id="tool-eraser" class="nen-tool-btn ' + (sel ? 'is-selected ' : '') + 'nen-focusable" data-item-id="eraser" data-hit aria-pressed="' + sel + '" aria-label="Eraser (E)"><svg class="ico" width="20" height="20" aria-hidden="true"><use href="#ic-eraser"/></svg></button>';
        }
        case "lasso": {
          var sel = activeTool === "lasso";
          return '<button id="tool-lasso" class="nen-tool-btn ' + (sel ? 'is-selected ' : '') + 'nen-focusable" data-item-id="lasso" data-hit aria-pressed="' + sel + '" aria-label="Lasso (L)"><svg class="ico" width="20" height="20" aria-hidden="true"><use href="#ic-lasso"/></svg></button>';
        }
        case "shapes": {
          var sel = activeTool === "shapes";
          return '<button id="tool-shapes" class="nen-tool-btn ' + (sel ? 'is-selected ' : '') + 'nen-focusable" data-item-id="shapes" data-hit aria-pressed="' + sel + '" aria-label="Shapes (S)"><svg class="ico" width="20" height="20" aria-hidden="true"><use href="#ic-shapes"/></svg></button>';
        }
        case "text": {
          var sel = activeTool === "text";
          return '<button id="tool-text" class="nen-tool-btn ' + (sel ? 'is-selected ' : '') + 'nen-focusable" data-item-id="text" data-hit aria-pressed="' + sel + '" aria-label="Text box (T)"><svg class="ico" width="20" height="20" aria-hidden="true"><use href="#ic-type"/></svg></button>';
        }
        case "image": {
          var sel = activeTool === "image";
          return '<button id="tool-image" class="nen-tool-btn ' + (sel ? 'is-selected ' : '') + 'nen-focusable" data-item-id="image" data-hit aria-pressed="' + sel + '" aria-label="Insert image"><svg class="ico" width="20" height="20" aria-hidden="true"><use href="#ic-image-plus"/></svg></button>';
        }
        case "previousTool":
          return '<button class="nen-tool-btn is-accent-subtle nen-focusable" data-item-id="previousTool" data-hit aria-label="Switch back to previous tool (X)" title="Switch back to previous tool"><svg class="ico" width="19" height="19" aria-hidden="true"><use href="#ic-arrow-left-right"/></svg></button>';
        case "preset1":
          return '<button class="nen-preset-slot is-selected nen-focusable" data-item-id="preset1" data-hit aria-pressed="true" aria-label="Favorite preset 1: Ballpoint, Obsidian, 1.5 pt"><span class="nen-preset-dot" style="background:var(--ink-obsidian);width:9px;height:9px;"></span></button>';
        case "preset2":
          return '<button class="nen-preset-slot nen-focusable" data-item-id="preset2" data-hit aria-pressed="false" aria-label="Favorite preset 2: Fountain, Lavender, 2 pt"><span class="nen-preset-dot" style="background:var(--ink-lavender);width:12px;height:12px;"></span></button>';
        case "preset3":
          return '<button class="nen-preset-slot nen-focusable" data-item-id="preset3" data-hit aria-pressed="false" aria-label="Favorite preset 3: Highlighter, Sunbeam Yellow"><span class="nen-preset-hl" style="background:var(--hl-yellow);"></span></button>';
        case "preset4":
          return '<button class="nen-preset-slot nen-focusable" data-item-id="preset4" data-hit aria-pressed="false" aria-label="Favorite preset 4: Fineliner, Deep Teal, 1.8 pt"><span class="nen-preset-dot" style="background:var(--ink-teal);width:10px;height:10px;"></span></button>';
        case "undo":
          return '<button class="nen-tool-btn nen-focusable" data-item-id="undo" data-hit aria-label="Undo (⌘Z)"><svg class="ico" width="19" height="19" aria-hidden="true"><use href="#ic-undo-2"/></svg></button>';
        case "redo":
          return '<button class="nen-tool-btn nen-focusable" data-item-id="redo" data-hit aria-label="Redo (⇧⌘Z)"><svg class="ico" width="19" height="19" aria-hidden="true"><use href="#ic-redo-2"/></svg></button>';
        case "record":
          return '<button class="nen-tool-btn nen-focusable" data-item-id="record" data-hit aria-label="Record audio"><svg class="ico" width="19" height="19" aria-hidden="true"><use href="#ic-mic"/></svg></button>';
        case "addPage":
          return '<button class="nen-tool-btn nen-focusable" data-item-id="addPage" data-hit aria-label="Add page"><svg class="ico" width="19" height="19" aria-hidden="true"><use href="#ic-file-plus"/></svg></button>';
        case "pageNavigator":
          return '<button class="nen-tool-btn nen-focusable" data-item-id="pageNavigator" data-hit aria-label="Open page navigator"><svg class="ico" width="19" height="19" aria-hidden="true"><use href="#ic-panel-right"/></svg></button>';
        case "share":
          return '<button class="nen-tool-btn nen-focusable" data-item-id="share" data-hit aria-label="Share and export"><svg class="ico" width="19" height="19" aria-hidden="true"><use href="#ic-share"/></svg></button>';
        case "focus":
          return '<button class="nen-tool-btn nen-focusable" data-item-id="focus" data-hit aria-label="Focus mode (⌘.)"><svg class="ico" width="19" height="19" aria-hidden="true"><use href="#cg-focus-mode"/></svg></button>';
        case "more":
          return '<button class="nen-tool-btn nen-focusable" data-item-id="more" data-hit aria-label="' + escapeHtml(moreAria) + '" aria-expanded="' + moreExpanded + '"><svg class="ico" width="20" height="20" aria-hidden="true"><use href="#ic-ellipsis"/></svg>' + moreBadgeHtml + '</button>';
        case "separator":
          return '<span class="nen-capsule-sep" data-item-id="separator" aria-hidden="true"></span>';
        default:
          return "";
      }
    }

    function renderItemSequence(list) {
      var html = "";
      for (var i = 0; i < list.length; i++) {
        if (list[i] === "undo" && list[i + 1] === "redo") {
          html += '<div class="nen-history-pair">' + renderItem("undo") + renderItem("redo") + '</div>';
          i++;
        } else {
          html += renderItem(list[i]);
        }
      }
      return html;
    }

    if (row.layout === "unified") {
      container.innerHTML =
        '<div class="chrome-island center-capsule nen-glass nen-palm-guarded" role="toolbar" aria-label="Writing tools" aria-orientation="horizontal">' +
          renderItemSequence(row.center) +
        '</div>';
    } else {
      var g = TOOLBAR_GEOMETRY;
      var avail = w - g.leftInset - g.rightInset;
      var centerItems = isVertical ? vrow.items : row.center;
      var centerW = isVertical ? 0 : measureItemsWidth(row.center, false);
      var rightW = measureItemsWidth(row.right, false);
      var leftMinW = row.syncPresentation === "chip"
        ? (g.islandChrome + g.target + g.titleMin + (row.syncLabelStyle === "full" ? g.syncChipWideMax : g.syncChipShortMax))
        : (g.islandChrome + g.target + g.target);
      var maxLeftAvail = isVertical ? Math.max(leftMinW, avail - rightW - g.islandGap) : Math.max(leftMinW, avail - centerW - rightW - 2 * g.islandGap);
      // Deterministic width for .left-slot (depends ONLY on viewport width & row, never on sync state or title length)
      var leftSlotW = row.syncPresentation === "chip"
        ? Math.min(maxLeftAvail, leftMinW + 120)
        : leftMinW;

      container.innerHTML =
        '<div class="left-slot" style="width:' + leftSlotW + 'px;">' +
          '<div class="chrome-island left-island nen-glass nen-palm-guarded">' +
            renderItemSequence(row.left) +
          '</div>' +
        '</div>' +
        '<div class="chrome-island center-capsule nen-glass nen-palm-guarded" role="toolbar" aria-label="Writing tools" aria-orientation="' + (isVertical ? 'vertical' : 'horizontal') + '">' +
          renderItemSequence(centerItems) +
        '</div>' +
        '<div class="chrome-island right-island nen-glass nen-palm-guarded">' +
          renderItemSequence(row.right) +
        '</div>';
    }
  }

  window.NenKit = {
    updateWidthAndTextAttrs: updateWidthAndTextAttrs,
    renderEditorToolbar: renderEditorToolbar,
    getSyncMeta: getSyncMeta,
    getActiveToolbarRow: getActiveToolbarRow,
    getActiveVerticalRow: getActiveVerticalRow,
    HORIZONTAL_ROWS: HORIZONTAL_ROWS,
    VERTICAL_ROWS: VERTICAL_ROWS
  };

  function injectSprite() {
    if (document.getElementById("nen-svg-sprite")) return;
    var wrap = document.createElement("div");
    wrap.id = "nen-svg-sprite";
    wrap.setAttribute("aria-hidden", "true");
    wrap.style.display = "none";
    wrap.innerHTML = SPRITE_HTML;
    document.body.insertBefore(wrap, document.body.firstChild);
  }

  function wireInteractiveControls() {
    // Theme toggle buttons if present (e.g., index.html)
    document.querySelectorAll("[data-set-theme]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var t = btn.getAttribute("data-set-theme");
        document.documentElement.setAttribute("data-theme", t);
        if (!document.documentElement.hasAttribute("data-paper-locked")) {
          document.documentElement.setAttribute("data-paper", t === "dark" ? "dark" : "white");
        }
      });
    });

    // Switch toggles for live inspection
    document.querySelectorAll("[role='switch']").forEach(function (sw) {
      sw.addEventListener("click", function () {
        var next = sw.getAttribute("aria-checked") !== "true";
        sw.setAttribute("aria-checked", String(next));
        sw.classList.toggle("is-on", next);
      });
    });

    // Segmented button selection
    document.querySelectorAll(".nen-segmented").forEach(function (group) {
      group.querySelectorAll(".nen-seg-btn").forEach(function (btn) {
        btn.addEventListener("click", function () {
          group.querySelectorAll(".nen-seg-btn").forEach(function (b) {
            b.classList.remove("is-active");
            b.setAttribute("aria-checked", "false");
          });
          btn.classList.add("is-active");
          btn.setAttribute("aria-checked", "true");
        });
      });
    });
  }

  applyParams();
  window.addEventListener("resize", updateWidthAndTextAttrs);
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", function () {
      updateWidthAndTextAttrs();
      injectSprite();
      wireInteractiveControls();
    });
  } else {
    updateWidthAndTextAttrs();
    injectSprite();
    wireInteractiveControls();
  }
})();
