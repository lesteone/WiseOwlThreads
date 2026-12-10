# MerchFlow Studio

A private, AI-assisted studio for going from a product idea to print-ready apparel artwork, mockups, SEO-optimized listings and (eventually) Etsy and Shopify drafts. You review and approve every step. **Nothing is published automatically.**

Built with Next.js 16 (App Router), TypeScript, Tailwind CSS v4, Supabase (optional) and the OpenAI API (optional).

---

## Quick start (zero configuration)

```bash
npm install
npm run dev          # http://localhost:3000
```

With no environment variables the app runs in **local mock mode**:

| Area | Mock mode behaviour |
|---|---|
| Data | Stored in `./.data/db.json`, artwork in `./.data/images/`. Seeded with sample designs, trends and a listing on first run. |
| Auth | None. You're a single local user. |
| Artwork | A built-in procedural generator produces **placeholder** vector artwork (SVG, 4500×5400 = 15×18 in at 300 DPI, transparent). It follows your style, text and palette so you can test the workflow. It is not production art. |
| Listings / trend ideas | Written from templates. Trend ideas are labelled **Simulated**. |
| Shopify / Etsy / print provider | Not connected. No requests are made. |

To start over with fresh sample data, run `npm run db:reset-local` and then restart.

---

## Enabling real AI generation (OpenAI)

1. Create an API key at <https://platform.openai.com/api-keys> and make sure billing is set up.
2. Copy the example env file and add the key:
   ```bash
   cp .env.example .env.local
   # then edit .env.local:
   OPENAI_API_KEY=sk-...
   ```
3. Restart `npm run dev`. The sidebar should now say **AI generation: Live · OpenAI**.

What changes once the key is set:

- **Design Studio** calls the OpenAI Images API (`OPENAI_IMAGE_MODEL`, default `gpt-image-2`; if a model is unavailable it falls back, then picks one from the models your key can see) with `background: "transparent"` and PNG output. Each variation is a separate request.
- **Listing Builder** and **Trend Radar → Generate ideas** call `OPENAI_TEXT_MODEL` (default `gpt-4.1-mini`, with the same fallback) in JSON mode. Responses are validated with Zod before they are saved.
- AI trend ideas are labelled **AI brainstorm · unverified**. The model has no live sales or search data, so the scores are judgement only.

Things to know:

- **Organization verification.** Some OpenAI image models require it. A 403 response is shown in the app with that hint.
- **Cost.** Image generation is billed per image. Set the quality and the default number of variations in **Settings → Image generation**.
- **Print resolution.** The API returns images of at most about 1536 px. Upscale to about 4500×5400 before sending them to a print provider. The studio flags this on PNG designs. Adding an upscaler (for example Real-ESRGAN or a hosted API) is a natural next step behind the same `AIProvider` interface.
- **Image size and timeouts.** On Vercel, `/api/designs/generate` sets `maxDuration = 120`. High-quality images can take a while, so a plan that allows long functions may be needed.
- **IP guardrail.** Prompts that mention well-known brands, characters, leagues or celebrities are rejected before any API call (`src/lib/ai/safety.ts`). Every prompt also instructs the model to produce original work. This is a first filter, **not legal clearance**: always review artwork yourself.

To switch back to the simulator without removing the key, set `AI_FORCE_MOCK=true`.

---

## Enabling Supabase (auth + database + storage)

1. Create a project at <https://supabase.com>.
2. In **SQL Editor**, run [`supabase/schema.sql`](supabase/schema.sql). It creates the tables, Row Level Security policies and the `artwork` storage bucket.
3. Add the following to `.env.local`:
   ```bash
   NEXT_PUBLIC_SUPABASE_URL=https://xxxx.supabase.co
   NEXT_PUBLIC_SUPABASE_ANON_KEY=eyJ...
   ```
4. Restart the app. All pages now need sign-in at `/login` (email and password). New accounts get the simulated sample trend ideas but no sample designs.

> Tip: for a private, single-user studio, disable **sign-ups** in Supabase Auth settings after you create your account.

The service-role key is **not** needed. Every query runs as the signed-in user, so RLS applies.

---

## Enabling live Etsy market data (Trend Radar)

1. Register an app at <https://www.etsy.com/developers> and wait for approval.
2. Set these server-side variables (in `.env.local` locally, and in Vercel under Settings → Environment Variables), then redeploy:
   ```bash
   ETSY_API_KEY=your_keystring
   ETSY_SHARED_SECRET=your_shared_secret
   ```
3. If you use Supabase, run [`supabase/migrations/002_trend_market_data.sql`](supabase/migrations/002_trend_market_data.sql) once. The in-app setup check will remind you if you forget.

Each idea in Trend Radar then gets an **Etsy data** button. It calls Etsy's public `findAllListingsActive` endpoint for up to 3 of the idea's keywords and stores:
- the number of active listings per keyword
- price quartiles across up to 100 top-ranked listings per keyword, in the most common currency
- average favorites per listing
- the tags competitors use most

Competition is derived from the median keyword's listing count: under 10k is low, under 100k is medium, anything higher is high. These thresholds were calibrated on real apparel keywords. **This measures supply and pricing, not demand.** Opportunity scores stay estimates until a demand source such as the Google Trends API is added. Broad keywords like "nurse gift" also match non-apparel items, so prefer specific product keywords.

No OAuth is needed for this. Creating listing drafts in your shop will need OAuth and isn't built yet.

## Connecting your Etsy shop (read-only)

The **Etsy Shop** page shows your own shop: listings (active, draft, inactive, sold out and expired), views, favorites, orders, item sales over the last 90 days, top sellers and recent orders. MerchFlow requests read-only scopes (`shops_r listings_r transactions_r`) and never loads buyer names or addresses.

1. Open the **Etsy Shop** page and copy the callback URL it shows. It is `https://<your production domain>/api/integrations/etsy/callback`. Use the stable production domain, not a per-deployment URL.
2. On etsy.com/developers → **Your apps** → your app, add that URL as a callback URL.
3. Click **Connect Etsy shop**, sign in to Etsy and approve.

Tokens are encrypted with AES-256-GCM before they are stored, in the `integration_credentials` table (or the local store). The key is derived from `ETSY_SHARED_SECRET`, or from `MERCHFLOW_ENCRYPTION_KEY` if set. Access tokens refresh automatically. Refresh tokens last 90 days; after that, reconnect. Without signing in, setting `ETSY_SHOP_ID` shows public data only (active listings, views, favorites).

## Connecting Printify (draft products → Etsy)

MerchFlow sends approved designs to **Printify**, and Printify's own Etsy integration handles the Etsy listing and fulfilment.

1. In Printify, go to **My Profile → Connections → API tokens**, generate a personal access token (scopes: shops, products, uploads, catalog) and copy it.
2. Add to Vercel (or `.env.local`), then redeploy:
   - `PRINT_PROVIDER=printify`
   - `PRINT_PROVIDER_API_KEY=<the token>`
3. **Settings → Integrations → Printify**: choose the Printify shop that is connected to Etsy, then pick a **template product** for each product type you sell. A template is an existing Printify product you already set up: MerchFlow copies its blank, print provider, enabled colours/sizes, prices and neck label. It does **not** copy the template's artwork.
4. In the **Launch Center**, once the design is approved and the listing reviewed, click **Send to Printify** on the *Etsy draft (Printify)* step. This uploads a print-ready PNG (SVG artwork is rasterised) and creates an **unpublished** Printify product with the listing's title, description and tags. By default it keeps the template's prices; you can opt in to the listing's suggested price instead.
5. Check the product and mockups in Printify. Then use **Review → Publish to Etsy via Printify** in the Launch Center. This step needs the confirmation checkbox and every earlier step approved. Whether the product goes live or lands as an Etsy draft follows your Printify store's publishing settings.

The Shopify draft step is optional while Shopify isn't connected. Reopening the Printify step only unlinks the product; delete it in Printify if you don't want it.

## Deploying to Vercel

1. Push the repo to GitHub and import it in Vercel.
2. Add the environment variables from `.env.example` under **Project → Settings → Environment Variables**.
3. **Use Supabase in production.** The local JSON store writes to the filesystem, and Vercel's filesystem is ephemeral and not shared between instances.

---

## Security model

- API keys are read **only on the server** (`src/lib/config.ts` imports `server-only`). The browser never receives them.
- **Settings → Integrations** shows only whether each integration is configured. It never shows values. The settings API rejects payloads that look like API keys.
- All AI and integration calls go through server API routes (`src/app/api/**`).
- Locally served SVGs are sent with a restrictive `Content-Security-Policy`.
- The launch workflow API refuses to mark a product **Published** unless every earlier step is complete **and** the request carries explicit confirmation from the review dialog.

---

## Features

| Page | What you can do |
|---|---|
| **Dashboard** | Stats (designs created, awaiting approval, listings ready, published), recent designs, recent projects, launch pipeline, saved trend ideas, quick actions. |
| **Trend Radar** | Browse, search, filter (niche, season, aesthetic, audience, saved), sort, save or unsave, delete, generate more ideas, view full details (phrases, palette, keywords, score, competition, reasoning), and **Design it**, which pre-fills Design Studio. Simulated, AI and verified sources are clearly badged. |
| **Design Studio** | The full brief (concept, text, niche, audience, 12 styles, palette editor with presets, complexity, product, placement, instructions). Generate 1–6 variations into a gallery. Select, save, approve, regenerate, refine with a follow-up prompt, download, delete, and create a listing. |
| **My Designs** | Library with search, filters (status, style, niche), sorting, and grid or list views. The detail page has a dark/light preview, editable name and tags, approve, reject, archive or restore, edit in Studio, download, mockups, and associated listings. |
| **Listing Builder** | Pick a design and a template, then generate an Etsy title, Shopify title, description, 13 Etsy tags (each limited to 20 characters), SEO keywords, meta description with a search preview, alt text, pricing table, attributes and social captions. Every field is editable, with length counters, copy buttons and keyword-stuffing warnings. Listings are versioned and can be marked Draft, Reviewed or Ready. |
| **Mockup Studio** | Placeholder mockups for T-shirts, sweatshirts, hoodies, tumblers, mouse pads and tote bags in realistic color variants. They are saved per design. |
| **Product Launch** | A 9-step workflow per design with approve and reopen for each step, links to the relevant page, and a confirmation dialog for publishing. Shopify and Etsy steps say clearly that they are not connected, and you can mark them done if you created the drafts manually. |
| **Products** | Catalog of designs with listings: variants, price range, mockups, channel status and publication status. |
| **Settings** | Integration status, brand info, image-generation preferences, default styles and products, description templates (add, edit, delete, choose the default) and print provider choice. |

---

## Project structure

```
src/
  app/
    (studio)/            # all authenticated pages (shared sidebar layout)
      page.tsx           # Dashboard
      trends/ studio/ designs/ listings/ mockups/ launch/ products/ settings/
    api/                 # server routes: designs, listings, trends, workflows, mockups, settings, images
    auth/actions.ts      # Supabase sign-in/sign-out server actions
    login/
  components/
    ui/                  # Button, Card, Badge, Field, Modal, Toast, TagInput, Artwork, …
    layout/sidebar.tsx
    mockup-preview.tsx   # placeholder product renderer
  lib/
    types.ts             # domain model (single source of truth)
    config.ts            # server-only env + integration status
    ai/                  # AIProvider interface, OpenAI + mock implementations, prompts, IP safety
    db/                  # Repository interface, local JSON + Supabase implementations
    services/            # business logic (designs, listings, workflow) used by API routes
    integrations/        # SalesChannel interface + Shopify/Etsy stubs (not implemented)
  proxy.ts               # Supabase session refresh + auth gate (Next 16 "proxy", formerly middleware)
supabase/schema.sql
```

### Extending

- **New AI provider:** implement `AIProvider` in `src/lib/ai/` and return it from `getAIProvider()`.
- **New storage backend:** implement `Repository` in `src/lib/db/`.
- **Shopify / Etsy:** implement `SalesChannel` in `src/lib/integrations/`. These adapters should only create drafts. Add a route that calls `createDraft`, then mark the `shopify_draft` or `etsy_draft` workflow step complete. Keep `publish` behind the explicit-confirmation check already used by `/api/workflows/[id]`.
  - Shopify: Admin GraphQL `productCreate` (status `DRAFT`) plus media upload.
  - Etsy: OAuth 2.0 with PKCE, then `createDraftListing` and `uploadListingImage`. Print-on-demand listings also need a production partner and a shipping profile.
- **Print provider (Printify / Printful / Gelato):** add an adapter that uploads artwork and returns provider mockup URLs. Store them in `mockups` with `provider` set.
- **Per-user credentials (multi-tenant SaaS):** the `integration_credentials` table is ready. Keep secrets in Supabase Vault and reference them by id.

---

## Scripts

| Command | Purpose |
|---|---|
| `npm run dev` | Development server |
| `npm run build` / `npm start` | Production build and serve |
| `npm run typecheck` | TypeScript check |
| `npm run db:reset-local` | Delete local mock data (re-seeds on next request) |
