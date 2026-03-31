// Types
export interface Campaign {
  id: string;
  store_id: string;
  meta_connection_id: string;
  meta_campaign_id?: string;
  name: string;
  objective: string;
  status: string;
  daily_budget?: number;
  lifetime_budget?: number;
  start_time?: string;
  end_time?: string;
  created_at: string;
  updated_at: string;
}

export interface AdSet {
  id: string;
  campaign_id: string;
  meta_adset_id?: string;
  name: string;
  status: string;
  daily_budget?: number;
  lifetime_budget?: number;
  billing_event: string;
  optimization_goal: string;
  bid_strategy: string;
  targeting?: string;
  start_time?: string;
  end_time?: string;
  created_at: string;
  updated_at: string;
}

export interface Ad {
  id: string;
  ad_set_id: string;
  generated_ad_id?: string;
  meta_ad_id?: string;
  name: string;
  status: string;
  creative_id?: string;
  headline?: string;
  primary_text?: string;
  description?: string;
  call_to_action: string;
  link_url?: string;
  image_url?: string;
  video_url?: string;
  created_at: string;
  updated_at: string;
}

export interface Targeting {
  age_min?: number;
  age_max?: number;
  genders?: number[];
  geo_locations?: {
    countries?: string[];
    regions?: { key: string }[];
    cities?: { key: string }[];
  };
  interests?: { id: string; name: string }[];
  behaviors?: { id: string; name: string }[];
  custom_audiences?: { id: string }[];
  excluded_custom_audiences?: { id: string }[];
}

// Campaign objectives supported by Meta
export const CAMPAIGN_OBJECTIVES = [
  { value: 'OUTCOME_SALES', label: 'Sales', description: 'Drive purchases on your website' },
  { value: 'OUTCOME_LEADS', label: 'Leads', description: 'Collect leads for your business' },
  { value: 'OUTCOME_TRAFFIC', label: 'Traffic', description: 'Send people to your website' },
  { value: 'OUTCOME_AWARENESS', label: 'Awareness', description: 'Reach people likely to remember your ads' },
  { value: 'OUTCOME_ENGAGEMENT', label: 'Engagement', description: 'Get more likes, comments, and shares' },
];

// Call to action options
export const CALL_TO_ACTION_OPTIONS = [
  { value: 'SHOP_NOW', label: 'Shop Now' },
  { value: 'LEARN_MORE', label: 'Learn More' },
  { value: 'SIGN_UP', label: 'Sign Up' },
  { value: 'BUY_NOW', label: 'Buy Now' },
  { value: 'ORDER_NOW', label: 'Order Now' },
  { value: 'GET_OFFER', label: 'Get Offer' },
  { value: 'CONTACT_US', label: 'Contact Us' },
];

function generateId(): string {
  return crypto.randomUUID();
}

// ============ CAMPAIGN OPERATIONS ============

export async function createCampaign(
  env: { DB: D1Database },
  data: {
    store_id: string;
    meta_connection_id: string;
    name: string;
    objective?: string;
    daily_budget?: number;
    lifetime_budget?: number;
    start_time?: string;
    end_time?: string;
  }
): Promise<Campaign> {
  const db = env.DB;
  const id = generateId();
  const now = new Date().toISOString();

  await db
    .prepare(
      `INSERT INTO campaigns (id, store_id, meta_connection_id, name, objective, daily_budget, lifetime_budget, start_time, end_time, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      id,
      data.store_id,
      data.meta_connection_id,
      data.name,
      data.objective || 'OUTCOME_SALES',
      data.daily_budget || null,
      data.lifetime_budget || null,
      data.start_time || null,
      data.end_time || null,
      now,
      now
    )
    .run();

  return getCampaignById(env, id) as Promise<Campaign>;
}

export async function getCampaignById(
  env: { DB: D1Database },
  id: string
): Promise<Campaign | null> {
  const db = env.DB;
  const result = await db
    .prepare('SELECT * FROM campaigns WHERE id = ?')
    .bind(id)
    .first<Campaign>();
  return result;
}

export async function getCampaignsByStore(
  env: { DB: D1Database },
  storeId: string
): Promise<Campaign[]> {
  const db = env.DB;
  const result = await db
    .prepare('SELECT * FROM campaigns WHERE store_id = ? ORDER BY created_at DESC')
    .bind(storeId)
    .all<Campaign>();
  return result.results || [];
}

export async function updateCampaign(
  env: { DB: D1Database },
  id: string,
  data: Partial<Campaign>
): Promise<Campaign | null> {
  const db = env.DB;
  const now = new Date().toISOString();

  const fields: string[] = [];
  const values: (string | number | null)[] = [];

  if (data.name !== undefined) {
    fields.push('name = ?');
    values.push(data.name);
  }
  if (data.objective !== undefined) {
    fields.push('objective = ?');
    values.push(data.objective);
  }
  if (data.status !== undefined) {
    fields.push('status = ?');
    values.push(data.status);
  }
  if (data.daily_budget !== undefined) {
    fields.push('daily_budget = ?');
    values.push(data.daily_budget);
  }
  if (data.meta_campaign_id !== undefined) {
    fields.push('meta_campaign_id = ?');
    values.push(data.meta_campaign_id);
  }

  fields.push('updated_at = ?');
  values.push(now);
  values.push(id);

  await db
    .prepare(`UPDATE campaigns SET ${fields.join(', ')} WHERE id = ?`)
    .bind(...values)
    .run();

  return getCampaignById(env, id);
}

export async function deleteCampaign(
  env: { DB: D1Database },
  id: string
): Promise<void> {
  const db = env.DB;
  // Delete ads first, then ad sets, then campaign
  await db.prepare('DELETE FROM ads WHERE ad_set_id IN (SELECT id FROM ad_sets WHERE campaign_id = ?)').bind(id).run();
  await db.prepare('DELETE FROM ad_sets WHERE campaign_id = ?').bind(id).run();
  await db.prepare('DELETE FROM campaigns WHERE id = ?').bind(id).run();
}

// ============ AD SET OPERATIONS ============

export async function createAdSet(
  env: { DB: D1Database },
  data: {
    campaign_id: string;
    name: string;
    daily_budget?: number;
    lifetime_budget?: number;
    targeting?: Targeting;
    optimization_goal?: string;
    billing_event?: string;
    start_time?: string;
    end_time?: string;
  }
): Promise<AdSet> {
  const db = env.DB;
  const id = generateId();
  const now = new Date().toISOString();

  await db
    .prepare(
      `INSERT INTO ad_sets (id, campaign_id, name, daily_budget, lifetime_budget, targeting, optimization_goal, billing_event, start_time, end_time, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      id,
      data.campaign_id,
      data.name,
      data.daily_budget || null,
      data.lifetime_budget || null,
      data.targeting ? JSON.stringify(data.targeting) : null,
      data.optimization_goal || 'OFFSITE_CONVERSIONS',
      data.billing_event || 'IMPRESSIONS',
      data.start_time || null,
      data.end_time || null,
      now,
      now
    )
    .run();

  return getAdSetById(env, id) as Promise<AdSet>;
}

export async function getAdSetById(
  env: { DB: D1Database },
  id: string
): Promise<AdSet | null> {
  const db = env.DB;
  const result = await db
    .prepare('SELECT * FROM ad_sets WHERE id = ?')
    .bind(id)
    .first<AdSet>();
  return result;
}

export async function getAdSetsByCampaign(
  env: { DB: D1Database },
  campaignId: string
): Promise<AdSet[]> {
  const db = env.DB;
  const result = await db
    .prepare('SELECT * FROM ad_sets WHERE campaign_id = ? ORDER BY created_at DESC')
    .bind(campaignId)
    .all<AdSet>();
  return result.results || [];
}

export async function updateAdSet(
  env: { DB: D1Database },
  id: string,
  data: Partial<AdSet & { targeting?: Targeting }>
): Promise<AdSet | null> {
  const db = env.DB;
  const now = new Date().toISOString();

  const fields: string[] = [];
  const values: (string | number | null)[] = [];

  if (data.name !== undefined) {
    fields.push('name = ?');
    values.push(data.name);
  }
  if (data.status !== undefined) {
    fields.push('status = ?');
    values.push(data.status);
  }
  if (data.daily_budget !== undefined) {
    fields.push('daily_budget = ?');
    values.push(data.daily_budget);
  }
  if (data.targeting !== undefined) {
    fields.push('targeting = ?');
    values.push(JSON.stringify(data.targeting));
  }
  if (data.meta_adset_id !== undefined) {
    fields.push('meta_adset_id = ?');
    values.push(data.meta_adset_id);
  }

  fields.push('updated_at = ?');
  values.push(now);
  values.push(id);

  await db
    .prepare(`UPDATE ad_sets SET ${fields.join(', ')} WHERE id = ?`)
    .bind(...values)
    .run();

  return getAdSetById(env, id);
}

export async function deleteAdSet(
  env: { DB: D1Database },
  id: string
): Promise<void> {
  const db = env.DB;
  await db.prepare('DELETE FROM ads WHERE ad_set_id = ?').bind(id).run();
  await db.prepare('DELETE FROM ad_sets WHERE id = ?').bind(id).run();
}

// ============ AD OPERATIONS ============

export async function createAd(
  env: { DB: D1Database },
  data: {
    ad_set_id: string;
    generated_ad_id?: string;
    name: string;
    headline?: string;
    primary_text?: string;
    description?: string;
    call_to_action?: string;
    link_url?: string;
    image_url?: string;
    video_url?: string;
  }
): Promise<Ad> {
  const db = env.DB;
  const id = generateId();
  const now = new Date().toISOString();

  await db
    .prepare(
      `INSERT INTO ads (id, ad_set_id, generated_ad_id, name, headline, primary_text, description, call_to_action, link_url, image_url, video_url, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      id,
      data.ad_set_id,
      data.generated_ad_id || null,
      data.name,
      data.headline || null,
      data.primary_text || null,
      data.description || null,
      data.call_to_action || 'SHOP_NOW',
      data.link_url || null,
      data.image_url || null,
      data.video_url || null,
      now,
      now
    )
    .run();

  return getAdById(env, id) as Promise<Ad>;
}

export async function getAdById(
  env: { DB: D1Database },
  id: string
): Promise<Ad | null> {
  const db = env.DB;
  const result = await db
    .prepare('SELECT * FROM ads WHERE id = ?')
    .bind(id)
    .first<Ad>();
  return result;
}

export async function getAdsByAdSet(
  env: { DB: D1Database },
  adSetId: string
): Promise<Ad[]> {
  const db = env.DB;
  const result = await db
    .prepare('SELECT * FROM ads WHERE ad_set_id = ? ORDER BY created_at DESC')
    .bind(adSetId)
    .all<Ad>();
  return result.results || [];
}

export async function updateAd(
  env: { DB: D1Database },
  id: string,
  data: Partial<Ad>
): Promise<Ad | null> {
  const db = env.DB;
  const now = new Date().toISOString();

  const fields: string[] = [];
  const values: (string | number | null)[] = [];

  if (data.name !== undefined) {
    fields.push('name = ?');
    values.push(data.name);
  }
  if (data.status !== undefined) {
    fields.push('status = ?');
    values.push(data.status);
  }
  if (data.headline !== undefined) {
    fields.push('headline = ?');
    values.push(data.headline);
  }
  if (data.primary_text !== undefined) {
    fields.push('primary_text = ?');
    values.push(data.primary_text);
  }
  if (data.meta_ad_id !== undefined) {
    fields.push('meta_ad_id = ?');
    values.push(data.meta_ad_id);
  }

  fields.push('updated_at = ?');
  values.push(now);
  values.push(id);

  await db
    .prepare(`UPDATE ads SET ${fields.join(', ')} WHERE id = ?`)
    .bind(...values)
    .run();

  return getAdById(env, id);
}

export async function deleteAd(
  env: { DB: D1Database },
  id: string
): Promise<void> {
  const db = env.DB;
  await db.prepare('DELETE FROM ads WHERE id = ?').bind(id).run();
}

// ============ META API OPERATIONS ============

export async function publishCampaignToMeta(
  env: { DB: D1Database },
  campaignId: string,
  accessToken: string,
  adAccountId: string
): Promise<{ success: boolean; metaCampaignId?: string; error?: string }> {
  const campaign = await getCampaignById(env, campaignId);
  if (!campaign) {
    return { success: false, error: 'Campaign not found' };
  }

  // Normalize ad account ID - remove act_ prefix if present, we'll add it ourselves
  const cleanAdAccountId = adAccountId.replace(/^act_/, '');

  try {
    // Create campaign on Meta
    const response = await fetch(
      `https://graph.facebook.com/v21.0/act_${cleanAdAccountId}/campaigns`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          access_token: accessToken,
          name: campaign.name,
          objective: campaign.objective,
          status: 'PAUSED',
          special_ad_categories: [],
        }),
      }
    );

    const data = await response.json() as { id?: string; error?: { message: string } };

    if (data.error) {
      return { success: false, error: data.error.message };
    }

    // Update local campaign with Meta ID
    await updateCampaign(env, campaignId, { meta_campaign_id: data.id });

    return { success: true, metaCampaignId: data.id };
  } catch (error) {
    return { success: false, error: String(error) };
  }
}

export async function publishAdSetToMeta(
  env: { DB: D1Database },
  adSetId: string,
  accessToken: string,
  adAccountId: string
): Promise<{ success: boolean; metaAdSetId?: string; metaAdSetsRowId?: string; error?: string }> {
  const adSet = await getAdSetById(env, adSetId);
  if (!adSet) {
    return { success: false, error: 'Ad Set not found' };
  }

  const campaign = await getCampaignById(env, adSet.campaign_id);
  if (!campaign?.meta_campaign_id) {
    return { success: false, error: 'Campaign must be published to Meta first' };
  }

  // Normalize ad account ID
  const cleanAdAccountId = adAccountId.replace(/^act_/, '');

  try {
    const targeting = adSet.targeting ? JSON.parse(adSet.targeting) : {
      geo_locations: { countries: ['US'] },
      age_min: 18,
      age_max: 65,
    };

    const response = await fetch(
      `https://graph.facebook.com/v21.0/act_${cleanAdAccountId}/adsets`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          access_token: accessToken,
          name: adSet.name,
          campaign_id: campaign.meta_campaign_id,
          daily_budget: adSet.daily_budget || 1000, // $10 minimum in cents
          billing_event: adSet.billing_event,
          optimization_goal: adSet.optimization_goal,
          bid_strategy: adSet.bid_strategy,
          targeting,
          status: 'PAUSED',
        }),
      }
    );

    const data = await response.json() as { id?: string; error?: { message: string } };

    if (data.error) {
      return { success: false, error: data.error.message };
    }

    // Update local ad_sets table
    await updateAdSet(env, adSetId, { meta_adset_id: data.id });

    // Also create a record in meta_ad_sets table for performance tracking
    const metaAdSetsRowId = generateId();
    const now = new Date().toISOString();

    // Get or create meta_campaigns record
    let metaCampaignId = await env.DB
      .prepare('SELECT id FROM meta_campaigns WHERE meta_campaign_id = ?')
      .bind(campaign.meta_campaign_id)
      .first<{ id: string }>();

    if (!metaCampaignId) {
      // Create meta_campaigns record
      const newMetaCampaignId = generateId();
      await env.DB
        .prepare(`
          INSERT INTO meta_campaigns (id, store_id, meta_connection_id, meta_campaign_id, name, objective, status, daily_budget, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `)
        .bind(
          newMetaCampaignId,
          campaign.store_id,
          campaign.meta_connection_id,
          campaign.meta_campaign_id,
          campaign.name,
          campaign.objective,
          'PAUSED',
          campaign.daily_budget || null,
          now,
          now
        )
        .run();
      metaCampaignId = { id: newMetaCampaignId };
    }

    await env.DB
      .prepare(`
        INSERT INTO meta_ad_sets (id, campaign_id, meta_ad_set_id, name, optimization_goal, billing_event, bid_strategy, status, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .bind(
        metaAdSetsRowId,
        metaCampaignId.id,
        data.id,
        adSet.name,
        adSet.optimization_goal,
        adSet.billing_event,
        adSet.bid_strategy,
        'PAUSED',
        now,
        now
      )
      .run();

    return { success: true, metaAdSetId: data.id, metaAdSetsRowId };
  } catch (error) {
    return { success: false, error: String(error) };
  }
}

export async function publishAdToMeta(
  env: { DB: D1Database },
  adId: string,
  accessToken: string,
  adAccountId: string,
  pageId: string
): Promise<{ success: boolean; metaAdId?: string; error?: string }> {
  const ad = await getAdById(env, adId);
  if (!ad) {
    return { success: false, error: 'Ad not found' };
  }

  const adSet = await getAdSetById(env, ad.ad_set_id);
  if (!adSet?.meta_adset_id) {
    return { success: false, error: 'Ad Set must be published to Meta first' };
  }

  // Normalize ad account ID
  const cleanAdAccountId = adAccountId.replace(/^act_/, '');

  try {
    // First create the ad creative
    const creativeResponse = await fetch(
      `https://graph.facebook.com/v21.0/act_${cleanAdAccountId}/adcreatives`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          access_token: accessToken,
          name: `${ad.name} Creative`,
          object_story_spec: {
            page_id: pageId,
            link_data: {
              link: ad.link_url,
              message: ad.primary_text,
              name: ad.headline,
              description: ad.description,
              call_to_action: {
                type: ad.call_to_action,
                value: { link: ad.link_url },
              },
              image_url: ad.image_url,
            },
          },
        }),
      }
    );

    const creativeData = await creativeResponse.json() as { id?: string; error?: { message: string } };

    if (creativeData.error) {
      return { success: false, error: creativeData.error.message };
    }

    // Then create the ad
    const adResponse = await fetch(
      `https://graph.facebook.com/v21.0/act_${cleanAdAccountId}/ads`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          access_token: accessToken,
          name: ad.name,
          adset_id: adSet.meta_adset_id,
          creative: { creative_id: creativeData.id },
          status: 'PAUSED',
        }),
      }
    );

    const adData = await adResponse.json() as { id?: string; error?: { message: string } };

    if (adData.error) {
      return { success: false, error: adData.error.message };
    }

    // Update local ads table
    await updateAd(env, adId, { meta_ad_id: adData.id, creative_id: creativeData.id });

    // Create meta_ads record for performance tracking (if generated_ad_id exists)
    if (ad.generated_ad_id) {
      const now = new Date().toISOString();
      const metaAdsRowId = generateId();

      // Find the corresponding meta_ad_sets row
      const metaAdSetRow = await env.DB
        .prepare('SELECT id FROM meta_ad_sets WHERE meta_ad_set_id = ?')
        .bind(adSet.meta_adset_id)
        .first<{ id: string }>();

      if (metaAdSetRow) {
        await env.DB
          .prepare(`
            INSERT INTO meta_ads (id, ad_set_id, generated_ad_id, meta_ad_id, meta_creative_id, name, status, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
          `)
          .bind(
            metaAdsRowId,
            metaAdSetRow.id,
            ad.generated_ad_id,
            adData.id,
            creativeData.id,
            ad.name,
            'PAUSED',
            now,
            now
          )
          .run();

        // Update generated_ads status to 'in_campaign'
        await env.DB
          .prepare('UPDATE generated_ads SET status = ?, updated_at = ? WHERE id = ?')
          .bind('in_campaign', now, ad.generated_ad_id)
          .run();

        console.log(`[campaigns] Created meta_ads record and updated generated_ad ${ad.generated_ad_id} status to in_campaign`);
      } else {
        console.warn(`[campaigns] Could not find meta_ad_sets row for meta_adset_id: ${adSet.meta_adset_id}`);
      }
    }

    return { success: true, metaAdId: adData.id };
  } catch (error) {
    return { success: false, error: String(error) };
  }
}
