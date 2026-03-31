/**
 * Claude API Service
 *
 * The brain of JAIM - handles all AI tasks:
 * - Creative Brief generation
 * - UGC scripts
 * - Hook generation
 * - Ad copy
 */

import Anthropic from "@anthropic-ai/sdk";

// Check if we're using mock mode
export function isUsingMockClaude(): boolean {
  return !process.env.ANTHROPIC_API_KEY;
}

// Initialize Anthropic client
function getClient(): Anthropic | null {
  if (isUsingMockClaude()) {
    console.log("[Claude] Running in mock mode - no API key");
    return null;
  }
  return new Anthropic({
    apiKey: process.env.ANTHROPIC_API_KEY,
  });
}

// ============================================
// TYPES
// ============================================

export interface ProductInput {
  title: string;
  description?: string;
  price?: number;
  currency?: string;
  imageUrls?: string[];
  category?: string;
  vendor?: string;
}

export interface CreativeBrief {
  // Core understanding
  productSummary: string;
  targetAudience: {
    primary: string;
    demographics: string;
    painPoints: string[];
    desires: string[];
  };

  // Creative angles (5 different approaches)
  angles: Array<{
    name: string;
    hook: string;
    emotionalTrigger: string;
    callToAction: string;
  }>;

  // Tone and style
  tone: "luxury" | "playful" | "professional" | "edgy" | "warm" | "minimalist";
  visualStyle: string;
  colorMood: string;

  // UGC specific
  ugcScripts: Array<{
    hook: string;
    problem: string;
    solution: string;
    benefit: string;
    cta: string;
    duration: "15s" | "30s" | "60s";
  }>;

  // Headlines and copy
  headlines: string[];
  subheadlines: string[];
  ctaOptions: string[];
}

export interface UGCScript {
  hook: string;
  body: string;
  cta: string;
  duration: "15s" | "30s" | "60s";
  tone: string;
  speakerDirection: string;
}

// ============================================
// MOCK DATA
// ============================================

function generateMockCreativeBrief(product: ProductInput): CreativeBrief {
  const isLuxury = (product.price || 0) > 100;

  return {
    productSummary: `${product.title} - ${product.description?.slice(0, 100) || "A premium product for discerning customers"}`,
    targetAudience: {
      primary: isLuxury ? "Affluent professionals aged 25-45" : "Value-conscious shoppers aged 18-35",
      demographics: isLuxury ? "High income, urban, quality-focused" : "Middle income, diverse, deal-seekers",
      painPoints: [
        "Struggling to find quality products",
        "Tired of products that don't deliver",
        "Overwhelmed by too many options",
      ],
      desires: [
        "Products that actually work",
        "Feel confident in their purchase",
        "Get compliments from others",
      ],
    },
    angles: [
      {
        name: "Problem-Solution",
        hook: `Tired of ${product.category || "products"} that don't work?`,
        emotionalTrigger: "frustration → relief",
        callToAction: "Try it risk-free",
      },
      {
        name: "Social Proof",
        hook: `Why thousands are switching to ${product.title}`,
        emotionalTrigger: "FOMO → belonging",
        callToAction: "Join them today",
      },
      {
        name: "Transformation",
        hook: `Before and after: Real results`,
        emotionalTrigger: "hope → excitement",
        callToAction: "Start your transformation",
      },
      {
        name: "Urgency",
        hook: `Last chance: ${product.title} selling fast`,
        emotionalTrigger: "scarcity → action",
        callToAction: "Get yours before it's gone",
      },
      {
        name: "Value",
        hook: `${product.title} at this price? Yes, really.`,
        emotionalTrigger: "surprise → desire",
        callToAction: "Shop now",
      },
    ],
    tone: isLuxury ? "luxury" : "warm",
    visualStyle: isLuxury ? "Clean, minimal, premium lighting" : "Bright, friendly, lifestyle-focused",
    colorMood: isLuxury ? "Neutral tones with gold accents" : "Vibrant, warm colors",
    ugcScripts: [
      {
        hook: `Okay I have to tell you about this ${product.title}...`,
        problem: "I was so frustrated trying to find something that actually works",
        solution: `Then I found ${product.title} and everything changed`,
        benefit: "Now I can't imagine going back to anything else",
        cta: "Link in bio, trust me on this one",
        duration: "30s",
      },
      {
        hook: `POV: You finally found THE ${product.category || "product"}`,
        problem: "We've all been there - wasting money on things that disappoint",
        solution: `${product.title} is different, here's why...`,
        benefit: "The quality is unreal and it actually delivers",
        cta: "You need this, link below",
        duration: "15s",
      },
    ],
    headlines: [
      `Discover ${product.title}`,
      `The ${product.category || "product"} everyone's talking about`,
      `${product.title}: Worth the hype`,
      `Finally, a ${product.category || "product"} that works`,
      `Meet your new favorite ${product.category || "product"}`,
    ],
    subheadlines: [
      "Quality you can feel",
      "Results you can see",
      "Join thousands of happy customers",
      `Starting at ${product.currency || "$"}${product.price || "XX"}`,
      "Free shipping on all orders",
    ],
    ctaOptions: [
      "Shop Now",
      "Get Yours",
      "Try It Today",
      "Learn More",
      "Add to Cart",
    ],
  };
}

function generateMockUGCScript(product: ProductInput, angle: string): UGCScript {
  return {
    hook: `Stop scrolling! You need to see this ${product.title}...`,
    body: `I've been using this for two weeks now and honestly? Game changer.
           The quality is amazing, it actually does what it says, and the price point?
           Chef's kiss. I was skeptical at first but now I'm obsessed.`,
    cta: "Link in my bio - you're welcome in advance!",
    duration: "30s",
    tone: "enthusiastic, authentic, relatable",
    speakerDirection: "Look directly at camera, use hand gestures, show genuine excitement",
  };
}

// ============================================
// CLAUDE API FUNCTIONS
// ============================================

/**
 * Generate a comprehensive Creative Brief for a product
 */
export async function generateCreativeBrief(product: ProductInput): Promise<CreativeBrief> {
  const client = getClient();

  if (!client) {
    console.log("[Claude] Using mock Creative Brief");
    return generateMockCreativeBrief(product);
  }

  const prompt = `You are an expert advertising strategist. Analyze this product and create a comprehensive creative brief for generating ads.

PRODUCT:
- Title: ${product.title}
- Description: ${product.description || "No description provided"}
- Price: ${product.currency || "$"}${product.price || "Not specified"}
- Category: ${product.category || "General"}
- Vendor: ${product.vendor || "Unknown"}

Generate a JSON creative brief with this EXACT structure:
{
  "productSummary": "One sentence summary of the product and its key value",
  "targetAudience": {
    "primary": "Primary target audience description",
    "demographics": "Age, income, location, interests",
    "painPoints": ["Pain point 1", "Pain point 2", "Pain point 3"],
    "desires": ["Desire 1", "Desire 2", "Desire 3"]
  },
  "angles": [
    {
      "name": "Angle name (e.g., Problem-Solution)",
      "hook": "Attention-grabbing opening line",
      "emotionalTrigger": "Emotion flow (e.g., frustration → relief)",
      "callToAction": "Specific CTA for this angle"
    }
  ],
  "tone": "One of: luxury, playful, professional, edgy, warm, minimalist",
  "visualStyle": "Description of visual approach",
  "colorMood": "Color palette suggestion",
  "ugcScripts": [
    {
      "hook": "Opening hook for UGC video",
      "problem": "Problem statement",
      "solution": "How product solves it",
      "benefit": "Key benefit statement",
      "cta": "Call to action",
      "duration": "15s, 30s, or 60s"
    }
  ],
  "headlines": ["5 headline options"],
  "subheadlines": ["5 subheadline options"],
  "ctaOptions": ["5 CTA button text options"]
}

Requirements:
- Generate exactly 5 different angles
- Generate exactly 2 UGC scripts (one 15s, one 30s)
- Make hooks attention-grabbing and scroll-stopping
- Keep CTAs action-oriented and urgent
- Match tone to the product's price point and category

Return ONLY valid JSON, no other text.`;

  try {
    const message = await client.messages.create({
      model: "claude-sonnet-4-20250514",
      max_tokens: 2000,
      messages: [
        { role: "user", content: prompt }
      ],
    });

    const content = message.content[0];
    if (content.type !== "text") {
      throw new Error("Unexpected response type");
    }

    // Parse JSON from response
    const jsonMatch = content.text.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      throw new Error("No JSON found in response");
    }

    const brief = JSON.parse(jsonMatch[0]) as CreativeBrief;
    console.log("[Claude] Creative Brief generated successfully");
    return brief;
  } catch (error) {
    console.error("[Claude] Error generating Creative Brief:", error);
    console.log("[Claude] Falling back to mock data");
    return generateMockCreativeBrief(product);
  }
}

/**
 * Generate a UGC script for a specific angle
 */
export async function generateUGCScript(
  product: ProductInput,
  angle: string,
  duration: "15s" | "30s" | "60s" = "30s"
): Promise<UGCScript> {
  const client = getClient();

  if (!client) {
    console.log("[Claude] Using mock UGC Script");
    return generateMockUGCScript(product, angle);
  }

  const durationGuide = {
    "15s": "Very short, punchy. Hook + one key point + CTA. Around 40 words.",
    "30s": "Short form. Hook + problem + solution + CTA. Around 80 words.",
    "60s": "Standard UGC. Full story arc with details. Around 150 words.",
  };

  const prompt = `You are a top UGC content creator. Write a script for a ${duration} video ad.

PRODUCT:
- Title: ${product.title}
- Description: ${product.description || "No description"}
- Price: ${product.currency || "$"}${product.price || "XX"}

ANGLE: ${angle}

DURATION GUIDE: ${durationGuide[duration]}

Generate a JSON script with this EXACT structure:
{
  "hook": "Opening line that stops the scroll (first 3 seconds)",
  "body": "Main content of the script with natural speech patterns",
  "cta": "Closing call to action",
  "duration": "${duration}",
  "tone": "Description of delivery tone",
  "speakerDirection": "Notes for the speaker on delivery"
}

Requirements:
- Sound natural and authentic, not salesy
- Use casual language and contractions
- Include specific details about the product
- Make the hook impossible to scroll past
- CTA should feel like a recommendation, not a pitch

Return ONLY valid JSON, no other text.`;

  try {
    const message = await client.messages.create({
      model: "claude-sonnet-4-20250514",
      max_tokens: 1000,
      messages: [
        { role: "user", content: prompt }
      ],
    });

    const content = message.content[0];
    if (content.type !== "text") {
      throw new Error("Unexpected response type");
    }

    const jsonMatch = content.text.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      throw new Error("No JSON found in response");
    }

    const script = JSON.parse(jsonMatch[0]) as UGCScript;
    console.log("[Claude] UGC Script generated successfully");
    return script;
  } catch (error) {
    console.error("[Claude] Error generating UGC Script:", error);
    return generateMockUGCScript(product, angle);
  }
}

/**
 * Generate ad copy variations for static images
 */
export async function generateAdCopy(
  product: ProductInput,
  brief: CreativeBrief,
  count: number = 5
): Promise<Array<{ headline: string; subheadline: string; cta: string }>> {
  const client = getClient();

  if (!client) {
    // Return mock combinations from brief
    return brief.headlines.slice(0, count).map((headline, i) => ({
      headline,
      subheadline: brief.subheadlines[i] || brief.subheadlines[0],
      cta: brief.ctaOptions[i] || brief.ctaOptions[0],
    }));
  }

  const prompt = `Generate ${count} unique ad copy variations for this product.

PRODUCT: ${product.title}
TONE: ${brief.tone}
TARGET: ${brief.targetAudience.primary}

For each variation, provide:
- headline: Bold, attention-grabbing (max 8 words)
- subheadline: Supporting detail (max 12 words)
- cta: Button text (max 3 words)

Return as JSON array:
[{"headline": "...", "subheadline": "...", "cta": "..."}]

Make each variation distinctly different in approach.
Return ONLY valid JSON array, no other text.`;

  try {
    const message = await client.messages.create({
      model: "claude-sonnet-4-20250514",
      max_tokens: 1000,
      messages: [
        { role: "user", content: prompt }
      ],
    });

    const content = message.content[0];
    if (content.type !== "text") {
      throw new Error("Unexpected response type");
    }

    const jsonMatch = content.text.match(/\[[\s\S]*\]/);
    if (!jsonMatch) {
      throw new Error("No JSON array found in response");
    }

    return JSON.parse(jsonMatch[0]);
  } catch (error) {
    console.error("[Claude] Error generating ad copy:", error);
    return brief.headlines.slice(0, count).map((headline, i) => ({
      headline,
      subheadline: brief.subheadlines[i] || brief.subheadlines[0],
      cta: brief.ctaOptions[i] || brief.ctaOptions[0],
    }));
  }
}
