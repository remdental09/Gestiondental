#!/usr/bin/env python3
"""Borrador del vademécum de Niza: extractos de las fichas públicas de la FDA (openFDA) para los principios activos del registro del ISP.

Uso: python3 scripts/vademecum/build-fda-extracts.py CARPETA_ZIPS [SALIDA.json]
  CARPETA_ZIPS: los drug-label-00NN-of-0014.json.zip de https://download.open.fda.gov/drug/label/ (14 archivos, ~1,8 GB).
Qué hace: une cada principio activo del ISP (public/datos/medicamentos-isp.json, en español) con su nombre en inglés, elige UNA ficha
por principio activo y VÍA (oral, intravenosa, oftálmica…; un solo componente, receta, sección de dosis completa, la más reciente) y guarda solo extractos con su origen (set_id y fecha).
No inventa nada: si no encuentra el principio activo en las fichas, queda en «sinFicha». Es un borrador para revisión clínica, no se usa en la app.
"""
import json, re, sys, zipfile, unicodedata, pathlib, glob, collections

ROOT = pathlib.Path(__file__).resolve().parents[2]
zips = sorted(glob.glob(str(pathlib.Path(sys.argv[1]) / "drug-label-*.json.zip")))
out_path = pathlib.Path(sys.argv[2]) if len(sys.argv) > 2 else ROOT / "public/datos/vademecum/fda-extractos.json"

def fold(s):
    return re.sub(r"\s+", " ", "".join(c for c in unicodedata.normalize("NFD", s) if unicodedata.category(c) != "Mn").lower()).strip()

SALTS_ES = r"\b(clorhidrato|hidrocloruro|cloruro|sodico|sodica|sodio|potasico|potasica|calcico|magnesico|sulfato|fosfato|acetato|citrato|maleato|tartrato|succinato|mesilato|besilato|bromhidrato|bromuro|nitrato|dipropionato|propionato|valerato|furoato|trihidrato|monohidrato|dihidrato|anhidro|anhidra|hemihidrato|de|medoxomilo|axetilo|pivoxilo|tromethamina|trometamol|hidrobromuro|lactato|gluconato|fumarato|oxalato|carbonato|hidroxido|oxido|bitartrato|clorhidrato|disodico|alfa|beta|pamoato|estearato|palmitato|tosilato|edisilato|decanoato|enantato|cipionato|undecanoato|diacetato|benzoato)\b"
SALTS_EN = r"\b(hydrochloride|hcl|sodium|potassium|calcium|magnesium|sulfate|sulphate|phosphate|acetate|citrate|maleate|tartrate|succinate|mesylate|besylate|hydrobromide|bromide|chloride|nitrate|dipropionate|propionate|valerate|furoate|trihydrate|monohydrate|dihydrate|anhydrous|hemihydrate|medoxomil|axetil|proxetil|tromethamine|lactate|gluconate|fumarate|oxalate|carbonate|hydroxide|oxide|bitartrate|disodium|pamoate|stearate|palmitate|tosylate|edisylate|decanoate|enanthate|cipionate|undecanoate|diacetate|benzoate|dihydrochloride|monosodium|hydrate)\b"

# Nombres distintos entre español (DCI) e inglés (USAN) que las reglas no resuelven.
OVERRIDES = {
 "paracetamol": "acetaminophen", "salbutamol": "albuterol", "adrenalina": "epinephrine", "epinefrina": "epinephrine", "noradrenalina": "norepinephrine",
 "acido acetilsalicilico": "aspirin", "fenitoina": "phenytoin", "levotiroxina": "levothyroxine", "rifampicina": "rifampin", "ciclosporina": "cyclosporine",
 "tiamina": "thiamine", "colecalciferol": "cholecalciferol", "ergocalciferol": "ergocalciferol", "retinol": "vitamin a", "acido ascorbico": "ascorbic acid",
 "acido folico": "folic acid", "piridoxina": "pyridoxine", "cianocobalamina": "cyanocobalamin", "glucosa": "dextrose", "dextrosa": "dextrose",
 "cafeina": "caffeine", "nistatina": "nystatin", "clorfenamina": "chlorpheniramine", "clorhexidina": "chlorhexidine", "glibenclamida": "glyburide",
 "tetraciclina": "tetracycline", "doxiciclina": "doxycycline", "eritromicina": "erythromycin", "claritromicina": "clarithromycin", "azitromicina": "azithromycin",
 "metronidazol": "metronidazole", "clindamicina": "clindamycin", "ketoprofeno": "ketoprofen", "ketorolaco": "ketorolac", "diclofenaco": "diclofenac",
 "ibuprofeno": "ibuprofen", "naproxeno": "naproxen", "dexketoprofeno": "dexketoprofen", "betametasona": "betamethasone", "dexametasona": "dexamethasone",
 "prednisona": "prednisone", "prednisolona": "prednisolone", "metilprednisolona": "methylprednisolone", "hidrocortisona": "hydrocortisone",
 "triamcinolona": "triamcinolone", "lidocaina": "lidocaine", "articaina": "articaine", "mepivacaina": "mepivacaine", "bupivacaina": "bupivacaine",
 "prilocaina": "prilocaine", "levobupivacaina": "levobupivacaine", "ropivacaina": "ropivacaine", "tramadol": "tramadol", "morfina": "morphine",
 "codeina": "codeine", "fentanilo": "fentanyl", "oxicodona": "oxycodone", "amoxicilina": "amoxicillin", "acido clavulanico": "clavulanate",
 "penicilina g": "penicillin g", "fenoximetilpenicilina": "penicillin v", "cefalexina": "cephalexin", "cefradina": "cephradine", "cefazolina": "cefazolin",
 "ceftriaxona": "ceftriaxone", "ciprofloxacino": "ciprofloxacin", "levofloxacino": "levofloxacin", "gentamicina": "gentamicin", "vancomicina": "vancomycin",
 "aciclovir": "acyclovir", "valaciclovir": "valacyclovir", "fluconazol": "fluconazole", "miconazol": "miconazole", "clotrimazol": "clotrimazole",
 "ketoconazol": "ketoconazole", "terbinafina": "terbinafine", "sildenafilo": "sildenafil", "tadalafilo": "tadalafil", "omeprazol": "omeprazole",
 "esomeprazol": "esomeprazole", "pantoprazol": "pantoprazole", "lansoprazol": "lansoprazole", "ranitidina": "ranitidine", "ondansetron": "ondansetron",
 "metoclopramida": "metoclopramide", "loratadina": "loratadine", "cetirizina": "cetirizine", "diazepam": "diazepam", "clonazepam": "clonazepam",
 "alprazolam": "alprazolam", "lorazepam": "lorazepam", "midazolam": "midazolam", "warfarina": "warfarin", "acenocumarol": "acenocoumarol",
 "heparina": "heparin", "enoxaparina": "enoxaparin", "rivaroxaban": "rivaroxaban", "apixaban": "apixaban", "clopidogrel": "clopidogrel",
 "carbamazepina": "carbamazepine", "acido valproico": "valproic acid", "valproato": "valproic acid", "lamotrigina": "lamotrigine", "levetiracetam": "levetiracetam",
 "gabapentina": "gabapentin", "pregabalina": "pregabalin", "amitriptilina": "amitriptyline", "sertralina": "sertraline", "fluoxetina": "fluoxetine",
 "escitalopram": "escitalopram", "metformina": "metformin", "glimepirida": "glimepiride", "insulina": "insulin", "atorvastatina": "atorvastatin",
 "simvastatina": "simvastatin", "rosuvastatina": "rosuvastatin", "losartan": "losartan", "enalapril": "enalapril", "amlodipino": "amlodipine",
 "atenolol": "atenolol", "propranolol": "propranolol", "furosemida": "furosemide", "hidroclorotiazida": "hydrochlorothiazide", "espironolactona": "spironolactone",
 "digoxina": "digoxin", "amiodarona": "amiodarone", "nifedipino": "nifedipine", "fluor": "fluoride", "fluoruro": "fluoride", "sodio fluoruro": "sodium fluoride",
 "benzocaina": "benzocaine", "benzidamina": "benzydamine", "tetracaina": "tetracaine", "povidona yodada": "povidone-iodine", "peroxido de hidrogeno": "hydrogen peroxide",
 "agua oxigenada": "hydrogen peroxide", "menta": "peppermint", "mentol": "menthol", "alopurinol": "allopurinol", "colchicina": "colchicine",
 "tamsulosina": "tamsulosin", "finasterida": "finasteride", "levonorgestrel": "levonorgestrel", "etinilestradiol": "ethinyl estradiol", "estradiol": "estradiol",
 "progesterona": "progesterone", "testosterona": "testosterone", "medroxiprogesterona": "medroxyprogesterone", "alendronato": "alendronate", "acido zoledronico": "zoledronic acid",
 "denosumab": "denosumab", "teriparatida": "teriparatide", "doxorubicina": "doxorubicin", "metotrexato": "methotrexate", "ciclofosfamida": "cyclophosphamide",
 "adenosina": "adenosine", "atropina": "atropine", "escopolamina": "scopolamine", "hioscina": "scopolamine", "butilescopolamina": "hyoscyamine", "efedrina": "ephedrine",
 "pseudoefedrina": "pseudoephedrine", "fenilefrina": "phenylephrine", "oximetazolina": "oxymetazoline", "dextrometorfano": "dextromethorphan", "ambroxol": "ambroxol",
 "bromhexina": "bromhexine", "acetilcisteina": "acetylcysteine", "carbocisteina": "carbocisteine", "ipratropio": "ipratropium", "tiotropio": "tiotropium", "budesonida": "budesonide",
 "fluticasona": "fluticasone", "mometasona": "mometasone", "beclometasona": "beclomethasone", "montelukast": "montelukast", "teofilina": "theophylline",
}

def variants(word):
    w = word
    out = [w]
    subs = [("ina", "ine"), ("ina", "in"), ("ilo", "il"), ("ona", "one"), ("ida", "ide"), ("ato", "ate"), ("ico", "ic"), ("ido", "ide"), ("ol", "ole"), ("azol", "azole"),
            ("xina", "xine"), ("mida", "mide"), ("o", ""), ("a", "e"), ("a", ""), ("ina", ""), ("ona", "on"), ("ano", "ane"), ("eno", "ene"), ("ato", "ate"), ("ico", "ic"),
            ("tamol", "tamol"), ("micina", "mycin"), ("cilina", "cillin"), ("ciclina", "cycline"), ("floxacino", "floxacin"), ("caina", "caine"), ("pina", "pine"), ("pino", "pine"),
            ("prazol", "prazole"), ("statina", "statin"), ("sartan", "sartan"), ("olol", "olol"), ("tidina", "tidine"), ("dipino", "dipine"), ("lol", "lol"), ("fen", "fen")]
    for a, b in subs:
        if w.endswith(a):
            out.append(w[: len(w) - len(a)] + b)
    more = []
    for v in out:
        more.append(v)
        if "f" in v: more.append(v.replace("f", "ph"))
        if "ci" in v: more.append(v.replace("ci", "cy"))
        if "ti" in v: more.append(v.replace("ti", "thi"))
        if v.startswith("e") is False and "tr" in v: more.append(v.replace("tr", "tr"))
        if "k" in v: more.append(v.replace("k", "c"))
    seen = []
    for v in more:
        if v not in seen: seen.append(v)
    return seen

def base_es(name):
    n = fold(name)
    n = re.sub(r"\([^)]*\)", " ", n)
    n = re.sub(SALTS_ES, " ", n)
    return re.sub(r"\s+", " ", n).strip()

# 1) Principios activos del ISP (con cuántos productos lo llevan)
isp = json.load(open(ROOT / "public/datos/medicamentos-isp.json"))
ingredients = collections.Counter()
for row in isp["filas"]:
    for part in re.split(r"//|;", row[2]):
        b = base_es(part)
        if b and len(b) < 60 and not re.search(r"\b(d\d+|polisacarido|serotipo|vacuna|generador)\b", b): ingredients[b] += 1

# 2) Mejor ficha de la FDA por nombre base en inglés
FIELDS = ["indications_and_usage", "dosage_and_administration", "dosage_forms_and_strengths", "contraindications", "warnings_and_cautions", "warnings", "drug_interactions", "pediatric_use", "geriatric_use", "pregnancy"]
LIMITS = {"dosage_and_administration": 2600, "indications_and_usage": 500, "dosage_forms_and_strengths": 400, "contraindications": 700, "warnings_and_cautions": 600, "warnings": 600, "drug_interactions": 800, "pediatric_use": 700, "geriatric_use": 300, "pregnancy": 400}
def base_en(sub):
    s = re.sub(SALTS_EN, " ", fold(sub))
    return re.sub(r"\s+", " ", s).strip()

best = {}  # (nombre base inglés, vía) -> (puntaje, registro). Una ficha por vía: la dosis oral no es la inyectable ni la oftálmica.
for z in zips:
    with zipfile.ZipFile(z) as zf:
        data = json.loads(zf.read(zf.namelist()[0]))
    for r in data["results"]:
        of = r.get("openfda") or {}
        subs = of.get("substance_name") or []
        if not subs or "dosage_and_administration" not in r: continue
        bases = sorted({base_en(s) for s in subs})
        if len(bases) != 1: continue  # solo fichas de un componente
        rx = "HUMAN PRESCRIPTION DRUG" in (of.get("product_type") or [])
        routes = sorted({x.lower() for x in (of.get("route") or [])})
        if len(routes) != 1: continue  # una sola vía por ficha
        # Preferir recetas, secciones de dosis completas (no el resumen) y la ficha más reciente.
        score = (1 if rx else 0, 1 if len(r["dosage_and_administration"][0]) >= 1500 else 0, r.get("effective_time", ""))
        key = (bases[0], routes[0])
        cur = best.get(key)
        if cur is None or score > cur[0]:
            ext = {k: re.sub(r"\s+", " ", r[k][0]).strip()[: LIMITS[k]] for k in FIELDS if k in r and r[k]}
            best[key] = (score, {"via": routes[0], "nombreFda": of.get("generic_name", [bases[0]])[0].lower(), "setId": r.get("set_id", ""), "fecha": r.get("effective_time", ""), "tipo": "receta" if rx else "venta libre", "extractos": ext})
    del data
    print("leído", z.split("/")[-1], "fichas por principio y vía:", len(best), flush=True)
by_base = collections.defaultdict(list)
for (b, route), (_, rec) in best.items(): by_base[b].append(rec)

# 3) Unir español → inglés
found, missing = {}, []
for es, n in ingredients.most_common():
    cands = []
    if es in OVERRIDES: cands.append(OVERRIDES[es])
    cands += variants(es)
    words = es.split(" ")
    if len(words) > 1:
        cands += [" ".join(w2 for w2 in map(lambda w: OVERRIDES.get(w, w), words))]
        cands += [" ".join(x) for x in zip(*[[OVERRIDES.get(w, v) for v in variants(w)[:3]] for w in words])]
    hit = next((c for c in cands if c in by_base), None)
    if hit: found[es] = {"productosIsp": n, "claveFda": hit, "presentaciones": sorted(by_base[hit], key=lambda x: x["via"])}
    else: missing.append((es, n))

out = {"version": 1, "borrador": True, "aviso": "Extractos de fichas públicas de la FDA (EE. UU.), en inglés. Sin revisión clínica; no usar para recetar hasta validarse.",
       "fuente": "openFDA drug label (https://open.fda.gov/apis/drug/label/)", "principiosActivos": found,
       "sinFicha": [{"principioActivo": a, "productosIsp": n} for a, n in missing]}
out_path.parent.mkdir(parents=True, exist_ok=True)
json.dump(out, open(out_path, "w"), ensure_ascii=False, separators=(",", ":"))
tot = sum(ingredients.values())
cov = sum(v["productosIsp"] for v in found.values())
print(f"principios activos del ISP: {len(ingredients)}; con ficha FDA: {len(found)}; sin ficha: {len(missing)}")
print(f"cobertura por productos del ISP: {cov}/{tot} ({100*cov/tot:.0f}%)")
print("mayores sin ficha:", missing[:40])
