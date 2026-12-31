import { map, routePanel, waitForMapToLoad, zoomInMap } from "./support/map.ts";
import { chooseDistanceUnits } from "./support/settings.ts";
import { expect, type Page, test } from "./support/test.ts";

async function waitForRouteLinesOnMap(page: Page) {
  await waitForMapToLoad(page);
  await expect(map(page)).not.toHaveAttribute("data-route-lines", "0", { timeout: 20_000 });
}

function routeList(page: Page) {
  return page.getByRole("list", { name: "Routes" });
}

async function openFilters(page: Page) {
  const panel = routePanel(page);
  const expand = panel.getByRole("button", { name: "Expand panel" });
  if (await expand.isVisible()) await expand.press("Enter");
  await panel.getByText("Filters").click();
}

test("searching by name lists the route with its distance, ascent and recommended days", async ({ page }) => {
  await page.goto("/");

  await page.getByRole("searchbox", { name: "Search routes by name" }).fill("south downs");

  await expect(page).toHaveURL(/q=south\+downs/);
  await expect(routeList(page).getByRole("link")).toHaveCount(1);
  await expect(routeList(page)).toContainText("South Downs Way");
  await expect(routeList(page)).toContainText("163.6 km · 3,929 m ascent · 7 days");
});

test("opening a shared ?q= search link keeps the query and filtered routes after hydration", async ({ page }) => {
  await page.goto("/?q=pennine");
  await waitForRouteLinesOnMap(page);

  await expect(page).toHaveURL(/\/\?q=pennine$/);
  await expect(page.getByRole("searchbox", { name: "Search routes by name" })).toHaveValue("pennine");
  await expect(routeList(page).getByRole("link")).toHaveCount(1);
  await expect(routeList(page)).toContainText("Pennine Way");
  await expect(map(page)).toHaveAttribute("data-route-lines", "1");
});

test("the map shows every route as a line, and the list follows the map", async ({ page }) => {
  await page.goto("/");
  await waitForRouteLinesOnMap(page);
  await expect(page.getByText("9 routes in this area")).toBeVisible();
  await expect(map(page)).toHaveAttribute("data-route-lines", "9");

  await zoomInMap(page, 3);

  await expect(page.getByText(/^[1-8] routes? in this area$/)).toBeVisible();
  await expect(map(page)).toHaveAttribute("data-route-lines", "9");
});

test("moving the map or changing a filter asks the server for nothing: every route and its line arrive once", async ({
  page,
}) => {
  const serverRequests: string[] = [];
  page.on("request", (request) => {
    const path = new URL(request.url()).pathname;
    if (path.startsWith("/api/") || path.endsWith(".data")) serverRequests.push(path);
  });
  await page.goto("/");
  await waitForRouteLinesOnMap(page);
  await expect(page.getByText("9 routes in this area")).toBeVisible();

  await zoomInMap(page, 2);
  await expect(page.getByText(/^[1-8] routes? in this area$/)).toBeVisible();
  await openFilters(page);
  await page.getByRole("group", { name: "Route type" }).getByText("Linear", { exact: true }).click();
  await expect(page).toHaveURL(/loop=false/);

  expect(serverRequests.toSorted()).toEqual([
    expect.stringMatching(/^\/api\/overview\/route-lines-[0-9a-f]{12}\.geojson$/),
    expect.stringMatching(/^\/api\/overview\/routes-[0-9a-f]{12}\.json$/),
  ]);
});

test("a name search narrows the map to the routes it finds", async ({ page }) => {
  await page.goto("/");
  await waitForRouteLinesOnMap(page);
  await expect(map(page)).toHaveAttribute("data-route-lines", "9");

  await page.getByRole("searchbox", { name: "Search routes by name" }).fill("south downs");

  await expect(map(page)).toHaveAttribute("data-route-lines", "1");
});

test("a search can find a route by one of its stages, and says which", async ({ page }) => {
  await page.goto("/");

  await page.getByRole("searchbox", { name: "Search routes by name" }).fill("pennine edale");

  await expect(routeList(page).getByRole("link")).toHaveCount(1);
  await expect(routeList(page)).toContainText("Pennine Way");
  await expect(routeList(page)).toContainText("matches Edale to Crowden");
});

test("the trails filter shows national or regional routes", async ({ page }) => {
  await page.goto("/");
  await openFilters(page);

  await page.getByRole("group", { name: "Trails" }).getByText("Regional", { exact: true }).click();

  await expect(page).toHaveURL(/network=regional/);
  await expect(page.getByText(/^No routes (in this area|match these filters)/)).toBeVisible();
});

test("filters narrow the list by distance, ascent and route type", async ({ page }) => {
  await page.goto("/");
  await openFilters(page);

  await page.getByLabel("Max distance (km)").fill("150");
  await expect(routeList(page).getByRole("link")).toHaveCount(2);
  await expect(routeList(page)).toContainText("Great Glen Way");
  await expect(routeList(page)).toContainText("Hadrian's Wall Path");

  await page.getByLabel("Max ascent (m)").fill("2500");
  await expect(routeList(page).getByRole("link")).toHaveCount(1);
  await expect(routeList(page)).toContainText("Hadrian's Wall Path");

  await page.getByText("Loop", { exact: true }).click();
  await expect(page.getByText("No routes in this area.")).toBeVisible();
});

test("in miles, distances and heights in the list and the filters are in miles and feet", async ({ page }) => {
  await chooseDistanceUnits(page, "Miles");

  await page.goto("/?q=south+downs");

  await expect(routeList(page)).toContainText("101.6 mi · 12,890 ft ascent");
  await openFilters(page);
  await expect(page.getByLabel("Max distance (mi)")).toBeVisible();
});

test("choosing a route in the list goes to its page", async ({ page }) => {
  await page.goto("/?q=south+downs");

  await routeList(page)
    .getByRole("link", { name: /South Downs Way/ })
    .click();

  await expect(page).toHaveURL(/\/routes\/south-downs-way$/);
});
