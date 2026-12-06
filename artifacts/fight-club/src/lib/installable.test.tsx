import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { BoutStage } from "@/components/arena/bout-stage";
import { animals, responseFixture } from "@/test/fixtures";
import { SITE_DESCRIPTION } from "./site-metadata";

const root = path.resolve(import.meta.dirname, "../..");
const publicDir = path.join(root, "public");
const manifest = JSON.parse(readFileSync(path.join(publicDir, "manifest.webmanifest"), "utf8")) as {
  name: string; short_name: string; description: string; start_url: string; scope: string; display: string;
  background_color: string; theme_color: string; orientation?: string;
  icons: { src: string; sizes: string; type: string; purpose?: string }[];
  shortcuts: { name: string; url: string }[];
};

function pngSize(file: string) {
  const bytes = readFileSync(file);
  expect(bytes.subarray(0, 8).toString("hex"), `${file} is a PNG`).toBe("89504e470d0a1a0a");
  return `${bytes.readUInt32BE(16)}x${bytes.readUInt32BE(20)}`;
}

/** Manifest URLs resolve against the manifest's own URL, which is `<base>manifest.webmanifest`. */
const resolveUnder = (base: string, url: string) => new URL(url, new URL(`${base}manifest.webmanifest`, "https://animosity.test")).pathname;

describe("web app manifest", () => {
  it("names the app and carries the site description, standalone display and palette colours", () => {
    expect(manifest.name).toBe("Animosity");
    expect(manifest.short_name).toBe("Animosity");
    expect(manifest.description).toBe(SITE_DESCRIPTION);
    expect(manifest.display).toBe("standalone");
    expect(manifest.background_color).toBe("#16110D");
    expect(manifest.theme_color).toBe("#16110D");
    expect(manifest.orientation).toBeUndefined();
  });

  it("lists 192 and 512 icons plus a 512 maskable one, every file present and the declared size", () => {
    const sizes = (purpose: string) => manifest.icons.filter((i) => (i.purpose ?? "any") === purpose).map((i) => i.sizes).sort();
    expect(sizes("any")).toEqual(["192x192", "512x512"]);
    expect(sizes("maskable")).toEqual(["512x512"]);
    for (const icon of manifest.icons) {
      const file = path.join(publicDir, icon.src);
      expect(existsSync(file), icon.src).toBe(true);
      expect(icon.type).toBe("image/png");
      expect(pngSize(file), icon.src).toBe(icon.sizes);
    }
  });

  it("has a 180 x 180 apple touch icon", () => {
    expect(pngSize(path.join(publicDir, "icons/apple-touch-icon.png"))).toBe("180x180");
  });

  it("has a Today's bout shortcut to the daily route", () => {
    expect(manifest.shortcuts).toEqual([expect.objectContaining({ name: "Today's bout", url: "daily" })]);
  });

  it.each(["/", "/app/", "/a/b/"])("keeps every URL under the base %s, with start_url inside scope", (base) => {
    const scope = resolveUnder(base, manifest.scope);
    expect(scope).toBe(base);
    expect(resolveUnder(base, manifest.start_url)).toBe(base);
    expect(resolveUnder(base, manifest.start_url).startsWith(scope)).toBe(true);
    for (const icon of manifest.icons) expect(resolveUnder(base, icon.src)).toBe(`${base}${icon.src}`);
    expect(resolveUnder(base, manifest.shortcuts[0]!.url)).toBe(`${base}daily`);
  });
});

describe("index.html install tags", () => {
  const html = readFileSync(path.join(root, "index.html"), "utf8");

  it("links the manifest through the Vite base, so it works under any BASE_PATH", () => {
    expect(html).toContain('<link rel="manifest" href="%BASE_URL%manifest.webmanifest" />');
  });

  it("sets the theme colour to the manifest's and the apple home screen tags", () => {
    expect(/<meta name="theme-color" content="([^"]+)"/.exec(html)?.[1]).toBe(manifest.theme_color);
    expect(html).toContain('<link rel="apple-touch-icon" href="%BASE_URL%icons/apple-touch-icon.png" />');
    expect(html).toContain('<meta name="apple-mobile-web-app-capable" content="yes" />');
    expect(html).toContain('<meta name="mobile-web-app-capable" content="yes" />');
    expect(html).toContain('<meta name="apple-mobile-web-app-title" content="Animosity" />');
    expect(html).toContain('<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />');
  });

  it("lets the page run under the notch (viewport-fit=cover) and keeps the width rule", () => {
    expect(/<meta name="viewport" content="([^"]+)"/.exec(html)?.[1]).toBe("width=device-width, initial-scale=1.0, viewport-fit=cover");
  });
});

describe("standalone polish (CSS)", () => {
  const css = readFileSync(path.join(root, "src/index.css"), "utf8");
  const body = (selector: string) => {
    const start = css.indexOf(`${selector} {`);
    return start < 0 ? "" : css.slice(start, css.indexOf("}", start));
  };

  it("pads .page by the four safe-area insets, which are 0 in a normal portrait tab", () => {
    const page = body(".page");
    for (const side of ["top", "right", "bottom", "left"]) expect(page).toContain(`safe-area-inset-${side}`);
  });

  it("hides .standalone-only everywhere except an installed (display-mode: standalone) app", () => {
    expect(body(".standalone-only")).toMatch(/display:\s*none/);
    expect(css).toMatch(/@media \(display-mode: standalone\)\s*\{\s*\.standalone-only\s*\{[^}]*display:\s*inline-flex/);
  });
});

describe("bout stage in an installed app", () => {
  const [lion, grizzly] = animals as [typeof animals[number], typeof animals[number]];
  const sel = { a: "Lion", b: "Grizzly bear", environment: "land", mode: "forced_fight" } as const;

  it.each([
    ["with beats", responseFixture(), null],
    ["pending", null, null],
    ["after an error", null, "boom"],
  ])("has a standalone-only way back to the picker %s", (_name, response, error) => {
    const onChange = vi.fn();
    render(<BoutStage sel={sel} red={lion} blue={grizzly} response={response} error={error} onRetry={() => undefined}
      reducedMotion onVerdict={() => undefined} onChange={onChange} />);
    const button = screen.getByTestId("button-leave-bout");
    expect(button).toHaveTextContent("Change fighters");
    expect(button).toHaveClass("standalone-only");
    fireEvent.click(button);
    expect(onChange).toHaveBeenCalledTimes(1);
  });
});
