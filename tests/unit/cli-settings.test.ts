import { describe, expect, it } from "vitest";
import { optionValue, presetNames, ruleChange } from "../../src/cli/settings.js";

describe("command-line settings", () => {
  it("reads option values as the command line writes them", () => {
    expect(
      ["100", "-2.5", "1e2", "true", "false", "null"].map((text) => optionValue(text)),
    ).toEqual([100, -2.5, 100, true, false, null]);
    // Quoted strings, lists, and mappings as YAML flow, which JSON is too.
    expect(optionValue('"100"')).toBe("100");
    expect(optionValue("'a b'")).toBe("a b");
    expect(optionValue("[a, 2]")).toEqual(["a", 2]);
    expect(optionValue('["a","b"]')).toEqual(["a", "b"]);
    expect(optionValue("{a: 1}")).toEqual({ a: 1 });
    // An alias to an earlier anchor is its value.
    expect(optionValue("[&a [1], *a]")).toEqual([[1], [1]]);
    // Anything else is the text itself: markers, YAML indicators, numbers JSON does not write,
    // and text that does not read as YAML 1.2, with an alias that is missing or never ends.
    for (const text of [
      "*",
      "-",
      "+",
      "_",
      "#",
      "&a",
      "!x",
      "a: b",
      "",
      "01",
      "0x10",
      "[a",
      "yes",
      "[*missing]",
      "[&a [*a]]",
      "{a: !!binary aGk=}",
    ])
      expect(optionValue(text), text).toBe(text);
  });
  it("parses severities and options, and collects presets", () => {
    expect(ruleChange("style/wrap=off")).toEqual([
      { text: "style/wrap=off", key: "style/wrap", written: "off" },
    ]);
    // The first = ends the key. Which rule it names depends on the rules there are.
    expect(ruleChange("plugin/rule.option=a=b.c", [])).toEqual([
      { text: "plugin/rule.option=a=b.c", key: "plugin/rule.option", written: "a=b.c" },
    ]);
    // With a dot, the key may be a rule ID, so its severity is checked once the rules are known.
    expect(ruleChange("plugin/some.rule=on")).toEqual([
      { text: "plugin/some.rule=on", key: "plugin/some.rule", written: "on" },
    ]);
    expect(ruleChange("a-b/c.d=1", ruleChange("a-b/c=warn")).map((change) => change.text)).toEqual([
      "a-b/c=warn",
      "a-b/c.d=1",
    ]);
    for (const text of [
      "style/wrap",
      "=off",
      "wrap=off",
      "/wrap=off",
      "style/=off",
      "style/wrap.=1",
      "style/.wrap=1",
    ])
      expect(() => ruleChange(text), text).toThrow("Write <id>=<severity>");
    expect(() => ruleChange("style/wrap=on")).toThrow("The severity is off, warn, or error");
    expect(presetNames("recommended, github,,", ["obsidian"])).toEqual([
      "obsidian",
      "recommended",
      "github",
    ]);
    expect(presetNames("")).toEqual([]);
  });
});
