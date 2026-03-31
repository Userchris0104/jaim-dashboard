/**
 * Meta Ad Account Selection
 * After OAuth, let user choose which ad account to connect
 */

import type { Route } from "./+types/auth.meta.select-account";
import { redirect, useLoaderData, Form } from "react-router";
import { getDB } from "~/lib/db.server";
import { getAdAccounts, getPages, getCampaigns } from "~/services/meta.server";

interface AdAccount {
  id: string;
  name: string;
  account_status: number;
  currency: string;
  amount_spent: string;
}

interface Page {
  id: string;
  name: string;
  access_token: string;
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const url = new URL(request.url);
  const db = getDB(context);

  // Get store from session
  const cookieHeader = request.headers.get("Cookie") || "";
  const sessionMatch = cookieHeader.match(/jaim_session=([^;]+)/);

  if (!sessionMatch) {
    return redirect("/dashboard?error=not_logged_in");
  }

  // Get pending Meta connection data from URL params or session
  const accessToken = url.searchParams.get("token");
  const storeId = url.searchParams.get("store_id");

  if (!accessToken || !storeId) {
    return redirect("/dashboard?error=missing_meta_data");
  }

  try {
    // Fetch ad accounts and pages
    const [adAccounts, pages] = await Promise.all([
      getAdAccounts(accessToken),
      getPages(accessToken),
    ]);

    return {
      adAccounts,
      pages,
      accessToken,
      storeId,
    };
  } catch (error) {
    console.error("Error fetching Meta data:", error);
    return redirect(`/dashboard?error=meta_fetch_failed&message=${encodeURIComponent(String(error))}`);
  }
}

export async function action({ request, context }: Route.ActionArgs) {
  const formData = await request.formData();
  const accessToken = formData.get("access_token") as string;
  const storeId = formData.get("store_id") as string;
  const adAccountId = formData.get("ad_account_id") as string;
  const adAccountName = formData.get("ad_account_name") as string;
  const pageId = formData.get("page_id") as string | null;
  const pageName = formData.get("page_name") as string | null;
  const pageAccessToken = formData.get("page_access_token") as string | null;

  if (!accessToken || !storeId || !adAccountId) {
    return redirect("/dashboard?error=missing_selection");
  }

  const db = getDB(context);

  try {
    // Calculate token expiry (60 days from now)
    const expiresAt = new Date(Date.now() + 60 * 24 * 60 * 60 * 1000).toISOString();

    // Store Meta connection
    await db.db
      .prepare(
        `INSERT INTO meta_connections (
          id, store_id, meta_user_id, access_token, token_expires_at,
          ad_account_id, ad_account_name, page_id, page_name, page_access_token,
          is_active, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(store_id) DO UPDATE SET
          access_token = excluded.access_token,
          token_expires_at = excluded.token_expires_at,
          ad_account_id = excluded.ad_account_id,
          ad_account_name = excluded.ad_account_name,
          page_id = excluded.page_id,
          page_name = excluded.page_name,
          page_access_token = excluded.page_access_token,
          is_active = 1,
          updated_at = excluded.updated_at`
      )
      .bind(
        crypto.randomUUID(),
        storeId,
        "user",
        accessToken,
        expiresAt,
        adAccountId,
        adAccountName,
        pageId || null,
        pageName || null,
        pageAccessToken || null,
        1,
        new Date().toISOString(),
        new Date().toISOString()
      )
      .run();

    // Sync campaigns from the selected ad account
    try {
      const campaigns = await getCampaigns(adAccountId, accessToken);

      for (const campaign of campaigns) {
        await db.db
          .prepare(
            `INSERT INTO campaigns (id, store_id, meta_connection_id, name, objective, status, meta_campaign_id, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(meta_campaign_id) DO UPDATE SET
               name = excluded.name,
               status = excluded.status,
               updated_at = excluded.updated_at`
          )
          .bind(
            crypto.randomUUID(),
            storeId,
            storeId, // Using storeId as meta_connection reference
            campaign.name,
            campaign.objective || "OUTCOME_SALES",
            campaign.status || "ACTIVE",
            campaign.id,
            new Date().toISOString(),
            new Date().toISOString()
          )
          .run();
      }

      console.log(`Synced ${campaigns.length} campaigns from Meta`);
    } catch (syncError) {
      console.error("Error syncing campaigns:", syncError);
      // Don't fail the connection if campaign sync fails
    }

    return redirect("/dashboard?meta=connected&synced=true");
  } catch (error) {
    console.error("Error saving Meta connection:", error);
    return redirect(`/dashboard?error=meta_save_failed&message=${encodeURIComponent(String(error))}`);
  }
}

export default function SelectAdAccount() {
  const { adAccounts, pages, accessToken, storeId } = useLoaderData<typeof loader>();

  const getStatusLabel = (status: number) => {
    switch (status) {
      case 1: return { label: "Active", color: "bg-green-100 text-green-800" };
      case 2: return { label: "Disabled", color: "bg-red-100 text-red-800" };
      case 3: return { label: "Unsettled", color: "bg-yellow-100 text-yellow-800" };
      default: return { label: "Unknown", color: "bg-gray-100 text-gray-800" };
    }
  };

  const formatCurrency = (amount: string, currency: string) => {
    const num = parseFloat(amount) / 100;
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: currency || "USD",
    }).format(num);
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-900 via-violet-950 to-slate-900">
      <div className="max-w-4xl mx-auto px-4 py-16">
        <div className="text-center mb-12">
          <div className="w-16 h-16 bg-gradient-to-br from-blue-500 to-violet-600 rounded-2xl flex items-center justify-center mx-auto mb-6">
            <svg className="w-8 h-8 text-white" fill="currentColor" viewBox="0 0 24 24">
              <path d="M12 2C6.477 2 2 6.477 2 12c0 4.991 3.657 9.128 8.438 9.879V14.89h-2.54V12h2.54V9.797c0-2.506 1.492-3.89 3.777-3.89 1.094 0 2.238.195 2.238.195v2.46h-1.26c-1.243 0-1.63.771-1.63 1.562V12h2.773l-.443 2.89h-2.33v6.989C18.343 21.129 22 16.99 22 12c0-5.523-4.477-10-10-10z"/>
            </svg>
          </div>
          <h1 className="text-3xl font-bold text-white mb-2">Select Ad Account</h1>
          <p className="text-slate-400">Choose which Meta ad account to connect to JAIM</p>
        </div>

        {adAccounts.length === 0 ? (
          <div className="bg-slate-800/50 border border-slate-700 rounded-2xl p-8 text-center">
            <p className="text-slate-300 mb-4">No ad accounts found.</p>
            <a
              href="https://business.facebook.com/settings/ad-accounts"
              target="_blank"
              rel="noopener noreferrer"
              className="text-violet-400 hover:text-violet-300 underline"
            >
              Create an ad account in Meta Business Suite
            </a>
          </div>
        ) : (
          <div className="space-y-4">
            {adAccounts.map((account: AdAccount) => {
              const status = getStatusLabel(account.account_status);
              const defaultPage = pages[0];

              return (
                <Form method="post" key={account.id}>
                  <input type="hidden" name="access_token" value={accessToken} />
                  <input type="hidden" name="store_id" value={storeId} />
                  <input type="hidden" name="ad_account_id" value={account.id} />
                  <input type="hidden" name="ad_account_name" value={account.name} />
                  {defaultPage && (
                    <>
                      <input type="hidden" name="page_id" value={defaultPage.id} />
                      <input type="hidden" name="page_name" value={defaultPage.name} />
                      <input type="hidden" name="page_access_token" value={defaultPage.access_token} />
                    </>
                  )}

                  <button
                    type="submit"
                    className="w-full bg-slate-800/50 hover:bg-slate-800 border border-slate-700 hover:border-violet-500 rounded-2xl p-6 text-left transition-all group"
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex-1">
                        <div className="flex items-center gap-3 mb-2">
                          <h3 className="text-xl font-semibold text-white group-hover:text-violet-300 transition-colors">
                            {account.name}
                          </h3>
                          <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${status.color}`}>
                            {status.label}
                          </span>
                        </div>
                        <div className="flex items-center gap-4 text-sm text-slate-400">
                          <span>ID: {account.id.replace("act_", "")}</span>
                          <span>•</span>
                          <span>Spent: {formatCurrency(account.amount_spent, account.currency)}</span>
                          <span>•</span>
                          <span>{account.currency}</span>
                        </div>
                      </div>
                      <div className="text-violet-400 group-hover:text-violet-300 transition-colors">
                        <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                        </svg>
                      </div>
                    </div>
                  </button>
                </Form>
              );
            })}
          </div>
        )}

        {pages.length > 0 && (
          <div className="mt-8 p-4 bg-slate-800/30 border border-slate-700 rounded-xl">
            <p className="text-sm text-slate-400">
              <span className="text-slate-300 font-medium">Connected Page:</span> {pages[0].name}
            </p>
          </div>
        )}

        <div className="mt-8 text-center">
          <a
            href="/dashboard"
            className="text-slate-400 hover:text-white transition-colors"
          >
            Cancel and return to dashboard
          </a>
        </div>
      </div>
    </div>
  );
}
