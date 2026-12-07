Ruling correction for B6 (2026-12-07 10:05). This replaces I3 and I8 in full; everything else stands. Apply it to
docs/task-specs/B6.md, docs/task-specs/reviews/B6-review.md and docs/notes/rulings-B6.md (one line there: "I3 and I8
revised 10:05: JPEG/PNG only, metadata stripped, per ADR-0005 §7").

Why: my I3 kept original bytes, which keeps EXIF and GPS location in a blob that syncs to Drive and lands in shared
PDFs, and it stored WebP, which ADR-0005 §7 and ARCHITECTURE §6.5 (`ExportItem` is JPEG or PNG) rule out. Both are
silent ADR divergences. The corrected rule keeps the good part of the draft (no generation loss for normal photos and
screenshots) and stays inside the ADR's goals.

I3 (revised). Stored image bytes are JPEG or PNG only, and carry no EXIF, XMP, IPTC or location data (ADR-0005 §7).
- The bounded header reader stays as ruled (at most 1 MB, skips segment bodies). It also reports alpha: PNG colour type
  4 or 6, or a `tRNS` chunk; WebP `VP8X` ALPHA flag or the `VP8L` alpha hint (plain `VP8 ` is opaque).
- Lossless pass-through: a JPEG with EXIF orientation 1, or a PNG, whose long edge is at most 4096 px, is stored
  byte-for-byte after an in-house metadata strip (no dependency):
  - JPEG: drop APP1 (EXIF and XMP), APP13 (IPTC/Photoshop) and COM segments. Keep SOI, APP0 (JFIF), APP2 (ICC), APP14
    (Adobe), DQT, DHT, SOF and DRI, and copy everything from SOS to EOI untouched.
  - PNG: drop `eXIf`, `tEXt`, `zTXt`, `iTXt` and `tIME` chunks; keep every other chunk byte-for-byte (whole chunks
    are dropped, so no CRC is recomputed).
  - Then check that the stripped bytes decode (`createImageBitmap`, with the `HTMLImageElement` retry). If they do
    not, re-encode instead.
- Everything else re-encodes through a canvas as ADR-0005 §7 says: a JPEG with orientation other than 1, any source
  above 4096 px (decoded straight to the target size with the resize options, as ruled), WebP, HEIC and HEIF.
  - Output PNG when the source is a PNG or has alpha; otherwise JPEG at quality 0.9 (the ADR's number, not 0.88).
  - No WebP output at all: drop the WebP encode attempt and `WEBP_ENCODE_QUALITY`; `JPEG_ENCODE_QUALITY = 0.9`.
- Tests replace the WebP rows:
  - a JPEG fixture with EXIF GPS: the stored bytes contain no APP1/`Exif` and no GPS tag, keep the ICC segment, and
    decode to the same pixels as the source;
  - a PNG with `tEXt` and `eXIf` loses both chunks and decodes to the same pixels;
  - opaque WebP becomes JPEG, WebP with alpha becomes PNG, HEIC becomes JPEG, orientation 6 becomes an upright JPEG;
  - above 4096 px a PNG stays PNG and a JPEG becomes JPEG;
  - a strip that yields undecodable bytes falls back to re-encoding (stub the decode).
- The note still records the WinCairo and Chromium result per row, and peak memory and time for an 8000 x 6000 JPEG.
- I add the ADR-0005 §7 amendment myself ("JPEG and PNG sources up to 4096 px with orientation 1 are stored
  byte-for-byte after a lossless metadata strip"); the spec cites it as "ADR-0005 §7 as amended 2026-12-07".

I8 (revised). B7 seam: stored bytes are JPEG or PNG exactly as ARCHITECTURE §6.5 says; `exportPart` returns
`mime: 'image/jpeg' | 'image/png'` and B7 embeds the bytes directly. Remove every "B7 transcodes WebP" or "decodes
PNG" line from the spec, the review file and the acceptance checklist.

Report as planned with worker_done once all four files (B6, B8, both review files, both rulings notes) are done.
