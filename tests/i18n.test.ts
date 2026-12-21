import {it} from "node:test";
import {expect} from "expect";
import {TranscriptError,transcriptErrors} from "../src/services/transcriptError";
import {actionMessage,english,german,formatMessage,translate,t,passages} from "../src/ui/i18n";

it("handles regional German language tags and hosts without language detection",()=>{
  for (const locale of ["de","de-CH","DE_at","de-DE"]) expect(translate("capture",locale)).toBe("Zeit erfassen");
  for (const locale of ["","en-US","fr","deutsch","den"]) expect(translate("capture",locale)).toBe("Capture time");
  expect(t("saveNote")).toBe("Save note");
  expect(passages(1)).toBe("1 passage");
  expect(passages(0)).toBe("0 passages");
});
it("keeps German interface keys and time placeholders aligned with English",()=>{
  expect(Object.keys(german).sort()).toEqual(Object.keys(english).sort());
  for (const key of Object.keys(english) as Array<keyof typeof english>) {
    expect(german[key].trim().length).toBeGreaterThan(0);
    expect(german[key].match(/\{\w+\}/g)).toEqual(english[key].match(/\{\w+\}/g));
  }
});

it("treats channel names as literal text during translation",()=>{
  expect(formatMessage("filterChannel",{channel:"$& {channel}"})).toBe("Filter by $& {channel}");
});

it("localizes known transcript errors and preserves host diagnostics",()=>{
  for (const code of Object.keys(transcriptErrors) as (keyof typeof transcriptErrors)[]) {
    const error = new TranscriptError(code);
    expect(actionMessage(error)).toBe(error.message);
    expect(translate(code,"de-DE")).not.toBe(error.message);
  }
  expect(actionMessage(new Error("Disk full"))).toBe("Disk full");
});
