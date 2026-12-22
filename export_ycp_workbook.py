# Copyright (c) 2026 Mehmet Emin Sezgin (szgn_emin) <m.e.sezgin04@gmail.com>. Lisans: PolyForm Noncommercial 1.0.0 — Kaynak kod açıktır; yazılı izin olmadan satılamaz, ticari amaçla kullanılamaz veya ücretli bir sisteme dahil edilemez.
import sys
import os
import sqlite3
import datetime
import openpyxl
from openpyxl.styles import Font, PatternFill, Alignment, Border, Side

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
TEMPLATE_PATH = os.path.join(SCRIPT_DIR, "ycp_master_template.xlsx")
DB_PATH = os.environ.get("DB_PATH") or os.path.join(SCRIPT_DIR, "isg_database.db")

def export_ycp_excel(company_id, output_path):
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    c = conn.cursor()
    company = c.execute("SELECT * FROM companies WHERE id=?", (company_id,)).fetchone()
    if not company:
        print("Company not found")
        sys.exit(1)
    conn.close()

    wb = openpyxl.load_workbook(TEMPLATE_PATH)
    ws = wb.active

    company_name = company['name'] or 'Firma Ünvanı'
    nace_code = company['nace_code'] or '-'
    sgk_no = company['sgk_sicil_no'] or '-'
    raw_date = (company['revision_date'] or '').strip() if 'revision_date' in company.keys() and company['revision_date'] else ''
    if not raw_date:
        raw_date = company['rd_realization_date'] or company['contract_date'] or datetime.date.today().strftime('%d.%m.%Y')
    rev_no = company['revision_no'] or '00'
    emp_count = int(company['employee_count_total'] or 0)
    is_kurul_required = emp_count >= 50

    publish_month = 3
    year = 2026
    if raw_date and '.' in raw_date:
        parts = raw_date.split('.')
        if len(parts) >= 2:
            publish_month = int(parts[1]) if parts[1].isdigit() else 3
        if len(parts) >= 3:
            year = int(parts[2]) if parts[2].isdigit() else 2026
    elif raw_date and '-' in raw_date:
        parts = raw_date.split('-')
        if len(parts) >= 2:
            publish_month = int(parts[1]) if parts[1].isdigit() else 3
        if len(parts) >= 3:
            year = int(parts[0]) if parts[0].isdigit() else 2026

    spec_name = company['specialist_name'] or 'İş Güvenliği Uzmanı'
    spec_cert = company['specialist_cert_no'] or '-'
    doc_name = company['doctor_name'] or 'İşyeri Hekimi'
    doc_cert = company['doctor_cert_no'] or '-'
    employer_name = company['employer_name'] or 'İşveren / İşveren Vekili'

    # Replace placeholders in cells
    replacements = {
        "{{COMPANY_NAME}}": company_name,
        "{{YEAR}}": str(year),
        "{{NACE_CODE}}": nace_code,
        "{{SGK_NO}}": sgk_no,
        "{{PUBLISH_DATE}}": raw_date,
        "{{REVISION_NO}}": rev_no,
        "{{SPECIALIST_NAME}}": spec_name,
        "{{SPECIALIST_CERT}}": spec_cert,
        "{{DOCTOR_NAME}}": doc_name,
        "{{DOCTOR_CERT}}": doc_cert,
        "{{EMPLOYER_NAME}}": employer_name,
    }

    for row in ws.iter_rows():
        for cell in row:
            if cell.value and isinstance(cell.value, str):
                for k, v in replacements.items():
                    if k in cell.value:
                        cell.value = cell.value.replace(k, v)

    # Styles for planned months
    fill_plan = PatternFill(start_color="808080", end_color="808080", fill_type="solid")
    font_plan = Font(name="Arial", size=8, bold=True, color="FFFFFF")
    align_center = Alignment(horizontal="center", vertical="center")

    month_cols = ["F","G","H","I","J","K","L","M","N","O","P","Q"]

    # Activity schedule definitions: rows in template
    # Item 1: row 6 (ongoing)
    # Item 2: row 8 (ongoing)
    # Item 3: row 10 (ongoing)
    # Item 4: row 12 (ongoing)
    # Item 5: row 14 (annual, publish_month)
    # Item 6: row 16 (ongoing)
    # Item 7: row 18 (annual, publish_month)
    # Item 8: row 20 (ongoing)
    # Item 9: row 22 (ongoing)
    # Item 10: row 24 (kurul_setup)
    # Item 11: row 26 (kurul_meeting)
    # Item 12: row 28 (publish_month)
    # Item 13: row 30 (publish_month)
    # Item 14: row 32 (ongoing)
    # Item 15: row 34 (publish_month)
    # Item 16: row 36 (ongoing)
    # Item 17: row 38 (annual_end, month 12)

    activity_rows = [
        (6, "ongoing"),
        (8, "ongoing"),
        (10, "ongoing"),
        (12, "ongoing"),
        (14, "annual"),
        (16, "ongoing"),
        (18, "annual"),
        (20, "ongoing"),
        (22, "ongoing"),
        (24, "kurul_setup"),
        (26, "kurul_meeting"),
        (28, "publish_month"),
        (30, "publish_month"),
        (32, "ongoing"),
        (34, "publish_month"),
        (36, "ongoing"),
        (38, "annual_end"),
    ]

    for r_num, act_type in activity_rows:
        for m_idx in range(1, 13):
            col_letter = month_cols[m_idx - 1]
            cell = ws[f"{col_letter}{r_num}"]

            is_planned = False
            if m_idx < publish_month:
                is_planned = False
            elif act_type == "ongoing":
                is_planned = True
            elif act_type == "publish_month":
                is_planned = (m_idx == publish_month)
            elif act_type == "annual":
                is_planned = (m_idx == publish_month)
            elif act_type == "annual_end":
                is_planned = (m_idx == 12)
            elif act_type == "kurul_setup":
                is_planned = is_kurul_required and (m_idx == publish_month)
            elif act_type == "kurul_meeting":
                is_planned = is_kurul_required

            if is_planned:
                cell.value = "P"
                cell.fill = fill_plan
                cell.font = font_plan
                cell.alignment = align_center

    wb.save(output_path)
    print(f"Successfully generated custom YÇP Excel to: {output_path}")

if __name__ == '__main__':
    if len(sys.argv) < 3:
        print("Usage: python export_ycp_workbook.py <company_id> <output_path>")
        sys.exit(1)
    export_ycp_excel(int(sys.argv[1]), sys.argv[2])
