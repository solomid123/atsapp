import puppeteer, { type Browser } from "puppeteer";

let browserPromise: Promise<Browser> | null = null;

function getBrowser(): Promise<Browser> {
  if (!browserPromise) {
    browserPromise = puppeteer.launch({
      headless: true,
      args: ["--no-sandbox", "--disable-setuid-sandbox"],
    });
  }
  return browserPromise;
}

/** Render a full HTML document to a PDF buffer.
 *
 * Each template declares its own `@page { size: ...; margin: ... }` rule,
 * so we use `preferCSSPageSize` and pass NO margin override. The prior
 * implementation forced 12mm margins, which compressed layouts designed
 * for 16–22mm margins.
 */
export async function renderHtmlToPdf(html: string): Promise<Buffer> {
  const browser = await getBrowser();
  const page = await browser.newPage();
  try {
    await page.setContent(html, {
      waitUntil: ["domcontentloaded", "networkidle0"],
      timeout: 30_000,
    });
    // Wait until all web fonts (Google Fonts / FontAwesome) are actually ready,
    // so icons and custom type appear in the rasterised PDF.
    await page
      .evaluate(async () => {
        // @ts-ignore  -- Chromium only
        if (typeof document !== "undefined" && (document as any).fonts) {
          await (document as any).fonts.ready;
        }
      })
      .catch(() => void 0);
    const pdf = await page.pdf({
      printBackground: true,
      preferCSSPageSize: true,
    });
    return Buffer.from(pdf);
  } finally {
    await page.close();
  }
}

export async function closeBrowser(): Promise<void> {
  if (browserPromise) {
    const b = await browserPromise;
    await b.close();
    browserPromise = null;
  }
}
