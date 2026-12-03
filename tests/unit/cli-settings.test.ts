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
    // Anything else is the text itself: markers, YAML indicators, numbers JSON does not write.
    for (const text of ["*", "-", "+", "_", "#", "&a", "!x", "a: b", "", "01", "0x10", "[a", "yes"])
      expect(optionValue(text), text).toBe(text);
  });
  it("parses severities and options, and collects presets", () => {
    expect(ruleChange("style/wrap=off")).toEqual([
      { text: "style/wrap=off", id: "style/wrap", severity: "off" },
    ]);
    // The first dot after the slash ends the rule ID; the first = ends the option name.
    expect(ruleChange("plugin/rule.option=a=b.c", [])).toEqual([
      { text: "plugin/rule.option=a=b.c", id: "plugin/rule", option: "option", value: "a=b.c" },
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
