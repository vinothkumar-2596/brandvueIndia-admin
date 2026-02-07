import { useMemo, useState, useEffect } from "react";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  PieChart,
  Pie,
  Cell,
} from "recharts";
import {
  FiGrid,
  FiBarChart2,
  FiTrendingUp,
  FiTarget,
  FiShoppingBag,
  FiBox,
  FiMessageCircle,
  FiUsers,
  FiGlobe,
  FiRefreshCw,
  FiSearch,
} from "react-icons/fi";
import { supabase } from "./lib/supabase";
import "./index.css";

const EMPTY_STATE = { loading: false, error: null, leads: [] };
const EMPTY_ANALYTICS = { loading: false, error: null, data: null, range: "7d" };
const EMPTY_REALTIME = { loading: false, error: null, data: null };
const EMPTY_FLOW = { loading: false, error: null, data: null };

const RANGE_LABELS = {
  "7d": "Last 7 Days",
  "30d": "Last 30 Days",
  "90d": "Last 90 Days",
};

const NAV_ITEMS = [
  { key: "overview", label: "Dashboard", icon: FiGrid },
  { key: "analytics", label: "Analytics", icon: FiBarChart2 },
  { key: "leads", label: "Leads", icon: FiUsers },
  { key: "performance", label: "Performance", icon: FiTrendingUp },
  { key: "campaigns", label: "Campaigns", icon: FiTarget },
  { key: "orders", label: "Orders", icon: FiShoppingBag },
  { key: "products", label: "Products", icon: FiBox },
  { key: "messages", label: "Messages", icon: FiMessageCircle },
];

const FLAG_MAP = {
  "United States": "us",
  India: "in",
  Canada: "ca",
  Australia: "au",
  Germany: "de",
  France: "fr",
  Spain: "es",
  Italy: "it",
  Japan: "jp",
  Brazil: "br",
  Netherlands: "nl",
  Singapore: "sg",
  "United Kingdom": "gb",
};

const ensureSupabaseEnv = () => Boolean(import.meta.env.VITE_SUPABASE_URL && import.meta.env.VITE_SUPABASE_ANON_KEY);

const formatDate = (value) => {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
};

const formatNumber = (value) => {
  if (value === null || value === undefined) return "-";
  const num = Number(value);
  if (Number.isNaN(num)) return String(value);
  return new Intl.NumberFormat().format(num);
};

const formatDuration = (value) => {
  const seconds = Number(value);
  if (!seconds || Number.isNaN(seconds)) return "-";
  const minutes = Math.floor(seconds / 60);
  const remainder = Math.floor(seconds % 60);
  return minutes ? `${minutes}m ${remainder}s` : `${remainder}s`;
};

const formatBudget = (value) => (value ? String(value) : "-");

const formatServices = (value) => {
  if (!value) return "Not specified";
  if (Array.isArray(value)) return value.join(", ");
  return String(value);
};

const badgeTone = (value) => {
  if (!value) return "neutral";
  const normalized = Array.isArray(value) ? value.join(" ").toLowerCase() : String(value).toLowerCase();
  if (normalized.includes("brand")) return "accent";
  if (normalized.includes("web") || normalized.includes("ui")) return "primary";
  if (normalized.includes("marketing") || normalized.includes("seo")) return "gold";
  return "neutral";
};

const ChartTooltip = ({ active, payload, label }) => {
  if (!active || !payload?.length) return null;
  return (
    <div className="chart-tooltip">
      <strong>{label}</strong>
      {payload.map((item) => (
        <span key={item.name}>{`${item.name}: ${formatNumber(item.value)}`}</span>
      ))}
    </div>
  );
};

export default function App() {
  const [activeTab, setActiveTab] = useState("overview");
  const [query, setQuery] = useState("");
  const [customRange, setCustomRange] = useState({ startDate: "", endDate: "" });
  const [leads, setLeads] = useState(EMPTY_STATE);
  const [analytics, setAnalytics] = useState(EMPTY_ANALYTICS);
  const [realtime, setRealtime] = useState(EMPTY_REALTIME);
  const [flow, setFlow] = useState(EMPTY_FLOW);

  const buildDateQuery = (rangeValue, options = {}) => {
    const params = new URLSearchParams();
    if (options.startDate && options.endDate) {
      params.set("start_date", options.startDate);
      params.set("end_date", options.endDate);
    } else {
      params.set("range", rangeValue);
    }

    if (options.topLimit) {
      params.set("top_limit", String(options.topLimit));
    }
    return params.toString();
  };

  const fetchLeads = async () => {
    if (!supabase) {
      setLeads({
        loading: false,
        error: "Missing Supabase credentials. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to .env.",
        leads: [],
      });
      return;
    }

    setLeads((prev) => ({ ...prev, loading: true, error: null }));
    const { data, error } = await supabase
      .from("contact_leads")
      .select("id, full_name, email, phone_number, interested_services, project_budget, project_description, created_at")
      .order("created_at", { ascending: false });

    if (error) {
      setLeads({ loading: false, error: error.message, leads: [] });
      return;
    }

    setLeads({ loading: false, error: null, leads: data ?? [] });
  };

  const fetchAnalytics = async (rangeValue = analytics.range, options = {}) => {
    if (!ensureSupabaseEnv()) {
      setAnalytics((prev) => ({ ...prev, loading: false, error: "Missing Supabase credentials. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to .env." }));
      return;
    }

    setAnalytics((prev) => ({ ...prev, loading: true, error: null, range: rangeValue }));

    try {
      const queryString = buildDateQuery(rangeValue, options);
      const response = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/ga4-report?${queryString}`, {
        headers: {
          Authorization: `Bearer ${import.meta.env.VITE_SUPABASE_ANON_KEY}`,
          apikey: import.meta.env.VITE_SUPABASE_ANON_KEY,
        },
      });

      const payload = await response.json();
      if (!response.ok) throw new Error(payload?.error || "Unable to fetch analytics");
      setAnalytics((prev) => ({ ...prev, loading: false, data: payload, error: null }));
    } catch (err) {
      setAnalytics((prev) => ({ ...prev, loading: false, error: err?.message || "Unable to fetch analytics" }));
    }
  };

  const fetchRealtime = async () => {
    if (!ensureSupabaseEnv()) {
      setRealtime((prev) => ({ ...prev, loading: false, error: "Missing Supabase credentials. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to .env." }));
      return;
    }

    setRealtime((prev) => ({ ...prev, loading: true, error: null }));

    try {
      const response = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/ga4-report?mode=realtime`, {
        headers: {
          Authorization: `Bearer ${import.meta.env.VITE_SUPABASE_ANON_KEY}`,
          apikey: import.meta.env.VITE_SUPABASE_ANON_KEY,
        },
      });

      const payload = await response.json();
      if (!response.ok) throw new Error(payload?.error || "Unable to fetch realtime analytics");
      setRealtime({ loading: false, error: null, data: payload });
    } catch (err) {
      setRealtime((prev) => ({ ...prev, loading: false, error: err?.message || "Unable to fetch realtime analytics" }));
    }
  };

  const fetchFlow = async (rangeValue = analytics.range, options = {}) => {
    if (!ensureSupabaseEnv()) {
      setFlow((prev) => ({ ...prev, loading: false, error: "Missing Supabase credentials. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to .env." }));
      return;
    }

    setFlow((prev) => ({ ...prev, loading: true, error: null }));

    try {
      const queryString = buildDateQuery(rangeValue, options);
      const response = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/ga4-report?mode=flow&${queryString}`, {
        headers: {
          Authorization: `Bearer ${import.meta.env.VITE_SUPABASE_ANON_KEY}`,
          apikey: import.meta.env.VITE_SUPABASE_ANON_KEY,
        },
      });

      const payload = await response.json();
      if (!response.ok) throw new Error(payload?.error || "Unable to fetch flow analytics");
      setFlow({ loading: false, error: null, data: payload });
    } catch (err) {
      setFlow((prev) => ({ ...prev, loading: false, error: err?.message || "Unable to fetch flow analytics" }));
    }
  };

  useEffect(() => {
    fetchLeads();
    fetchAnalytics("7d");
    fetchRealtime();
    fetchFlow("7d");
  }, []);

  useEffect(() => {
    if (activeTab !== "overview") return undefined;
    const timer = setInterval(() => fetchRealtime(), 60000);
    return () => clearInterval(timer);
  }, [activeTab]);

  useEffect(() => {
    if (activeTab !== "analytics") return;
    if (customRange.startDate && customRange.endDate) return;
    fetchAnalytics(analytics.range, { topLimit: 250 });
    fetchRealtime();
  }, [activeTab]);

  const filteredLeads = useMemo(() => {
    if (!query.trim()) return leads.leads;
    const normalized = query.toLowerCase();
    return leads.leads.filter((lead) =>
      [lead.full_name, lead.email, lead.phone_number, lead.interested_services, lead.project_budget, lead.project_description]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(normalized))
    );
  }, [query, leads.leads]);

  const topStats = useMemo(() => {
    const totalLeads = leads.leads.length;
    const totalViews = Number(analytics.data?.totals?.pageviews || 0);
    const activeUsers = Number(realtime.data?.activeUsers || 0);
    const sessions = Number(analytics.data?.totals?.sessions || 0);
    return { totalLeads, totalViews, activeUsers, sessions };
  }, [leads.leads, analytics.data, realtime.data]);

  const analyticsViewsFallback = useMemo(() => {
    const fromTotals = Number(analytics.data?.totals?.pageviews || 0);
    if (fromTotals > 0) return fromTotals;
    return (analytics.data?.topPages || []).reduce(
      (sum, item) => sum + Number(item.views || 0),
      0
    );
  }, [analytics.data]);

  const analyticsActiveUsersFallback = useMemo(() => {
    const fromRealtime = Number(realtime.data?.activeUsers || 0);
    if (fromRealtime > 0) return fromRealtime;
    return (realtime.data?.topPages || []).reduce(
      (sum, item) => sum + Number(item.activeUsers || 0),
      0
    );
  }, [realtime.data]);

  const weeklyBars = useMemo(() => {
    const list = flow.data?.keyPages || [];
    return list.slice(0, 7).map((item, idx) => ({
      label: `P${idx + 1}`,
      views: Number(item.views || 0),
      users: Number(item.users || 0),
    }));
  }, [flow.data]);

  const countryData = useMemo(() => {
    return (flow.data?.countries || []).slice(0, 5).map((country) => ({
      ...country,
      users: Number(country.users || 0),
      flag: FLAG_MAP[country.country] || null,
    }));
  }, [flow.data]);

  const maxCountryUsers = Math.max(1, ...countryData.map((item) => item.users));

  const donutData = useMemo(() => {
    const sessions = Number(analytics.data?.totals?.sessions || 0);
    const views = Number(analytics.data?.totals?.pageviews || 0);
    const remainder = Math.max(0, views - sessions);
    return [
      { name: "Sessions", value: sessions },
      { name: "Other Views", value: remainder || 1 },
    ];
  }, [analytics.data]);

  const applyCustomDateRange = () => {
    if (!customRange.startDate || !customRange.endDate) {
      setAnalytics((prev) => ({ ...prev, error: "Please select both start and end dates." }));
      return;
    }

    if (customRange.startDate > customRange.endDate) {
      setAnalytics((prev) => ({ ...prev, error: "Start date cannot be after end date." }));
      return;
    }

    fetchAnalytics("custom", {
      startDate: customRange.startDate,
      endDate: customRange.endDate,
      topLimit: 250,
    });
    fetchFlow("custom", {
      startDate: customRange.startDate,
      endDate: customRange.endDate,
    });
    fetchRealtime();
  };

  const deliveryRate = useMemo(() => {
    const sessions = Number(analytics.data?.totals?.sessions || 0);
    const views = Number(analytics.data?.totals?.pageviews || 0);
    if (!views) return 0;
    return Math.round((sessions / views) * 100);
  }, [analytics.data]);

  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand">
          <span className="brand__dot" />
          <span>BrandView Admin</span>
        </div>

        <nav className="nav">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.key}
                type="button"
                className={`nav__item ${activeTab === item.key ? "is-active" : ""}`}
                onClick={() => setActiveTab(item.key)}
              >
                <Icon size={16} />
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="sidebar-card">
          <p>BrandView India</p>
          <span>Modern admin for leads and analytics.</span>
        </div>
      </aside>

      <main className="main">
        <header className="topbar">
          <div className="search search--top">
            <FiSearch size={16} />
            <input type="search" placeholder="Search..." />
          </div>

          <button
            className="btn"
            type="button"
            onClick={() => {
              fetchAnalytics(analytics.range);
              fetchFlow(analytics.range);
              fetchRealtime();
            }}
            disabled={analytics.loading || flow.loading || realtime.loading}
          >
            <FiRefreshCw size={16} />
            {analytics.loading || flow.loading || realtime.loading ? "Refreshing" : "Refresh"}
          </button>
        </header>

        {activeTab === "overview" ? (
          <>
            <section className="welcome-strip">
              <article className="welcome-card">
                <h1>Welcome Back</h1>
                <p>Dashboard · {new Date().toLocaleDateString()}</p>
              </article>

              <article className="metric-card">
                <p>Total Leads</p>
                <h2>{formatNumber(topStats.totalLeads)}</h2>
                <span>Captured submissions</span>
              </article>

              <article className="metric-card">
                <p>Total Views</p>
                <h2>{formatNumber(topStats.totalViews)}</h2>
                <span>{RANGE_LABELS[analytics.range]}</span>
              </article>

              <article className="metric-card">
                <p>Active Users</p>
                <h2>{formatNumber(topStats.activeUsers)}</h2>
                <span>Last 30 minutes</span>
              </article>
            </section>

            <section className="panel range-panel">
              <div className="range">
                {Object.keys(RANGE_LABELS).map((rangeValue) => (
                  <button
                    key={rangeValue}
                    type="button"
                    className={`chip ${analytics.range === rangeValue ? "is-active" : ""}`}
                    onClick={() => {
                      fetchAnalytics(rangeValue);
                      fetchFlow(rangeValue);
                    }}
                  >
                    {RANGE_LABELS[rangeValue]}
                  </button>
                ))}
              </div>
            </section>

            {(analytics.error || flow.error || realtime.error) ? (
              <div className="state-card error">
                <strong>Unable to load analytics.</strong>
                <span>{analytics.error || flow.error || realtime.error}</span>
              </div>
            ) : null}

            <section className="dashboard-grid">
              <article className="panel chart-panel">
                <div className="section-head">
                  <h3>Average Sales Analysis</h3>
                  <span>Traffic trend</span>
                </div>
                <div className="chart-wrap">
                  <ResponsiveContainer width="100%" height={280}>
                    <BarChart data={weeklyBars}>
                      <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                      <YAxis hide />
                      <Tooltip content={<ChartTooltip />} />
                      <Bar dataKey="views" fill="#b3a380" radius={[6, 6, 0, 0]} />
                      <Bar dataKey="users" fill="#d9cfb8" radius={[6, 6, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </article>

              <article className="panel side-panel">
                <div className="section-head">
                  <h3>Order Details</h3>
                  <span>{RANGE_LABELS[analytics.range]}</span>
                </div>

                <div className="donut-wrap">
                  <ResponsiveContainer width="100%" height={180}>
                    <PieChart>
                      <Pie
                        data={donutData}
                        dataKey="value"
                        innerRadius={52}
                        outerRadius={72}
                        startAngle={90}
                        endAngle={-270}
                      >
                        <Cell fill="#b3a380" />
                        <Cell fill="#e8e0d2" />
                      </Pie>
                    </PieChart>
                  </ResponsiveContainer>
                  <div className="donut-center">
                    <strong>{deliveryRate}%</strong>
                    <span>Session ratio</span>
                  </div>
                </div>

                <div className="country-list">
                  {countryData.length ? countryData.map((country) => (
                    <div className="country-item" key={country.country}>
                      <div className="country-meta">
                        <span className="list-flag">
                          {country.flag ? <img src={`https://flagcdn.com/${country.flag}.svg`} alt={country.country} /> : <FiGlobe size={14} />}
                        </span>
                        <div>
                          <p>{country.country}</p>
                          <small>{formatNumber(country.users)} users</small>
                        </div>
                      </div>
                      <div className="country-bar">
                        <span style={{ width: `${(country.users / maxCountryUsers) * 100}%` }} />
                      </div>
                    </div>
                  )) : <div className="empty-mini">No country data.</div>}
                </div>
              </article>
            </section>

            <section className="panel table-panel">
              <div className="section-head">
                <h3>Top Pages</h3>
                <span>{RANGE_LABELS[analytics.range]}</span>
              </div>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Page Path</th>
                      <th>Users</th>
                      <th>Sessions</th>
                      <th>Views</th>
                      <th>Engagement</th>
                    </tr>
                  </thead>
                  <tbody>
                    {flow.data?.keyPages?.length ? flow.data.keyPages.map((row) => (
                      <tr key={row.path}>
                        <td>{row.path}</td>
                        <td>{formatNumber(row.users)}</td>
                        <td>{formatNumber(row.sessions)}</td>
                        <td>{formatNumber(row.views)}</td>
                        <td>{formatDuration(row.engagementSeconds)}</td>
                      </tr>
                    )) : (
                      <tr>
                        <td colSpan={5}>No key page data available.</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          </>
        ) : null}

        {activeTab === "analytics" ? (
          <section className="panel table-panel">
            <div className="section-head">
              <h3>Analytics Report</h3>
              <span>
                {analytics.data?.dateRange?.startDate && analytics.data?.dateRange?.endDate
                  ? `${analytics.data.dateRange.startDate} to ${analytics.data.dateRange.endDate}`
                  : RANGE_LABELS[analytics.range]}
              </span>
            </div>

            <div className="analytics-filter">
              <label>
                Start Date
                <input
                  type="date"
                  value={customRange.startDate}
                  onChange={(event) => setCustomRange((prev) => ({ ...prev, startDate: event.target.value }))}
                />
              </label>
              <label>
                End Date
                <input
                  type="date"
                  value={customRange.endDate}
                  onChange={(event) => setCustomRange((prev) => ({ ...prev, endDate: event.target.value }))}
                />
              </label>
              <button type="button" className="btn" onClick={applyCustomDateRange}>
                Apply Range
              </button>
            </div>

            {analytics.error ? (
              <div className="state-card error">
                <strong>Unable to load analytics.</strong>
                <span>{analytics.error}</span>
              </div>
            ) : null}

            <div className="analytics-kpis">
              <article className="metric-card">
                <p>Total Views</p>
                <h2>{formatNumber(analyticsViewsFallback)}</h2>
                <span>Selected date range</span>
              </article>
              <article className="metric-card">
                <p>Total Active Users</p>
                <h2>{formatNumber(analyticsActiveUsersFallback)}</h2>
                <span>Last 30 minutes</span>
              </article>
            </div>

            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Page Path</th>
                    <th>Users</th>
                    <th>Sessions</th>
                    <th>Total Views</th>
                  </tr>
                </thead>
                <tbody>
                  {analytics.data?.topPages?.length ? analytics.data.topPages.map((page) => (
                    <tr key={page.path}>
                      <td>{page.path}</td>
                      <td>{formatNumber(page.users)}</td>
                      <td>{formatNumber(page.sessions)}</td>
                      <td>{formatNumber(page.views)}</td>
                    </tr>
                  )) : (
                    <tr>
                      <td colSpan={4}>No page view data available.</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        ) : null}

        {activeTab === "leads" ? (
          <section className="panel table-panel">
            <div className="section-head">
              <h3>Lead Inbox</h3>
              <span>{formatNumber(filteredLeads.length)} records</span>
            </div>
            <div className="search search--table">
              <FiSearch size={16} />
              <input
                type="search"
                placeholder="Search by name, email, service..."
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
            </div>

            {leads.error ? (
              <div className="state-card error">
                <strong>Unable to load leads.</strong>
                <span>{leads.error}</span>
              </div>
            ) : null}

            {leads.loading && !leads.leads.length ? (
              <div className="state-card">Loading leads...</div>
            ) : null}

            {!leads.loading && !filteredLeads.length ? (
              <div className="state-card">No leads match your search.</div>
            ) : null}

            {filteredLeads.length ? (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Lead</th>
                      <th>Interested Services</th>
                      <th>Budget</th>
                      <th>Project Description</th>
                      <th>Submitted</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredLeads.map((lead) => (
                      <tr key={lead.id}>
                        <td>
                          <div className="lead">
                            <div className="lead__name">{lead.full_name || "Unnamed Lead"}</div>
                            <div className="lead__meta">
                              <span>{lead.email || "No email"}</span>
                              <span>{lead.phone_number || "No phone"}</span>
                            </div>
                          </div>
                        </td>
                        <td>
                          <span className={`badge badge--${badgeTone(lead.interested_services)}`}>
                            {formatServices(lead.interested_services)}
                          </span>
                        </td>
                        <td>{formatBudget(lead.project_budget)}</td>
                        <td>{lead.project_description || "No description"}</td>
                        <td>{formatDate(lead.created_at)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
          </section>
        ) : null}

        {activeTab !== "overview" && activeTab !== "analytics" && activeTab !== "leads" ? (
          <section className="panel">
            <h3>Coming soon</h3>
            <p className="muted">This section is ready for the next data integration.</p>
          </section>
        ) : null}
      </main>
    </div>
  );
}
