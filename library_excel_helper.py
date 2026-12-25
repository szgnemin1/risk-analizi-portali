# Copyright (c) 2026 Mehmet Emin Sezgin (szgn_emin) <m.e.sezgin04@gmail.com>. Lisans: PolyForm Noncommercial 1.0.0 — Kaynak kod açıktır; yazılı izin olmadan satılamaz, ticari amaçla kullanılamaz veya ücretli bir sisteme dahil edilemez.
import sys
import json
import csv
import os
import sqlite3
import datetime
if hasattr(sys.stdout, 'reconfigure'):
    sys.stdout.reconfigure(encoding='utf-8')
if hasattr(sys.stderr, 'reconfigure'):
    sys.stderr.reconfigure(encoding='utf-8')
import openpyxl
from openpyxl.styles import Font, PatternFill, Alignment, Border, Side

HEADERS = [
    "Faaliyet",
    "Alt Faaliyet",
    "Tehlike",
    "Risk / Etki",
    "Sonuç",
    "Etkilenenler",
    "Mevcut Önlem",
    "İhtimal (1-5)",
    "Şiddet (1-5)",
    "Önerilen Önlemler",
    "Hedef İhtimal (1-5)",
    "Hedef Şiddet (1-5)",
    "Sorumlu",
    "Termin"
]

EXPORT_HEADERS = HEADERS + [
    "Mevcut Skor",
    "Mevcut Seviye",
    "Hedef Skor",
    "Hedef Seviye",
    "Kayıt ID (Değiştirmeyin)"
]

SAMPLE_ROWS = [
    [
        "Mutfak İşleri",
        "Pişirme / Fritöz",
        "Fritöz yağının aşırı ısınması ve taşması",
        "Sıcak yağ sıçraması, ciddi yanık ve yağ yangını",
        "Ağır yaralanma, yanık",
        "Mutfak Çalışanları",
        "Yok",
        4,
        4,
        "1- Fritöz termostatı periyodik kontrol edilmeli. 2- Yakınında F sınıfı yangın söndürücü bulundurulmalı. 3- Isıya dayanıklı önlük ve eldiven kullandırılmalı.",
        1,
        4,
        "İşveren Vekili, İş Güvenliği Uzmanı",
        "EN KISA ZAMANDA / 4-7 GÜN"
    ],
    [
        "Elektrik İşleri",
        "Ana Dağıtım Panosu",
        "Elektrik panosu kapağının açık bırakılması ve önünde yalıtkan paspas olmaması",
        "Elektrik çarpması, ark parlaması ve yangın",
        "Ölüm, ağır yaralanma",
        "Tüm Çalışanlar",
        "Kaçak akım rölesi mevcut",
        3,
        5,
        "1- Pano kapağı kilitli tutulmalı ve anahtarı sadece yetkili elektrikçide olmalı. 2- Pano önüne 1000V izole halı serilmeli. 3- Tehlike uyarı levhası asılmalı.",
        1,
        5,
        "İşveren Vekili, Elektrik Teknisyeni",
        "HEMEN / 1-3 GÜN"
    ]
]


def create_template(out_path):
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Risk Kutuphanesi Sablonu"

    header_fill = PatternFill(start_color="1E293B", end_color="1E293B", fill_type="solid")
    header_font = Font(name="Calibri", size=11, bold=True, color="FFFFFF")
    sample_fill = PatternFill(start_color="F8FAFC", end_color="F8FAFC", fill_type="solid")
    thin = Side(border_style="thin", color="CBD5E1")
    border = Border(left=thin, right=thin, top=thin, bottom=thin)

    ws.append(HEADERS)
    for col_idx in range(1, len(HEADERS) + 1):
        cell = ws.cell(row=1, column=col_idx)
        cell.fill = header_fill
        cell.font = header_font
        cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
        cell.border = border

    ws.row_dimensions[1].height = 28

    for row_idx, row_data in enumerate(SAMPLE_ROWS, start=2):
        ws.append(row_data)
        ws.row_dimensions[row_idx].height = 42
        for col_idx in range(1, len(HEADERS) + 1):
            cell = ws.cell(row=row_idx, column=col_idx)
            cell.fill = sample_fill
            cell.font = Font(name="Calibri", size=10)
            cell.alignment = Alignment(vertical="top", wrap_text=True)
            cell.border = border

    col_widths = [22, 22, 34, 30, 22, 18, 20, 13, 13, 45, 16, 16, 26, 22]
    for idx, width in enumerate(col_widths, start=1):
        col_letter = openpyxl.utils.get_column_letter(idx)
        ws.column_dimensions[col_letter].width = width

    ws.freeze_panes = "A2"

    # Second sheet: Instructions
    ws_info = wb.create_sheet("Kullanim Kilavuzu")
    info_lines = [
        ["TOPLU RİSK KÜTÜPHANESİ YÜKLEME KILAVUZU"],
        ["1. 'Risk Kutuphanesi Sablonu' sekmesindeki 1. satırdaki başlıkları DEĞİŞTİRMEYİNİZ."],
        ["2. 2. ve 3. satırlardaki örnekleri silip kendi maddelerinizi 2. satırdan itibaren ekleyebilirsiniz."],
        ["3. Zorunlu alanlar: Faaliyet, Tehlike ve Önerilen Önlemler. Bu 3 alan boş olan satırlar atlanır."],
        ["4. İhtimal ve Şiddet değerleri 1 ile 5 arasında tam sayı olmalıdır (boş bırakılırsa varsayılan 3 alınır)."],
        ["5. Risk Skoru, Öncelik ve Risk Seviyesi sistem tarafından 5x5 L-Matrisi formüllerine göre otomatik hesaplanır."],
        ["6. Kütüphanede birebir aynı Faaliyet + Alt Faaliyet + Tehlike kaydı zaten varsa tekrar eklenmez (atla)."]
    ]
    for r_i, line in enumerate(info_lines, start=1):
        ws_info.append(line)
        c = ws_info.cell(row=r_i, column=1)
        c.font = Font(name="Calibri", size=12 if r_i == 1 else 10, bold=(r_i == 1))
    ws_info.column_dimensions["A"].width = 95

    wb.save(out_path)
    print(json.dumps({"success": True, "path": out_path}, ensure_ascii=False))


def _clamp_int(val, default_val=3):
    try:
        n = int(float(str(val).strip()))
        return max(1, min(5, n))
    except Exception:
        return default_val


def _clean_str(val):
    if val is None:
        return ""
    return str(val).strip()


def _parse_record_id(val):
    if val is None or isinstance(val, bool):
        return None
    s = str(val).strip()
    if not s:
        return None
    try:
        f = float(s.replace(",", "."))
        n = int(f)
        if n > 0 and f == n:
            return n
    except Exception:
        pass
    return None


def _detect_id_col(header_row):
    if not header_row:
        return None
    for idx, h in enumerate(header_row):
        norm = _clean_str(h).lower().replace("ı", "i").replace("i\u0307", "i")
        if "kayit id" in norm or norm == "id":
            return idx
    if len(header_row) >= 19:
        return 18
    return None


def _parse_int_raw(val):
    if val is None or isinstance(val, bool):
        return None
    s = str(val).strip()
    if not s:
        return None
    try:
        return int(float(s.replace(",", ".")))
    except Exception:
        return None


def _map_row(row_vals, id_col_idx=18, raw_mode=False):
    # Pad to 14 columns
    vals = list(row_vals) + [""] * max(0, 14 - len(row_vals))
    rec_id = None
    if id_col_idx is not None and id_col_idx < len(row_vals):
        rec_id = _parse_record_id(row_vals[id_col_idx])

    activity = _clean_str(vals[0])
    sub_activity = _clean_str(vals[1]) or activity
    danger = _clean_str(vals[2])
    measures = _clean_str(vals[9])

    if raw_mode and rec_id is not None:
        if not activity or not danger:
            return None
        return {
            "id": rec_id,
            "activity": activity,
            "sub_activity": sub_activity,
            "danger": danger,
            "risk_effect": _clean_str(vals[3]),
            "consequence": _clean_str(vals[4]),
            "affected": _clean_str(vals[5]),
            "existing_measure": _clean_str(vals[6]),
            "initial_prob": _parse_int_raw(vals[7]),
            "initial_sev": _parse_int_raw(vals[8]),
            "recommended_measures": measures,
            "target_prob": _parse_int_raw(vals[10]),
            "target_sev": _parse_int_raw(vals[11]),
            "responsible": _clean_str(vals[12]),
            "deadline": _clean_str(vals[13]),
            "raw": True
        }

    risk_effect = _clean_str(vals[3]) or "-"
    consequence = _clean_str(vals[4]) or risk_effect
    affected = _clean_str(vals[5]) or "Çalışanlar"
    existing_measure = _clean_str(vals[6]) or "Yok"
    prob = _clamp_int(vals[7], 3)
    sev = _clamp_int(vals[8], 4)
    t_prob = _clamp_int(vals[10], max(1, prob - 2))
    t_sev = _clamp_int(vals[11], sev)
    responsible = _clean_str(vals[12]) or "İşveren Vekili, İş Güvenliği Uzmanı"
    deadline = _clean_str(vals[13])

    if not activity or not danger or not measures:
        return None

    return {
        "id": rec_id,
        "activity": activity,
        "sub_activity": sub_activity,
        "danger": danger,
        "risk_effect": risk_effect,
        "consequence": consequence,
        "affected": affected,
        "existing_measure": existing_measure,
        "initial_prob": prob,
        "initial_sev": sev,
        "recommended_measures": measures,
        "target_prob": t_prob,
        "target_sev": t_sev,
        "responsible": responsible,
        "deadline": deadline,
        "raw": False
    }


def parse_file(in_path, raw_mode=False):
    ext = os.path.splitext(in_path)[1].lower()
    items = []
    skipped_empty = 0
    id_col_idx = None

    if ext == ".csv":
        with open(in_path, "r", encoding="utf-8-sig", newline="") as f:
            sample = f.read(2048)
            f.seek(0)
            delimiter = ";" if sample.count(";") > sample.count(",") else ","
            reader = csv.reader(f, delimiter=delimiter)
            for idx, row in enumerate(reader):
                if idx == 0:
                    id_col_idx = _detect_id_col(row)
                    continue
                if not any(_clean_str(c) for c in row):
                    continue
                mapped = _map_row(row, id_col_idx=id_col_idx, raw_mode=raw_mode)
                if mapped:
                    items.append(mapped)
                else:
                    skipped_empty += 1
    else:
        wb = openpyxl.load_workbook(in_path, data_only=True)
        ws = wb.active
        for idx, row in enumerate(ws.iter_rows(values_only=True)):
            if idx == 0:
                id_col_idx = _detect_id_col(row)
                continue
            if not any(_clean_str(c) for c in row):
                continue
            mapped = _map_row(row, id_col_idx=id_col_idx, raw_mode=raw_mode)
            if mapped:
                items.append(mapped)
            else:
                skipped_empty += 1

    print(json.dumps({"success": True, "items": items, "skipped_invalid": skipped_empty}, ensure_ascii=False))


def export_library(out_path, db_path):
    abs_db = os.path.abspath(db_path).replace("\\", "/")
    con = sqlite3.connect(f"file:{abs_db}?mode=ro", uri=True)
    try:
        cur = con.cursor()
        rows = cur.execute(
            """
            SELECT
                activity,
                COALESCE(NULLIF(sub_activity, ''), activity),
                danger,
                risk_effect,
                consequence,
                affected,
                existing_measure,
                initial_prob,
                initial_sev,
                recommended_measures,
                target_prob,
                target_sev,
                responsible,
                deadline,
                initial_score,
                initial_level,
                target_score,
                target_level,
                id
            FROM risk_library
            ORDER BY activity COLLATE NOCASE ASC,
                     COALESCE(sub_activity, activity) COLLATE NOCASE ASC,
                     id ASC
            """
        ).fetchall()
        act_count = cur.execute("SELECT COUNT(DISTINCT activity) FROM risk_library").fetchone()[0]
    finally:
        con.close()

    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Aktif Risk Kutuphanesi"

    header_fill = PatternFill(start_color="1E293B", end_color="1E293B", fill_type="solid")
    header_font = Font(name="Calibri", size=11, bold=True, color="FFFFFF")
    ws.append(EXPORT_HEADERS)
    for col_idx in range(1, len(EXPORT_HEADERS) + 1):
        cell = ws.cell(row=1, column=col_idx)
        cell.fill = header_fill
        cell.font = header_font
        cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
    ws.row_dimensions[1].height = 28

    for row in rows:
        ws.append([("" if v is None else v) for v in row])

    col_widths = [24, 24, 36, 32, 24, 18, 22, 13, 13, 48, 16, 16, 26, 22, 13, 16, 13, 16, 18]
    for idx, width in enumerate(col_widths, start=1):
        col_letter = openpyxl.utils.get_column_letter(idx)
        ws.column_dimensions[col_letter].width = width

    ws.freeze_panes = "A2"
    last_row = max(1, len(rows) + 1)
    ws.auto_filter.ref = f"A1:{openpyxl.utils.get_column_letter(len(EXPORT_HEADERS))}{last_row}"

    ws_info = wb.create_sheet("Ozet")
    now_str = datetime.datetime.now().strftime("%d.%m.%Y %H:%M")
    summary_rows = [
        ["AKTİF RİSK KÜTÜPHANESİ DIŞA AKTARIM ÖZETİ", ""],
        ["Dışa Aktarım Tarihi", now_str],
        ["Toplam Aktif Madde Sayısı", len(rows)],
        ["Farklı Faaliyet Alanı Sayısı", act_count],
        ["Uyumluluk Notu", "İlk 14 sütun toplu yükleme şablonuyla birebir uyumludur; 15-18. sütunlar (skor/seviye) salt bilgilendirme amaçlıdır ve yüklemede otomatik yeniden hesaplanır."],
        ["Toplu Güncelleme Notu", "19. sütun (Kayıt ID) mevcut maddeleri güncellemek için kullanılır — DEĞİŞTİRMEYİNİZ. Yeni madde eklemek için en alta yeni satır açıp Kayıt ID sütununu boş bırakınız."],
    ]
    for r_i, item in enumerate(summary_rows, start=1):
        ws_info.append(item)
        ws_info.cell(row=r_i, column=1).font = Font(name="Calibri", size=12 if r_i == 1 else 10, bold=True)
        ws_info.cell(row=r_i, column=2).font = Font(name="Calibri", size=10)
    ws_info.column_dimensions["A"].width = 34
    ws_info.column_dimensions["B"].width = 76

    wb.save(out_path)
    print(json.dumps({"success": True, "path": out_path, "count": len(rows)}, ensure_ascii=False))


if __name__ == "__main__":
    if len(sys.argv) < 3:
        print(json.dumps({"success": False, "error": "Eksik argüman"}))
        sys.exit(1)
    mode = sys.argv[1]
    target = sys.argv[2]
    try:
        if mode == "--template":
            create_template(target)
        elif mode == "--parse":
            raw_flag = "--raw" in sys.argv[3:]
            parse_file(target, raw_mode=raw_flag)
        elif mode == "--export":
            if len(sys.argv) < 4:
                print(json.dumps({"success": False, "error": "Veritabanı yolu eksik"}))
                sys.exit(1)
            export_library(target, sys.argv[3])
        else:
            print(json.dumps({"success": False, "error": f"Bilinmeyen mod: {mode}"}))
            sys.exit(1)
    except Exception as ex:
        print(json.dumps({"success": False, "error": str(ex)}, ensure_ascii=False))
        sys.exit(1)
