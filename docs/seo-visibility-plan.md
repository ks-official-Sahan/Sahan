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
| distresspropertiesindubai.com | canonical and the whole sitemap use valoremrealestate.ae URLs | in the live host's panel (this domain is not served by Vercel) set `NEXT_PUBLIC_BASE_URL=https://distresspropertiesindubai.com` and rebuild |
| ppa-rcc.vercel.app | canonical and sitemap use ppa-web.vercel.app | in Vercel set `NEXT_PUBLIC_SITE_URL=https://ppa-rcc.vercel.app` and redeploy |

Pushed to the nine client repos on 2026-12-22: (distresspropertiesindubai.com and valoremrealestate.ae still need a release on their own host) titles name the client ("<Client> website developer: Sahan Sachintha"), a "Read the case study" link to the matching `/works/<slug>`, and the three old hosts out of `sameAs`.

## Fourth pass (2026-12-22)

Changed on the site (see git log for what is committed):

- Client websites get the title "<Project> website developer", the H1 "<Project> website" and a first paragraph that says who built it (`isWebsiteOnly`, `projectPageTitle`, `roleInSentence`). Apps and products keep "<Project> developer case study". Titles that would pass 60 characters fall back to "<Project> developer".
- CreativeWork `sameAs` uses the project's own site link, so sites that block iframes (QuestSide) have it too.
- `contents/projects.ts`: "PPA: Rajapaksha Central College" is now "PPA RCC". The live title comes from the database, so it also has to be changed in the admin panel.
- Legal name is "Subasin Arachchige Sahan Sachintha" (owner, 2026-12-22). "Subasinghe" is the everyday spelling and stays in the footer. Degree: BEng (Hons) in Software Engineering, IIC University of Cambodia.
- About: visible profile links and a line that tells this Sahan Sachintha apart.
- `Identity.profiles`: one YouTube URL. The two listed were the same channel.

Client developer pages, re-measured 2026-12-22. All answer 200, are indexable, link to this site, and use the right photo and Person `@id`. Still open:

| Page | Problem | Fix |
|---|---|---|
| d.valoremrealestate.ae, valorem-ae.vercel.app | canonical is `valorem.ae/developer`, which redirects to the valoremrealestate.ae home page. The origin is pinned in code, so an environment variable does not change it | `ValoremAdminPanel/app/(public)/developer/page.tsx`: set the page URL to `https://d.valoremrealestate.ae/developer`, deploy |
| valoremrealestate.ae | old build live: old title, no link to `/works/valorem-real-estate`, sahansac.vercel.app in `sameAs`. The new build is already on valoremrealestate.vercel.app | release current `main` on Hostinger |
| distresspropertiesindubai.com | old build live, no works link, canonical points to valoremrealestate.ae | release current `main` with `NEXT_PUBLIC_BASE_URL=https://distresspropertiesindubai.com` set before the build |
| ppa-rcc.vercel.app | canonical is ppa-web.vercel.app | Vercel: `NEXT_PUBLIC_SITE_URL=https://ppa-rcc.vercel.app`, redeploy |

QuestSide, valoremrealestate.ae and Valorem Property Finder publish the same 64 listing URLs, so they compete with each other in search.

## Live check (2026-12-22, after the fourth pass)

Read-only check of production. All 34 sitemap URLs answer 200 with a self canonical, `index, follow`, one H1, a unique title and description, valid JSON-LD and alt attributes. The fourth pass is live. `/` and articles answer Markdown to `Accept: text/markdown`; other pages answer HTML by design. Rankings and Core Web Vitals were not measured.

| Finding | Where | Fix |
|---|---|---|
| Article author is "Sahan" with no Person `@id`, so articles are not tied to the main identity | all 5 indexable articles: JSON-LD and `meta author`. `postJsonLd` adds the `@id` only when the name equals `SiteMetadata.author` | owner: set the admin account name to "Sahan Sachintha". Articles pick it up within about 10 minutes (300 s cache) |
| Titles cut mid-phrase: "Redis: In-Memory Data Store for", "Security Risks of Vibe Coding & Smart", "Unpacking Claude Opus 5.5: A Leap in AI" | `documentTitle` in `lib/seo/copy.ts` cuts the title to keep the name | fixed in code, not deployed: `documentTitle` drops the name or cuts at the colon |
| `/cv` and `/privacy/request` are linked from one page each | internal links | fixed in code, not deployed: `/cv` is in the footer. `/privacy/request` needs no more links |
| Still open from the fourth pass | the four client developer page rows, the "PPA RCC" rename, the Property Finder webhook post | see above |

## Fifth pass (2026-12-22)

The Search Console exports end on 2026-12-18, before the host switch and the redirects, so they describe the old setup. Export them again in January.

Changed on the site (see git log for what is committed):

- Blog titles are never cut mid-phrase. When the name does not fit, the title stands alone, or shortens at its colon (`documentTitle`).
- Articles by the account named "Sahan" are credited to "Sahan Sachintha" with the Person `@id`. No admin change is needed.
- Client website pages link to the developer page on that client's site (`developerPageOf`). Until now most of those pages had no visible link from this site.
- The footer links `/cv`. The footer no longer carries hidden (`sr-only`) names: text that only search engines see breaks Google's spam policy on hidden text. Those names stay in the JSON-LD and llms.txt.
- Sitemap `lastmod` for pages and works is at least the date the templates changed (`TEMPLATES_REVISED`). It said September, which gave Google no reason to recrawl.
- `contents/projects.ts` lists the stack of six client sites, read from each repo's `package.json`. The live pages read the database, so this shows after `pnpm db:sync-projects`, which also applies the "PPA RCC" name and overwrites admin edits to those works.
- E2E on `master` stopped before its first test because no spec requested `/humans.txt`. It has one now.

### Search Console: do this first

sahansac.vercel.app now redirects every path, including its verification file. Google does not follow a redirect to another domain for a verification file, so that property will lose its verification. Google recommends the HTML tag method for a site that redirects everything.

1. Open the sahansac.vercel.app property, Settings, Ownership verification, HTML tag. Copy the tag. It has to be added to this site's `<head>` (it is not there today).
2. After the deploy, verify sahansac.vercel.app with the tag.
3. In that property: Settings, Change of address, and choose sahansachintha.vercel.app. This tells Google to prefer the new host. Keep the redirects for at least 180 days.
4. Do not start a second move to sahansachintha.com until this one has settled: Google advises against chained moves.

### Blog topics from the two 2026-12-21 lists

Use the "web app development" list. Its readers hire developers. The "sahan sachintha" list is career advice for job seekers: it brings the wrong readers and does nothing for name searches, so skip it.

| Order | Post | Ideas covered | State |
|---|---|---|---|
| 1 | How to hire a web developer when you are not technical | 2, 3, 5, 7, 11, 14, 18, 26, 32, 34 | drafted: `docs/drafts/hire-web-developer-non-technical.md` |
| 2 | Real estate website cost in Dubai | 1, 27, 28 | drafted, needs prices |
| 3 | Website or web app: which one you need | 4, 21, 33 | not written |
| 4 | How long a web app takes to build | 8, 12, 24, 30 | needs real timelines |
| 5 | Can AI tools build my web app? | 9, 13 | not written; link to the vibe coding post |

## Content and indexing pass (2026-12-22)

Changed in code (not deployed yet):

- Unfilled "(Add an image here ...)" editor prompts are removed from public posts (`dropImagePrompts`). Two are live in the Claude Opus 5.5 post. The admin editor still shows them.
- Descriptions that must be shortened end on a whole phrase with "…" instead of "along with its".
- Publishing or editing a post or a Work pings IndexNow for the changed pages (`notifyIndexNow`, called by `invalidate`). It needs `INDEXNOW_KEY` in Vercel, equal to the name of the key file in `public/`.

Search Console, sahansac.vercel.app:

- The verification file on that host now redirects (308) to sahansachintha.vercel.app. Google does not follow redirects to another domain for that file, so ownership of the old property will lapse after a grace period.
- While it is still verified, try Settings, Change of address, from sahansac.vercel.app to sahansachintha.vercel.app. Google asks for a 301 from the old home page and does not mention 308. If the check refuses it, set that domain's redirect to 301 in Vercel. Google's page does not say whether vercel.app hosts are accepted.

Posts to act on in the admin panel:

| Post | Problem | Action |
|---|---|---|
| Valorem Property Finder Webhook Setup | a client's internal runbook: their live webhook address, CRM vendor and account steps | unpublish |
| Unpacking Claude Opus 5.5 | no measured facts ("is expected to show"), compares against GPT-4o and Gemini 1.5 Pro | unpublish, or rewrite from real use |
| Redis, React Query | generic; the official documentation answers the same searches | keep, add an example from a real project |

The two Reddit topic lists (80 titles):

- "sahan sachintha" list: skip all 40. They are job-seeker topics. Those readers do not hire, and the site shows no hiring or recruiting experience to back the advice.
- "web app development" list: the audience is right, but the plain titles are held by HubSpot, BDC and Business.com. Write only where a real project gives the answer: cost (1, 6, 27, 28) as the Dubai real estate post; hiring for non-technical owners (2, 3, 5, 7, 11, 14, 29, 32) as one post, not eight; web app or website (4, 9, 33); timelines (8, 24, 30) once there are real ones.
- New draft, outside both lists: `docs/drafts/villa-website-direct-bookings.md`.

## Tracking: recheck monthly

Signed out, English, one check each. "Not in top 10" means not on the first page. Copy the table under a new date each month; do not overwrite it.

### 2026-12-22

| Search | Google (signed out) | Google AI | Gemini | ChatGPT |
|---|---|---|---|---|
| Sahan Sachintha | about 7th (home), 9th (CV) | not checked | not checked | not checked |
| Sahan Sac | 2nd (listed as sahansac.vercel.app); npm mirror 4th | not checked | not checked | not checked |
| Sahan Subasinghe | not in top 10 | not checked | not checked | not checked |
| Sahan Sachintha Subasinghe | not in top 10 | not checked | not checked | not checked |
| Sahan Sachintha Subasinghe Arachchi | not in top 10 | not checked | not checked | not checked |
| valorem real estate website developer | not in top 10 | not checked | not checked | not checked |
| lake view tangalle developer | not in top 10 (booking sites); it ranked in the owner's own signed-in results | not checked | not checked | not checked |
| green roamer developer | 7th (`/works/green-roamer`) | not checked | not checked | not checked |
| ppa rcc website developer | not in top 10 | not checked | not checked | not checked |
| evision it website developer | not in top 10 | not checked | not checked | not checked |
| quest side developer | not in top 10 (SideQuest VR) | not checked | not checked | not checked |
| who is Sahan Sachintha software engineer Tangalle | not checked | AI Mode: one person, Tangalle, Datalake Creative. Wrong degree (BSc, Birmingham City University). Sources: LinkedIn and Facebook, not this site. Mentions "a separate freelance LinkedIn profile listed in Tangalle" | not checked | not checked |

Bing, "Sahan Sachintha": 5th sahans.vercel.app, 6th and 9th sahansac.vercel.app. Bing has not followed the redirects to the main host yet.

### Baseline 2026-12-21 (owner's own results, possibly personalised)

| Search | Google | AI answers |
|---|---|---|
| Sahan Sachintha | about 7th | AI Mode splits one person into two (Tangalle, Matara). ChatGPT: wrong photo, cites d.valoremrealestate.ae. Gemini cites sahansac.vercel.app |
| Sahan Sac | site not found | AI Overview correct; AI Mode also suggests Turkish cookware |
| Sahan Subasinghe | nothing | not recorded |
| Sahan Sachintha Subasinghe | only Facebook and Instagram | not recorded |
| Sahan Sachintha Subasinghe Arachchi | nothing | says no such person |
| lake view tangalle developer | ranks | not recorded |

## Off-site work (owner, in priority order)

These move rankings and AI answers more than any further on-page change. Each one is a link or fact that points at the same person.

1. **Every client developer page links back.** On lakeviewtangalle.com, evision-it.com, valoremrealestate.ae, valorempropertyfinder.com, questside.ae, distresspropertiesindubai.com, d.valoremrealestate.ae, greenroamer.vercel.app, ppa-rcc.vercel.app and valorem-ae.vercel.app: one visible link to `https://sahansachintha.vercel.app`, plus `https://sahansachintha.vercel.app/works/<slug>` for that project. Their Person JSON-LD keeps `@id: https://sahansachintha.com/#person` and puts `https://sahansachintha.vercel.app` first in `url` and `sameAs`. ChatGPT currently cites d.valoremrealestate.ae instead of this site: that page must point here, with the same photo (`/me/sahan-card.jpg`).
2. **Footer credit on each client site:** "Website by Sahan Sachintha" linking to the developer page. Sitewide links from 10 real business domains are the strongest signal available.
3. **Same location everywhere.** LinkedIn, GitHub, npm, Facebook, Instagram, Skool, RocketReach: set "Tangalle, Southern Province, Sri Lanka". Today some say Matara and some Tangalle, and AI Mode splits the person into two profiles because of it.
4. **Same photo everywhere.** Use one headshot on LinkedIn, GitHub, X, npm (Gravatar), Facebook, Instagram, and the client developer pages. ChatGPT shows a wrong image because the photos differ.
5. **Website field on every profile** set to `https://sahansachintha.vercel.app`: LinkedIn (Contact info and Featured), GitHub profile and README, npm (each `@sahan-sac/*` package.json `homepage` and `author.url`), X, Instagram, TikTok, YouTube (both channels: About, links), Facebook, Skool.
6. **LinkedIn education.** AI Mode still reads "BSc (Hons), Birmingham City University" from LinkedIn. Make the degree "BEng (Hons) in Software Engineering, IIC University of Cambodia". List the UK diplomas as separate entries.
7. **One LinkedIn profile, one Skool profile.** Google shows a second LinkedIn profile in Tangalle. If it is yours, close it or merge it. (The two YouTube links were the same channel.)
8. **Names on profiles.** Use "Sahan Sachintha (Sahan Sac)" or put "Sahan Sachintha Subasinghe" in the headline or bio of LinkedIn and GitHub, so "Sahan Subasinghe" and "Sahan Sac" queries meet a profile that names both.
9. **Wikidata item** for "Sahan Sachintha" (software engineer, Sri Lanka) with aliases, GitHub, npm, LinkedIn and website. Google's knowledge graph and every AI assistant read Wikidata. Only once you have at least 2 to 3 independent references (an interview, a client case study, a conference talk); without them it gets deleted.
10. **Bing Webmaster Tools:** submit `https://sahansachintha.vercel.app/sitemap.xml`, and use IndexNow (key file already at `/a7a3dd81658743b4aaf65b1b17f6dd54.txt`) after each publish. ChatGPT and Copilot search run on Bing's index.
11. **Google Search Console:** submit the same sitemap on sahansachintha.vercel.app only; remove it from sahansac.vercel.app. On sahansac.vercel.app keep the property for monitoring, no sitemap.

## Content that fits the audience

Pick posts that answer what clients search, written from your own projects (experience is what makes them rank and get cited):

1. What drives the cost of a real estate website in Dubai. Drafted: `docs/drafts/real-estate-website-cost-dubai.md`. Needs the owner's prices.
2. How to hire a web developer as a non-technical owner. Overlaps in part with the live "vibe coding" post, so link to it and do not repeat the security part.
3. Website or web app: which one does a small business need.
4. A villa website that wins direct bookings (Lake View Villa, Serene Villa Hiriketiya).
5. How long a web app takes to build. Needs the owner's real timelines.

Each post: a direct answer in the first 2 sentences, a short FAQ at the end, and links to the matching works page. Short notes under 300 words stay noindex by design.

## Expectation

Name searches on a new `vercel.app` host with few backlinks move over weeks, not days. Items 1 to 5 above are the ones that change the AI answers.
