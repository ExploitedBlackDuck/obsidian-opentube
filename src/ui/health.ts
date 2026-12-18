import { App, Modal, Notice } from "obsidian";
import type OpenTubePlugin from "../main";
import type { Channel } from "../types/models";

export function health(channel: Channel) {
  if (channel.paused) return "Paused";
  if (channel.lastError) return "Failed";
  return channel.lastSuccessfulRefreshAt ? "Healthy" : "Unchecked";
}

export function guidance(ch: Channel): string {
  if (ch.paused) return "Resume to include this channel in scheduled checks.";
  const error = ch.lastError ?? "";
  if (!error) return ch.lastSuccessfulRefreshAt ? "" : "Check the channel to load recent uploads.";
  if (/429|rate limit/i.test(error)) return "Wait before retrying. Increase the refresh interval to reduce requests.";
  if (/404|410|mismatch/i.test(error)) return ch.excludeShorts
    ? "Try the regular feed by disabling Exclude Shorts in channel settings."
    : "Verify the channel URL or ID in channel settings. The channel may have moved.";
  if (/403|401/i.test(error)) return "Check whether this channel is public and whether your network allows YouTube.";
  if (/HTTP 5\d\d/i.test(error)) return "YouTube may be unavailable. Wait and try again later.";
  return "Check your connection and the channel URL. Saved videos remain available.";
}

export class HealthModal extends Modal {
  constructor(app: App, private plugin: OpenTubePlugin) { super(app); }
  onOpen() {
    const {contentEl: el} = this;
    el.empty();
    el.createEl("h2", {text:"Channel health"});
    const search = el.createEl("input", {type:"search", attr:{placeholder:"Find a channel", "aria-label":"Find a channel"}});
    const filter = el.createEl("select", {attr:{"aria-label":"Channel health filter"}});
    const states = ["Failed","Unchecked","Paused","Healthy"];
    for (const value of ["All",...states]) filter.createEl("option",{value,text:value});
    const list = el.createDiv({cls:"ot-health",attr:{"aria-live":"polite"}});
    const render = () => {
      list.empty();
      const channels = this.plugin.store.listChannels()
        .filter(ch => (filter.value === "All" || filter.value === health(ch)) &&
          ch.title.toLowerCase().includes(search.value.trim().toLowerCase()))
        .sort((a,b) => states.indexOf(health(a))-states.indexOf(health(b)));
      list.createEl("p",{text:`${channels.length} matching channels`});
      for (const ch of channels) {
        const row = list.createDiv();
        const info = row.createDiv();
        info.createEl("strong",{text:ch.title});
        const date = ch.lastSuccessfulRefreshAt && new Date(ch.lastSuccessfulRefreshAt).toLocaleString();
        info.createDiv({text:health(ch)+" · Last success: "+(date || "Never")});
        if (ch.lastError) info.createDiv({cls:"ot-error",text:ch.lastError});
        const hint = guidance(ch);
        if (hint) info.createEl("p",{text:hint});
        if (ch.paused) {
          const resume = row.createEl("button",{text:"Resume"});
          resume.onclick = async () => {
            await this.plugin.store.updateChannel(ch.id, {paused:false});
            render();
          };
        } else {
          const retry = row.createEl("button",{text:ch.lastError ? "Retry" : "Check"});
          retry.onclick = async () => {
            retry.disabled = true;
            try {
              const current = this.plugin.store.getChannel(ch.id);
              if (current && !current.paused) await this.plugin.refreshService.refreshChannel(ch.id);
            } catch { new Notice("Channel check failed."); }
            finally { render(); }
          };
        }
      }
    };
    search.oninput = filter.onchange = render;
    render();
  }
  onClose() { this.contentEl.empty(); }
}
