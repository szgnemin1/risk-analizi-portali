# Copyright (c) 2026 Mehmet Emin Sezgin (szgn_emin) <m.e.sezgin04@gmail.com>. Lisans: PolyForm Noncommercial 1.0.0 — Kaynak kod açıktır; yazılı izin olmadan satılamaz, ticari amaçla kullanılamaz veya ücretli bir sisteme dahil edilemez.
import sys
import os
import sqlite3
import datetime
import openpyxl
from copy import copy

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
TEMPLATE_PATH = os.path.join(SCRIPT_DIR, "risk_master_template.xlsx")
DB_PATH = os.path.join(SCRIPT_DIR, "isg_database.db")

def export_risk_excel(company_id, output_path):
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    c = conn.cursor()
    company = c.execute("SELECT * FROM companies WHERE id=?", (company_id,)).fetchone()
    if not company:
        print("Company not found")
        sys.exit(1)

    risks = c.execute("SELECT * FROM company_risks WHERE company_id=? ORDER BY id ASC", (company_id,)).fetchall()
    conn.close()

    print(f"Loading risk template from {TEMPLATE_PATH}...")
    wb = openpyxl.load_workbook(TEMPLATE_PATH, data_only=False, keep_vba=False)

    company_name = company['name'] or 'Firma Adı Belirtilmedi'
    employer_name = company['employer_name'] or company_name
    specialist_name = company['specialist_name'] or 'İş Güvenliği Uzmanı'
    doctor_name = company['doctor_name'] or 'İşyeri Hekimi'
    employee_rep = company['employee_rep'] or 'Çalışan Temsilcisi'
    support_staff = company['support_staff'] or 'Destek Elemanı'
    osgb_name = company['osgb_name'] or 'CANKAYA ORTAK SAĞLIK GÜVENLİK BİRİMİ MÜHENDİSLİK EĞİTİM DANIŞMANLIK HİZMETLERİ SANAYİ VE TİCARET LİMİTED ŞİRKETİ'
    nace_code = company['nace_code'] or '-'
    sgk_no = company['sgk_sicil_no'] or '-'
    contract_date = company['contract_date'] or datetime.date.today().strftime('%d.%m.%Y')
    validity_str = company['rd_validity_date'] or '19.10.2028'
    address_str = company['address_santiye'] or company['address_merkez'] or '-'
    rev_no = company['revision_no'] or '00'

    # 1. Prosedür sayfasını kaldır (Kullanıcı prosedür sayfalarını ayırdı, ana odak Risk Analizi)
    for name in list(wb.sheetnames):
        if '4.0' in name or 'PRSDR' in name or 'PROSEDÜR' in name:
            try:
                wb.remove(wb[name])
            except Exception as e:
                pass

    # 2. Update Sheet: 4. RD TOPLAM
    for name in wb.sheetnames:
        if 'TOPLAM' in name:
            ws = wb[name]
            # Update antet rows 27-29
            try:
                ws['E27'].value = company_name
                ws['BN27'].value = contract_date
                ws['BZ27'].value = validity_str
                ws['CE27'].value = rev_no
                ws['E28'].value = osgb_name
                ws['E29'].value = f"{nace_code} / {sgk_no} / {address_str}"
            except Exception as e:
                print("Antet update note:", e)

            # Write company's selected risks into rows 34 onwards
            start_r = 34
            cols_to_style = [1, 2, 3, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 71, 72, 73, 74, 75, 76, 77, 79, 80, 81, 82, 83, 84, 85, 86]
            
            for idx, r in enumerate(risks):
                cur_r = start_r + idx
                prob = int(r['prob'] or 3)
                sev = int(r['sev'] or 3)
                score = int(r['score'] or (prob * sev))
                
                # Excel Row 34 exact formulas
                m_onlem = 1 if score >= 25 else (2 if score >= 15 else (3 if score >= 8 else (4 if score >= 2 else 5)))
                level = "Çok Yüksek" if score >= 25 else ("Yüksek" if score >= 15 else ("Orta" if score >= 8 else "Düşük"))
                deadline_formula = "HEMEN / 1-3 GÜN" if score >= 25 else ("EN KISA ZAMANDA / 4-7 GÜN" if score >= 15 else ("8-15 GÜN" if score >= 8 else "ÖNLEM ALMAYA GEREK YOK"))

                exist_m = (r['existing_measure'] or 'Yok').strip()
                is_uygun = 'X' if ('uygun' in exist_m.lower() and 'değil' not in exist_m.lower()) else ''
                is_yetersiz = 'X' if ('yok' in exist_m.lower() or 'yetersiz' in exist_m.lower()) else ''
                is_uygun_degil = 'X' if ('değil' in exist_m.lower() or 'degil' in exist_m.lower()) else ''

                # Proposed (Önerilen Durum - Excel BS-BW)
                prop_prob = int(r['target_prob']) if r['target_prob'] else max(1, prob - 2)
                prop_sev = int(r['target_sev']) if r['target_sev'] else sev
                prop_score = prop_prob * prop_sev
                prop_m_onlem = 1 if prop_score >= 25 else (2 if prop_score >= 15 else (3 if prop_score >= 8 else (4 if prop_score >= 2 else 5)))
                prop_level = "Çok Yüksek" if prop_score >= 25 else ("Yüksek" if prop_score >= 15 else ("Orta" if prop_score >= 8 else "Düşük"))

                sub_act = r['sub_activity'] or r['activity'] or '-'

                # Row 34-35 formatting replication for subsequent rows
                if cur_r > 34:
                    for col_idx in cols_to_style:
                        ref_cell = ws.cell(row=34, column=col_idx)
                        target_cell = ws.cell(row=cur_r, column=col_idx)
                        if ref_cell.has_style:
                            target_cell.font = copy(ref_cell.font)
                            target_cell.alignment = copy(ref_cell.alignment)
                            target_cell.border = copy(ref_cell.border)
                            target_cell.fill = copy(ref_cell.fill)

                # Column 1: NO
                ws.cell(row=cur_r, column=1, value=idx + 1)
                
                # Column 2: FAALİYET
                ws.cell(row=cur_r, column=2, value=r['activity'] or '-')
                
                # Column 3 & 4: ALT FAALİYET (FAALİYET BAŞLIĞI ALTINDAKİ 2. ALAN)
                ws.cell(row=cur_r, column=3, value=sub_act)
                try:
                    range_cd = f"C{cur_r}:D{cur_r}"
                    if range_cd not in ws.merged_cells:
                        ws.merge_cells(start_row=cur_r, start_column=3, end_row=cur_r, end_column=4)
                except Exception:
                    pass

                # Column 5: TEHLİKE / BULGU
                ws.cell(row=cur_r, column=5, value=r['danger'] or '-')
                
                # Column 6: TEHLİKE SONUCU / RİSK ( ZARAR )
                ws.cell(row=cur_r, column=6, value=r['risk_effect'] or '-')
                
                # Column 7: SONUÇ
                ws.cell(row=cur_r, column=7, value=r['consequence'] or r['risk_effect'] or 'Yaralanma, iş kaybı')
                
                # Column 8: ETKİLENEN
                ws.cell(row=cur_r, column=8, value=r['affected'] or 'Çalışanlar')
                
                # Column 9: MEVCUT ÖNLEM
                ws.cell(row=cur_r, column=9, value=exist_m)
                
                # Column 10: İHTİMAL
                ws.cell(row=cur_r, column=10, value=prob)
                
                # Column 11: ŞİDDET
                ws.cell(row=cur_r, column=11, value=sev)
                
                # Column 12: RİSK SEVİYESİ (Puan)
                ws.cell(row=cur_r, column=12, value=score)
                
                # Column 13: M. ÖNLEM SIRASI
                ws.cell(row=cur_r, column=13, value=m_onlem)
                
                # Column 14: ÖNEM DERECESİ
                ws.cell(row=cur_r, column=14, value=level)
                
                # Column 15-17: UYGUN / YETERSİZ / UYGUN DEĞİL
                ws.cell(row=cur_r, column=15, value=is_uygun)
                ws.cell(row=cur_r, column=16, value=is_yetersiz)
                ws.cell(row=cur_r, column=17, value=is_uygun_degil)
                
                # Column 18-70: ÖNERİLEN DÜZELTİCİ ÖNLEYİCİ KONTROL TEDBİRLERİ (R:BR Merged)
                ws.cell(row=cur_r, column=18, value=r['recommended_measures'] or '-')
                try:
                    range_r = f"R{cur_r}:BR{cur_r}"
                    if range_r not in ws.merged_cells:
                        ws.merge_cells(start_row=cur_r, start_column=18, end_row=cur_r, end_column=70)
                except Exception:
                    pass

                # Önerilen Durum (BS-BX: Cols 71-76)
                ws.cell(row=cur_r, column=71, value=prop_prob)
                ws.cell(row=cur_r, column=72, value=prop_sev)
                ws.cell(row=cur_r, column=73, value=prop_score)
                ws.cell(row=cur_r, column=74, value=prop_m_onlem)
                ws.cell(row=cur_r, column=75, value=prop_level)
                ws.cell(row=cur_r, column=76, value="Evet")

                # Sonrası (BY-CH: Cols 77-86)
                ws.cell(row=cur_r, column=77, value=r['responsible'] or specialist_name)  # BY:BZ Merged
                try:
                    range_by = f"BY{cur_r}:BZ{cur_r}"
                    if range_by not in ws.merged_cells:
                        ws.merge_cells(start_row=cur_r, start_column=77, end_row=cur_r, end_column=78)
                except Exception:
                    pass

                ws.cell(row=cur_r, column=79, value=r['deadline'] or deadline_formula)   # CA
                ws.cell(row=cur_r, column=80, value="-")                                  # CB
                ws.cell(row=cur_r, column=81, value="-")                                  # CC
                ws.cell(row=cur_r, column=82, value=prop_prob)                            # CD
                ws.cell(row=cur_r, column=83, value=prop_sev)                             # CE
                ws.cell(row=cur_r, column=84, value=prop_score)                           # CF
                ws.cell(row=cur_r, column=85, value=prop_m_onlem)                         # CG
                ws.cell(row=cur_r, column=86, value=prop_level)                           # CH

                # Dynamic row height matching the longest wrapped text in this row
                import math
                danger_txt = str(r['danger'] or '-')
                risk_txt = str(r['risk_effect'] or '-')
                cons_txt = str(r['consequence'] or r['risk_effect'] or 'Yaralanma, iş kaybı')
                rec_txt = str(r['recommended_measures'] or '-')
                resp_txt = str(r['responsible'] or specialist_name)
                lines_est = max(
                    sum(max(1, math.ceil(len(p) / 28)) for p in danger_txt.split('\n')),
                    sum(max(1, math.ceil(len(p) / 24)) for p in risk_txt.split('\n')),
                    sum(max(1, math.ceil(len(p) / 16)) for p in cons_txt.split('\n')),
                    sum(max(1, math.ceil(len(p) / 72)) for p in rec_txt.split('\n')),
                    sum(max(1, math.ceil(len(p) / 18)) for p in resp_txt.split('\n')),
                    2
                )
                ws.row_dimensions[cur_r].height = max(36, min(260, lines_est * 15 + 10))

            # If fewer than 2 risks, clear row 35 so template dummy data doesn't remain
            if len(risks) < 2:
                for col_idx in cols_to_style:
                    ws.cell(row=35, column=col_idx, value=None)

    # 3. Update Sheet 89: 4. RD SON SAYFA
    for name in wb.sheetnames:
        if 'SON' in name:
            ws = wb[name]
            try:
                ws['F1'].value = company_name
                ws['T1'].value = contract_date
                ws['Y1'].value = validity_str
                ws['F3'].value = f"{nace_code} / {sgk_no} / {address_str}"
                ws['C8'].value = employer_name
                ws['F8'].value = f"{specialist_name} ({company['specialist_cert_no'] or ''})" if company['specialist_cert_no'] else specialist_name
                ws['I8'].value = f"{doctor_name} ({company['doctor_cert_no'] or ''})" if company['doctor_cert_no'] else doctor_name
                ws['C10'].value = company_name
            except Exception as e:
                print("Son sayfa note:", e)

    wb.save(output_path)
    print(f"Successfully exported custom Risk Analysis Excel file ({len(wb.sheetnames)} sheets) to: {output_path}")

if __name__ == '__main__':
    if len(sys.argv) < 3:
        print("Usage: python export_risk_workbook.py <company_id> <output_path>")
        sys.exit(1)
    export_risk_excel(int(sys.argv[1]), sys.argv[2])
