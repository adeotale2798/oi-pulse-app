import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import TimeframePills from "./TimeframePills";

describe("TimeframePills", () => {
  it("marks the selected timeframe accessibly and uses the strike-filter green", () => {
    const markup = renderToStaticMarkup(
      React.createElement(TimeframePills, { value: 15, onChange: () => {} }),
    );
    const container = markup.match(/<div[^>]*data-testid="timeframe-pills"[^>]*>/)?.[0] || "";
    const containerClasses = container.match(/class="([^"]+)"/)?.[1].split(/\s+/) || [];
    const selected = markup.match(/<button[^>]*data-testid="tf-15"[^>]*>/)?.[0] || "";
    const inactive = markup.match(/<button[^>]*data-testid="tf-10"[^>]*>/)?.[0] || "";

    expect(container).toContain('role="group"');
    expect(container).toContain('aria-label="Select OI timeframe"');
    expect(container).toContain("grid-cols-3");
    expect(container).toContain("gap-1.5");
    expect(container).toContain("sm:flex");
    expect(container).toContain("sm:flex-wrap");
    expect(container).toContain("sm:justify-start");
    expect(container).not.toContain("md:flex-nowrap");
    expect(container).not.toContain("md:justify-between");
    expect(container).not.toContain("md:overflow-x-auto");
    expect(containerClasses).not.toContain("overflow-x-auto");
    expect(markup).toContain('<span class="md:hidden">Last 1m</span>');
    expect(markup).toContain('<span class="hidden md:inline">Last 1 Min</span>');
    expect(markup).toContain("Last 3 Min");
    expect(markup).toContain("Last 5 Min");
    expect(markup).toContain("Last 10 Min");
    expect(markup).toContain("Last 15 Min");
    expect(markup).toContain("Last 30 Min");
    expect(markup).toContain("Last 1 Hr");
    expect(markup).toContain("Last 3 Hrs");
    expect(markup).toContain('aria-label="Last 15 minutes"');
    expect(markup).toContain('data-testid="tf-120"');
    const twoHour = markup.match(/<button[^>]*data-testid="tf-120"[^>]*>/)?.[0] || "";
    expect(twoHour).toContain("hidden");
    expect(twoHour).toContain("sm:flex");
    expect(markup.match(/data-testid="tf-/g)).toHaveLength(10);
    expect(selected).toContain('aria-pressed="true"');
    expect(selected).toContain("from-emerald-600");
    expect(selected).toContain("to-teal-600");
    expect(selected).toContain("rounded-md");
    expect(selected).toContain("min-h-9");
    expect(selected).toContain("w-full");
    expect(selected).toContain("scroll-mt-16");
    expect(selected).toContain("tf-pill");
    expect(selected).toContain("sm:min-w-fit");
    expect(selected).toContain('type="button"');
    expect(selected).not.toContain("bg-slate-900");
    expect(inactive).toContain('aria-pressed="false"');
    expect(inactive).toContain("bg-white");
  });
});
