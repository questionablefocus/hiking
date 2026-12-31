/**
 * Structural GPX 1.1 XML parser and validator for tests (pure TypeScript, zero Worker dependency).
 * Checks XML well-formedness (matching tags, legal XML 1.0 characters, GPX 1.1 namespace) and extracts
 * metadata, waypoints, and tracks independently of attribute order or line breaks.
 */

// XML 1.0 forbids C0 control characters other than tab, LF and CR, plus U+FFFE and U+FFFF.
// oxlint-disable-next-line no-control-regex
const ILLEGAL_XML_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/;

interface XmlNode {
  tag: string;
  attributes: Record<string, string>;
  children: XmlNode[];
  text: string;
}

export interface GpxLink {
  href: string;
  text: string | null;
}

export interface GpxWaypoint {
  lat: number;
  lon: number;
  name: string | null;
  desc: string | null;
  linkHref: string | null;
  sym: string | null;
}

export interface GpxTrackPoint {
  lat: number;
  lon: number;
  ele: number | null;
}

export interface GpxTrack {
  name: string | null;
  linkHref: string | null;
  segments: GpxTrackPoint[][];
}

export interface ParsedGpx {
  version: string;
  creator: string | null;
  xmlns: string;
  metadata: {
    name: string | null;
    desc: string | null;
    copyrightAuthor: string | null;
    license: string | null;
    links: GpxLink[];
    time: string | null;
  };
  waypoints: GpxWaypoint[];
  tracks: GpxTrack[];
}

function unescapeXml(value: string): string {
  return value.replace(/&(amp|lt|gt|quot|apos|#x[0-9a-fA-F]+|#[0-9]+);/g, (_match, entity: string) => {
    switch (entity) {
      case "amp":
        return "&";
      case "lt":
        return "<";
      case "gt":
        return ">";
      case "quot":
        return '"';
      case "apos":
        return "'";
      default:
        return String.fromCodePoint(
          entity.startsWith("#x") ? Number.parseInt(entity.slice(2), 16) : Number.parseInt(entity.slice(1), 10),
        );
    }
  });
}

function parseAttributes(raw: string): Record<string, string> {
  const attributes: Record<string, string> = {};
  const attrPattern = /([A-Za-z_][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let lastIndex = 0;
  for (const match of raw.matchAll(attrPattern)) {
    const gap = raw.slice(lastIndex, match.index).trim();
    if (gap !== "") throw new Error(`Malformed XML attributes near: ${gap}`);
    const [, name, doubleQuoted, singleQuoted] = match;
    if (Object.hasOwn(attributes, name)) throw new Error(`Duplicate XML attribute: ${name}`);
    attributes[name] = unescapeXml(doubleQuoted ?? singleQuoted ?? "");
    lastIndex = match.index + match[0].length;
  }
  const trailing = raw.slice(lastIndex).trim();
  if (trailing !== "") throw new Error(`Malformed XML attributes near: ${trailing}`);
  return attributes;
}

function parseXmlDocument(xml: string): XmlNode {
  if (ILLEGAL_XML_CHARS.test(xml)) throw new Error("XML contains illegal XML 1.0 control characters");
  const trimmed = xml.trim();
  let body = trimmed;
  if (body.startsWith("<?xml")) {
    const declEnd = body.indexOf("?>");
    if (declEnd === -1) throw new Error("Unterminated XML declaration");
    body = body.slice(declEnd + 2).trim();
  }

  const stack: XmlNode[] = [];
  let root: XmlNode | null = null;
  let cursor = 0;

  while (cursor < body.length) {
    const nextLt = body.indexOf("<", cursor);
    if (nextLt === -1) {
      const trailing = body.slice(cursor);
      if (trailing.trim() !== "") throw new Error(`Unexpected text outside root element: ${trailing}`);
      break;
    }
    if (nextLt > cursor) {
      const textChunk = body.slice(cursor, nextLt);
      if (stack.length === 0) {
        if (textChunk.trim() !== "") throw new Error(`Unexpected text before root element: ${textChunk}`);
      } else {
        stack[stack.length - 1].text += unescapeXml(textChunk);
      }
    }

    const nextGt = body.indexOf(">", nextLt + 1);
    if (nextGt === -1) throw new Error("Unterminated XML tag");
    const rawTag = body.slice(nextLt + 1, nextGt);
    cursor = nextGt + 1;

    if (rawTag.startsWith("/")) {
      const closeName = rawTag.slice(1).trim();
      const open = stack.pop();
      if (!open || open.tag !== closeName) {
        throw new Error(`Mismatched closing tag </${closeName}> (expected </${open?.tag ?? "none"}>)`);
      }
      continue;
    }

    const selfClosing = rawTag.endsWith("/");
    const content = (selfClosing ? rawTag.slice(0, -1) : rawTag).trim();
    const spaceIndex = content.search(/\s/);
    const tag = spaceIndex === -1 ? content : content.slice(0, spaceIndex);
    if (!/^[A-Za-z_][\w:.-]*$/.test(tag)) throw new Error(`Invalid XML tag name: ${tag}`);
    const attributes = spaceIndex === -1 ? {} : parseAttributes(content.slice(spaceIndex));
    const node: XmlNode = { tag, attributes, children: [], text: "" };

    if (stack.length === 0) {
      if (root !== null) throw new Error(`Multiple root elements: <${root.tag}> and <${tag}>`);
      root = node;
    } else {
      stack[stack.length - 1].children.push(node);
    }
    if (!selfClosing) stack.push(node);
  }

  if (stack.length > 0) throw new Error(`Unclosed XML tag: <${stack[stack.length - 1].tag}>`);
  if (!root) throw new Error("Empty XML document");
  return root;
}

function childOf(node: XmlNode, tag: string): XmlNode | undefined {
  return node.children.find((child) => child.tag === tag);
}

function childrenOf(node: XmlNode, tag: string): XmlNode[] {
  return node.children.filter((child) => child.tag === tag);
}

function finiteCoord(raw: string | undefined, name: "lat" | "lon"): number {
  const value = Number(raw);
  const limit = name === "lat" ? 90 : 180;
  if (raw === undefined || raw === "" || !Number.isFinite(value) || Math.abs(value) > limit) {
    throw new Error(`Invalid GPX ${name}: ${String(raw)}`);
  }
  return value;
}

function parseLink(node: XmlNode): GpxLink {
  const href = node.attributes.href;
  if (!href) throw new Error("GPX <link> missing href attribute");
  return { href, text: childOf(node, "text")?.text ?? null };
}

/** Parses and validates a GPX 1.1 document, throwing if XML or GPX 1.1 invariants are violated. */
export function parseGpx(xml: string): ParsedGpx {
  const root = parseXmlDocument(xml);
  if (root.tag !== "gpx") throw new Error(`Expected <gpx> root element, got <${root.tag}>`);
  if (root.attributes.version !== "1.1") throw new Error(`Expected GPX version 1.1, got ${root.attributes.version}`);
  if (root.attributes.xmlns !== "http://www.topografix.com/GPX/1/1") {
    throw new Error(`Unexpected GPX namespace: ${root.attributes.xmlns}`);
  }

  const metaNode = childOf(root, "metadata");
  const copyrightNode = metaNode ? childOf(metaNode, "copyright") : undefined;
  const metadata = {
    name: metaNode ? (childOf(metaNode, "name")?.text ?? null) : null,
    desc: metaNode ? (childOf(metaNode, "desc")?.text ?? null) : null,
    copyrightAuthor: copyrightNode?.attributes.author ?? null,
    license: copyrightNode ? (childOf(copyrightNode, "license")?.text ?? null) : null,
    links: metaNode ? childrenOf(metaNode, "link").map(parseLink) : [],
    time: metaNode ? (childOf(metaNode, "time")?.text ?? null) : null,
  };

  const waypoints: GpxWaypoint[] = childrenOf(root, "wpt").map((wpt) => ({
    lat: finiteCoord(wpt.attributes.lat, "lat"),
    lon: finiteCoord(wpt.attributes.lon, "lon"),
    name: childOf(wpt, "name")?.text ?? null,
    desc: childOf(wpt, "desc")?.text ?? null,
    linkHref: childOf(wpt, "link")?.attributes.href ?? null,
    sym: childOf(wpt, "sym")?.text ?? null,
  }));

  const tracks: GpxTrack[] = childrenOf(root, "trk").map((trk) => ({
    name: childOf(trk, "name")?.text ?? null,
    linkHref: childOf(trk, "link")?.attributes.href ?? null,
    segments: childrenOf(trk, "trkseg").map((seg) =>
      childrenOf(seg, "trkpt").map((pt) => {
        const eleNode = childOf(pt, "ele");
        let ele: number | null = null;
        if (eleNode) {
          const parsedEle = Number(eleNode.text);
          if (eleNode.text === "" || !Number.isFinite(parsedEle)) {
            throw new Error(`Invalid GPX <ele>: ${eleNode.text}`);
          }
          ele = parsedEle;
        }
        return {
          lat: finiteCoord(pt.attributes.lat, "lat"),
          lon: finiteCoord(pt.attributes.lon, "lon"),
          ele,
        };
      }),
    ),
  }));

  return {
    version: root.attributes.version,
    creator: root.attributes.creator ?? null,
    xmlns: root.attributes.xmlns,
    metadata,
    waypoints,
    tracks,
  };
}
