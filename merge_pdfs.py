# Copyright (c) 2026 Mehmet Emin Sezgin (szgn_emin) <m.e.sezgin04@gmail.com>. Lisans: PolyForm Noncommercial 1.0.0 — Kaynak kod açıktır; yazılı izin olmadan satılamaz, ticari amaçla kullanılamaz veya ücretli bir sisteme dahil edilemez.
import sys
import fitz  # PyMuPDF

def is_blank_page(page):
    return not page.get_text("text").strip() and len(page.get_images()) == 0 and len(page.get_drawings()) < 3

def merge_normal(out_path, in_paths):
    merged = fitz.open()
    for p in in_paths:
        try:
            src = fitz.open(p)
            for idx in range(src.page_count):
                if is_blank_page(src[idx]):
                    continue
                merged.insert_pdf(src, from_page=idx, to_page=idx)
            src.close()
        except Exception as e:
            sys.stderr.write(f"Skip {p}: {e}\n")
    if merged.page_count == 0:
        sys.stderr.write("No pages merged\n")
        sys.exit(1)
    merged.save(out_path, deflate=True)
    merged.close()

def merge_duplex(out_path, proc_path, matrix_path):
    """
    Single-pass Duplex (Long-Edge Flip) PDF builder:
    1. Procedure (Portrait): Each page gets a blank Portrait back page so Procedure prints single-sided.
    2. Landscape Matrix: Printed double-sided; even-indexed (back) pages are rotated 180 deg
       so when printed with standard Long-Edge duplex, landscape backs come out right-side up.
    3. Last Page (Son Sayfa): If matrix page count is odd, inserts a blank Landscape back page
       so Son Sayfa (stamp/signature sheet) ALWAYS lands on a clean FRONT page.
    """
    merged = fitz.open()

    # 1. Procedure pages (each followed by a blank A4 Portrait back page)
    if proc_path:
        src_p = fitz.open(proc_path)
        for idx in range(src_p.page_count):
            pg = src_p[idx]
            if is_blank_page(pg):
                continue
            r = pg.rect
            merged.insert_pdf(src_p, from_page=idx, to_page=idx)
            merged.new_page(width=r.width, height=r.height)
        src_p.close()

    # 2. Matrix + Son Sayfa (Landscape)
    if matrix_path:
        src_m = fitz.open(matrix_path)
        valid_indices = [i for i in range(src_m.page_count) if not is_blank_page(src_m[i])]
        if valid_indices:
            # Separate matrix pages and final Son Sayfa (last valid page when > 1)
            if len(valid_indices) > 1:
                matrix_indices = valid_indices[:-1]
                son_sayfa_idx = valid_indices[-1]
            else:
                matrix_indices = valid_indices
                son_sayfa_idx = None

            # Insert matrix pages: 0=front, 1=back(180°), 2=front, 3=back(180°)...
            for pos, idx in enumerate(matrix_indices):
                merged.insert_pdf(src_m, from_page=idx, to_page=idx)
                if pos % 2 == 1:
                    new_pg = merged[-1]
                    new_pg.set_rotation((new_pg.rotation + 180) % 360)

            # Insert Son Sayfa on a clean FRONT page
            if son_sayfa_idx is not None:
                if len(matrix_indices) % 2 == 1:
                    r = src_m[son_sayfa_idx].rect
                    merged.new_page(width=r.width, height=r.height)
                merged.insert_pdf(src_m, from_page=son_sayfa_idx, to_page=son_sayfa_idx)
        src_m.close()

    if merged.page_count == 0:
        sys.stderr.write("No pages merged\n")
        sys.exit(1)
    merged.save(out_path, deflate=True)
    merged.close()

if __name__ == '__main__':
    args = sys.argv[1:]
    if len(args) >= 4 and args[0] == '--duplex':
        merge_duplex(args[1], args[2], args[3])
    elif len(args) >= 2:
        merge_normal(args[0], args[1:])
    else:
        sys.stderr.write("Usage: merge_pdfs.py [--duplex] <output.pdf> <in1.pdf> [in2.pdf ...]\n")
        sys.exit(1)
    print("OK")
