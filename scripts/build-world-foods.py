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
    if s.lower() in ("tr", "trace", "-", "0.0", "0"):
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


def add(src, name, kcal, p, c, f, alc=0.0, fib=0.0):
    if not name or name.lower() == "nan":
        return
    vals = (kcal, p, c, f)
    if any(v is None or v < 0 for v in vals) or kcal > 950 or p + c + f > 110:
        rejected[src] = rejected.get(src, 0) + 1
        return
    if not atwater_ok(kcal, p, c, f, alc, fib):
        rejected[src] = rejected.get(src, 0) + 1
        return
    rows.append([clean_name(name), round(kcal), round(p, 1), round(c, 1), round(f, 1), src])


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
    if not os.path.exists(path):
        return
    x = pd.ExcelFile(path)
    sheet = next((s for s in x.sheet_names if "03" in s or "nv" in s.lower()), x.sheet_names[0])
    raw = x.parse(sheet, header=None)
    # Find the header row holding the INFOODS tags.
    hdr = next(i for i in range(40) if "ENERC" in " ".join(map(str, raw.iloc[i].tolist())))
    tags = [str(t).strip() for t in raw.iloc[hdr].tolist()]

    def col(*cands):
        for c in cands:
            for i, t in enumerate(tags):
                if t.startswith(c):
                    return i
        return None

    name_i = next(i for i, t in enumerate(raw.iloc[hdr - 1].tolist()) if "english" in str(t).lower()) \
        if any("english" in str(t).lower() for t in raw.iloc[hdr - 1].tolist()) else 1
    kc = next((i for i, t in enumerate(tags) if t.startswith("ENERC") and "kcal" in str(raw.iloc[hdr + 0, i]).lower()), None)
    ik = [i for i, t in enumerate(tags) if t.startswith("ENERC")]
    kc = kc if kc is not None else (ik[1] if len(ik) > 1 else ik[0])
    p, f, c, fib, alc = col("PROT"), col("FAT"), col("CHOAVLDF", "CHOAVL"), col("FIBTG"), col("ALC")
    for r in raw.iloc[hdr + 1:].itertuples(index=False):
        add("WA", r[name_i], num(r[kc]), num(r[p]), num(r[c]) if c is not None else None, num(r[f]),
            num(r[alc]) or 0 if alc is not None else 0, num(r[fib]) or 0 if fib is not None else 0)


for fn in (uk, au, kr, wa):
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
