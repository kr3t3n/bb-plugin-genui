import { describe, expect, it } from "vitest";
import { ANSWER_PLUGIN_ID, ANSWER_PROVIDER, decodePill, encodePill, isAnswerPill, pillIds, pillLabel, writePills, type AnswerPill } from "./answerPills";

const pill = (text: string, key = text) => ({ id: encodePill({ key, text }), label: pillLabel(text) });

describe("answer pills", () => {
  it("round-trips the full answer through the item id, any characters included", () => {
    const text = "Notes: first\n\nsecond · ünïcödé 🚀 / + = :";
    const id = encodePill({ key: "block\nq", text });
    expect(id).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(decodePill(id)).toEqual({ key: "block\nq", text });
    expect(decodePill("not-a-pill")).toBeNull();
  });

  it("labels an answer on one line and cuts a long one", () => {
    expect(pillLabel("Project name: Orbit\nWhich formats? CSV")).toBe("Project name: Orbit · Which formats? CSV");
    const label = pillLabel("x".repeat(200));
    expect(label.length).toBe(80);
    expect(label.endsWith("…")).toBe(true);
  });

  it("writes pills at the top of a draft and moves the user's mentions below them", () => {
    const sam = { from: 4, to: 8, label: "@Sam", kind: "thread" as const, threadId: "thr_sam" };
    const result = writePills({ text: "Ask @Sam", mentions: [sam] }, [pill("Pro"), pill("CSV")]);
    expect(result?.text).toBe("Pro\nCSV\nAsk @Sam");
    const moved = result?.mentions.find((mention) => mention.label === "@Sam");
    expect(moved && result?.text.slice(moved.from, moved.to)).toBe("@Sam");
    const own = result?.mentions.filter(isAnswerPill) ?? [];
    expect(own.map((item) => [item.pluginId, item.provider, result?.text.slice(item.from, item.to)])).toEqual([
      [ANSWER_PLUGIN_ID, ANSWER_PROVIDER, "Pro"],
      [ANSWER_PLUGIN_ID, ANSWER_PROVIDER, "CSV"],
    ]);
  });

  it("replaces the pills where they stand, leaves the draft alone when nothing changed, and takes them out", () => {
    const first = writePills({ text: "Hi", mentions: [] }, [pill("Pro", "q")]);
    if (first === null) throw new Error("expected a write");
    expect(writePills(first, [pill("Pro", "q")])).toBeNull();
    const switched = writePills(first, [pill("Basic", "q")]);
    expect(switched?.text).toBe("Basic\nHi");
    expect(pillIds(switched?.mentions ?? [])).toEqual([pill("Basic", "q").id]);
    const removed = writePills(switched ?? first, []);
    expect(removed).toEqual({ text: "Hi", mentions: [] });
  });

  it("starts the pills on a line of their own when the first old pill sat after text", () => {
    const old: AnswerPill = { from: 3, to: 6, label: "Pro", kind: "plugin", pluginId: ANSWER_PLUGIN_ID, provider: ANSWER_PROVIDER, id: pill("Pro").id };
    const result = writePills({ text: "Hi Pro", mentions: [old] }, [pill("Basic")]);
    expect(result?.text).toBe("Hi \nBasic\n");
  });

  it("ignores another plugin's pills", () => {
    const other = { from: 0, to: 3, label: "tab", kind: "plugin" as const, pluginId: "chrome-bridge", provider: "tab", id: "1" };
    expect(isAnswerPill(other)).toBe(false);
    const result = writePills({ text: "tab", mentions: [other] }, [pill("Pro")]);
    expect(result?.text).toBe("Pro\ntab");
    expect(result?.mentions.find((mention) => mention.label === "tab")).toMatchObject({ from: 4, to: 7 });
  });
});
