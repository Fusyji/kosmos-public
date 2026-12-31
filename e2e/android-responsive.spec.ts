import { expect, test } from "./fixtures";

test("el manifiesto, iconos y asociación Android son públicos sin sesión", async ({ request }) => {
  const response = await request.get("/manifest.webmanifest");
  expect(response.status()).toBe(200);
  const manifest = await response.json();
  expect(manifest.start_url).toBe("/");
  expect(manifest.display).toBe("standalone");
  for (const icon of manifest.icons) {
    const image = await request.get(icon.src);
    expect(image.status()).toBe(200);
    expect(image.headers()["content-type"]).toContain("image/png");
  }
  const links = await request.get("/.well-known/assetlinks.json", { maxRedirects: 0 });
  expect(links.status()).toBe(200);
  expect(links.headers()["content-type"]).toContain("application/json");
  expect((await links.json())[0].target.package_name).toBe("dev.kosmos.local");
});
