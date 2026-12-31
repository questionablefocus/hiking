/** Reading server-rendered pages in tests, as a reader sees them. */

function readable(text: string): string {
  return text
    .replaceAll("<!-- -->", "")
    .replaceAll("&#x27;", "'")
    .replaceAll("&apos;", "'")
    .replaceAll("&quot;", '"')
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&amp;", "&")
    .replaceAll(/\s+/g, " ")
    .trim();
}

/** The text of each element matching `selector`, in page order, with a space wherever an element inside it starts. */
export async function textsOf(html: string, selector: string): Promise<string[]> {
  const texts: string[] = [];
  await new HTMLRewriter()
    .on(selector, {
      element() {
        texts.push("");
      },
      text(chunk) {
        texts[texts.length - 1] += chunk.text;
      },
    })
    .on(`${selector} *`, {
      element() {
        texts[texts.length - 1] += " ";
      },
    })
    .transform(new Response(html))
    .text();
  return texts.map(readable);
}

/** The text of every element matching `selector`, run together. */
export async function textOf(html: string, selector: string): Promise<string> {
  return (await textsOf(html, selector)).join(" ");
}

/** The `attribute` of each element matching `selector`, in page order. */
export async function attributesOf(html: string, selector: string, attribute: string): Promise<(string | null)[]> {
  const values: (string | null)[] = [];
  await new HTMLRewriter()
    .on(selector, {
      element(element) {
        values.push(element.getAttribute(attribute));
      },
    })
    .transform(new Response(html))
    .text();
  return values;
}

/** The `attribute` of the first element matching `selector`, or null if none matches. */
export async function attributeOf(html: string, selector: string, attribute: string): Promise<string | null> {
  return (await attributesOf(html, selector, attribute))[0] ?? null;
}
