"""Build a myRT source JSON from a hand-written list of own papers + real references from OpenAlex.

Usage: python tools/openalex_import.py examples/yjpark.json
Needs network. Citation edges are only those OpenAlex reports (no invented edges).
"""
import json, sys, urllib.request
from collections import Counter, defaultdict

API = "https://api.openalex.org/works"
SEL = "id,doi,title,publication_year,authorships,referenced_works,cited_by_count"
# "Landmark" filter for related (non-own) works, based on global citation count in OpenAlex:
LANDMARK_MIN = 12000      # always a landmark above this
SHARED_MIN, SHARED_CITES = 2, 5000   # or cited by >= 2 own papers and >= 5000 citations
MAX_RELATED = 45          # hard cap, most-cited first
BLOCK = ("Ror2 signaling", "Advances in neural information processing systems")  # known OpenAlex mis-matches

THEMES = [
 {"id": "cancer", "label": "Cancer systems biology", "color": "#ff4fa3", "abstract": "Network and pathway views of tumors from bulk omics."},
 {"id": "het", "parent": "cancer", "label": "Tumor heterogeneity", "color": "#ff7a45"},
 {"id": "path", "parent": "cancer", "label": "Pathway activity", "color": "#ff2bd6"},
 {"id": "ml", "label": "ML for omics", "color": "#00e5ff", "abstract": "Learning from sequences and expression data."},
 {"id": "tl", "parent": "ml", "label": "Transfer learning & integration", "color": "#35f0d0"},
 {"id": "dl", "parent": "ml", "label": "Deep learning on sequences", "color": "#4aa8ff"},
 {"id": "aging", "parent": "ml", "label": "Aging omics", "color": "#b48cff", "abstract": "Single-organism omics of aging."},
 {"id": "clin", "label": "Clinical AI", "color": "#b6ff3b", "abstract": "Machine learning on heterogeneous clinical data."},
 {"id": "fed", "parent": "clin", "label": "Federated learning", "color": "#d8ff5c"},
 {"id": "maldi", "parent": "clin", "label": "MALDI-TOF resistance prediction", "color": "#ffd23b"},
 {"id": "cp", "parent": "clin", "label": "Computational pathology", "color": "#ffb347"},
]

# (doi, theme, fallback title, authors, year, url-override)
MINE = [
 ("10.1038/s44319-026-00917-y", "aging", "Loss of killifish cGAS attenuates age-related signatures but does not affect organismal life span", ["Ballhysa E", "Park Y", "Antebi A"], 2026),
 ("10.17912/micropub.biology.001989", "aging", "Deconvolution of Single-Organism Omics Resolves Cellular and Tissue Dynamics during Aging", ["Park Y", "Antebi A"], 2026),
 ("10.64898/2026.02.23.707525", "aging", "Modulation of the RNAse P/MRP complex and mitochondrial ribosome enhances cytosolic ribosome coordination …", ["Martinez-Miguel VE", "Park Y", "Antebi A"], 2026),
 ("10.1016/j.compbiomed.2025.109729", "path", "ExPDrug: Integration of an interpretable neural network and knowledge graph for pathway-based drug repurposing", ["Kim J", "Jang H", "Park Y", "Jung I", "Jo K"], 2025),
 ("10.1186/s12859-024-05788-5", "tl", "The effect of data transformation on low-dimensional integration of single-cell RNA-seq", ["Park Y", "Hauschild AC"], 2024),
 ("10.1093/bib/bbae004", "tl", "Species-Agnostic Transfer Learning for Cross-species Transcriptomics Data Integration without Gene Orthology", ["Park Y", "Muttray NP", "Hauschild AC"], 2024),
 ("10.1093/nargab/lqab104", "tl", "Transfer Learning Compensates Limited Data, Batch Effects, And Technological Heterogeneity In Single-Cell Sequencing", ["Park Y", "Hauschild AC", "Heider D"], 2021),
 ("10.3390/cancers13133148", "tl", "Integrative Analysis of Next-Generation Sequencing for Next-Generation Cancer Research toward Artificial Intelligence", ["Park Y", "Heider D", "Hauschild AC"], 2021),
 ("10.1093/bib/bbaa188", "het", "Towards multi-omics characterization of tumor heterogeneity: a comprehensive review of statistical and machine learning approaches", ["Lee D", "Park Y", "Kim S"], 2020),
 ("10.1093/bioinformatics/bty275", "dl", "DeepFam: Deep learning based alignment-free method for protein family modeling and prediction", ["Seo S", "Oh M", "Park Y", "Kim S"], 2018),
 ("10.1016/j.ymeth.2017.05.026", "path", "MIDAS: Mining differentially activated subpaths of KEGG pathways from multi-class RNA-seq data", ["Lee S", "Park Y", "Kim S"], 2017),
 ("10.1038/srep37767", "het", "Measuring intratumor heterogeneity by network entropy using RNA-seq data", ["Park Y", "Lim S", "Nam J", "Kim S"], 2016),
 ("10.1016/j.ymeth.2016.06.015", "path", "Protein Interaction Network (PIN)-based Breast Cancer Subsystem Identification and Activation Measurement", ["Lim S", "Park Y", "Hur B", "Kim M", "Han W", "Kim S"], 2016),
 ("10.1101/2024.10.18.617592", "maldi", "Effect of Data Heterogeneity in Clinical MALDI-TOF Mass Spectra Profile on Direct Antimicrobial Resistance Prediction", ["Park Y", "Weig M", "Noll C", "Bader O", "Hauschild AC"], 2024),
 ("10.5281/zenodo.13911744", "maldi", "MS-UMG: MALDI-TOF Mass Spectra and Resistance Information on Antimicrobials from University Medical Center Göttingen", ["Park Y", "Weig M", "Noll C", "Hauschild AC", "Bader O"], 2024),
 ("10.48550/arXiv.2405.20738", "fed", "Federated Random Forest for Partially Overlapping Clinical Data", ["Park Y", "Schmidt CE", "Batton BM", "Hauschild AC"], 2024),
 ("10.48550/arXiv.2605.22954", "fed", "FederatedRSF: Federated Random Survival Forests for Partially Overlapping Medical Data", ["Moradpour M", "Park Y", "Hauschild AC"], 2026),
 ("10.48550/arXiv.2609.27710", "cp", "FFM-CP: Cross-Backbone Fusion of Vision-Language Foundation Models for Few-Shot Computational Pathology", ["Nguyen AT", "Park Y", "Hauschild AC"], 2026),
]

# Citations OpenAlex lacks (e.g. brand-new preprints), as (citing_doi, cited_doi) between own papers.
# Each side is an own-paper DOI or an EXTRA_RELATED key.
MANUAL_CITES = [
 ("10.48550/arXiv.2605.22954", "10.48550/arXiv.2405.20738"),   # FederatedRSF cites Federated Random Forest
 ("10.17912/micropub.biology.001989", "doi:10.1038/s41587-019-0114-2"),   # Deconvolution... cites CIBERSORTx
 ("10.1101/2024.10.18.617592", "pmid:35013613"),                           # Effect of Data Heterogeneity... cites Weis et al.
 ("10.5281/zenodo.13911744", "pmid:35013613"),                             # MS-UMG cites Weis et al.
]

# Related works to include regardless of the landmark filter: OpenAlex lookup key -> theme.
EXTRA_RELATED = {
 "doi:10.1038/s41587-019-0114-2": "aging",   # CIBERSORTx
 "pmid:35013613": "maldi",                   # Weis et al., direct AMR prediction from MALDI-TOF (PubMed 35013613)
}

def get(url):
    req = urllib.request.Request(url, headers={"User-Agent": "myRT-importer"})
    return json.load(urllib.request.urlopen(req, timeout=40))

def fetch_by_ids(ids):
    out = {}
    ids = list(ids)
    for i in range(0, len(ids), 50):
        chunk = "|".join(x.rsplit("/", 1)[-1] for x in ids[i:i + 50])
        d = get(f"{API}?filter=openalex:{chunk}&per_page=50&select={SEL}")
        for w in d["results"]:
            out[w["id"]] = w
    return out

def authors(w):
    a = [x["author"]["display_name"] for x in w.get("authorships", [])]
    return a[:3] + (["et al."] if len(a) > 3 else [])

def main(out_path):
    mine = {}
    for doi, theme, title, auth, year in MINE:
        try:
            w = get(f"{API}/doi:{doi}?select={SEL}")
        except Exception:
            w = None
        mine[doi] = (theme, title, auth, year, w)
        print(("ok  " if w else "miss"), doi)

    cited_by_mine = defaultdict(list)           # ref OpenAlex id -> [mine doi]
    for doi, (_, _, _, _, w) in mine.items():
        for r in (w or {}).get("referenced_works", []):
            cited_by_mine[r].append(doi)
    meta = fetch_by_ids(cited_by_mine)
    mine_oa = {w["id"] for *_, w in mine.values() if w}

    seen_titles, chosen = set(), []
    for r in sorted(cited_by_mine, key=lambda r: -meta.get(r, {}).get("cited_by_count", 0)):
        w = meta.get(r)
        if not w or r in mine_oa or not w.get("title") or not w.get("publication_year"): continue
        n, shared = w["cited_by_count"], len(cited_by_mine[r])
        if not (n >= LANDMARK_MIN or (shared >= SHARED_MIN and n >= SHARED_CITES)): continue
        tkey = w["title"].lower()[:30]
        if tkey in seen_titles or any(b in w["title"] for b in BLOCK): continue
        seen_titles.add(tkey); chosen.append(r)
    chosen = chosen[:MAX_RELATED]

    papers, key_of = [], {}
    for doi, (theme, title, auth, year, w) in mine.items():
        pid = "mine:" + doi
        papers.append({"id": pid, "title": (w or {}).get("title") or title, "authors": auth, "year": (w or {}).get("publication_year") or year,
                       "theme": theme, "mine": True, "url": "https://doi.org/" + doi})
        if w: key_of[w["id"]] = pid
    for r in chosen:
        w = meta[r]
        if not w.get("title") or not w.get("publication_year"): continue
        votes = Counter(mine[d][0] for d in cited_by_mine[r])
        theme = max(votes, key=lambda t: (votes[t], -[x["id"] for x in THEMES].index(t)))
        pid = r.rsplit("/", 1)[-1]
        key_of[r] = pid
        papers.append({"id": pid, "title": w["title"], "authors": authors(w), "year": w["publication_year"],
                       "theme": theme, "url": w["doi"] or r})

    extra_id = {}
    for key, theme in EXTRA_RELATED.items():
        w = get(f"{API}/{key}?select={SEL}")
        pid = w["id"].rsplit("/", 1)[-1]
        extra_id[key] = pid
        if w["id"] not in key_of:
            meta[w["id"]] = w
            key_of[w["id"]] = pid
            papers.append({"id": pid, "title": w["title"], "authors": authors(w), "year": w["publication_year"],
                           "theme": theme, "url": w["doi"] or w["id"]})
            print("extra:", w["publication_year"], w["title"][:70])

    # Real edges only: among selected nodes, using OpenAlex referenced_works.
    cites = set()
    for r, pid in key_of.items():
        w = meta.get(r) or next((x[4] for x in mine.values() if x[4] and x[4]["id"] == r), None)
        for ref in (w or {}).get("referenced_works", []):
            if ref in key_of: cites.add((pid, key_of[ref]))
    ref = lambda x: extra_id.get(x) or "mine:" + x
    for a, b in MANUAL_CITES:
        cites.add((ref(a), ref(b)))
    json.dump({"themes": THEMES, "papers": papers, "cites": sorted(map(list, cites))},
              open(out_path, "w"), indent=1, ensure_ascii=False)
    print(f"{len(papers)} papers ({len(MINE)} mine), {len(cites)} cites -> {out_path}")

if __name__ == "__main__":
    main(sys.argv[1])
