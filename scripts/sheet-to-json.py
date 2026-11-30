"""Convert the student import spreadsheet (Rajtech_students_internship_*.xlsx layout) to JSON for
scripts/restore-students.mjs.  Usage: python3 scripts/sheet-to-json.py <sheet.xlsx> import-data/students.json
Keep the output in import-data/ (git-ignored): it contains personal data."""
import json, sys
import openpyxl

src, dst = sys.argv[1], sys.argv[2]
rows = list(openpyxl.load_workbook(src, read_only=True).active.iter_rows(values_only=True))
clean = lambda v: ' '.join(str(v or '').split())
out = [dict(name=clean(r[5]), email=clean(r[6]).lower(), gender=clean(r[7]).title(), dob=r[8].strftime('%Y-%m-%d'),
            father=clean(r[9]), mother=clean(r[10]), phone=str(r[14]).strip(), address=clean(r[15]),
            univRoll=str(r[3]).strip(), classRoll=clean(r[4]), paper=clean(r[11]), sem=clean(r[12]),
            session=clean(r[13]), course=clean(r[17])) for r in rows[1:] if r[5]]
json.dump(out, open(dst, 'w'), indent=1)
print(f'{len(out)} students -> {dst}')
