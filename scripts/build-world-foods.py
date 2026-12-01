"""Build src/data/worldFoods.json from official national food-composition tables.

Each row becomes [name, kcal, protein, carbs, fats, source] per 100 g edible
portion. A row is kept only when all four numbers are present and the energy
agrees with the macros (Atwater: 4P + 4C + 9F + 7 alcohol + 2 fibre, within
max(30 kcal, 20 %)) - that catches unit slips and broken rows in the sources.

Usage (needs pandas, openpyxl, xlrd):
    python scripts/build-world-foods.py <downloads-dir>

Sources (all free official releases; credit them in the app's about/legal page):
    UK   CoFID 2021 (McCance & Widdowson), Public Health England / OHID
    AU   AFCD Release 3, Food Standards Australia New Zealand
    KR   Korean Food Composition Database 9.3 (English), RDA Korea
    WA   West African FCT 2019, FAO/INFOODS
    TH/ID/VN/KH/LA  SMILING project South-East Asia FCTs 2013 (EU FP7), via FAO/INFOODS
    BD   Food Composition Table for Bangladesh 2013 (INFS, Univ. of Dhaka / FAO)
    JP   Standard Tables of Food Composition in Japan 2015 (7th rev.), English edition, MEXT
    FR   ANSES Ciqual 2020 food composition table, English version
    IN   Indian Food Composition Tables 2017 (IFCT), NIN-ICMR
"""
import json, math, os, re, sys, warnings
import pandas as pd

warnings.filterwarnings("ignore")
D = sys.argv[1] if len(sys.argv) > 1 else os.path.expanduser("~/Downloads")
OUT = os.path.join(os.path.dirname(__file__), "..", "src", "data", "worldFoods.json")


def num(v):
    """Official-table cell -> float, or None when unknown. 'Tr'/'trace' = 0."""
    if v is None:
        return None
    if isinstance(v, (int, float)):
        return None if (isinstance(v, float) and math.isnan(v)) else float(v)
    s = str(v).strip().replace(",", ".").strip("()[]* ")
    if s.lower() in ("tr", "trace", "traces", "-", "0.0", "0"):
        return 0.0
    try:
        return float(s)
    except ValueError:
        return None


def atwater_ok(kcal, p, c, f, alc=0.0, fib=0.0):
    est = 4 * p + 4 * c + 9 * f + 7 * (alc or 0) + 2 * (fib or 0)
    return abs(est - kcal) <= max(30.0, 0.2 * kcal)


def clean_name(s):
    s = re.sub(r"\s+", " ", str(s)).strip().strip(",")
    return s[:90]


rows, rejected = [], {}

# Names that start with another food's word, so a search for that word lands on
# them: "crepe" found the crispy wafer "Crepe dentelle", "soba" a buckwheat biscuit.
LEAD_WITH_WHAT_IT_IS = [
    (r"^Crepe dentelle$", "Wafer biscuit, crispy rolled (crepe dentelle)"),
    (r"^Soba-boro \(", "Buckwheat biscuit, soba-boro ("),
]


def add(src, name, kcal, p, c, f, alc=0.0, fib=0.0):
    name = "" if name is None else str(name)
    if not name.strip() or name.lower() == "nan":
        return
    vals = (kcal, p, c, f)
    if any(v is None or v < 0 for v in vals) or kcal > 950 or p + c + f > 110:
        rejected[src] = rejected.get(src, 0) + 1
        return
    if not atwater_ok(kcal, p, c, f, alc, fib):
        rejected[src] = rejected.get(src, 0) + 1
        return
    name = clean_name(name)
    for pat, repl in LEAD_WITH_WHAT_IT_IS:
        name = re.sub(pat, repl, name)
    rows.append([name, round(kcal), round(p, 1), round(c, 1), round(f, 1), src])


def uk():
    df = pd.read_excel(os.path.join(D, "McCance_Widdowsons_Composition_of_Foods_Integrated_Dataset_2021.xlsx"),
                       sheet_name="1.3 Proximates", header=0)
    df = df.iloc[2:]
    for _, r in df.iterrows():
        add("UK", r["Food Name"], num(r["Energy (kcal) (kcal)"]), num(r["Protein (g)"]),
            num(r["Carbohydrate (g)"]), num(r["Fat (g)"]), num(r["Alcohol (g)"]) or 0, num(r["AOAC fibre (g)"]) or 0)


def au():
    df = pd.read_excel(os.path.join(D, "AFCD Release 3 - Nutrient profiles.xlsx"),
                       sheet_name="All solids & liquids per 100 g", header=2)
    df.columns = [re.sub(r"\s+", " ", str(c)).strip() for c in df.columns]
    for _, r in df.iterrows():
        kj = num(r["Energy with dietary fibre, equated (kJ)"])
        add("AU", r["Food Name"], kj / 4.184 if kj is not None else None, num(r["Protein (g)"]),
            num(r["Available carbohydrate, with sugar alcohols (g)"]), num(r["Fat, total (g)"]),
            num(r["Alcohol (g)"]) or 0, num(r["Total dietary fibre (g)"]) or 0)


def kr():
    df = pd.read_excel(os.path.join(D, "StandardFoodCompositionTableEng.xlsx"), header=None, skiprows=6)
    # cols: 4 English name, 5 kcal, 7 protein, 8 fat, 10 total carbohydrate, 18 total fibre
    for r in df.itertuples(index=False):
        tot_c, fib = num(r[10]), num(r[18])
        avail = None if tot_c is None else max(0.0, tot_c - (fib or 0))
        add("KR", r[4], num(r[5]), num(r[7]), avail, num(r[8]), 0, fib or 0)


def wa():
    path = os.path.join(D, "FAO_INFOODS_All_Datasets", "www.fao.org", "WAFCT_2019.xlsx")
    raw = pd.read_excel(path, sheet_name="03 NV_sum_39 (per 100g EP)", header=None, skiprows=3)
    # cols: 1 English name, 7 kcal, 9 protein, 10 fat, 11 available carbs, 12 fibre
    for r in raw.itertuples(index=False):
        add("WA", r[1], num(r[7]), num(r[9]), num(r[11]), num(r[10]), 0, num(r[12]) or 0)


def _col(header, *tags):
    """Index of the first header cell whose INFOODS tag (text before '(' / newline) is one of tags."""
    norm = [re.split(r"[\s(]", str(h).strip().upper(), 1)[0] for h in header]
    for t in tags:
        if t in norm:
            return norm.index(t)
    return None


# SMILING (EU FP7) South-East Asia FCTs, FAO/INFOODS. (file tag, sheet, header row 0-based, src)
SMILING = [
    ("Thailand_150513", "user FCT", 1, "TH"),
    ("Indonesia_070813", "FCT_INA_05082013_FINAL", 0, "ID"),
    ("Vietnam_180713", "WP3 FCT", 1, "VN"),
    ("_Cambodia_010813", "User FCT", 1, "KH"),
    ("Laos_010813", "FCTB", 0, "LA"),
]


# Spelling slips in the source names that would hide a food from search.
SEA_TYPOS = {r"\bStricky\b": "Sticky", r"\bTurmeris\b": "Turmeric"}


def sea():
    base = os.path.join(D, "FAO_INFOODS_All_Datasets", "www.fao.org")
    for tag, sheet, hrow, src in SMILING:
        raw = pd.read_excel(os.path.join(base, f"D3_5a_SMILING_FCT_{tag}_protected.xlsx"), sheet_name=sheet,
                            header=None, dtype=object)
        h = list(raw.iloc[hrow])
        name = next(i for i, v in enumerate(h) if re.search(r"(corrected food name|name.*engl)", str(v), re.I))
        # Cambodia lists ENERC as kJ/kcal, original/standardised: take the last kcal one.
        kcal = [i for i, v in enumerate(h) if re.match(r"\s*(ENERC|ENERGY)\b(?!T)", str(v), re.I)
                and "KJ" not in str(v).upper()][-1]
        p = _col(h, "PROTCNT", "PROT", "PROTEIN")
        f = _col(h, "FAT")
        avl = _col(h, "CHOAVLDF")
        tot = _col(h, "CHOCDF")
        fib = _col(h, "FIBTG", "FIBC")
        before = len(rows)
        for r in raw.iloc[hrow + 1:].itertuples(index=False):
            fb = num(r[fib]) if fib is not None else None
            c = num(r[avl]) if avl is not None else None
            if c is None and tot is not None and num(r[tot]) is not None:
                c = max(0.0, num(r[tot]) - (fb or 0))  # total carbs include fibre
            nm = str(r[name]).strip()
            for bad, good in SEA_TYPOS.items():
                nm = re.sub(bad, good, nm, flags=re.I)
            add(src, nm[:1].upper() + nm[1:], num(r[kcal]), num(r[p]), c, num(r[f]), 0, fb or 0)
        print(f"  {src}: +{len(rows) - before}, {rejected.get(src, 0)} rejected")


def bd():
    path = os.path.join(D, "FAO_INFOODS_All_Datasets", "www.fao.org", "FCDB_7_4_14.xlsx")
    raw = pd.read_excel(path, sheet_name="UserDB_Main_table", header=None, dtype=object)
    # cols: 0 code NN_NNNN, 1 English name, 6 "(kcal)kJ", 8 protein, 9 fat, 10 available carbs, 11 fibre
    for r in raw.iloc[1:].itertuples(index=False):
        if not re.match(r"\d\d_\d{4}$", str(r[0]).strip()):
            continue  # SD / n / group-header lines
        m = re.match(r"\s*\((\d+(?:\.\d+)?)\)", str(r[6]))
        add("BD", re.sub(r"\bJagggery\b", "Jaggery", str(r[1])),float(m.group(1)) if m else None, num(r[8]), num(r[10]), num(r[9]), 0, num(r[11]) or 0)


def jp_name(s):
    """MEXT names lead with the raw material and quote the dish:
    'Common wheat, "Udon" (thick wheat noodles), boiled'. Put the dish first so a
    search for "udon" ranks it: 'Udon (thick wheat noodles), Common wheat, boiled'."""
    s = re.sub(r"\s+", " ", str(s).replace("*", "")).strip()
    m = re.search(r'"([^"]+)"\s*(\([^)]*\))?', s)
    if not m:
        return s
    rest = (s[:m.start()] + s[m.end():]).strip(" ,")
    rest = re.sub(r"\s*,\s*,\s*", ", ", rest)
    dish = (m.group(1) + (" " + m.group(2) if m.group(2) else "")).strip()
    return f"{dish}, {rest}" if rest else dish


def jp():
    # MEXT 2015 (7th rev.) English edition: mext.go.jp/en ... 1374049_1r12_1.xlsx
    raw = pd.read_excel(os.path.join(D, "mext_2015_eng", "mext_2015_eng.xlsx"), sheet_name=0, header=None, dtype=object)
    # cols: 1 item no, 3 name, 5 kcal, 8 protein, 10 lipid, 16 total carbohydrate, 17 CHOAVLM, 20 total fibre
    for r in raw.iloc[8:].itertuples(index=False):
        if not re.match(r"\d{5}$", str(r[1]).strip()):
            continue
        tot, fib = num(r[16]), num(r[20])
        c = max(0.0, tot - (fib or 0)) if tot is not None else num(r[17])
        add("JP", jp_name(r[3]), num(r[5]), num(r[8]), c, num(r[10]), 0, fib or 0)


def fr():
    # ANSES Ciqual 2020 English (zenodo.org/records/4770202)
    raw = pd.read_excel(os.path.join(D, "ciqual_2020_eng", "ciqual_2020_eng.xls"), sheet_name=0, dtype=object)
    h = list(raw.columns)
    col = lambda pat: next(i for i, c in enumerate(h) if re.match(pat, str(c)))
    kc1, kc2 = col(r"Energy, Regulation EU.*kcal"), col(r"Energy, N x Jones.*kcal")
    p, c, f = col(r"Protein \(g"), col(r"Carbohydrate \(g"), col(r"Fat \(g")
    fib, alc = col(r"Fibres \(g"), col(r"Alcohol \(g")
    v = lambda x: 0.0 if str(x).strip().startswith("<") else num(x)  # "< 0,5" = below detection
    for r in raw.itertuples(index=False):
        kcal = v(r[kc1]) if v(r[kc1]) is not None else v(r[kc2])
        P, C, F = v(r[p]), v(r[c]), v(r[f])
        given = lambda x: re.match(r"^(\d+(,\d+)?|traces|<\s?\d+(,\d+)?)$", str(x).strip())
        if str(r[kc1]).strip() in ("-", "nan") and str(r[kc2]).strip() in ("-", "nan") \
                and all(given(r[i]) for i in (p, c, f)):
            # Ciqual leaves energy blank when a minor input (polyols, organic acids) is missing;
            # recompute with its own EU 1169/2011 factors from the macros it does have.
            kcal = 4 * P + 4 * C + 9 * F + 2 * (v(r[fib]) or 0) + 7 * (v(r[alc]) or 0)
        add("FR", r[h.index("alim_nom_eng")], kcal, v(r[p]), v(r[c]), v(r[f]), v(r[alc]) or 0, v(r[fib]) or 0)


def ind():
    # IFCT 2017 (NIN, ICMR) Table 1 Proximates, from a PDF->xlsx conversion (one sheet per page).
    # Row: code A001, name, then n, water, protein, ash, fat, TDF, IDF, SDF, CHOAVLDF, energy kJ.
    import openpyxl
    wb = openpyxl.load_workbook(os.path.join(D, "INDIANFOOD.xlsx"), read_only=True, data_only=True)
    # Table 1 runs from the first A001 until A001 comes round again (Table 2 restarts the codes).
    # Blank columns vanish in the conversion, so the row width says which are present:
    #   10 numbers: n, water, protein, ash, fat, TDF, IDF, SDF, carbs, kJ
    #    7 numbers: n, water, protein, ash, fat, carbs, kJ        (no fibre: juices)
    #    6 numbers: n, water, protein, ash, fat, kJ               (no fibre/carbs: egg, meat, fish)
    # The Atwater check in add() rejects any row this reads wrongly.
    done, started = set(), False
    for ws in wb.worksheets:
        for r in ws.iter_rows(values_only=True):
            code = str(r[0]).strip() if r and r[0] is not None else ""
            if not re.match(r"^[A-T]\d{3}$", code):
                continue
            if code == "A001" and started and "A001" in done:
                return
            started = True
            if code in done:
                continue
            cells = [str(c).replace("\n", " ").strip() for c in r[1:] if c is not None and str(c).strip()]
            if not cells:
                continue
            name = cells[0]
            vals = [num(re.sub(r"±.*", "", c)) for c in cells[1:]]
            if None in vals:
                continue
            if len(vals) == 10:
                _, _, p, _, f, tdf, _, _, c, kj = vals
            elif len(vals) == 7:
                (_, _, p, _, f, c, kj), tdf = vals, 0.0
            elif len(vals) == 6:
                (_, _, p, _, f, kj), c, tdf = vals, 0.0, 0.0
            else:
                continue  # merged cells - can't tell the columns apart
            done.add(code)
            add("IN", name, kj / 4.184, p, c, f, 0, tdf)


for fn in (uk, au, kr, wa, sea, bd, jp, fr, ind):
    try:
        before = len(rows)
        fn()
        print(f"{fn.__name__}: +{len(rows) - before} kept, {rejected.get(fn.__name__.upper(), 0)} rejected")
    except Exception as e:  # a broken source must not stop the others
        print(f"{fn.__name__}: FAILED {e!r}")

# Dedupe on normalised name; first source wins (order above).
seen, out = set(), []
for r in rows:
    k = re.sub(r"[^a-z0-9]+", " ", r[0].lower()).strip()
    if k and k not in seen:
        seen.add(k)
        out.append(r)

with open(OUT, "w", encoding="utf-8") as fh:
    json.dump(out, fh, ensure_ascii=False, separators=(",", ":"))
print(f"wrote {len(out)} foods -> {os.path.normpath(OUT)} ({os.path.getsize(OUT)//1024} KB)")
