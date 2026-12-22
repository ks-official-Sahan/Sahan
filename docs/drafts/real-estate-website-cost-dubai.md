<!--
DRAFT, not published. Paste into /admin/blog after review.
Slug: real-estate-website-cost-dubai
Title (under 60 with the site suffix): Real estate website cost in Dubai: what drives it
Meta description: What makes a Dubai real estate website cheap or expensive: listings, permit numbers, CRM feeds and lead handling, from a developer who built five for UAE brokerages.
Category: Web Development
Owner must decide before publishing:
1. Add your own price ranges where marked [PRICE], or delete those lines. None are invented here.
2. Confirm the clients are happy to be named.
-->

# Real estate website cost in Dubai: what drives it

The cost of a real estate website in Dubai depends mostly on one thing: where the listings come from. A site that presents the brokerage and collects enquiries is a small project. A site that shows live listings, keeps them in step with your portal or CRM, and routes every lead to an agent is a software project, and it is priced like one.

I'm Sahan Sachintha, a full-stack software engineer. I built five websites for UAE brokerages: [Valorem](/works/valorem), [Valorem Real Estate](/works/valorem-real-estate), [Valorem Property Finder](/works/valorem-property-finder), [Distress Properties in Dubai](/works/distress-properties) and [QuestSide Real Estate](/works/questside) in Abu Dhabi. This is what made some of them bigger jobs than others.

[PRICE: optional. One line with your own starting price for each of the three sizes below.]

## Three sizes of real estate website

| Size | What it does | Example | What you pay for |
| --- | --- | --- | --- |
| Campaign site | One offer, one audience, one path to a conversation | [Distress Properties in Dubai](/works/distress-properties) | Design, copy, speed, enquiry form |
| Brokerage site | Services, listings, area guides, trust details | [Valorem Real Estate](/works/valorem-real-estate), [QuestSide](/works/questside) | All of the above, plus listing pages and search visibility |
| Property search site | Filters first, many listings, buyer guides | [Valorem Property Finder](/works/valorem-property-finder) | All of the above, plus a live listing feed, search and lead handling |

Most quotes that look far apart are quotes for different rows of this table. Decide which row you need before you compare them.

## 1. Where the listings come from

This is the biggest cost driver. There are three options.

- **Typed in by hand.** Cheapest to build. Someone on your team then updates every price and removes every sold unit, on the website and on the portals.
- **Managed in your own admin panel.** Costs more to build. Your team gets one place to edit, but still enters each listing twice if you also advertise on a portal.
- **Fed from a portal or CRM.** Costs the most to build and the least to run. A new listing, a price change or a removal reaches the website without anyone copying it.

I published the Property Finder part of that work as a public package, [@sahan-sac/propertyfinder-kit](https://www.npmjs.com/package/@sahan-sac/propertyfinder-kit). It covers the work an owner never sees in a quote: signing in to the API, retrying when a call fails, reading listings page by page, turning them into something a website can show, and handling the message the portal sends when a listing or a lead changes.

Before you ask for a quote, find out whether your portal or CRM plan includes API access. If it does not, that has to be arranged first, whoever builds the site.

## 2. Permits and compliance details

A property advert in Dubai is regulated. The Dubai Land Department issues a QR code with each advertisement permit, through its Trakheesi system, so that a buyer can check the advert is genuine. When it launched the service, the department said real estate companies [must follow it to avoid a violation](https://mediaoffice.ae/en/news/2023/April/18-04/Dubai-Land-department-barcode-check).

For the website, that means the permit is part of the listing, not a line in the footer. The listing page needs a place for it, and the feed or the admin panel needs a field for it. Adding this at the start is cheap. Adding it after launch means touching every listing.

Rules change, so confirm the current requirement with the Dubai Land Department. A developer can build the field, but only you can say what must go in it.

## 3. What happens to a lead

A contact form that sends an email is quick to build. These take longer:

- Saving each enquiry with the property it came from, so nothing depends on one inbox.
- Sending the lead to the right agent.
- Bringing portal leads and website leads into one list.
- A WhatsApp button that opens with the property already named.

If you pay for traffic, spend here before you spend on animation. A fast site that loses enquiries is an expensive brochure.

## 4. Search visibility

Every listing page, area guide and service page is a page Google can show. That only works if each has its own title, its own address and real text, and if the site tells Google when listings come and go.

## 5. Costs after launch

Ask about these before you sign:

- Domain, hosting and image storage. Property photos are heavy, and image delivery is often the part that grows.
- API access or portal plan fees, if you use a live feed.
- Changes when the portal changes its API.
- Who holds the accounts. The domain, hosting and analytics should be in your company's name, not the developer's.

## How to get an accurate quote

Send the developer these seven answers. They remove most of the guessing.

1. Which of the three sizes above do you need?
2. How many listings are live today, and how often do they change?
3. Where are they managed now: a portal, a CRM or a spreadsheet?
4. Do you have API access to it?
5. Where should each lead go, and who answers it?
6. Which languages do you need at launch?
7. Which two websites do you like, and what do you like about them?

## Questions owners ask

**Can I start small and add a listing feed later?**
Yes, if the listing pages are built from structured data from day one. Say at the start that a feed is coming, so that the price, size, location and permit are separate fields and not one block of text.

**Do I need a custom site, or will a template do?**
A template can be enough for a campaign site or a small brokerage with a few listings. Once listings must update by themselves, the connection to your portal or CRM is the real work, and the template saves little.

**Do I still need the portals if I have my own website?**
They do different jobs. A portal brings people who are comparing. Your website is where they check who you are, and where an enquiry comes to you alone.

---

Planning a real estate website? [Send me your seven answers](/contact) and I will reply with questions and a rough scope.
