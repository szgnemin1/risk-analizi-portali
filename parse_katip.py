# Copyright (c) 2026 Mehmet Emin Sezgin (szgn_emin) <m.e.sezgin04@gmail.com>. Lisans: PolyForm Noncommercial 1.0.0 — Kaynak kod açıktır; yazılı izin olmadan satılamaz, ticari amaçla kullanılamaz veya ücretli bir sisteme dahil edilemez.
import sys
import os
import warnings
warnings.filterwarnings('ignore')
if hasattr(sys.stdout, 'reconfigure'):
    sys.stdout.reconfigure(encoding='utf-8')
if hasattr(sys.stderr, 'reconfigure'):
    sys.stderr.reconfigure(encoding='utf-8')
import fitz # PyMuPDF
import re
import json
import sqlite3

def _normalize_hazard_class(val):
    clean = str(val or "").replace("*", "").strip()
    if not clean:
        return ""
    low = clean.lower().replace("ı", "i").replace("i\u0307", "i")
    if low == "az tehlikeli":
        return "Az Tehlikeli"
    if low == "tehlikeli":
        return "Tehlikeli"
    if low in ("cok tehlikeli", "çok tehlikeli"):
        return "Çok Tehlikeli"
    return ""


def _load_seed_nace_candidates(nace_prefix):
    seed_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "data", "nace_codes.json")
    if not os.path.exists(seed_path):
        return []
    try:
        with open(seed_path, "r", encoding="utf-8") as f:
            records = json.load(f)
        leaf_matches = [
            {
                "code": str(r.get("code", "")).strip(),
                "description": str(r.get("description", "")).strip(),
                "hazard_class": _normalize_hazard_class(r.get("hazard_class"))
            }
            for r in records
            if str(r.get("code", "")).startswith(nace_prefix) and r.get("is_leaf")
        ]
        if leaf_matches:
            return sorted(leaf_matches, key=lambda x: x["code"])
        all_matches = [
            {
                "code": str(r.get("code", "")).strip(),
                "description": str(r.get("description", "")).strip(),
                "hazard_class": _normalize_hazard_class(r.get("hazard_class"))
            }
            for r in records
            if str(r.get("code", "")).startswith(nace_prefix)
        ]
        return sorted(all_matches, key=lambda x: x["code"])
    except Exception as e:
        sys.stderr.write(f"NACE seed fallback error: {e}\n")
        return []


def find_best_nace(company_name, sgk_no, db_path):
    if not sgk_no or len(sgk_no) < 6:
        return None, []
    
    nace_prefix = f"{sgk_no[1:3]}.{sgk_no[3:5]}" # e.g. 56.10 or 47.24
    
    cand_list = []
    try:
        conn = sqlite3.connect(db_path)
        cursor = conn.cursor()
        
        candidates = cursor.execute("""
            SELECT code, description, hazard_class, is_leaf 
            FROM nace_codes 
            WHERE code LIKE ? AND is_leaf = 1
            ORDER BY code
        """, (f"{nace_prefix}%",)).fetchall()
        
        if not candidates:
            candidates = cursor.execute("""
                SELECT code, description, hazard_class, is_leaf 
                FROM nace_codes 
                WHERE code LIKE ?
                ORDER BY code
            """, (f"{nace_prefix}%",)).fetchall()
            
        cand_list = [
            {
                "code": c[0],
                "description": c[1],
                "hazard_class": _normalize_hazard_class(c[2])
            }
            for c in candidates
        ]
        conn.close()
    except Exception as e:
        sys.stderr.write(f"NACE lookup error: {e}\n")

    if not cand_list:
        cand_list = _load_seed_nace_candidates(nace_prefix)
        
    # Keyword scoring
    words = [w.lower() for w in re.split(r'[\s,.-]+', company_name) if len(w) > 3]
    best = None
    best_score = -1
    for c in cand_list:
        desc = c["description"].lower()
        score = sum(2 for w in words if w in desc)
        if score > best_score:
            best_score = score
            best = c
            
    if not best and cand_list:
        best = cand_list[0]
        
    return best, cand_list

def parse_single_pdf(pdf_path):
    doc = fitz.open(pdf_path)
    page = doc[0]
    blocks = page.get_text("blocks")
    
    y_lines = {}
    for b in blocks:
        t = b[4].strip()
        if not t: continue
        y_group = round(b[1] / 6.0) * 6
        if y_group not in y_lines:
            y_lines[y_group] = []
        y_lines[y_group].append((b[0], t))
        
    full_text = page.get_text()
    
    data = {
        "doc_type": "uzman" if ("İŞ GÜVENLİĞİ" in full_text.upper() or "İGU-" in full_text) else "hekim",
        "contract_id": "",
        "contract_date": "",
        "employer_name": "",
        "person_name": "",
        "person_cert_no": "",
        "person_tc": "",
        "osgb_name": "CANKAYA ORTAK SAĞLIK GÜVENLİK BİRİMİ MÜHENDİSLİK EĞİTİM DANIŞMANLIK HİZMETLERİ SANAYİ VE TİCARET LİMİTED ŞİRKETİ",
        "osgb_cert_no": "OSGB-4501",
        "company_name": "",
        "company_address": "",
        "company_city": "",
        "company_sgk": "",
        "employee_count": 0,
        "hazard_class": "",
        "nace_code": "",
        "nace_description": ""
    }
    
    for y in sorted(y_lines.keys()):
        items = [t for x, t in sorted(y_lines[y], key=lambda item: item[0])]
        line_text = " ".join(items)
        
        # 1. Sözleşme Onay / Başlangıç Tarihi
        if "Sözleşme Onay Tarihi" in line_text or "Sözleşme Başlangıç Tarihi" in line_text:
            dm = re.search(r'\b(\d{2}\.\d{2}\.\d{4})\b', line_text)
            if dm and not data["contract_date"]:
                data["contract_date"] = dm.group(1)
                
        # 2. Employer (Onaylayan)
        if "Hizmet Alan İşyeri Onaylayan" in line_text or ("Hizmet Alan" in line_text and "Onaylayan" in line_text):
            cand = items[-1].lstrip(':').strip()
            if cand and "Onaylayan" not in cand and len(cand) > 2:
                data["employer_name"] = cand
        if 265 <= y <= 280 and not data["employer_name"]:
            for x, t in sorted(y_lines[y], key=lambda item: item[0]):
                if x > 150:
                    cand = t.lstrip(':').strip()
                    if cand and "Onaylayan" not in cand:
                        data["employer_name"] = cand
                        
        # 3. Person Info
        if "TC Kimlik No" in line_text or (370 <= y <= 385):
            m_tc = re.search(r'\b(\d{11})\b', line_text)
            if m_tc: data["person_tc"] = m_tc.group(1)
            
        if "Sertifika No" in line_text or (400 <= y <= 415):
            m_cert = re.search(r'\b(İGU-\d+|İH-\d+|DSP-\d+)\b', line_text)
            if m_cert: data["person_cert_no"] = m_cert.group(1)
            
        if 385 <= y <= 400:
            for x, t in sorted(y_lines[y], key=lambda item: item[0]):
                if x > 150:
                    cand = t.lstrip(':').strip()
                    if cand and cand not in ['Ad Soyad', ':']:
                        data["person_name"] = cand
                        
        # 4. Hizmet Alan Unvan
        if 520 <= y <= 535:
            for x, t in sorted(y_lines[y], key=lambda item: item[0]):
                if x > 150:
                    cand = t.lstrip(':').strip()
                    if cand and cand not in ['Unvan', ':']:
                        data["company_name"] = cand
                        
        # 5. Hizmet Alan Adres
        if 535 <= y <= 555:
            for x, t in sorted(y_lines[y], key=lambda item: item[0]):
                if 'MAH' in t.upper() or 'CAD' in t.upper() or 'SOK' in t.upper() or 'NO:' in t.upper():
                    clean = re.sub(r'^(:\s*|Adres\s*|\n)+', '', t, flags=re.IGNORECASE).strip()
                    clean = clean.replace('\n', ' ').strip()
                    data["company_address"] = clean
                    
        # 6. İl
        if 550 <= y <= 565:
            for x, t in sorted(y_lines[y], key=lambda item: item[0]):
                if x > 150:
                    cand = t.lstrip(':').strip()
                    if cand and 'İl' not in cand:
                        data["company_city"] = cand
                        
        # 7. SGK/DETSİS No
        if 565 <= y <= 580:
            m_sgk = re.search(r'\b(\d{24,26})\b', line_text)
            if m_sgk:
                data["company_sgk"] = m_sgk.group(1)
                
        # 8. Çalışan Sayısı
        if 580 <= y <= 595:
            for x, t in sorted(y_lines[y], key=lambda item: item[0]):
                if x > 150:
                    cand = t.lstrip(':').strip()
                    if cand.isdigit():
                        data["employee_count"] = int(cand)
                        
        # 9. Tehlike Sınıfı
        if 595 <= y <= 610:
            m_hz = re.search(r'(Çok Tehlikeli|Tehlikeli|Az Tehlikeli)', line_text)
            if m_hz:
                data["hazard_class"] = m_hz.group(1)

    # Fallbacks from raw full_text
    if not data["contract_date"]:
        dm = re.findall(r'\b(\d{2}\.\d{2}\.\d{4})\b', full_text)
        if dm: data["contract_date"] = dm[0]
    if not data["person_tc"]:
        m_tc = re.search(r'\b(\d{11})\b', full_text)
        if m_tc: data["person_tc"] = m_tc.group(1)
    if not data["person_cert_no"]:
        m_cert = re.search(r'\b(İGU-\d+|İH-\d+|DSP-\d+)\b', full_text)
        if m_cert: data["person_cert_no"] = m_cert.group(1)
    if not data["company_sgk"]:
        all_nums = re.findall(r'\b(\d{24,26})\b', full_text)
        if all_nums:
            data["company_sgk"] = all_nums[-1]
            
    return data

def main():
    if len(sys.argv) < 2:
        print(json.dumps({"error": "No PDF files provided"}))
        sys.exit(1)
        
    db_path = os.path.join(os.path.dirname(__file__), 'isg_database.db')
    
    parsed_docs = []
    for p in sys.argv[1:]:
        if os.path.exists(p):
            try:
                res = parse_single_pdf(p)
                res["file_path"] = p
                res["file_name"] = os.path.basename(p)
                parsed_docs.append(res)
            except Exception as e:
                sys.stderr.write(f"Error parsing {p}: {e}\n")
                
    if not parsed_docs:
        print(json.dumps({"error": "No valid documents parsed"}))
        sys.exit(1)
        
    # Merge documents into unified data
    merged = {
        "company_name": "",
        "company_sgk": "",
        "company_address": "",
        "company_city": "",
        "hazard_class": "",
        "employee_count": 0,
        "employer_name": "",
        "contract_date": "",
        "specialist_name": "",
        "specialist_cert_no": "",
        "specialist_tc": "",
        "doctor_name": "",
        "doctor_cert_no": "",
        "doctor_tc": "",
        "osgb_name": "CANKAYA ORTAK SAĞLIK GÜVENLİK BİRİMİ MÜHENDİSLİK EĞİTİM DANIŞMANLIK HİZMETLERİ SANAYİ VE TİCARET LİMİTED ŞİRKETİ",
        "osgb_cert_no": "07.09.2023 / OSGB-4501",
        "nace_code": "",
        "nace_description": "",
        "nace_candidates": []
    }
    
    for doc in parsed_docs:
        if doc.get("company_name") and not merged["company_name"]:
            merged["company_name"] = doc["company_name"]
        if doc.get("company_sgk") and not merged["company_sgk"]:
            merged["company_sgk"] = doc["company_sgk"]
        if doc.get("company_address") and not merged["company_address"]:
            merged["company_address"] = doc["company_address"]
        if doc.get("company_city") and not merged["company_city"]:
            merged["company_city"] = doc["company_city"]
        if doc.get("hazard_class") and not merged["hazard_class"]:
            merged["hazard_class"] = doc["hazard_class"]
        if doc.get("employee_count") and (merged["employee_count"] == 0 or doc["employee_count"] > merged["employee_count"]):
            merged["employee_count"] = doc["employee_count"]
        if doc.get("employer_name") and not merged["employer_name"]:
            merged["employer_name"] = doc["employer_name"]
        if doc.get("contract_date") and not merged["contract_date"]:
            merged["contract_date"] = doc["contract_date"]
            
        if doc.get("doc_type") == "uzman":
            if doc.get("person_name"): merged["specialist_name"] = doc["person_name"]
            if doc.get("person_cert_no"): merged["specialist_cert_no"] = doc["person_cert_no"]
            if doc.get("person_tc"): merged["specialist_tc"] = doc["person_tc"]
        elif doc.get("doc_type") == "hekim":
            if doc.get("person_name"): merged["doctor_name"] = doc["person_name"]
            if doc.get("person_cert_no"): merged["doctor_cert_no"] = doc["person_cert_no"]
            if doc.get("person_tc"): merged["doctor_tc"] = doc["person_tc"]

    # Kullanıcı isteği: PDF / SGK sicilden NACE kodu otomatik alınmasın (bazen SGK'daki NACE ile gerçek faaliyet aynı değil)
    merged["nace_code"] = ""
    merged["nace_description"] = ""
    if merged["company_sgk"]:
        _, cands = find_best_nace(merged["company_name"], merged["company_sgk"], db_path)
        merged["nace_candidates"] = cands

    output = {
        "success": True,
        "files_count": len(parsed_docs),
        "data": merged,
        "docs": [
            {
                "file_name": d["file_name"],
                "doc_type": d["doc_type"],
                "person_name": d["person_name"],
                "person_cert_no": d["person_cert_no"],
                "contract_date": d["contract_date"]
            }
            for d in parsed_docs
        ]
    }
    
    print(json.dumps(output, ensure_ascii=True))

if __name__ == '__main__':
    main()
