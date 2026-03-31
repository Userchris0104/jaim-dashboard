import { useState } from "react";
import type { LoaderFunctionArgs } from "react-router";
import { useLoaderData, useFetcher } from "react-router";
import { CAMPAIGN_OBJECTIVES, CALL_TO_ACTION_OPTIONS } from "~/services/campaigns.server";
import { getMetaConnectionByStore } from "~/services/meta.server";
import { getDB } from "~/lib/db.server";
import { requireAuth } from "~/lib/session.server";

export async function loader({ request, context }: LoaderFunctionArgs) {
  const env = (context as { cloudflare: { env: { DB: D1Database } } }).cloudflare.env;
  const db = getDB({ cloudflare: { env } });

  // Require authentication - redirects to home if not logged in
  const store = await requireAuth(db, request);
  const storeId = store.id;

  // Check if Meta is connected
  let metaConnection = null;
  try {
    metaConnection = await getMetaConnectionByStore(env, storeId);
  } catch (e) {
    console.error("Error checking Meta connection:", e);
  }

  // Get campaigns
  let campaigns: unknown[] = [];
  try {
    const dbRaw = env.DB;
    const result = await dbRaw
      .prepare("SELECT * FROM campaigns WHERE store_id = ? ORDER BY created_at DESC")
      .bind(storeId)
      .all();
    campaigns = result.results || [];
  } catch (e) {
    console.error("Error fetching campaigns:", e);
  }

  return {
    storeId,
    metaConnected: !!metaConnection,
    metaConnection,
    campaigns,
    objectives: CAMPAIGN_OBJECTIVES,
    callToActions: CALL_TO_ACTION_OPTIONS,
  };
}

export default function Campaigns() {
  const { storeId, metaConnected, campaigns, objectives, callToActions } = useLoaderData<typeof loader>();
  const fetcher = useFetcher();
  const [showNewCampaign, setShowNewCampaign] = useState(false);
  const [selectedCampaign, setSelectedCampaign] = useState<string | null>(null);
  const [showNewAdSet, setShowNewAdSet] = useState(false);
  const [showNewAd, setShowNewAd] = useState(false);

  const isLoading = fetcher.state !== "idle";

  if (!metaConnected) {
    return (
      <div className="min-h-screen bg-gray-50">
        <div className="max-w-4xl mx-auto px-4 py-12">
          <div className="bg-white rounded-2xl shadow-sm border border-gray-200 p-8 text-center">
            <div className="w-16 h-16 bg-blue-100 rounded-full flex items-center justify-center mx-auto mb-4">
              <svg className="w-8 h-8 text-blue-600" fill="currentColor" viewBox="0 0 24 24">
                <path d="M12 2.04c-5.5 0-10 4.49-10 10.02 0 5 3.66 9.15 8.44 9.9v-7H7.9v-2.9h2.54V9.85c0-2.51 1.49-3.89 3.78-3.89 1.09 0 2.23.19 2.23.19v2.47h-1.26c-1.24 0-1.63.77-1.63 1.56v1.88h2.78l-.45 2.9h-2.33v7a10 10 0 008.44-9.9c0-5.53-4.5-10.02-10-10.02z" />
              </svg>
            </div>
            <h2 className="text-2xl font-bold text-gray-900 mb-2">Connect Meta Ads</h2>
            <p className="text-gray-600 mb-6">
              Connect your Meta (Facebook/Instagram) ad account to create and manage campaigns.
            </p>
            <a
              href="/auth/meta"
              className="inline-flex items-center gap-2 px-6 py-3 bg-blue-600 text-white rounded-lg font-semibold hover:bg-blue-700 transition"
            >
              <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24">
                <path d="M12 2.04c-5.5 0-10 4.49-10 10.02 0 5 3.66 9.15 8.44 9.9v-7H7.9v-2.9h2.54V9.85c0-2.51 1.49-3.89 3.78-3.89 1.09 0 2.23.19 2.23.19v2.47h-1.26c-1.24 0-1.63.77-1.63 1.56v1.88h2.78l-.45 2.9h-2.33v7a10 10 0 008.44-9.9c0-5.53-4.5-10.02-10-10.02z" />
              </svg>
              Connect Meta Account
            </a>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50">
      {/* Header */}
      <header className="bg-white border-b border-gray-200">
        <div className="max-w-6xl mx-auto px-4 py-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <a href="/dashboard" className="text-gray-500 hover:text-gray-700">
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
              </svg>
            </a>
            <h1 className="text-xl font-bold text-gray-900">Campaign Manager</h1>
          </div>
          <button
            onClick={() => setShowNewCampaign(true)}
            className="px-4 py-2 bg-violet-600 text-white rounded-lg font-medium hover:bg-violet-700 transition flex items-center gap-2"
          >
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
            </svg>
            New Campaign
          </button>
        </div>
      </header>

      <div className="max-w-6xl mx-auto px-4 py-8">
        {/* Campaign List */}
        {campaigns.length === 0 ? (
          <div className="bg-white rounded-2xl shadow-sm border border-gray-200 p-12 text-center">
            <div className="w-20 h-20 bg-violet-100 rounded-full flex items-center justify-center mx-auto mb-4">
              <svg className="w-10 h-10 text-violet-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 3.055A9.001 9.001 0 1020.945 13H11V3.055z" />
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M20.488 9H15V3.512A9.025 9.025 0 0120.488 9z" />
              </svg>
            </div>
            <h2 className="text-2xl font-bold text-gray-900 mb-2">No Campaigns Yet</h2>
            <p className="text-gray-600 mb-6 max-w-md mx-auto">
              Create your first campaign to start running ads on Meta (Facebook & Instagram).
            </p>
            <button
              onClick={() => setShowNewCampaign(true)}
              className="px-6 py-3 bg-violet-600 text-white rounded-lg font-semibold hover:bg-violet-700 transition"
            >
              Create Your First Campaign
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            {(campaigns as { id: string; name: string; objective: string; status: string; daily_budget?: number; meta_campaign_id?: string }[]).map((campaign) => (
              <div
                key={campaign.id}
                className="bg-white rounded-xl shadow-sm border border-gray-200 p-6"
              >
                <div className="flex items-start justify-between">
                  <div>
                    <div className="flex items-center gap-3">
                      <h3 className="text-lg font-semibold text-gray-900">{campaign.name}</h3>
                      <span
                        className={`px-2 py-1 rounded-full text-xs font-medium ${
                          campaign.status === "ACTIVE"
                            ? "bg-green-100 text-green-700"
                            : campaign.status === "PAUSED"
                            ? "bg-yellow-100 text-yellow-700"
                            : "bg-gray-100 text-gray-700"
                        }`}
                      >
                        {campaign.status}
                      </span>
                      {campaign.meta_campaign_id && (
                        <span className="px-2 py-1 rounded-full text-xs font-medium bg-blue-100 text-blue-700">
                          Published
                        </span>
                      )}
                    </div>
                    <p className="text-sm text-gray-500 mt-1">
                      {objectives.find((o) => o.value === campaign.objective)?.label || campaign.objective}
                      {campaign.daily_budget && ` • $${(campaign.daily_budget / 100).toFixed(2)}/day`}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => setSelectedCampaign(selectedCampaign === campaign.id ? null : campaign.id)}
                      className="px-3 py-1.5 text-sm text-gray-600 hover:text-gray-900 hover:bg-gray-100 rounded-lg transition"
                    >
                      {selectedCampaign === campaign.id ? "Hide" : "Manage"}
                    </button>
                    {!campaign.meta_campaign_id && (
                      <fetcher.Form method="post" action="/api.campaigns">
                        <input type="hidden" name="_action" value="publish_campaign" />
                        <input type="hidden" name="campaign_id" value={campaign.id} />
                        <input type="hidden" name="store_id" value={storeId} />
                        <button
                          type="submit"
                          disabled={isLoading}
                          className="px-3 py-1.5 text-sm bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition disabled:opacity-50"
                        >
                          Publish to Meta
                        </button>
                      </fetcher.Form>
                    )}
                  </div>
                </div>

                {/* Expanded Campaign Details */}
                {selectedCampaign === campaign.id && (
                  <div className="mt-6 pt-6 border-t border-gray-100">
                    <div className="flex items-center justify-between mb-4">
                      <h4 className="font-medium text-gray-900">Ad Sets</h4>
                      <button
                        onClick={() => setShowNewAdSet(true)}
                        className="text-sm text-violet-600 hover:text-violet-700 font-medium"
                      >
                        + Add Ad Set
                      </button>
                    </div>
                    <p className="text-sm text-gray-500">
                      Ad sets control targeting, budget, and schedule for your ads.
                    </p>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* New Campaign Modal */}
      {showNewCampaign && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-lg">
            <div className="p-6 border-b border-gray-100">
              <div className="flex items-center justify-between">
                <h2 className="text-xl font-bold text-gray-900">Create Campaign</h2>
                <button
                  onClick={() => setShowNewCampaign(false)}
                  className="text-gray-400 hover:text-gray-600"
                >
                  <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                  </svg>
                </button>
              </div>
            </div>
            <fetcher.Form method="post" action="/api.campaigns" onSubmit={() => setShowNewCampaign(false)}>
              <input type="hidden" name="_action" value="create_campaign" />
              <input type="hidden" name="store_id" value={storeId} />
              <input type="hidden" name="meta_connection_id" value="demo-connection" />

              <div className="p-6 space-y-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">
                    Campaign Name
                  </label>
                  <input
                    type="text"
                    name="name"
                    required
                    placeholder="e.g., Summer Sale"
                    className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-violet-500 focus:border-transparent"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">
                    Objective
                  </label>
                  <select
                    name="objective"
                    className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-violet-500 focus:border-transparent"
                  >
                    {objectives.map((obj) => (
                      <option key={obj.value} value={obj.value}>
                        {obj.label} - {obj.description}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">
                    Daily Budget (USD)
                  </label>
                  <div className="relative">
                    <span className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-500">$</span>
                    <input
                      type="number"
                      name="daily_budget"
                      min="1"
                      step="0.01"
                      placeholder="10.00"
                      className="w-full pl-8 pr-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-violet-500 focus:border-transparent"
                    />
                  </div>
                  <p className="text-xs text-gray-500 mt-1">Minimum $1/day</p>
                </div>
              </div>

              <div className="p-6 border-t border-gray-100 flex justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setShowNewCampaign(false)}
                  className="px-4 py-2 text-gray-700 hover:text-gray-900 font-medium"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isLoading}
                  className="px-6 py-2 bg-violet-600 text-white rounded-lg font-medium hover:bg-violet-700 transition disabled:opacity-50"
                >
                  {isLoading ? "Creating..." : "Create Campaign"}
                </button>
              </div>
            </fetcher.Form>
          </div>
        </div>
      )}
    </div>
  );
}
