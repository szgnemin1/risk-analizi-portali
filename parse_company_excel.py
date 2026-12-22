# Copyright (c) 2026 Mehmet Emin Sezgin (szgn_emin) <m.e.sezgin04@gmail.com>. Lisans: PolyForm Noncommercial 1.0.0 — Kaynak kod açıktır; yazılı izin olmadan satılamaz, ticari amaçla kullanılamaz veya ücretli bir sisteme dahil edilemez.
"""İSG-KATİP 'Hizmet Sözleşme Süreçleri' Excel'ini firma listesine çevirir (JSON stdout)."""
import sys, json, warnings
warnings.filterwarnings('ignore')
import openpyxl


def nace_from_sgk(sgk):
    s = ''.join(ch for ch in str(sgk or '') if ch.isdigit())
    if len(s) < 7:
        return ''
    return f"{s[1:3]}.{s[3:5]}.{s[5:7]}"


def main(path):
    wb = openpyxl.load_workbook(path, data_only=True)
    ws = wb.worksheets[0]
    rows = ws.iter_rows(values_only=True)
    header = [str(h or '').strip() for h in next(rows)]
    idx = {h: i for i, h in enumerate(header)}

    def g(r, name):
        i = idx.get(name)
        return r[i] if i is not None and i < len(r) else None

    firms = {}
    for r in rows:
        name = str(g(r, 'Hizmet Alan İşyeri Unvanı') or '').strip()
        sgk = str(g(r, 'Hizmet Alan İşyeri SGK/DETSİS No') or '').strip()
        if not name:
            continue
        status = str(g(r, 'Sözleşme Statüsü') or '')
        if status and 'Devam' not in status:
            continue
        key = sgk or name
        f = firms.setdefault(key, {
            'company_name': name,
            'sgk_sicil_no': sgk,
            'nace_code': nace_from_sgk(sgk),
            'city': str(g(r, 'Hizmet Alan İşyeri İli') or '').strip(),
            'hazard_class': str(g(r, 'Hizmet Alan İşyeri Tehlike Sınıfı') or '').strip(),
            'emp_total': 0,
            'igu_name': '', 'igu_cert_no': '',
            'ih_name': '', 'ih_cert_no': '',
            'contract_start': ''
        })
        try:
            f['emp_total'] = max(f['emp_total'], int(float(g(r, 'Hizmet Alan İşyeri Çalışan Sayısı') or 0)))
        except Exception:
            pass
        start = g(r, 'Sözleşme Başlangıç Tarihi')
        if start and hasattr(start, 'strftime'):
            ds = start.strftime('%d.%m.%Y')
            if not f['contract_start']:
                f['contract_start'] = ds
        cert_type = str(g(r, 'Görevlendirilen Kişi Sertifika Tipi') or '')
        person = str(g(r, 'Görevlendirilen Kişi Ad Soyad') or '').strip()
        cert_no = str(g(r, 'Görevlendirilen Kişi Sertifika No') or '').strip()
        if 'Hekim' in cert_type:
            if not f['ih_name']:
                f['ih_name'], f['ih_cert_no'] = person, cert_no
        elif 'Uzman' in cert_type:
            if not f['igu_name']:
                f['igu_name'], f['igu_cert_no'] = person, cert_no
    out = sorted(firms.values(), key=lambda x: x['company_name'])
    sys.stdout.reconfigure(encoding='utf-8')
    print(json.dumps(out, ensure_ascii=False))


if __name__ == '__main__':
    main(sys.argv[1])
