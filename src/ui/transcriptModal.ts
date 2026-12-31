import { actionMessage as message, formatMessage, passages, t } from "./i18n";
import { openNote } from "./openNote";
import { App, FuzzySuggestModal, Modal, Notice, TFile } from "obsidian";
import type OpenTubePlugin from "../main";
import { ObsidianVaultAdapter } from "../services/noteService";
import type { CaptionLanguage } from "../storage/captionPrefs";
import { isDesktopCaptionSupported } from "../services/ytDlpCaptions";
import { clock } from "../services/videoFormat";
import {
  appendQuote,
  folder,
  matches,
  jump,
  maxInput,
  maxMarkdown,
  pageSize,
  parseTranscript,
  pathFor,
  quote,
  readTranscript,
  saveTranscript,
  searchTranscripts,
  selectionStartSeconds,
  videoId,
} from "../services/transcripts";
import type { Result, Transcript } from "../services/transcripts";
import type { VideoItem } from "../types/models";

function button(parent: HTMLElement, label: string, action: () => void | Promise<void>, primary = false) {
  const b = parent.createEl("button", {text:label, type:"button", cls:primary ? "mod-cta" : ""});
  b.onclick = () => {
    b.disabled = true;
    void Promise.resolve().then(action).catch((e:unknown) => new Notice(message(e)))
      .finally(() => { b.disabled = false; });
  };
  return b;
}

function link(parent: HTMLElement, id: string, start: number | null) {
  const label = start === null ? "Video" : clock(start);
  parent.createEl("a", {text:label, cls:"external-link", attr:{
    href:jump(id,start), target:"_blank", rel:"noopener noreferrer",
    "aria-label":t("openYT")+label,
  }});
}

class NotePicker extends FuzzySuggestModal<TFile> {
  constructor(app: App, private readonly save: (note:TFile) => Promise<void>) {
    super(app);
    this.setPlaceholder(t("chooseMarkdown"));
  }
  getItems() {
    return this.app.vault.getMarkdownFiles().filter(file =>
      !file.path.toLowerCase().startsWith(folder.toLowerCase()+"/"));
  }
  getItemText(file: TFile) { return file.path; }
  onChooseItem(file: TFile) {
    void this.save(file).catch((e:unknown) => new Notice(message(e)));
  }
}

function renderSnippet(item:HTMLElement,hit:Result,query:string) {
  const snippet = item.createEl("p");
  const index = hit.snippet.toLowerCase().indexOf(query.toLowerCase());
  const start = Math.max(0,index-90);
  if (query && index >= 0) {
    snippet.appendText((start ? "…":"")+hit.snippet.slice(start,index));
    snippet.createEl("mark",{text:hit.snippet.slice(index,index+query.length)});
    snippet.appendText(hit.snippet.slice(index+query.length,index+query.length+150) +
      (hit.snippet.length>index+query.length+150?"…":""));
  } else snippet.textContent = hit.snippet.slice(0,240)+(hit.snippet.length>240?"…":"");
}

type PlayerVideo = Pick<VideoItem,"id"|"title">;
interface PlayerReturn { onNoteSaved?:()=>void; hit?:Result; refresh:()=>void }

export class TranscriptModal extends Modal {
  private readonly files: ObsidianVaultAdapter;
  private generation = 0;
  private query = "";
  private offset = 0;
  private videoFilter?: string;
  private courseId = "";
  private downloadAbort: AbortController | null = null;
  constructor(private readonly plugin: OpenTubePlugin, private readonly video?: PlayerVideo,
    private readonly importing = false, private readonly player?:PlayerReturn) {
    super(plugin.app);
    this.files = new ObsidianVaultAdapter(plugin.app);
    this.videoFilter = video?.id;
  }

  async onOpen() {
    const token = ++this.generation;
    this.contentEl.addClass("ot-transcripts");
    try {
      if (this.player?.hit) {
        await this.passage(this.player.hit);
        return;
      }
      const needsImport = this.importing || (this.video && !await this.files.exists(pathFor(this.video.id)));
      if (token !== this.generation) return;
      if (needsImport) this.importForm();
      else this.library();
    } catch (e) { new Notice(message(e)); this.close(); }
  }
  onClose() {
    this.generation++;
    this.downloadAbort?.abort();
    this.downloadAbort = null;
    this.contentEl.empty();
  }

  private importForm() {
    const token = ++this.generation;
    const root = this.contentEl;
    root.empty();
    this.setTitle(t("importTitle"));
    root.createEl("p",{text:t("captionHelp")});
    const url = root.createEl("input",{type:"text",attr:{"aria-label":t("url"),placeholder:t("url")}});
    const title = root.createEl("input",{type:"text",attr:{"aria-label":t("videoTitle"),placeholder:t("optionalTitle"),maxlength:"300"}});
    if (this.video && this.videoFilter) {
      url.value = jump(this.video.id,null);
      url.readOnly = true;
      title.value = this.video.title;
    }
    const file = root.createEl("input",{type:"file",attr:{accept:".srt,.vtt,.txt","aria-label":t("chooseFile")}});
    const text = root.createEl("textarea",{attr:{rows:"8","aria-label":t("transcriptText"),placeholder:t("example")}});
    const actions = root.createDiv({cls:"ot-tr-actions"});
    const status = root.createEl("p",{cls:"ot-caption-preview",attr:{role:"status"}});
    let filename = "", selection = 0;
    const save = button(actions,t("saveMarkdown"),async () => {
      const id = videoId(url.value);
      const cues = parseTranscript(text.value,filename);
      const doc = {id,title:(title.value.trim() || this.plugin.store.getVideo(id)?.title || id).slice(0,300),cues};
      text.readOnly = true;
      file.disabled = title.disabled = url.disabled = true;
      let created: boolean;
      try {
        created = await saveTranscript(this.files,doc);
      } finally {
        text.readOnly = false;
        file.disabled = title.disabled = url.disabled = false;
      }
      new Notice(created ? t("savedPath")+pathFor(id) : t("sameTranscript"));
      if (token !== this.generation) return;
      if (this.player) {
        this.close();
        this.player.refresh();
        return;
      }
      this.videoFilter = id;
      this.query = "";
      this.offset = 0;
      this.library();
    },true);

    if (isDesktopCaptionSupported() && this.plugin.captionDownloader) {
      const prefs = this.plugin.captionPrefs?.get();
      const langSelect = actions.createEl("select", {
        cls: "opentube-select",
        attr: { "aria-label": t("ytdlpLang") },
      });
      for (const [code, label] of [
        ["en", t("ytdlpLangEn")],
        ["de", t("ytdlpLangDe")],
      ] as const) {
        const opt = langSelect.createEl("option", { value: code, text: label });
        if ((prefs?.language ?? "en") === code) opt.selected = true;
      }

      const cancelDlBtn = actions.createEl("button", {
        text: t("cancelDownload"),
        type: "button",
      });
      cancelDlBtn.hidden = true;
      cancelDlBtn.onclick = () => {
        this.downloadAbort?.abort();
      };

      const dlBtn = actions.createEl("button", {
        text: t("downloadTranscript"),
        type: "button",
      });
      dlBtn.onclick = () => {
        if (dlBtn.disabled) return;
        let id: string;
        try {
          id = videoId(url.value);
        } catch (err) {
          const msg = message(err);
          status.textContent = msg;
          new Notice(msg);
          return;
        }
        const resolvedTitle = (
          title.value.trim() ||
          this.plugin.store.getVideo(id)?.title ||
          id
        ).slice(0, 300);
        const chosenLang: CaptionLanguage = langSelect.value === "de" ? "de" : "en";
        this.plugin.captionPrefs?.update({ language: chosenLang });

        const ctrl = new AbortController();
        this.downloadAbort?.abort();
        this.downloadAbort = ctrl;
        dlBtn.disabled = save.disabled = langSelect.disabled = true;
        cancelDlBtn.hidden = false;
        status.textContent = t("downloadingTranscript");

        void this.plugin.captionDownloader
          .download(id, resolvedTitle, {
            signal: ctrl.signal,
            language: chosenLang,
          })
          .then((res) => {
            const noticeText =
              res.status === "exists"
                ? t("sameTranscript")
                : formatMessage(
                    res.source === "manual" ? "downloadedManual" : "downloadedAuto",
                    { path: res.path },
                  );
            new Notice(noticeText);
            if (token !== this.generation) return;
            if (this.player) {
              this.close();
              this.player.refresh();
              return;
            }
            this.videoFilter = id;
            this.query = "";
            this.offset = 0;
            this.library();
          })
          .catch((err: unknown) => {
            const errText = message(err);
            if (token === this.generation) {
              status.textContent = errText;
            }
            new Notice(errText);
          })
          .finally(() => {
            if (this.downloadAbort === ctrl) {
              this.downloadAbort = null;
            }
            if (token === this.generation) {
              dlBtn.disabled = save.disabled = langSelect.disabled = false;
              cancelDlBtn.hidden = true;
            }
          });
      };
    }

    if (!this.player) button(actions,t("browse"),() => {
      if (text.value.trim()) {
        new TranscriptModal(this.plugin).open();
        return;
      }
      this.videoFilter = undefined; this.offset = 0; this.library();
    });
    const preview = () => {
      try {
        const cues = parseTranscript(text.value,filename);
        const timed = cues.filter(c => c.start !== null).length;
        status.textContent = passages(cues.length)+" · "+timed+t("timed") +
          (timed ? (this.player ? t("jumpInfo") : t("timeLinks")) :
            t("untimedHelp"));
      } catch (e) { status.textContent = message(e); }
    };
    text.oninput = () => { selection++; filename = ""; file.value = ""; save.disabled = false; };
    text.onchange = preview;
    file.onchange = () => {
      const chosen = file.files?.[0];
      if (!chosen) return;
      if (text.value.trim()) {
        file.value = "";
        status.textContent = t("clearFirst");
        return;
      }
      const request = ++selection;
      save.disabled = true;
      void (async () => {
        if (chosen.size > maxInput) throw new Error(t("sizeLimit"));
        const raw = new TextDecoder("utf-8",{fatal:true}).decode(await chosen.arrayBuffer());
        if (request !== selection || token !== this.generation) return;
        filename = chosen.name;
        text.value = raw;
        save.disabled = false;
        preview();
      })().catch((e:unknown) => {
        if (request !== selection) return;
        file.value = "";
        save.disabled = false;
        status.textContent = message(e);
      });
    };
    root.createEl("small",{text:t("storage")+folder+t("sync")});
    (this.videoFilter ? text : url).focus();
  }

  private library() {
    const root = this.contentEl;
    root.empty();
    this.setTitle(t("library"));
    const form = root.createEl("form",{cls:"ot-tr-actions"});
    const input = form.createEl("input",{type:"search",attr:{placeholder:this.videoFilter ? t("thisVideo") : t("findText"),
      "aria-label":t("findText"),maxlength:"250"}});
    input.value = this.query;
    const courses = this.videoFilter ? [] : this.plugin.store.listCourses();
    if (courses.length || (!this.videoFilter && this.courseId)) {
      const picker = form.createEl("select",{attr:{"aria-label":t("courseScope")}});
      picker.createEl("option",{text:t("allCourses"),value:""});
      const titles = new Set<string>();
      const duplicates = new Set<string>();
      for (const {title} of courses) {
        if (titles.has(title)) duplicates.add(title);
        titles.add(title);
      }
      for (const course of courses) {
        const text = duplicates.has(course.title) ? course.title+" · "+course.id : course.title;
        picker.createEl("option",{text,value:course.id});
      }
      if (this.courseId && !courses.some(c => c.id === this.courseId)) {
        picker.createEl("option",{text:t("missingCourse"),value:this.courseId}).disabled = true;
      }
      picker.value = this.courseId;
      picker.onchange = () => {
        this.courseId = picker.value;
        this.query = input.value.trim();
        this.offset = 0;
        submit();
      };
    }
    form.createEl("button",{text:t("search"),type:"submit",cls:"mod-cta"});
    const tools = root.createDiv({cls:"ot-tr-actions"});
    if (this.videoFilter) button(tools,t("allVideos"),() => {
      this.videoFilter = undefined; this.courseId = ""; this.offset = 0; this.query = input.value.trim(); this.library();
    });
    if (!this.videoFilter) button(tools,t("importTitle"),() => this.importForm());
    const status = root.createEl("p",{attr:{role:"status"}});
    const list = root.createDiv({cls:"ot-tr-results"});
    const nav = root.createDiv({cls:"ot-tr-actions"});
    const run = async (offset:number):Promise<void> => {
      const token = ++this.generation;
      this.offset = offset;
      list.empty();
      nav.empty();
      status.textContent = t("readingAll");
      const course = this.courseId && !this.videoFilter
        ? this.plugin.store.listCourses().find(c => c.id === this.courseId) : undefined;
      if (this.courseId && !this.videoFilter && !course) {
        status.textContent = t("missingCourse");
        return;
      }
      const allowed = course
        ? new Set(course.entries.flatMap(entry => entry.id ? [entry.id] : []))
        : undefined;
      const {results,total,videos,skipped} = await searchTranscripts(this.files,this.query,offset,() => token===this.generation,this.videoFilter,allowed);
      if (token !== this.generation) return;
      if (offset && offset >= total) return run(0);
      status.textContent = (total ? (this.query ? total+t(total===1?"singleHit":"hits")+videos+t(videos===1?"oneVideo":"videos") : total+t(total===1?"oneTranscript":"transcripts")) :
        this.query ? t("noMatches") : course ? t("emptyCourseText") : t("startSearch")) +
        (skipped ? " · "+skipped+t("unreadable")+folder+"." : "");
      if (total > pageSize) status.appendText(" · "+(offset+1)+"–"+(offset+results.length)+t("of")+total);
      for (const hit of results) {
        if (!hit.title || hit.title === hit.id) {
          const title = this.plugin.store.getVideo(hit.id)?.title;
          hit.title = (title && title !== hit.id ? title : undefined) ||
            course?.entries.find(e => e.id === hit.id && e.title && e.title !== hit.id)?.title ||
            "YouTube video " + hit.id;
        }
        const item = list.createDiv({cls:"ot-tr-item"});
        const row = item.createDiv({cls:"ot-tr-actions"});
        link(row,hit.id,hit.cue.start);
        row.createEl("strong",{text:hit.title});
        renderSnippet(item,hit,this.query);
        const actions = item.createDiv({cls:"ot-tr-actions"});
        const start = hit.cue.start;
        if (start !== null) button(actions,t("reviewAt")+clock(start),async () => {
          await this.plugin.activateDashboardView(false,{id:hit.id,title:hit.title,start});
        });
        button(actions,t("extract"),() => this.passage(hit));
        button(actions,t("markdown"),async () => {
          const f = this.app.vault.getAbstractFileByPath(pathFor(hit.id));
          if (!(f instanceof TFile)) throw new Error(t("moved"));
          await openNote(this.app.workspace,f);
          this.close();
        });
      }
      if (offset) button(nav,t("previous"),() => run(offset-pageSize));
      if (offset+pageSize < total) button(nav,t("next"),() => run(offset+pageSize));
      list.scrollTop = 0;
    };
    const submit = () => {
      const task = run(this.offset);
      const token = this.generation;
      void task.catch((e:unknown) => { if (token === this.generation) status.textContent = message(e); });
    };
    form.onsubmit = evt => { evt.preventDefault(); this.query=input.value.trim(); this.offset=0; submit(); };
    submit();
    input.focus();
  }

  private async passage(hit: Result) {
    const token = ++this.generation;
    const path = pathFor(hit.id);
    const doc = readTranscript(path,await this.files.read(path,maxMarkdown));
    if (token !== this.generation) return;
    const range = {first:hit.first,last:hit.last};
    if (doc.cues[range.first]?.start !== hit.cue.start ||
        doc.cues.slice(range.first,range.last+1).map(c=>c.text).join(" ") !== hit.snippet) {
      if (this.player) this.player.refresh();
      else this.library();
      throw new Error(t("changed"));
    }
    const root = this.contentEl;
    root.empty();
    this.setTitle(t("extract"));
    const knownTitle =
      doc.title && doc.title !== doc.id
        ? doc.title
        : this.plugin.store.getVideo(doc.id)?.title ||
          (this.video?.title && this.video.title !== doc.id
            ? this.video.title
            : "YouTube video " + doc.id);
    root.createEl("h3",{text:knownTitle});
    const source = root.createDiv({cls:"ot-tr-actions"});
    const part = root.createEl("textarea",{attr:{readonly:"",rows:"7","aria-label":t("passage")}});
    const metaBox = root.createDiv({ cls: "ot-tr-actions ot-quote-meta" });
    const sourceTitleInput = metaBox.createEl("input", {
      type: "text",
      attr: {
        "aria-label": t("quoteSourceTitle"),
        placeholder: t("quoteSourceTitle"),
        maxlength: "300",
      },
    });
    sourceTitleInput.value = knownTitle;
    const citeKeyInput = metaBox.createEl("input", {
      type: "text",
      attr: {
        "aria-label": t("citeKey"),
        placeholder: "@smith2026",
        maxlength: "128",
      },
    });
    const citeFormatSelect = metaBox.createEl("select", {
      cls: "opentube-select",
      attr: { "aria-label": t("quoteCiteFormat") },
    });
    citeFormatSelect.createEl("option", { value: "pandoc", text: t("quoteFormatPandoc") });
    citeFormatSelect.createEl("option", { value: "bare", text: t("quoteFormatBare") });

    const currentSelection = () => ({
      from: part.selectionStart ?? 0,
      to: part.selectionEnd ?? 0,
    });
    const renderSourceLink = () => {
      source.empty();
      link(source, doc.id, selectionStartSeconds(doc, range, currentSelection()));
    };
    for (const evtName of ["select", "keyup", "mouseup"] as const) {
      part.addEventListener(evtName, renderSourceLink);
    }

    const excerpt = () =>
      quote(doc, range, currentSelection(), {
        title: sourceTitleInput.value,
        citekey: citeKeyInput.value,
        citeFormat: citeFormatSelect.value === "bare" ? "bare" : "pandoc",
      });
    const controls = root.createDiv({cls:"ot-tr-actions"});
    const update = () => {
      controls.empty();
      part.value = doc.cues.slice(range.first,range.last+1).map(c=>c.text).join("\n");
      part.setSelectionRange(0,0);
      renderSourceLink();
      if (range.first > 0) button(controls,t("earlier"),() => {range.first--;update();});
      if (range.last+1 < doc.cues.length) button(controls,t("later"),() => {range.last++;update();});
      if (range.first !== hit.first || range.last !== hit.last)
        button(controls,t("reset"),() => {range.first=hit.first;range.last=hit.last;update();});
    };
    update();
    root.createEl("p",{text:t("select")});
    const actions = root.createDiv({cls:"ot-tr-actions"});
    button(actions,t("chooseNote"),() => {
      const passage = excerpt();
      new NotePicker(this.app, async note => {
        await appendQuote(this.files,note.path,passage);
        new Notice(t("appended")+note.path);
      }).open();
    },true);
    button(actions,t("saveVideo"),() => this.videoNote(doc,excerpt()));
    if (this.player) button(actions,t("backPlayer"),()=>this.close());
    else button(actions,t("backResults"),() => this.library());
  }

  private async videoNote(doc: Transcript, passage: string) {
    const video = this.plugin.store.getVideo(doc.id);
    let path: string;
    if (video) {
      const channel = this.plugin.store.getChannel(video.channelId);
      const collection = channel ? this.plugin.store.getChannelCollectionPaths(channel.id) : [];
      const settings = this.plugin.store.getSettings();
      path = this.plugin.noteService.resolveNotePath(video,settings);
      if (path.toLowerCase().startsWith(folder.toLowerCase()+"/")) throw new Error(t("separate"));
      const result = await this.plugin.noteService.createOrUpdateVideoNote(video,channel,collection,settings,passage,true);
      path = result.path;
      await this.plugin.store.linkVideoNote(video.id,path);
    } else if (this.player) {
      const settings=this.plugin.store.getSettings();
      path=await this.plugin.noteService.saveDirectNote(doc.id,doc.title,settings,passage,true);
    } else {
      const dir = "OpenTube/Excerpts";
      path = dir+"/"+doc.id+".md";
      const header = "# Video excerpts\n\n"+jump(doc.id,null)+"\n";
      if (await this.files.exists(path)) {
        await appendQuote(this.files,path,passage,header);
      } else {
        await this.files.ensureFolder(dir);
        await this.files.create(path,header+"\n"+passage+"\n");
      }
    }
    this.player?.onNoteSaved?.();
    new Notice(t("savedTo")+path);
  }
}

// Read only the current video's local file, and only when the panel is open.
export function playerTranscript(root:HTMLElement,plugin:OpenTubePlugin,video:PlayerVideo,seek:(seconds:number)=>void,
  bind?: (fn:(seconds?:number)=>void)=>void,initial?:number,onNoteSaved?:()=>void): () => void {
  const files=new ObsidianVaultAdapter(plugin.app);
  const panel=root.createEl("details",{cls:"ot-player-transcript"});
  panel.createEl("summary",{text:t("searchPanel")});
  const currentCue=panel.createDiv({cls:"ot-current-cue",attr:{"aria-live":"polite"}});
  let transcript:Transcript|undefined;
  let stamp=initial;
  const highlight=()=>{
    currentCue.textContent="";
    if (!transcript || stamp===undefined) return;
    let nearest:Transcript["cues"][number]|undefined;
    for (const cue of transcript.cues) {
      if (cue.start!==null && cue.start<=stamp && cue.start>=(nearest?.start??0)) nearest=cue;
    }
    if (nearest) currentCue.textContent=t("atStamp")+" · "+clock(nearest.start!)+" · "+nearest.text;
  };
  bind?.(seconds=>{
    stamp=seconds;
    if (seconds!==undefined && !panel.open) panel.open=true;
    highlight();
  });
  const form=panel.createEl("form",{cls:"ot-tr-actions"});
  const input=form.createEl("input",{type:"search",attr:{"aria-label":t("searchLabel"),placeholder:t("phrase"),maxlength:"250"}});
  form.createEl("button",{type:"submit",text:t("search")});
  const status=panel.createEl("small",{attr:{role:"status"}});
  const list=panel.createDiv({cls:"ot-tr-results"});
  const nav=panel.createDiv({cls:"ot-tr-actions"});
  let generation=0, query="";
  let panelAbort: AbortController | null = null;
  const run=async ():Promise<void>=>{
    const token=++generation;
    const current=()=>token===generation && panel.open && panel.isConnected;
    if (!current()) return;
    transcript=undefined;
    highlight();
    list.empty();
    nav.empty();
    list.scrollTop=0;
    status.textContent=t("reading");
    try {
      const path=pathFor(video.id);
      const exists=await files.exists(path);
      if (!current()) return;
      if (!exists) {
        status.textContent=t("missing");
        button(nav,t("importTitle"),()=>new TranscriptModal(plugin,video,true,{refresh}).open());
        if (plugin.canDownloadCaptions?.()) {
          button(nav, t("downloadTranscript"), async () => {
            const ctrl = new AbortController();
            panelAbort?.abort();
            panelAbort = ctrl;
            status.textContent = t("downloadingTranscript");
            try {
              await plugin.downloadVideoCaptions(video, { signal: ctrl.signal });
              if (current()) refresh();
            } catch (err) {
              if (current()) status.textContent = message(err);
              throw err;
            } finally {
              if (panelAbort === ctrl) panelAbort = null;
            }
          });
        }
        return;
      }
      const doc=readTranscript(path,await files.read(path,maxMarkdown));
      if (!current()) return;
      transcript=doc;
      highlight();
      const hits=query ? matches(doc,query) : doc.cues.map((_,first)=>({first,last:first}));
      // Retain this search only while its panel is open. A fresh search
      // rereads the file, and the quote dialog revalidates the selected text.
      const renderPage=(offset:number)=>{
        if (!current()) return;
        list.empty();
        nav.empty();
        list.scrollTop=0;
        if (doc.origin) list.createEl("small",{text:t(doc.origin === "translated" ? "likelyTranslation" : "unknownTranslation")});
        const page=hits.slice(offset,offset+pageSize);
        status.textContent=hits.length ? (offset+1)+"–"+(offset+page.length)+t("of")+passages(hits.length) : t("noMatches");
        for (const {first,last} of page) {
          const cue=doc.cues[first];
          const hit={id:doc.id,title:doc.title,first,last,cue,snippet:doc.cues.slice(first,last+1).map(c=>c.text).join(" ")};
          const item=list.createDiv({cls:"ot-tr-item"});
          const row=item.createDiv({cls:"ot-tr-actions"});
          const start=cue.start;
          if (start===null) row.createEl("small",{text:t("untimed")});
          else button(row,t("jump")+clock(start),()=>seek(start));
          button(row,t("quote"),()=>new TranscriptModal(plugin,video,false,{hit,refresh,onNoteSaved}).open());
          renderSnippet(item,hit,query);
        }
        if (offset) button(nav,t("previous"),()=>renderPage(offset-pageSize));
        if (offset+pageSize<hits.length) button(nav,t("next"),()=>renderPage(offset+pageSize));
      };
      renderPage(0);
    } catch (error) {
      if (current()) status.textContent=message(error);
    }
  };
  const refresh=()=>{void run();};
  form.onsubmit=event=>{event.preventDefault();query=input.value.trim();refresh();};
  panel.ontoggle=()=>{
    root.toggleClass("ot-search-open",panel.open);
    if (panel.open) {refresh();}
    else {generation++;panelAbort?.abort();panelAbort=null;list.empty();nav.empty();}
  };
  panel.open=true;
  return refresh;
}
