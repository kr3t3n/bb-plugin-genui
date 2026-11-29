// Fork change (kr3t3n/bb-plugin-genui): staged answers live in the composer
// as mention pills ("cites"), one per question, instead of a plain-text
// block. A pill is atomic: the user removes it like one character and types
// below it. At send time BB asks the plugin's "answer" mention provider
// (server.ts) to resolve each pill, and the agent receives the full answer as
// context. These are the pure rules; ui/answerSheet.ts drives the composer.
import { orderEntries, type MentionRange, type StagedEntry } from "./answers";

/** The plugin that owns the pills (the package bb-plugin-genui). */
export const ANSWER_PLUGIN_ID = "genui";
/** The mention provider that resolves the pills (registered in server.ts). */
export const ANSWER_PROVIDER = "answer";
/** The longest pill label; the full answer goes to the agent as context. */
const LABEL_MAX = 80;

/** What a pill carries: which question it answers and the answer's text. */
export interface PillPayload {
  /** The question's key on the sheet (block and question). */
  readonly key: string;
  /** What the agent receives; one line per field for a Form. */
  readonly text: string;
}

/** One pill to write: its item id (the encoded payload) and its label. */
export interface PillSpec {
  readonly id: string;
  readonly label: string;
}

/** A pill in the draft, as BB keeps it. */
export type AnswerPill = MentionRange & {
  readonly label: string;
  readonly kind: "plugin";
  readonly pluginId: string;
  readonly provider: string;
  readonly id: string;
};

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(text: string): Uint8Array {
  const padded = text.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((text.length + 3) % 4);
  const binary = atob(padded);
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

/** The pill's item id: its payload as base64url JSON, so the server needs no store to resolve it. */
export function encodePill(payload: PillPayload): string {
  return toBase64Url(new TextEncoder().encode(JSON.stringify({ k: payload.key, t: payload.text })));
}

/** The payload of a pill's item id; null for anything else. */
export function decodePill(id: string): PillPayload | null {
  try {
    const value: unknown = JSON.parse(new TextDecoder().decode(fromBase64Url(id)));
    if (typeof value !== "object" || value === null) return null;
    const { k, t } = value as Record<string, unknown>;
    return typeof k === "string" && typeof t === "string" ? { key: k, text: t } : null;
  } catch {
    return null;
  }
}

/** The pill's label: the answer on one line ("·" between a Form's fields), cut to LABEL_MAX. */
export function pillLabel(text: string): string {
  const line = text
    .split("\n")
    .map((part) => part.trim())
    .filter((part) => part !== "")
    .join(" · ");
  return line.length <= LABEL_MAX ? line : `${line.slice(0, LABEL_MAX - 1).trimEnd()}…`;
}

/** The pills for these entries, in reply order; an empty answer gets none. */
export function pillsFor<E extends StagedEntry>(entries: readonly E[], keyOf: (entry: E) => string): PillSpec[] {
  return orderEntries(entries)
    .filter((entry) => entry.text.trim() !== "")
    .map((entry) => ({ id: encodePill({ key: keyOf(entry), text: entry.text.trim() }), label: pillLabel(entry.text) }));
}

/** Whether `mention` is one of the sheet's pills. */
export function isAnswerPill(mention: MentionRange): mention is AnswerPill {
  const pill = mention as Partial<AnswerPill>;
  return pill.kind === "plugin" && pill.pluginId === ANSWER_PLUGIN_ID && pill.provider === ANSWER_PROVIDER && typeof pill.id === "string";
}

/** The item ids of the sheet's pills in the draft, in draft order. */
export function pillIds(mentions: readonly MentionRange[]): string[] {
  return mentions
    .filter(isAnswerPill)
    .sort((a, b) => a.from - b.from)
    .map((pill) => pill.id);
}

/**
 * The draft with the sheet's pills changed to `pills`: the old pills (each
 * with the line break after it) come out, and the new ones go in as lines of
 * their own where the first old pill stood, else at the top of the draft, so
 * the user types below them. The user's text and mentions are kept and move
 * with the text. Null when the draft already holds exactly these pills.
 */
export function writePills<M extends MentionRange>(
  draft: { readonly text: string; readonly mentions: readonly M[] },
  pills: readonly PillSpec[],
): { text: string; mentions: (M | AnswerPill)[] } | null {
  const { text, mentions } = draft;
  const own = mentions.filter((mention): mention is M & AnswerPill => isAnswerPill(mention)).sort((a, b) => a.from - b.from);
  const same =
    own.length === pills.length && own.every((pill, index) => pill.id === pills[index].id);
  if (same) return null;

  // Take the old pills out, each with one line break after it.
  const cuts: { from: number; to: number }[] = own.map((pill) => ({ from: pill.from, to: text[pill.to] === "\n" ? pill.to + 1 : pill.to }));
  const removedBefore = (position: number) => cuts.reduce((sum, cut) => sum + (cut.to <= position ? cut.to - cut.from : 0), 0);
  let rest = "";
  let cursor = 0;
  for (const cut of cuts) {
    rest += text.slice(cursor, cut.from);
    cursor = cut.to;
  }
  rest += text.slice(cursor);
  const others = mentions
    .filter((mention) => !isAnswerPill(mention) && !cuts.some((cut) => mention.from < cut.to && mention.to > cut.from))
    .map((mention) => {
      const shift = removedBefore(mention.from);
      return shift === 0 ? mention : { ...mention, from: mention.from - shift, to: mention.to - shift };
    });
  if (pills.length === 0) return { text: rest, mentions: others };

  // Put the new pills where the first old one stood, else at the top.
  const anchor = own.length > 0 ? own[0].from : 0;
  const before = anchor > 0 && rest[anchor - 1] !== "\n" ? "\n" : "";
  const block = pills.map((pill) => pill.label).join("\n");
  const after = "\n";
  const inserted = `${before}${block}${after}`;
  const written: AnswerPill[] = [];
  let at = anchor + before.length;
  for (const pill of pills) {
    written.push({ from: at, to: at + pill.label.length, label: pill.label, kind: "plugin", pluginId: ANSWER_PLUGIN_ID, provider: ANSWER_PROVIDER, id: pill.id });
    at += pill.label.length + 1;
  }
  const moved = others.map((mention) =>
    mention.from >= anchor ? { ...mention, from: mention.from + inserted.length, to: mention.to + inserted.length } : mention,
  );
  return {
    text: `${rest.slice(0, anchor)}${inserted}${rest.slice(anchor)}`,
    mentions: [...moved, ...written].sort((a, b) => a.from - b.from),
  };
}
