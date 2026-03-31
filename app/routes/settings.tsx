import type { Route } from "./+types/settings";
import { useLoaderData, Link } from "react-router";
import { getDB } from "~/lib/db.server";
import { getSessionContext } from "~/lib/session.server";

export async function loader({ request, context }: Route.LoaderArgs) {
  const db = getDB(context);
  const sessionContext = await getSessionContext(db, request);

  if (!sessionContext) {
    return {
      store: null,
      stores: [],
      user: null,
      metaConnection: null,
    };
  }

  const stores = sessionContext.stores.map(s => ({
    id: s.id,
    shopName: s.shop_name || s.shopify_domain.split('.')[0],
    shopifyDomain: s.shopify_domain,
    isActive: s.is_active === 1,
  }));

  // Get Meta connection status
  const metaConnection = sessionContext.store.meta_page_id ? {
    pageName: sessionContext.store.meta_page_name || 'Connected Page',
    pageId: sessionContext.store.meta_page_id,
    connected: true,
  } : null;

  return {
    store: {
      id: sessionContext.store.id,
      shopName: sessionContext.store.shop_name || sessionContext.store.shopify_domain.split('.')[0],
      shopifyDomain: sessionContext.store.shopify_domain,
    },
    stores,
    user: sessionContext.user ? {
      id: sessionContext.user.id,
      email: sessionContext.user.email,
      name: sessionContext.user.name,
    } : null,
    metaConnection,
  };
}

export default function Settings() {
  const { store, stores, user, metaConnection } = useLoaderData<typeof loader>();

  // Sidebar navigation items
  const navItems = [
    { name: 'Dashboard', href: '/dashboard', icon: 'grid' },
    { name: 'Products', href: '/dashboard', icon: 'box' },
    { name: 'Ads', href: '/dashboard', icon: 'image' },
    { name: 'Campaigns', href: '/campaigns', icon: 'megaphone' },
    { name: 'Analytics', href: '/dashboard', icon: 'chart' },
    { name: 'Autopilot', href: '/autopilot', icon: 'robot' },
    { name: 'Settings', href: '/settings', icon: 'settings', active: true },
  ];

  const renderIcon = (icon: string) => {
    switch (icon) {
      case 'grid':
        return <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M4 6a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2H6a2 2 0 01-2-2V6zM14 6a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2V6zM4 16a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2H6a2 2 0 01-2-2v-2zM14 16a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2v-2z" /></svg>;
      case 'box':
        return <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4" /></svg>;
      case 'image':
        return <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" /></svg>;
      case 'megaphone':
        return <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M11 5.882V19.24a1.76 1.76 0 01-3.417.592l-2.147-6.15M18 13a3 3 0 100-6M5.436 13.683A4.001 4.001 0 017 6h1.832c4.1 0 7.625-1.234 9.168-3v14c-1.543-1.766-5.067-3-9.168-3H7a3.988 3.988 0 01-1.564-.317z" /></svg>;
      case 'chart':
        return <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" /></svg>;
      case 'robot':
        return <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9.75 17L9 20l-1 1h8l-1-1-.75-3M3 13h18M5 17h14a2 2 0 002-2V5a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" /></svg>;
      case 'settings':
        return <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" /><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" /></svg>;
      default:
        return null;
    }
  };

  if (!store) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center">
        <div className="text-center">
          <h1 className="text-2xl font-bold text-gray-900 mb-4">Not Connected</h1>
          <p className="text-gray-600 mb-6">Connect your Shopify store to get started</p>
          <Link
            to="/auth/shopify"
            className="inline-flex items-center gap-2 px-6 py-3 bg-green-600 text-white rounded-lg hover:bg-green-700 font-medium"
          >
            Connect Shopify Store
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50 flex">
      {/* Sidebar */}
      <aside className="w-60 bg-white border-r border-gray-200 flex flex-col min-h-screen">
        {/* Logo */}
        <div className="p-6">
          <Link to="/dashboard" className="flex items-center gap-2">
            <div className="w-8 h-8 bg-gradient-to-br from-violet-500 to-purple-600 rounded-lg flex items-center justify-center">
              <span className="text-white font-bold text-sm">J</span>
            </div>
            <span className="text-xl font-bold text-violet-600">JAIM</span>
          </Link>
        </div>

        {/* Navigation */}
        <nav className="flex-1 px-3">
          {navItems.map((item) => (
            <Link
              key={item.name}
              to={item.href}
              className={`flex items-center gap-3 px-3 py-2.5 rounded-lg mb-1 transition-colors ${
                item.active
                  ? 'bg-violet-50 text-violet-600'
                  : 'text-gray-600 hover:bg-gray-100'
              }`}
            >
              {renderIcon(item.icon)}
              <span className="font-medium">{item.name}</span>
              {item.active && (
                <span className="ml-auto w-2 h-2 bg-violet-500 rounded-full"></span>
              )}
            </Link>
          ))}
        </nav>
      </aside>

      {/* Main Content */}
      <main className="flex-1">
        {/* Header */}
        <header className="bg-white border-b border-gray-200 px-8 py-4">
          <div className="flex items-center justify-between">
            <div>
              <h1 className="text-2xl font-bold text-gray-900">Settings</h1>
              <p className="text-gray-500 text-sm">Account and store settings</p>
            </div>
            <div className="flex items-center gap-3">
              <span className="flex items-center gap-1.5 px-3 py-1.5 bg-emerald-50 text-emerald-600 rounded-full text-sm font-medium">
                <span className="w-2 h-2 bg-emerald-500 rounded-full"></span>
                12 ads live
              </span>
              <span className="px-3 py-1.5 bg-violet-50 text-violet-600 rounded-full text-sm font-medium">
                +$847 today
              </span>
              <button className="p-2 text-gray-400 hover:text-gray-600 relative">
                <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9" />
                </svg>
                <span className="absolute top-1 right-1 w-4 h-4 bg-red-500 text-white text-xs rounded-full flex items-center justify-center">3</span>
              </button>
              <div className="flex items-center gap-2 pl-3 border-l border-gray-200">
                <div className="w-8 h-8 bg-gradient-to-br from-pink-400 to-purple-500 rounded-full flex items-center justify-center text-white text-sm font-medium">
                  {user?.name?.[0] || 'U'}
                </div>
                <span className="text-sm text-gray-700">{user?.name || store.shopName}</span>
                <svg className="w-4 h-4 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                </svg>
              </div>
            </div>
          </div>
        </header>

        {/* Content */}
        <div className="p-8 max-w-4xl">
          {/* Shopify Connection */}
          <div className="bg-white rounded-xl border border-gray-200 p-6 mb-6">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-semibold text-gray-900">Shopify Connection</h2>
              <Link
                to="/auth/shopify"
                className="text-sm text-violet-600 hover:text-violet-700 font-medium"
              >
                + Add Store
              </Link>
            </div>

            {stores.map((s) => (
              <div
                key={s.id}
                className={`flex items-center justify-between p-4 rounded-lg border ${
                  s.id === store.id ? 'border-violet-200 bg-violet-50/50' : 'border-gray-100 bg-gray-50'
                }`}
              >
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 bg-gradient-to-br from-violet-500 to-purple-600 rounded-lg flex items-center justify-center">
                    <svg className="w-5 h-5 text-white" fill="currentColor" viewBox="0 0 24 24">
                      <path d="M15.337 3.415c-.144-.056-.292.012-.337.156l-.927 2.957c-.045.143.034.298.177.354.143.056.292-.012.337-.155l.927-2.958c.045-.143-.034-.298-.177-.354zm-6.674 0c-.143.056-.222.211-.177.354l.927 2.958c.045.143.194.211.337.155.143-.056.222-.211.177-.354l-.927-2.957c-.045-.144-.193-.212-.337-.156zM12 2C6.486 2 2 6.486 2 12s4.486 10 10 10 10-4.486 10-10S17.514 2 12 2zm0 18c-4.411 0-8-3.589-8-8s3.589-8 8-8 8 3.589 8 8-3.589 8-8 8z"/>
                    </svg>
                  </div>
                  <div>
                    <p className="font-medium text-gray-900">{s.shopifyDomain}</p>
                    <p className="text-sm text-emerald-600 flex items-center gap-1">
                      <span className="w-1.5 h-1.5 bg-emerald-500 rounded-full"></span>
                      Connected
                    </p>
                  </div>
                </div>
                {s.id === store.id && (
                  <span className="px-3 py-1 text-sm font-medium text-violet-600 border border-violet-200 rounded-full bg-white">
                    Active
                  </span>
                )}
              </div>
            ))}
          </div>

          {/* Meta Ads Connection */}
          <div className="bg-white rounded-xl border border-gray-200 p-6 mb-6">
            <h2 className="text-lg font-semibold text-gray-900">Meta Ads Connection</h2>
            <p className="text-sm text-gray-500 mb-4">Connect to publish ads to Facebook & Instagram</p>

            {metaConnection ? (
              <>
                <div className="flex items-center justify-between p-4 rounded-lg border border-gray-100 bg-gray-50 mb-4">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 bg-blue-600 rounded-full flex items-center justify-center">
                      <svg className="w-5 h-5 text-white" fill="currentColor" viewBox="0 0 24 24">
                        <path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z"/>
                      </svg>
                    </div>
                    <div>
                      <p className="font-medium text-gray-900">{metaConnection.pageName}</p>
                      <p className="text-sm text-gray-500">Page: {metaConnection.pageName}</p>
                      <p className="text-sm text-emerald-600 flex items-center gap-1">
                        <span className="w-1.5 h-1.5 bg-emerald-500 rounded-full"></span>
                        Connected
                      </p>
                    </div>
                  </div>
                  <Link
                    to="/auth/meta"
                    className="px-4 py-2 bg-violet-600 hover:bg-violet-700 text-white rounded-lg text-sm font-medium transition-colors"
                  >
                    Reconnect
                  </Link>
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div className="flex items-center gap-3 p-3 rounded-lg border border-gray-100 bg-gray-50">
                    <div className="w-8 h-8 bg-blue-600 rounded-lg flex items-center justify-center">
                      <span className="text-white text-xs font-bold">f</span>
                    </div>
                    <div>
                      <p className="font-medium text-gray-900 text-sm">Facebook</p>
                      <p className="text-xs text-emerald-600">Ready</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-3 p-3 rounded-lg border border-gray-100 bg-gray-50">
                    <div className="w-8 h-8 bg-gradient-to-br from-purple-600 via-pink-500 to-orange-400 rounded-lg flex items-center justify-center">
                      <svg className="w-4 h-4 text-white" fill="currentColor" viewBox="0 0 24 24">
                        <path d="M12 2.163c3.204 0 3.584.012 4.85.07 3.252.148 4.771 1.691 4.919 4.919.058 1.265.069 1.645.069 4.849 0 3.205-.012 3.584-.069 4.849-.149 3.225-1.664 4.771-4.919 4.919-1.266.058-1.644.07-4.85.07-3.204 0-3.584-.012-4.849-.07-3.26-.149-4.771-1.699-4.919-4.92-.058-1.265-.07-1.644-.07-4.849 0-3.204.013-3.583.07-4.849.149-3.227 1.664-4.771 4.919-4.919 1.266-.057 1.645-.069 4.849-.069zm0-2.163c-3.259 0-3.667.014-4.947.072-4.358.2-6.78 2.618-6.98 6.98-.059 1.281-.073 1.689-.073 4.948 0 3.259.014 3.668.072 4.948.2 4.358 2.618 6.78 6.98 6.98 1.281.058 1.689.072 4.948.072 3.259 0 3.668-.014 4.948-.072 4.354-.2 6.782-2.618 6.979-6.98.059-1.28.073-1.689.073-4.948 0-3.259-.014-3.667-.072-4.947-.196-4.354-2.617-6.78-6.979-6.98-1.281-.059-1.69-.073-4.949-.073z"/>
                      </svg>
                    </div>
                    <div>
                      <p className="font-medium text-gray-900 text-sm">Instagram</p>
                      <p className="text-xs text-emerald-600">Ready</p>
                    </div>
                  </div>
                </div>
              </>
            ) : (
              <div className="flex items-center justify-between p-4 rounded-lg border border-dashed border-gray-300 bg-gray-50">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 bg-gray-200 rounded-full flex items-center justify-center">
                    <svg className="w-5 h-5 text-gray-400" fill="currentColor" viewBox="0 0 24 24">
                      <path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z"/>
                    </svg>
                  </div>
                  <div>
                    <p className="font-medium text-gray-900">Not connected</p>
                    <p className="text-sm text-gray-500">Connect to start running ads</p>
                  </div>
                </div>
                <Link
                  to="/auth/meta"
                  className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-sm font-medium transition-colors"
                >
                  Connect Meta
                </Link>
              </div>
            )}
          </div>

          {/* TikTok Ads Connection */}
          <div className="bg-white rounded-xl border border-gray-200 p-6">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h2 className="text-lg font-semibold text-gray-900">TikTok Ads Connection</h2>
                <p className="text-sm text-gray-500">Connect to publish ads to TikTok</p>
              </div>
              <span className="px-3 py-1 text-sm font-medium text-gray-500 bg-gray-100 rounded-full">
                Coming Soon
              </span>
            </div>

            <div className="flex items-center gap-3 p-4 rounded-lg border border-gray-100 bg-gray-50 opacity-60">
              <div className="w-10 h-10 bg-black rounded-lg flex items-center justify-center">
                <svg className="w-5 h-5 text-white" fill="currentColor" viewBox="0 0 24 24">
                  <path d="M19.59 6.69a4.83 4.83 0 01-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 01-5.2 1.74 2.89 2.89 0 012.31-4.64 2.93 2.93 0 01.88.13V9.4a6.84 6.84 0 00-1-.05A6.33 6.33 0 005 20.1a6.34 6.34 0 0010.86-4.43v-7a8.16 8.16 0 004.77 1.52v-3.4a4.85 4.85 0 01-1-.1z"/>
                </svg>
              </div>
              <div>
                <p className="font-medium text-gray-900">TikTok for Business</p>
                <p className="text-sm text-gray-400">Available soon</p>
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
