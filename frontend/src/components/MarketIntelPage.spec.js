import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { api } from "@/lib/api";
import MarketIntelPage from "./MarketIntelPage";

jest.mock("@/lib/api", () => ({
  api: {
    get: jest.fn(),
    post: jest.fn(),
  },
  apiDetail: (_error, fallback) => fallback,
}));

jest.mock("@/lib/holidays", () => ({
  todayIST: () => "2026-10-09",
}));

jest.mock("@/components/DeskAiKeysAdmin", () => ({
  MarketIntelUserPrefs: () => null,
}));

describe("MarketIntelPage direction assessment", () => {
  let container;
  let root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    global.IS_REACT_ACT_ENVIRONMENT = true;
    api.get.mockImplementation((url) => {
      if (url === "/market-intel/config") {
        return Promise.resolve({ data: { config: { max_days_back: 5 } } });
      }
      if (url === "/market-intel/prefs") {
        return Promise.resolve({ data: { prefs: { ui_poll_seconds: 3600 } } });
      }
      if (url === "/market-intel") {
        return Promise.resolve({
          data: {
            items: [
              {
                event_cluster_id: "supportive",
                title: "RBI cuts repo rate",
                source_name: "Publisher One",
                article_url: "https://example.test/rbi",
                impact_band: "HIGH",
                impact_score: 78,
                market_direction: "SUPPORTIVE",
                direction_basis: "HEADLINE",
                directional_impact_score: 54,
                direction_reason: "Rate-cut language can support equities.",
                independent_source_count: 2,
                source_direction_agreement: "AGREE",
                market_timing: "IN_SESSION",
                news_freshness: "CURRENT",
                published_at_known: true,
                published_at: "2026-10-09T04:00:00Z",
                discovered_at: "2026-10-09T04:01:00Z",
                volatility_risk: "ELEVATED",
                volatility_risk_reason: "Policy catalyst may cause repricing.",
                india_link_reason: "Domestic rates can affect Indian equities.",
                india_link_status: "DIRECT",
                index_impacts: [{
                  index: "BANKNIFTY",
                  risk_level: "HIGH",
                  risk_score: 82,
                  weightage: 14.5,
                  reason: "HDFC Bank is a high-weight index constituent.",
                }],
              },
              {
                event_cluster_id: "negative",
                title: "Crude oil surges after supply disruption",
                impact_band: "HIGH",
                impact_score: 80,
                market_direction: "NEGATIVE",
                direction_basis: "HEADLINE",
                directional_impact_score: -61,
                direction_reason: "Higher crude can pressure India's import bill.",
              },
              {
                event_cluster_id: "mixed",
                title: "Rate cut arrives as inflation jumps",
                impact_band: "CRITICAL",
                impact_score: 92,
                market_direction: "MIXED",
                direction_basis: "HEADLINE",
                directional_impact_score: 0,
                direction_reason: "News contains opposing market cues.",
              },
              {
                event_cluster_id: "unclear",
                title: "RBI holds repo rate unchanged",
                impact_band: "MODERATE",
                impact_score: 65,
                market_direction: "UNCLEAR",
                direction_basis: "HEADLINE",
                directional_impact_score: 0,
                direction_reason: "Headline text has no clear directional catalyst.",
              },
            ],
          },
        });
      }
      if (url === "/market-intel/index-risk") {
        return Promise.resolve({
          data: {
            indices: [{
              index: "NIFTY",
              risk_level: "ELEVATED",
              direction: "SUPPORTIVE",
              event_count: 1,
              events: [{
                event_cluster_id: "nifty-evidence",
                title: "NIFTY risk headline",
                article_url: "https://example.test/nifty",
                independent_source_names: ["NIFTY Publisher"],
              }],
            }, {
              index: "BANKNIFTY",
              date: "2026-10-18",
              status: "READY",
              risk_level: "HIGH",
              risk_score: 82,
              direction: "MIXED",
              evidence_confidence: "MEDIUM",
              event_count: 1,
              events: [{
                event_cluster_id: "bank-result",
                title: "HDFC Bank results",
                article_url: "https://example.test/result",
                risk_level: "HIGH",
                risk_score: 82,
                weightage: 14.5,
                constituents: ["HDFC Bank"],
                reason: "High constituent exposure.",
              }],
              result_calendar_status: "CURRENT",
              scheduled_results: [
                {
                  symbol: "HDFCBANK",
                  company_name: "HDFC Bank Limited",
                  weightage: 25,
                  news_status: "RESULTS_NEWS_FOUND",
                  stories: [{
                    title: "HDFC Bank quarterly results beat estimates",
                    article_url: "https://example.test/hdfc-results",
                  }],
                },
                {
                  symbol: "ICICIBANK",
                  company_name: "ICICI Bank Limited",
                  weightage: 20,
                  news_status: "NO_MATCHING_NEWS",
                  stories: [],
                },
              ],
            }, {
              index: "SENSEX",
              risk_level: "LOW",
              direction: "UNCLEAR",
              event_count: 1,
              events: [{
                event_cluster_id: "sensex-evidence",
                title: "SENSEX risk headline",
                article_url: "https://example.test/sensex",
                independent_source_names: ["SENSEX Publisher"],
              }],
            }],
          },
        });
      }
      if (url === "/market-intel/performance") {
        return Promise.resolve({
          data: {
            minimum_sample_count: 30,
            market_hours_story_count: 4,
            after_hours_story_count: 2,
            weekend_or_holiday_story_count: 0,
            results: [{
              index: "NIFTY",
              horizon: "15m",
              sample_count: 4,
              accuracy_pct: null,
              status: "BUILDING_SAMPLE",
              strength_bands: [
                { band: "WEAK", sample_count: 4, accuracy_pct: null },
                { band: "MODERATE", sample_count: 0, accuracy_pct: null },
                { band: "STRONG", sample_count: 0, accuracy_pct: null },
              ],
              strength_comparison: null,
            }],
            volatility: {
              india_vix: [{
                risk_level: "HIGH",
                horizon: "15m",
                sample_count: 30,
                material_increase_pct: 60,
                average_change_points: 0.7,
                unavailable_count: 2,
              }],
              index_ranges: [{
                risk_level: "HIGH",
                index: "NIFTY",
                horizon: "15m",
                sample_count: 30,
                range_increased_pct: 70,
                average_pre_range_pct: 0.1,
                average_post_range_pct: 0.2,
                unavailable_count: 1,
              }],
              catalysts: {
                india_vix: [{
                  catalyst: "GLOBAL_RATES",
                  horizon: "15m",
                  sample_count: 30,
                  material_increase_pct: 60,
                  average_change_points: 0.7,
                }],
                index_ranges: [{
                  catalyst: "GLOBAL_RATES",
                  index: "NIFTY",
                  horizon: "15m",
                  sample_count: 30,
                  range_increased_pct: 70,
                  average_pre_range_pct: 0.1,
                  average_post_range_pct: 0.2,
                }],
              },
            },
          },
        });
      }
      return Promise.resolve({ data: {} });
    });
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    jest.clearAllMocks();
  });

  it("renders support, pressure, mixed, and unclear news with distinct reasons and importance", async () => {
    await act(async () => {
      root.render(<MarketIntelPage isAdmin />);
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(container.querySelectorAll('[data-testid="mi-event"]')).toHaveLength(4);
    const lastEvent = container.querySelectorAll('[data-testid="mi-event"]')[3];
    [
      "mi-performance",
      "mi-confidence-calibration",
      "mi-volatility-performance",
      "mi-catalyst-performance",
    ].forEach((testId) => {
      const panel = container.querySelector(`[data-testid="${testId}"]`);
      expect(lastEvent.compareDocumentPosition(panel) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });
    expect(container.textContent).toContain("Importance 78");
    expect(container.textContent).toContain("Today at a glance · 2026-10-09");
    expect(container.textContent).toContain("HDFC Bank results");
    expect(container.querySelector('[data-testid="mi-index-risk-BANKNIFTY"]')?.textContent).toContain("HIGH RISK");
    expect(container.querySelector('[data-testid="mi-scheduled-results-BANKNIFTY"]')?.textContent).toContain("Results scheduled · 18 Oct");
    expect(container.textContent).toContain("14.50% index share");
    expect(container.textContent).toContain("1/2 with result news");
    expect(container.textContent).toContain("HDFC Bank quarterly results beat estimates");
    expect(container.textContent).toContain("No matching news found");
    expect(container.textContent).toContain("This does not confirm that results were not published.");
    expect(container.querySelector('[data-testid="mi-index-risk-details"] button')?.getAttribute("aria-expanded")).toBe("false");
    expect(container.querySelector('[data-testid="mi-event-details"]')?.open).toBe(false);
    expect(container.textContent).toContain("Importance 80");
    expect(container.textContent).toContain("Likely market up");
    expect(container.textContent).toContain("Likely market down");
    expect(container.textContent).toContain("Mixed signals");
    expect(container.textContent).toContain("Market direction unclear");
    expect(container.textContent).toContain("Rate-cut language can support equities.");
    expect(container.textContent).toContain("Higher crude can pressure India's import bill.");
    expect(container.textContent).toContain("not a forecast");
    expect(container.textContent).toContain("Independent reads agree");
    expect(container.textContent).toContain("Volatility ELEVATED");
    expect(container.textContent).toContain("Building sample 4/30");
    expect(container.textContent).toContain("Did volatility reads line up with later VIX rises or wider index ranges?");
    expect(container.textContent).toContain("VIX up 60% (30) · avg +0.7 pts");
    expect(container.textContent).toContain("Wider 70% (30) · 0.1% → 0.2%");
    expect(container.textContent).toContain("Do stronger direction reads perform better?");
    expect(container.textContent).toContain("not probabilities");
    expect(container.textContent).toContain("building 4/30");
    expect(container.textContent).toContain("Which catalysts were followed by volatility?");
    expect(container.textContent).toContain("GLOBAL RATES · 15m");
    expect(container.textContent).toContain("Elevated text-based volatility read: review short-option exposure.");
    expect(container.textContent).toContain("2 unavailable");
    expect(container.textContent).toContain("1 unavailable");
    expect(container.querySelector('[data-testid="mi-india-link"]')?.textContent).toContain("Domestic rates");
    expect(container.querySelector('[data-testid="mi-direction"]')?.className).toContain("emerald");
    expect(container.querySelector('[data-testid="mi-direction"]')?.getAttribute("title"))
      .toContain("Direction read from headline.");
    expect(container.querySelectorAll('[data-testid="mi-direction"]')[1]?.className).toContain("rose");
    expect(container.querySelectorAll('[data-testid="mi-direction"]')[2]?.className).toContain("amber");
    expect(container.querySelectorAll('[data-testid="mi-direction"]')[3]?.className).toContain("slate");
    expect(container.querySelector('[data-testid="mi-direction"]')?.querySelector("svg")?.getAttribute("class")).toContain("h-3");
    expect(container.querySelectorAll('[data-testid="mi-direction"]')[1]?.querySelector("svg")?.getAttribute("class")).toContain("h-3");
    expect(container.querySelectorAll('[data-testid="mi-direction"]')[2]?.querySelector("svg")).toBeNull();
    expect(container.querySelectorAll('[data-testid="mi-direction"]')[3]?.querySelector("svg")).toBeNull();

    await act(async () => {
      container.querySelector('[data-testid="mi-index-risk-details"] button').click();
    });
    expect(container.textContent).toContain("NIFTY Publisher");
    expect(container.textContent).toContain("SENSEX Publisher");
    expect(container.textContent).toContain("Publisher One");

    await act(async () => {
      container.querySelectorAll('[data-testid="mi-index-risk-details"] button')[1].click();
    });
    expect(container.textContent).not.toContain("NIFTY Publisher");
    expect(container.textContent).not.toContain("SENSEX Publisher");

    await act(async () => {
      container.querySelector('[data-testid="mi-index-risk-toggle"]').click();
    });
    expect(container.querySelector('[data-testid="mi-index-risk-toggle"]')?.getAttribute("aria-expanded")).toBe("false");
    expect(container.querySelector('[data-testid="mi-index-risk-cards"]')).toBeNull();
  });

  it("hides publisher names and article links from external users", async () => {
    await act(async () => {
      root.render(<MarketIntelPage />);
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(container.textContent).not.toContain("Publisher One");
    expect(container.textContent).not.toContain("Publisher Two");
    expect(container.textContent).not.toContain("NIFTY Publisher");
    expect(container.textContent).not.toContain("Open source");
    expect(container.querySelectorAll('a[href^="https://example.test/"]')).toHaveLength(0);
    expect(container.textContent).not.toContain("independent source");
  });

  it("renders validated summary article links without interpreting feed HTML", async () => {
    const defaultGet = api.get.getMockImplementation();
    api.get.mockImplementation((url, ...args) => {
      if (url === "/market-intel") {
        return Promise.resolve({
          data: {
            items: [{
              event_cluster_id: "summary-links",
              title: "Economic update",
              summary: 'Read <a href="https://publisher.test/story">the article</a>; <a href="javascript:alert(1)">unsafe link</a>.',
              market_direction: "UNCLEAR",
              impact_band: "LOW",
            }],
          },
        });
      }
      return defaultGet(url, ...args);
    });

    await act(async () => {
      root.render(<MarketIntelPage />);
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    const summary = container.querySelector('[data-testid="mi-event"] p');
    const safeLink = summary.querySelector('a[href="https://publisher.test/story"]');
    expect(safeLink?.textContent).toBe("the article");
    expect(safeLink?.getAttribute("target")).toBe("_blank");
    expect(safeLink?.getAttribute("rel")).toBe("noopener noreferrer");
    expect(summary.querySelector('a[href^="javascript:"]')).toBeNull();
    expect(summary.textContent).toContain("unsafe link");
    expect(summary.textContent).not.toContain("<a href");
  });
});
