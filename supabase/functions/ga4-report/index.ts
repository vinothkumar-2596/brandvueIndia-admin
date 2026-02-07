import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
import { SignJWT, importPKCS8 } from "https://deno.land/x/jose@v4.15.4/index.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const SCOPES = "https://www.googleapis.com/auth/analytics.readonly";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const GA_ENDPOINT = "https://analyticsdata.googleapis.com/v1beta";
const CACHE_TTL_MINUTES = 15;

const KEY_PAGES = [
  "/",
  "/about",
  "/services",
  "/works",
  "/blog",
  "/team",
  "/pricing",
  "/faq",
  "/contact",
];

const jsonResponse = (payload, status = 200) => {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
      "Access-Control-Allow-Methods": "GET, OPTIONS",
    },
  });
};

const parseRange = (rangeParam) => {
  const allowed = new Set(["7d", "30d", "90d"]);
  return allowed.has(rangeParam) ? rangeParam : "7d";
};

const isValidDateString = (value) => {
  return /^\d{4}-\d{2}-\d{2}$/.test(value || "");
};

const formatDate = (date) => {
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const day = String(date.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

const getDateRangeByDays = (rangeValue) => {
  const days = Number(rangeValue.replace("d", "")) || 7;
  const end = new Date();
  const start = new Date();
  start.setUTCDate(end.getUTCDate() - (days - 1));
  return { startDate: formatDate(start), endDate: formatDate(end), label: rangeValue };
};

const resolveDateRange = ({ rangeValue, startDate, endDate }) => {
  if (isValidDateString(startDate) && isValidDateString(endDate) && startDate <= endDate) {
    return {
      startDate,
      endDate,
      label: `${startDate}:${endDate}`,
      isCustom: true,
    };
  }

  const byDays = getDateRangeByDays(rangeValue);
  return {
    startDate: byDays.startDate,
    endDate: byDays.endDate,
    label: byDays.label,
    isCustom: false,
  };
};

const getSupabaseClient = () => {
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const supabaseServiceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !supabaseServiceRoleKey) return null;
  return createClient(supabaseUrl, supabaseServiceRoleKey, {
    auth: { persistSession: false },
  });
};

const readCache = async (client, cacheKey) => {
  if (!client) return null;
  const { data, error } = await client
    .from("ga4_cache")
    .select("payload, fetched_at")
    .eq("range", cacheKey)
    .order("fetched_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error || !data) return null;

  const fetchedAt = new Date(data.fetched_at);
  const ageMinutes = (Date.now() - fetchedAt.getTime()) / 60000;
  if (ageMinutes > CACHE_TTL_MINUTES) return null;

  return { payload: data.payload, fetchedAt: data.fetched_at };
};

const writeCache = async (client, cacheKey, payload) => {
  if (!client) return;
  await client.from("ga4_cache").insert({
    range: cacheKey,
    payload,
    fetched_at: new Date().toISOString(),
  });
};

const getAccessToken = async () => {
  const clientEmail = Deno.env.get("GA4_CLIENT_EMAIL");
  const privateKey = Deno.env.get("GA4_PRIVATE_KEY")?.replace(/\\n/g, "\n");
  if (!clientEmail || !privateKey) {
    throw new Error("Missing GA4 client email or private key.");
  }

  const privateKeyObj = await importPKCS8(privateKey, "RS256");
  const now = Math.floor(Date.now() / 1000);

  const jwt = await new SignJWT({ scope: SCOPES })
    .setProtectedHeader({ alg: "RS256", typ: "JWT" })
    .setIssuedAt(now)
    .setExpirationTime(now + 3600)
    .setIssuer(clientEmail)
    .setAudience(TOKEN_URL)
    .sign(privateKeyObj);

  const params = new URLSearchParams();
  params.set("grant_type", "urn:ietf:params:oauth:grant-type:jwt-bearer");
  params.set("assertion", jwt);

  const response = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: params,
  });

  if (!response.ok) {
    const errorBody = await response.text();
    throw new Error(`Token request failed: ${errorBody}`);
  }

  const { access_token: accessToken } = await response.json();
  if (!accessToken) throw new Error("No access token returned.");
  return accessToken;
};

const runReport = async (propertyId, dateRange, limit = 5) => {
  const accessToken = await getAccessToken();

  const response = await fetch(`${GA_ENDPOINT}/properties/${propertyId}:runReport`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      dateRanges: [{ startDate: dateRange.startDate, endDate: dateRange.endDate }],
      metrics: [
        { name: "totalUsers" },
        { name: "sessions" },
        { name: "screenPageViews" },
      ],
      dimensions: [{ name: "pagePath" }],
      orderBys: [{ metric: { metricName: "screenPageViews" }, desc: true }],
      limit,
    }),
  });

  if (!response.ok) {
    const errorBody = await response.text();
    throw new Error(`GA4 request failed: ${errorBody}`);
  }

  const report = await response.json();
  const metricsOrder = ["totalUsers", "sessions", "screenPageViews"];
  const totals = report.totals?.[0]?.metricValues ?? [];
  const totalsMap = metricsOrder.reduce((acc, name, index) => {
    acc[name] = totals[index]?.value ?? "0";
    return acc;
  }, {});

  const topPages = (report.rows || []).map((row) => ({
    path: row.dimensionValues?.[0]?.value ?? "-",
    users: row.metricValues?.[0]?.value ?? "0",
    sessions: row.metricValues?.[1]?.value ?? "0",
    views: row.metricValues?.[2]?.value ?? "0",
  }));

  return {
    range: dateRange.isCustom ? "custom" : dateRange.label,
    dateRange: { startDate: dateRange.startDate, endDate: dateRange.endDate },
    totals: {
      users: totalsMap.totalUsers,
      sessions: totalsMap.sessions,
      pageviews: totalsMap.screenPageViews,
    },
    topPages,
    fetchedAt: new Date().toISOString(),
  };
};

const runRealtimeReport = async (propertyId) => {
  const accessToken = await getAccessToken();

  const totalsResponse = await fetch(`${GA_ENDPOINT}/properties/${propertyId}:runRealtimeReport`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      metrics: [{ name: "activeUsers" }, { name: "screenPageViews" }],
    }),
  });

  if (!totalsResponse.ok) {
    const errorBody = await totalsResponse.text();
    throw new Error(`GA4 realtime request failed: ${errorBody}`);
  }

  const totalsReport = await totalsResponse.json();
  const totalMetrics = totalsReport.totals?.[0]?.metricValues ?? [];
  const activeUsersTotal = Number(totalMetrics[0]?.value ?? 0);
  const viewsLast30Total = Number(totalMetrics[1]?.value ?? 0);

  const perMinuteResponse = await fetch(`${GA_ENDPOINT}/properties/${propertyId}:runRealtimeReport`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      dimensions: [{ name: "minutesAgo" }],
      metrics: [{ name: "activeUsers" }],
      orderBys: [{ dimension: { dimensionName: "minutesAgo" }, desc: false }],
    }),
  });

  if (!perMinuteResponse.ok) {
    const errorBody = await perMinuteResponse.text();
    throw new Error(`GA4 realtime request failed: ${errorBody}`);
  }

  const perMinuteReport = await perMinuteResponse.json();
  const perMinute = (perMinuteReport.rows || []).map((row) => ({
    minutesAgo: row.dimensionValues?.[0]?.value ?? "0",
    activeUsers: row.metricValues?.[0]?.value ?? "0",
  }));

  const topPagesResponse = await fetch(`${GA_ENDPOINT}/properties/${propertyId}:runRealtimeReport`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      dimensions: [{ name: "unifiedScreenName" }],
      metrics: [{ name: "activeUsers" }, { name: "screenPageViews" }],
      orderBys: [{ metric: { metricName: "screenPageViews" }, desc: true }],
      limit: 10,
    }),
  });

  if (!topPagesResponse.ok) {
    const errorBody = await topPagesResponse.text();
    throw new Error(`GA4 realtime request failed: ${errorBody}`);
  }

  const topPagesReport = await topPagesResponse.json();
  const topPages = (topPagesReport.rows || []).map((row) => ({
    title: row.dimensionValues?.[0]?.value ?? "-",
    activeUsers: row.metricValues?.[0]?.value ?? "0",
    views: row.metricValues?.[1]?.value ?? "0",
  }));

  const perMinuteMax = Math.max(0, ...perMinute.map((point) => Number(point.activeUsers || 0)));
  const viewsFromPages = topPages.reduce((sum, page) => sum + Number(page.views || 0), 0);

  return {
    activeUsers: String(activeUsersTotal || perMinuteMax),
    viewsLast30: String(viewsLast30Total || viewsFromPages),
    perMinute,
    topPages,
    fetchedAt: new Date().toISOString(),
  };
};

const runFlowReport = async (propertyId, dateRange) => {
  const accessToken = await getAccessToken();

  const base = {
    dateRanges: [{ startDate: dateRange.startDate, endDate: dateRange.endDate }],
  };

  const request = async (body) => {
    const response = await fetch(`${GA_ENDPOINT}/properties/${propertyId}:runReport`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ ...base, ...body }),
    });

    if (!response.ok) {
      const errorBody = await response.text();
      throw new Error(`GA4 request failed: ${errorBody}`);
    }

    return response.json();
  };

  const keyPagesReport = await request({
    dimensions: [{ name: "pagePath" }],
    metrics: [
      { name: "totalUsers" },
      { name: "sessions" },
      { name: "screenPageViews" },
      { name: "userEngagementDuration" },
    ],
    dimensionFilter: {
      filter: {
        fieldName: "pagePath",
        inListFilter: {
          values: KEY_PAGES,
          caseSensitive: false,
        },
      },
    },
    orderBys: [{ metric: { metricName: "screenPageViews" }, desc: true }],
    limit: 100,
  });

  const keyPages = (keyPagesReport.rows || []).map((row) => {
    const [users, sessions, views, engagement] = row.metricValues || [];
    return {
      path: row.dimensionValues?.[0]?.value ?? "-",
      users: users?.value ?? "0",
      sessions: sessions?.value ?? "0",
      views: views?.value ?? "0",
      engagementSeconds: engagement?.value ?? "0",
    };
  });

  const countriesReport = await request({
    dimensions: [{ name: "country" }],
    metrics: [{ name: "totalUsers" }],
    orderBys: [{ metric: { metricName: "totalUsers" }, desc: true }],
    limit: 10,
  });

  const countries = (countriesReport.rows || []).map((row) => ({
    country: row.dimensionValues?.[0]?.value ?? "-",
    users: row.metricValues?.[0]?.value ?? "0",
  }));

  return {
    range: dateRange.isCustom ? "custom" : dateRange.label,
    dateRange: { startDate: dateRange.startDate, endDate: dateRange.endDate },
    keyPages,
    countries,
    fetchedAt: new Date().toISOString(),
  };
};

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, {
      status: 200,
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
        "Access-Control-Allow-Methods": "GET, OPTIONS",
      },
    });
  }

  try {
    const url = new URL(req.url);
    const mode = url.searchParams.get("mode") || "summary";
    const rangeValue = parseRange(url.searchParams.get("range") || "7d");
    const startDate = url.searchParams.get("start_date") || "";
    const endDate = url.searchParams.get("end_date") || "";
    const limit = Number(url.searchParams.get("top_limit") || "5");

    const propertyId = Deno.env.get("GA4_PROPERTY_ID");
    if (!propertyId) {
      return jsonResponse({ error: "Missing GA4_PROPERTY_ID" }, 500);
    }

    const dateRange = resolveDateRange({ rangeValue, startDate, endDate });

    if (mode === "realtime") {
      const payload = await runRealtimeReport(propertyId);
      return jsonResponse({ mode: "realtime", ...payload });
    }

    if (mode === "flow") {
      const payload = await runFlowReport(propertyId, dateRange);
      return jsonResponse({ mode: "flow", ...payload });
    }

    const cacheKey = `summary:${dateRange.label}:${limit}`;
    const supabaseClient = getSupabaseClient();
    const cached = await readCache(supabaseClient, cacheKey);
    if (cached) {
      return jsonResponse({
        ...cached.payload,
        cached: true,
        cacheFetchedAt: cached.fetchedAt,
      });
    }

    const safeLimit = Number.isFinite(limit) && limit > 0 ? Math.min(limit, 250) : 5;
    const payload = await runReport(propertyId, dateRange, safeLimit);
    await writeCache(supabaseClient, cacheKey, payload);

    return jsonResponse({ ...payload, cached: false });
  } catch (error) {
    return jsonResponse({ error: error.message || "Unknown error" }, 500);
  }
});
