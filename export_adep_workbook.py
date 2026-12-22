# Copyright (c) 2026 Mehmet Emin Sezgin (szgn_emin) <m.e.sezgin04@gmail.com>. Lisans: PolyForm Noncommercial 1.0.0 — Kaynak kod açıktır; yazılı izin olmadan satılamaz, ticari amaçla kullanılamaz veya ücretli bir sisteme dahil edilemez.
import sys
import os
import sqlite3
import datetime
import openpyxl

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
TEMPLATE_PATH = os.path.join(SCRIPT_DIR, "adep_master_template.xlsx")
DB_PATH = os.path.join(SCRIPT_DIR, "isg_database.db")

def export_adep_excel(company_id, output_path):
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    c = conn.cursor()
    company = c.execute("SELECT * FROM companies WHERE id=?", (company_id,)).fetchone()
    if not company:
        print("Company not found")
        sys.exit(1)

    # Get selected ADEP modules
    selections = c.execute("SELECT module_code, is_selected FROM company_adep_selections WHERE company_id=?", (company_id,)).fetchall()
    sel_map = {row['module_code']: (row['is_selected'] == 1) for row in selections}
    conn.close()

    # Keyword mappings for the 20 ADEP sheets
    adep_keyword_map = {
        '3.0': '3.0 ADEP',
        '3.1': '3.1',
        '3.2': '3.2 AC',
        '3.2.1': '3.2.1 ADEP Yang',
        '3.2.2': '3.2.2 ADEP Deprem',
        '3.2.3': '3.2.3 ADEP Sel',
        '3.2.4': '3.2.4 ADEP',
        '3.2.5': '3.2.5 ADEP Elektrik',
        '3.2.6': '3.2.6 ADEP Gaz',
        '3.2.7': 'Kimysal Maddeler',
        '3.2.8': '3.2.8 ADEP Zehirlenme',
        '3.2.9': '3.2.9 ADEP Sabotaj',
        '3.2.10': '3.2.10 ADEP',
        '3.2.11': '3.2.11 ADEP SALGIN',
        '3.2.12': '3.2.12 ADEP',
        '3.2.13': '3.2.13 ADEP TER',
        '3.2.14': '3.2.14 ADEP',
        '3.2.15': '3.2.15 ADEP KURTARMA',
        '3.2.16': '3.2.16 YA',
        '3.2.17': '3.2.17 TOZ BOYA'
    }

    # 3.0 is ALWAYS kept
    sheets_to_keep_keywords = ['3.0 ADEP']
    for code, kw in adep_keyword_map.items():
        if code != '3.0' and sel_map.get(code, True):
            sheets_to_keep_keywords.append(kw)

    print(f"Loading template from {TEMPLATE_PATH}...")
    wb = openpyxl.load_workbook(TEMPLATE_PATH, data_only=False, keep_vba=False)

    keep_sheet_names = []
    for name in wb.sheetnames:
        for kw in sheets_to_keep_keywords:
            if kw in name:
                keep_sheet_names.append(name)
                break

    # Remove unselected sheets
    for name in list(wb.sheetnames):
        if name not in keep_sheet_names:
            wb.remove(wb[name])

    # Reorder sheets: Ensure 3.0 is index 0
    s30_matches = [name for name in wb.sheetnames if '3.0' in name]
    if s30_matches:
        s30_name = s30_matches[0]
        cur_idx = wb.sheetnames.index(s30_name)
        if cur_idx > 0:
            wb.move_sheet(s30_name, offset=-cur_idx)

    # Dynamic company replacements
    company_name = company['name'] or 'Firma Adı Belirtilmedi'
    today_str = datetime.date.today().strftime('%d.%m.%Y')
    specialist_name = company['specialist_name'] or 'İş Güvenliği Uzmanı'
    doctor_name = company['doctor_name'] or 'İşyeri Hekimi'
    nace_code = company['nace_code'] or '-'
    sgk_no = company['sgk_sicil_no'] or '-'

    for name in wb.sheetnames:
        ws = wb[name]
        # Inspect first 15 rows for header cells to replace company name
        for row in ws.iter_rows(min_row=1, max_row=15, min_col=1, max_col=15):
            for cell in row:
                if cell.value and isinstance(cell.value, str):
                    val = cell.value
                    if 'MAKK' in val or 'İREM' in val or 'ÖRNEK FİRMA' in val:
                        cell.value = company_name
                    elif 'FİRMA ADI' in val and ':' in val:
                        cell.value = f"FİRMA ADI: {company_name}"
                    elif cell.coordinate in ['A3', 'D3', 'B3'] and len(val) > 3 and not val.startswith('='):
                        cell.value = company_name

    wb.save(output_path)
    print(f"Successfully generated custom ADEP Excel file ({len(wb.sheetnames)} sheets) to: {output_path}")

if __name__ == '__main__':
    if len(sys.argv) < 3:
        print("Usage: python export_adep_workbook.py <company_id> <output_path>")
        sys.exit(1)
    export_adep_excel(int(sys.argv[1]), sys.argv[2])
