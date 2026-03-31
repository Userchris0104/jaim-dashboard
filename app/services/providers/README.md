# Multi-Provider Image Generation System

Intelligent routing system for AI-generated product advertising images. Routes creative strategies to optimal image generation providers based on product characteristics, creative requirements, and provider strengths.

## Architecture Overview

```
Creative Director → Creative Brief → Provider Router → Provider Selection
                                                      ↓
                        ┌─────────────────────────────┴──────────────────────────────┐
                        │                                                             │
                   Gemini (fallback)                                           Specialized Providers
                   - Reliable baseline                                         - FLUX (UGC/authentic)
                   - All strategies                                            - Bria (product shots)
                   - Fast generation                                           - FASHN (on-model fashion)
                                                                               - Ideogram (seasonal text)
```

## Provider Routing Logic

### FASHN.ai (Direct API)
**Best for:** `model_lifestyle`, `emotion_lifestyle` (fashion products only)

- On-model fashion photography
- Product-to-model AI transformation
- Realistic fabric draping and fit
- Uses store's unique 3-model rotation (per gender)
- Requires: `FASHN_API_KEY`

**When selected:**
- Strategy is `model_lifestyle` OR `emotion_lifestyle`
- Product is fashion/wearable (detected via keywords)
- FASHN API key is configured

**Fallback:** Gemini

---

### Bria AI (via fal.ai)
**Best for:** `clean_product`, `specs_focused`, `styled_product`

**Two models:**
1. **Product Shot** (`clean_product`, `specs_focused`)
   - Isolated product on solid background
   - Clean, professional e-commerce look
   - Background color from brand palette

2. **Lifestyle Shot** (`styled_product`)
   - Product in styled environment
   - Interior design photography
   - No human presence

**Requires:** `FAL_API_KEY`

**When selected:**
- Strategy is `clean_product`, `specs_focused`, or `styled_product`
- fal.ai API key is configured

**Fallback:** Gemini

---

### FLUX.1 Kontext Pro (via fal.ai ONLY)
**Best for:** `ugc_discovery`, `ugc_relatable`, `ugc_aspirational`, `scroll_stopper`

**CRITICAL COMPLIANCE:**
- MUST be accessed via fal.ai (`fal-ai/flux-kontext-pro`)
- NEVER use Black Forest Labs direct API (`api.bfl.ai`)
- Violates TOS to use BFL API for third-party SaaS

**Strengths:**
- Authentic UGC aesthetic
- Casual, creator-style content
- Real-world environments
- Phone camera perspective
- Scroll-stopping visuals

**Requires:** `FAL_API_KEY`

**When selected:**
- Strategy is UGC-related or `scroll_stopper`
- Product reference image available
- fal.ai API key is configured

**Fallback:** Gemini

---

### Ideogram 3.0 (Direct API)
**Best for:** Seasonal promotions with text overlays

**Strengths:**
- Professional text rendering in images
- Seasonal badge overlays (Black Friday, Holiday, etc.)
- Price callouts
- CTA button design
- Typography control

**Requires:** `IDEOGRAM_API_KEY`

**When selected:**
- Seasonal event within 45 days
- Event urgency level is `high` or `critical`
- Text overlay needed (headline, price, CTA)
- Ideogram API key is configured

**Fallback:** Gemini

---

### Gemini 3.1 Flash Image (Fallback)
**Best for:** All strategies (reliable baseline)

**Strengths:**
- Fast generation (~2-4s)
- All creative strategies supported
- Proven reliability (existing production system)
- Flexible prompt architecture
- Multi-modal (text + image input)

**Requires:** `GEMINI_API_KEY`

**When selected:**
- Specialized provider unavailable
- Specialized provider failed
- No matching strategy
- Always available as fallback

---

## File Structure

```
app/services/providers/
├── README.md                  ← This file
├── types.ts                   ← Shared interfaces (ImageProvider, ImageResult, ProviderOptions)
├── router.server.ts           ← Smart routing logic (selectProvider, fallback chains)
├── gemini.server.ts           ← Gemini provider (fallback)
├── flux.server.ts             ← FLUX via fal.ai (UGC content)
├── bria.server.ts             ← Bria via fal.ai (product shots)
├── fashn.server.ts            ← FASHN direct API (on-model fashion)
└── ideogram.server.ts         ← Ideogram direct API (seasonal text)
```

---

## Environment Variables

Set via `wrangler secret put <KEY_NAME>`:

| Variable | Provider | Required | Purpose |
|----------|----------|----------|---------|
| `GEMINI_API_KEY` | Gemini | **Yes** | Fallback provider (always required) |
| `FAL_API_KEY` | FLUX + Bria | No | Access to fal.ai (covers FLUX and Bria) |
| `FASHN_API_KEY` | FASHN | No | On-model fashion photography |
| `IDEOGRAM_API_KEY` | Ideogram | No | Seasonal text overlays |

**Important:** `GEMINI_API_KEY` must ALWAYS be configured. It is the fallback for all providers.

---

## Usage Example

```typescript
import { ImageProviderRouter } from "~/services/providers/router.server";
import type { CreativeBrief } from "~/marketing/generation/creative-director.server";

// Initialize router with API keys
const router = new ImageProviderRouter({
  GEMINI_API_KEY: env.GEMINI_API_KEY,
  FAL_API_KEY: env.FAL_API_KEY,
  FASHN_API_KEY: env.FASHN_API_KEY,
  IDEOGRAM_API_KEY: env.IDEOGRAM_API_KEY,
});

// Check available providers
const available = router.getAvailableProviders();
console.log("Available:", available); // ["gemini", "flux", "bria", "fashn", "ideogram"]

// Route to optimal provider
const result = await router.generate(creativeBrief, product, {
  apiKey: env.GEMINI_API_KEY,
  width: 1080,
  height: 1350,
  storeId: store.id,
  productImageUrl: product.image_urls[0],
  headline: "Summer Collection",
  cta: "Shop Now",
});

console.log(`Provider: ${result.provider}`);
console.log(`Strategy: ${result.strategy}`);
console.log(`Duration: ${result.durationMs}ms`);
console.log(`Fallback: ${result.fallback || false}`);
console.log(`Image URL: ${result.imageUrl}`);
```

---

## Provider Interface

All providers implement the same interface:

```typescript
interface ImageProvider {
  name: string;

  generate(
    brief: CreativeBrief,
    product: Product,
    options: ProviderOptions
  ): Promise<ImageResult>;

  isAvailable(): boolean;
}
```

### Input: `ProviderOptions`

```typescript
{
  apiKey?: string;              // Provider API key
  width: number;                // Output width (px)
  height: number;               // Output height (px)
  storeId: string;              // Store ID (for model selection)
  productImageUrl?: string;     // Reference product image URL
  headline?: string;            // Text overlay headline
  cta?: string;                 // Call-to-action text
  adIndex?: number;             // Ad index (for model rotation)
  winningModelId?: string;      // Winning model ID (70/30 A/B)
  seasonalEvent?: string;       // Seasonal event name (for Ideogram)
}
```

### Output: `ImageResult`

```typescript
{
  imageUrl: string;             // base64 data URL or HTTP URL
  provider: string;             // Provider name that generated image
  strategy: string;             // Creative strategy used
  durationMs: number;           // Generation time in milliseconds
  fallback?: boolean;           // True if fallback provider was used
  metadata?: Record<string, unknown>; // Provider-specific metadata
}
```

---

## Fallback Chain

All providers have the same fallback chain:

```
Specialized Provider → (error) → Gemini → (error) → Error thrown
```

**Example:**
1. Try FLUX for `ugc_discovery` → FLUX fails → Fall back to Gemini
2. Try FASHN for `model_lifestyle` → FASHN fails → Fall back to Gemini
3. Try Gemini → Gemini fails → Throw error (no more fallbacks)

**Fallback logging:**
```
[ProviderRouter] Selected: FLUX Kontext Pro via fal.ai (UGC style)
[FLUX] API error: Rate limit exceeded
[ProviderRouter] FLUX failed: Error: Rate limit exceeded
[ProviderRouter] Selected: Gemini (fallback)
[Gemini] Image generated successfully in 2134ms
```

---

## Telemetry & Debugging

### Available Providers Check
```typescript
const available = router.getAvailableProviders();
// Returns: ["gemini", "flux", "bria", "fashn", "ideogram"]
```

### Provider Selection Logs
```
[ProviderRouter] Routing strategy: ugc_discovery
[ProviderRouter] Selected: FLUX Kontext Pro via fal.ai (UGC style)
[FLUX] Generating with Kontext Pro via fal.ai
[FLUX] Instruction: Transform this into authentic user-generated content...
[FLUX] Image generated successfully in 4234ms
```

### Result Metadata
```typescript
{
  imageUrl: "https://...",
  provider: "flux",
  strategy: "ugc_discovery",
  durationMs: 4234,
  metadata: {
    model: "fal-ai/flux-kontext-pro",
    via: "fal.ai",
    compliance: "licensed"
  }
}
```

---

## Contract Preservation

The refactoring preserves all existing contracts:

### `nanobanana.server.ts`
- **Input:** `ImageGenerationRequest` (unchanged)
- **Output:** `ImageGenerationResult` (unchanged)
- **Function signature:** `generateProductImage(request)` (unchanged)

### Calling Code
No changes required in:
- `creative-director.server.ts` → Still generates `CreativeBrief`
- `prompts.server.ts` → Still assembles prompts
- `ad.server.ts` → Still calls `generateProductImage()`

**The multi-provider system is a drop-in replacement for the single-provider Gemini system.**

---

## Testing

### Unit Tests (TODO)
- Provider selection logic for each strategy
- Fallback chain execution
- API key availability checks
- Provider-specific prompt building

### Integration Tests (TODO)
- End-to-end generation with each provider
- Fallback chain with simulated failures
- Performance benchmarking (time per provider)
- Cost analysis (API usage per provider)

---

## Cost & Performance Optimization

### Provider Cost Comparison (approximate)
- **Gemini:** $0.001/image (~1ms latency)
- **FLUX via fal.ai:** $0.05/image (~4s latency)
- **Bria via fal.ai:** $0.03/image (~3s latency)
- **FASHN:** $0.10/image (~5s latency, job polling)
- **Ideogram:** $0.02/image (~2s latency)

### Optimization Strategies
1. **Gemini for bulk/preview:** Use Gemini for low-priority or bulk generation
2. **FLUX for hero ads:** Use FLUX for high-performing UGC ads
3. **FASHN for fashion launches:** Use FASHN for new product launches
4. **Ideogram for events:** Use Ideogram only during seasonal events

### Performance Tracking
Store `provider_used` in `generated_ads` table:
```sql
ALTER TABLE generated_ads ADD COLUMN provider_used TEXT;
ALTER TABLE generated_ads ADD COLUMN generation_duration_ms INTEGER;
```

Analyze provider performance:
```sql
SELECT
  provider_used,
  COUNT(*) as usage_count,
  AVG(generation_duration_ms) as avg_duration,
  AVG(performance_score) as avg_performance
FROM generated_ads
WHERE provider_used IS NOT NULL
GROUP BY provider_used;
```

---

## Compliance Notes

### FLUX Licensing
- **Approved:** `fal-ai/flux-kontext-pro` via fal.ai
- **Prohibited:** `api.bfl.ai` (Black Forest Labs direct API)
- **Reason:** BFL license prohibits third-party SaaS usage
- **Enforcement:** Hard-coded in `flux.server.ts`, documented in router

### Provider Terms Review
- ✅ **Gemini:** Google AI Studio commercial license
- ✅ **fal.ai (FLUX + Bria):** Commercial license for SaaS
- ✅ **FASHN:** Commercial API for e-commerce
- ✅ **Ideogram:** Commercial API for advertising

---

## Future Enhancements

1. **Provider A/B Testing:** Test FLUX vs. Gemini for UGC strategies
2. **Dynamic Provider Selection:** Use performance data to auto-select providers
3. **Cost Budgeting:** Set daily budget caps per provider
4. **Quality Scoring:** Auto-score generated images, use best provider
5. **Provider Health Monitoring:** Track uptime, latency, error rates
6. **Smart Caching:** Cache provider results for repeat products
7. **Hybrid Generation:** Use Gemini for background, FLUX for product overlay
8. **Provider Versioning:** Support multiple model versions (FLUX.1 vs. FLUX.2)

---

## Troubleshooting

### "No image providers available"
- **Cause:** No API keys configured
- **Fix:** Set at least `GEMINI_API_KEY` via `wrangler secret put GEMINI_API_KEY`

### "FLUX Kontext requires product reference image"
- **Cause:** `productImageUrl` not provided in options
- **Fix:** Ensure product has images in database, pass `imageUrls[0]` to router

### "FASHN API error: 401 Unauthorized"
- **Cause:** Invalid or missing `FASHN_API_KEY`
- **Fix:** Verify API key is correct, set via `wrangler secret put FASHN_API_KEY`

### "Provider X failed, falling back to Gemini"
- **Cause:** Expected behavior - provider error, rate limit, or timeout
- **Fix:** Check logs for specific error, verify API key, check provider status page

### All providers failing
- **Cause:** Network issues, all API keys invalid, or systemic provider outages
- **Fix:** Check internet connection, verify API keys, check provider status pages

---

## Migration Checklist

- [x] Install `@fal-ai/client` SDK
- [x] Create provider interface and types
- [x] Implement Gemini provider (extract from nanobanana)
- [x] Implement FLUX provider (via fal.ai only)
- [x] Implement Bria provider (via fal.ai)
- [x] Implement FASHN provider (direct API)
- [x] Implement Ideogram provider (direct API)
- [x] Create smart router with strategy-to-provider mapping
- [x] Refactor `nanobanana.server.ts` to use router
- [x] Update `wrangler.toml` with environment variables
- [ ] Set API keys in Cloudflare (production)
- [ ] Test each provider with real API keys
- [ ] Monitor provider performance for 1 week
- [ ] Add `provider_used` column to database
- [ ] Create provider performance dashboard
- [ ] Document provider cost analysis
- [ ] Train team on provider selection logic

---

## Contact & Support

- **Architecture:** See `CLAUDE.md` for project overview
- **Creative Director:** See `creative-director.server.ts` for strategy selection
- **JAIM Prompts:** See `prompts.server.ts` for prompt assembly
- **Provider Issues:** Check provider-specific documentation (FASHN, fal.ai, Ideogram, Google AI Studio)
