import { t } from "./i18n";
import type { OpenTubeSettings } from "../types/models";
import type { Scope } from "obsidian";

export type CaptureKey = OpenTubeSettings["captureKey"];
export function captureLabel(key:CaptureKey="Enter") {
  return key==="off" ? t("buttonOnly") : t("modifiers") + (key==="Enter" ? t("enter") : key);
}
export function registerCapture(scope:Scope|undefined,button:Pick<HTMLButtonElement,"title"|"disabled"|"click">,key:CaptureKey="Enter") {
  button.title=key==="off" ? t("capture") : t("capture")+" ("+captureLabel(key)+")";
  if (key==="off") return;
  scope?.register(["Mod","Shift"],key,event=>{
    if (!event.repeat && !event.isComposing && !button.disabled) button.click();
    return false;
  });
}
