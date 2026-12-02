import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import PageBrandTitle from "./PageBrandTitle";

describe("PageBrandTitle", () => {
  it("uses the shared 20px mark and renders the optional kicker", () => {
    const markup = renderToStaticMarkup(
      <PageBrandTitle kicker="NIFTY" title="OI Change">
        <span>Details</span>
      </PageBrandTitle>,
    );

    expect(markup).toContain('data-testid="page-brand-title"');
    expect(markup).toMatch(/<svg[^>]*class="[^"]*w-5 h-5[^"]*"/);
    expect(markup).toContain("NIFTY");
    expect(markup).toContain("OI Change");
    expect(markup).toContain("Details");
  });

  it("omits the kicker when none is provided", () => {
    const markup = renderToStaticMarkup(
      <PageBrandTitle title="OI Change" testId="custom-title" />,
    );

    expect(markup).toContain('data-testid="custom-title"');
    expect(markup).not.toContain("NIFTY");
    expect(markup).toContain("OI Change");
  });

  it("places the shared mark before the My Positions title", () => {
    const markup = renderToStaticMarkup(
      <PageBrandTitle title="My Positions" testId="positions-page-title" />,
    );

    expect(markup).toContain('data-testid="positions-page-title"');
    expect(markup.indexOf("<svg")).toBeLessThan(markup.indexOf("My Positions"));
  });
});
