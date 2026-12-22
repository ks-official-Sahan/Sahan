# Search and AI visibility plan (2026-12-21)

Goal: searches for any of the owner's names, and "<client site> developer", return this site and his own profiles first, and AI assistants (Google AI Mode, Gemini, ChatGPT) describe one person, in Tangalle, with this site as the main source.

Canonical host until July 2027: `https://sahansachintha.vercel.app` (switched from sahansac.vercel.app on 2026-12-21, because the client developer pages and npm homepages already link there). `sahansac.vercel.app` serves the same pages with a canonical to it. The Person `@id` stays `https://sahansachintha.com/#person` (a fixed identifier, not a link).

## What the Search Console exports showed (2026-12-21)

| Property | Indexed | Not indexed | Reasons |
|---|---|---|---|
| sahansac.vercel.app | 14 | 13 | 10 Discovered, not indexed; 3 noindex |
| sahansachintha.vercel.app | 8 | 10 | 5 Alternate with canonical (expected); 3 noindex; 2 Crawled, not indexed |

- Since the switch, "Alternate page with proper canonical tag" will move to the sahansac.vercel.app property and its indexed count will fall while sahansachintha.vercel.app rises. That is expected. Do not "fix" it.
- The 3 noindex pages are deliberate (project stubs that are not live or demo, short progress notes under 300 words, preview pages). Check the list in Search Console. If a page there should rank, make it live/demo or longer, not just indexable.
- "Discovered, not indexed" (10) is crawl budget on a new host with few links. It clears with internal links, backlinks from the client developer pages, and time. Use URL Inspection, then Request indexing, for the 10 works pages first.

## Changed on the site in this pass

- `config/site.ts` `Identity`: every alias, full legal name, one home location (Tangalle, near Matara, Southern Province; also Colombo), education, own profiles, and client developer pages. Single source for the three below.
- Person JSON-LD (every page): `alternateName` with all aliases, `givenName`/`additionalName`/`familyName`, `homeLocation` and `address` with Tangalle, `nationality`, `alumniOf`, wider `knowsAbout`, `sameAs` with all 16 own profiles, `subjectOf` the 9 client developer pages.
- `llms.txt`: full name, aliases, location, education, a Profiles section and a Developer pages section.
- New `/humans.txt` (it answered 404).
- Works page titles are now "<Project> developer case study | Sahan Sachintha" (were cut mid-phrase, e.g. "Valorem: Dubai real estate brokerage with"). Matches "valorem website developer", "green roamer developer" and similar searches. CreativeWork JSON-LD gets `sameAs` the live client site when it has one.

## Second pass (2026-12-21, later)

Found on the live site (master 9e94e4c): `/humans.txt` and the first pass are live, but canonicals, `robots.txt` `Sitemap:` and the sitemap index still say `sahansac.vercel.app`. The code defaults to sahansachintha.vercel.app, so the Vercel `SITE_URLS` variable must list sahansac first (it goes in front of the defaults). Search Console's "Alternate page with proper canonical tag" (5) on sahansachintha.vercel.app is that canonical.

Changed:

- Footer, every page: "Also known as Sahan Sac, Sahan Subasinghe, King Sahan · Subasinghe Arachchige Sahan Sachintha" as visible text. Google matches name queries on page text; JSON-LD `alternateName` alone did not make "Sahan Subasinghe" return the site.
- Footer "Elsewhere" adds LinkedIn and npm (visible links to own profiles).
- Home title "Sahan Sachintha (Sahan Sac) | Full-Stack Software Engineer" (58 characters). Description and `Site.location` (footer, contact, CV, chatbot) name Tangalle.
- `sameAs` drops sahansachintha.com and sahansac.com: they do not resolve. Add them back when the domains return.
- `developerPages` adds d.valoremrealestate.ae/developer and valorem-ae.vercel.app/developer (both answer 200).

After deploy, in order:

1. Done 2026-12-22: `SITE_URLS` reordered in Vercel. All 34 sitemap URLs answer 200 on sahansachintha.vercel.app with a self canonical and no noindex, and were submitted through IndexNow (Bing and indexnow.org both answered 202).
2. Done 2026-12-22: sahansac.vercel.app and sahans.vercel.app redirect (308) to sahansachintha.vercel.app.
3. Search Console on sahansachintha.vercel.app: resubmit the sitemap, then URL Inspection, Request indexing for `/`, `/about`, `/works`, `/cv` and each works page. Bing: submit the sitemap, and send the same URLs through IndexNow.
4. d.valoremrealestate.ae/developer still links sahansac.vercel.app in two places: change to sahansachintha.vercel.app.

## Third pass (2026-12-22)

State: sahansac.vercel.app and sahans.vercel.app answer 308 to sahansachintha.vercel.app. Preferred custom domain when it returns: sahansachintha.com, which matches the name and the Person `@id`.

Changed on the site:

- About has a "Who is Sahan Sachintha?" section (`components/about/AboutFacts.tsx`): full name, aliases, location, employer, education, handles. Title and description answer the same question.
- Works titles drop "case study" whole when it does not fit (`projectPageTitle`), instead of ending in "developer case".
- `sameAs` drops the site's own hosts, which now redirect. `developerPages` drops lakeviewtangalle.com/developer/cv, which redirects to this site's `/cv`.
- The degree has one source, `Identity.education`, used by the CV, About and llms.txt.

### Client developer pages: audit

All 10 answer 200, are indexable, link to sahansachintha.vercel.app and `/cv`, and use the right photo and Person `@id`. What is left:

| Page | Problem | Fix |
|---|---|---|
| d.valoremrealestate.ae, valorem-ae.vercel.app | canonical is valorem.ae/developer, which redirects (301) to the valoremrealestate.ae home page, not to a developer page | set the canonical host to a page that answers, or make valorem.ae/developer redirect to valoremrealestate.ae/developer |
| distresspropertiesindubai.com | canonical is valoremrealestate.ae/developer, so this page will not rank by itself | set the canonical to its own URL |
| ppa-rcc.vercel.app | canonical is ppa-web.vercel.app/developer (answers 200) | in Vercel set `NEXT_PUBLIC_SITE_URL=https://ppa-rcc.vercel.app` and redeploy (default in PPA-Web `frontend/lib/site.ts`) |
| all 10 | no link to the matching `/works/<slug>` page here | add one visible link, "Read the <Project> case study" |
| all 10 | every title is "Sahan Sachintha – Full-Stack Software Engineer", without the client name | "<Client> website developer: Sahan Sachintha" |
| all 10 | `sameAs` lists sahansachintha.com, www.sahansachintha.com and sahansac.vercel.app | remove the three lines in each developer `page.tsx` |

## Off-site work (owner, in priority order)

These move rankings and AI answers more than any further on-page change. Each one is a link or fact that points at the same person.

1. **Every client developer page links back.** On lakeviewtangalle.com, evision-it.com, valoremrealestate.ae, valorempropertyfinder.com, questside.ae, distresspropertiesindubai.com, d.valoremrealestate.ae, greenroamer.vercel.app, ppa-rcc.vercel.app and valorem-ae.vercel.app: one visible link to `https://sahansachintha.vercel.app`, plus `https://sahansachintha.vercel.app/works/<slug>` for that project. Their Person JSON-LD keeps `@id: https://sahansachintha.com/#person` and puts `https://sahansachintha.vercel.app` first in `url` and `sameAs`. ChatGPT currently cites d.valoremrealestate.ae instead of this site: that page must point here, with the same photo (`/me/sahan-card.jpg`).
2. **Footer credit on each client site:** "Website by Sahan Sachintha" linking to the developer page. Sitewide links from 10 real business domains are the strongest signal available.
3. **Same location everywhere.** LinkedIn, GitHub, npm, Facebook, Instagram, Skool, RocketReach: set "Tangalle, Southern Province, Sri Lanka". Today some say Matara and some Tangalle, and AI Mode splits the person into two profiles because of it.
4. **Same photo everywhere.** Use one headshot on LinkedIn, GitHub, X, npm (Gravatar), Facebook, Instagram, and the client developer pages. ChatGPT shows a wrong image because the photos differ.
5. **Website field on every profile** set to `https://sahansachintha.vercel.app`: LinkedIn (Contact info and Featured), GitHub profile and README, npm (each `@sahan-sac/*` package.json `homepage` and `author.url`), X, Instagram, TikTok, YouTube (both channels: About, links), Facebook, Skool.
6. **LinkedIn education.** ChatGPT reads Birmingham City University from LinkedIn; the CV says IIC University (via Java Institute). Make LinkedIn match the CV (or fix the CV), so sources agree.
7. **Merge the two Skool profiles and the two YouTube channels** if both are yours and one is unused; otherwise link each to the other.
8. **Names on profiles.** Use "Sahan Sachintha (Sahan Sac)" or put "Sahan Sachintha Subasinghe" in the headline or bio of LinkedIn and GitHub, so "Sahan Subasinghe" and "Sahan Sac" queries meet a profile that names both.
9. **Wikidata item** for "Sahan Sachintha" (software engineer, Sri Lanka) with aliases, GitHub, npm, LinkedIn and website. Google's knowledge graph and every AI assistant read Wikidata. Only once you have at least 2 to 3 independent references (an interview, a client case study, a conference talk); without them it gets deleted.
10. **Bing Webmaster Tools:** submit `https://sahansachintha.vercel.app/sitemap.xml`, and use IndexNow (key file already at `/a7a3dd81658743b4aaf65b1b17f6dd54.txt`) after each publish. ChatGPT and Copilot search run on Bing's index.
11. **Google Search Console:** submit the same sitemap on sahansachintha.vercel.app only; remove it from sahansac.vercel.app. On sahansac.vercel.app keep the property for monitoring, no sitemap.

## Content that fits the audience

Pick posts that answer what clients search, written from your own projects (experience is what makes them rank and get cited):

- How much does a real estate website cost in Dubai (from Valorem, QuestSide, Distress Properties)
- How long does it take to build a web app (with your real timelines)
- Website vs web app: which does a small business need
- How to hire a web developer as a non-technical owner: questions to ask
- Building a villa booking website that sells the stay (Lake View, Serene Hiriketiya)
- Remote software engineer from Sri Lanka working for a UK team: how it works

Each post: a direct answer in the first 2 sentences, a short FAQ at the end, and links to the matching works page. Short notes under 300 words stay noindex by design.

## Expectation

Name searches on a new `vercel.app` host with few backlinks move over weeks, not days. Items 1 to 5 above are the ones that change the AI answers.
