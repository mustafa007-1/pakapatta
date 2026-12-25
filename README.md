<img src="web/public/logo.svg" width="72" alt="PakkaPata logo">

# PakkaPata (پکا پتا)

Check whether a housing society is approved or on the illegal list, and find a home in Islamabad or Rawalpindi, on one map.

"Pakka pata" means a permanent address. It also means knowing something for sure.

## What it does

- **Check a society.** Searches the schemes that CDA (Islamabad) and RDA (Rawalpindi) publish, both approved and illegal, and the schemes PHATA names for the Rawalpindi region, and shows the authority's own words with a link.
- **Find a home.** Filters live sale and rent ads by price, bedrooms, type, size in marla, legal status and what is nearby. Every home links to its ad.
- **Typical prices.** The middle asking price by bedrooms and per marla, always with the number of homes behind it. Once homes have been read on enough different days, each area also shows its price trend.
- **New projects** with the developer's prices, off by default because most of those price lists date from 2023. Old lists carry a warning.
- **Save and compare** up to four places. Searches and lists can be shared as a link.

## Put it online (once)

1. Push this folder to a public GitHub repository, on the `main` branch.
2. In the repository: **Settings > Pages > Source > GitHub Actions**.
3. Open **Actions > Update data and deploy > Run workflow**.

The site appears at `https://<user>.github.io/<repository>/`.

## Automatic updates

`.github/workflows/update-and-deploy.yml` runs every day at 06:17 Pakistan time. It reads the sources, tests the result, saves the new data and redeploys the site. It is free on public repositories and needs no keys or servers.

| Source | What | How often |
| --- | --- | --- |
| Graana.com | Homes for sale and rent, area positions | Tried daily, refused so far (see below) |
| CDA | Scheme status, illegal schemes | Daily |
| RDA | Approved and illegal schemes | Daily |
| Zameen.com | New projects | Tried daily, refused so far (see below) |
| OpenStreetMap | Boundaries, parks, schools, hospitals, stations, shops | Weekly |
| PHATA | Names of its schemes in Rawalpindi, Gujar Khan and Taxila | Weekly |
| Pakistan Bureau of Statistics | House rent across urban Pakistan, as background | Checked weekly, published monthly |
| Overture Maps | Hospitals, schools and malls missing from OpenStreetMap | Every four weeks |

**Known limit.** On the first run (23 December 2026) CDA and RDA refreshed, but Graana (403) and Zameen (401) refused GitHub's servers. The crawler does not work around a refusal, so homes and projects stay at their last good copy, with its date shown on the site, until those companies allow access or another source is added.

When something goes wrong:

- A source that is down, refuses, or returns less than 60% of last time keeps its last good copy and its old date. The site says when each source was last read.
- If every source fails, the run turns red and GitHub emails you. The site stays up.

## Rules the crawler follows

- It obeys each site's `robots.txt`. Zameen closes its Islamabad and Rawalpindi listing pages to crawlers, so those are never read; only its open new-project pages are.
- One request at a time, about one a second, under its own name. If a site refuses, it stops.
- Names and phone numbers of people who post ads are never stored. RDA's list also names private people who divided their own land; those entries are left out.

## How a legal status is decided

A society gets a stamp only when its name is **the same** as an entry on an official list, after removing words like "housing scheme". Close names are shown as "similar names", never as a verdict.

| Stamp | Meaning |
| --- | --- |
| NOC issued | Plan approved, and the NOC or final sanction is issued |
| Plan approved, NOC not shown | Only the layout plan is approved |
| Approval cancelled or disputed | An approval was cancelled or withdrawn, or the authority disputes it |
| On the illegal list | On the authority's illegal list |
| Official lists disagree | One list approves the name, another calls it illegal |
| Named by PHATA | On PHATA's page of schemes, which gives no approval status |
| Not on CDA or RDA lists | No entry with this name. Normal for DHA, cantonments, cooperatives and older areas. It means neither legal nor illegal |

An illegal or cancelled scheme gets a pin on the map only after its position is checked by a person, because a wrong pin would blame an innocent place. Three small files hold those human decisions:

- `data/curated/aliases.json`: names that mean the same society
- `data/curated/checked.json`: schemes whose position was checked
- `data/curated/notices.json`: public notices that change how an entry should be read

## Run it on your computer

Needs Python 3.10 or later and Node 20 or later. The Python side has nothing to install, except for two optional sources: `pip install -r pipeline/requirements.txt`.

```bash
python -m pipeline.build        # data files from the saved snapshots
cd web
npm ci
npm run dev                     # http://localhost:5173
```

```bash
python -m pipeline.refresh                         # read every source again (about 10 minutes)
python -m pipeline.refresh cda rda                 # only some
python -m unittest discover -t . -s pipeline/tests # pipeline tests
cd web && npm test                                 # search tests
```

On Windows, double-click `start.bat`.

## Folders

```
pipeline/sources/   one reader per source
pipeline/names.py   when two names are the same society
pipeline/legal.py   official wording to stamp
pipeline/pricing.py repeats, typing mistakes, medians
pipeline/build.py   joins everything into the site's files
pipeline/refresh.py the daily job
data/raw/           last good copy of each source
data/curated/       decisions made by a person
web/                the site (Vite, MapLibre, no framework)
web/src/sheet.js    the phone's bottom sheet: drag, flick and spring
web/src/style.css   design system for every size; wide.css and phone.css place it
```

## Limits

- Prices are asking prices from one portal, not final sale prices.
- Sizes use 1 marla = 225 sq ft, as the property sites do. CDA and some societies use a larger marla.
- An official list can be out of date or miss a scheme. This is not legal advice. Before paying, ask CDA or RDA about the exact plot, block and phase.
- This is an independent student project, not run by CDA, RDA, Graana or Zameen.

## Credits

Built by Mustafa Waheed. The idea of one map for every society comes from [GharMap](https://github.com/iAmAbdullah01/gharmap) for Lahore by Abdullah Ibn Talha. The code here is new, and GharMap's code (MIT) showed where Graana and Zameen keep the data in their pages. Map data © OpenStreetMap contributors (ODbL), tiles by OpenFreeMap, extra places by Overture Maps Foundation (CDLA Permissive 2.0), listings by Graana.com, project prices by Zameen.com, legal status by CDA and RDA, scheme names by PHATA, rent index by the Pakistan Bureau of Statistics.

## Copyright and licence

© 2026 Mustafa Waheed. The code is under the [MIT licence](LICENSE): anyone may use, change and share it, as long as this copyright notice stays with it. The data is not covered and belongs to its sources.
