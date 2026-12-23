import { fetchPublicPlaylist } from "../network/publicPlaylist";
import { playlistTransport } from "../network/playlistTransport";
import { App, Modal, Notice } from "obsidian";
import { fetchCourseSource } from "../network/courseSource";
import { sanitizeText } from "../security/sanitizer";
import { Course, courseProgress, parseCourse } from "../services/courses";
import type { OpenTubeStore } from "../storage/store";

const INITIAL_LESSON_LIMIT = 200;

export class CourseModal extends Modal {
  private inputRevision = 0;
  private preview: Course | null = null;
  private previewTitle = "";
  private previewLimit = INITIAL_LESSON_LIMIT;

  private selectedCourseId: string | null = null;
  private courseLessonLimit = INITIAL_LESSON_LIMIT;

  private jsonText = "";
  private urlText = "";

  private statusMessage = "";
  private statusIsError = false;
  private fetching = false;
  private saving = false;
  private closed = false;

  private activeController: AbortController | null = null;
  private unsubStore: (() => void) | null = null;

  private jsonAreaEl: HTMLTextAreaElement | null = null;
  private keyInputEl: HTMLInputElement | null = null;
  private previewUrlBtn: HTMLButtonElement | null = null;
  private cancelBtn: HTMLButtonElement | null = null;
  private statusEl: HTMLElement | null = null;
  private previewEl: HTMLElement | null = null;
  private coursesEl: HTMLElement | null = null;

  constructor(
    app: App,
    private readonly store: OpenTubeStore,
    private readonly play: (id: string) => void,
  ) {
    super(app);
  }

  onOpen(): void {
    this.closed = false;
    const { contentEl } = this;
    contentEl.empty();
    contentEl.addClass("opentube-modal");

    contentEl.createEl("h2", { text: "Courses" });
    contentEl.createEl("p", {
      cls: "opentube-modal-desc",
      text: "Import a full playlist from a local export or public playlist URL, preview lessons in order, and track shared progress.",
    });

    const importPanel = contentEl.createEl("details", {cls:"ot-course-import"});
    importPanel.open = this.store.listCourses().length === 0;
    importPanel.createEl("summary", {text:"Import full playlist"});
    const importBox = importPanel.createDiv();

    const urlDetails = importBox.createDiv({ cls: "ot-course-url-import" });
    urlDetails.createEl("h3", { text: "Public playlist URL" });
    urlDetails.createEl("p", {text:"Paste a YouTube playlist link. Preview contacts YouTube for lesson titles and order. No key is needed."});
    const urlInput = urlDetails.createEl("input", {
      type: "text",
      attr: {
        "aria-label": "Playlist URL",
        placeholder: "https://www.youtube.com/playlist?list=PL…",
      },
    });
    urlInput.value = this.urlText;
    urlInput.addEventListener("input", () => {
      this.inputRevision++;
      this.urlText = urlInput.value;
      if (!this.saving && (this.fetching || this.preview)) this.handleCancel();
    });

    const advanced = urlDetails.createEl("details");
    advanced.createEl("summary",{text:"Optional Google API key"});
    advanced.createEl("p",{text:"If supplied, the key and playlist ID go to Google instead. OpenTube doesn't save your key."});
    const keyInput = advanced.createEl("input", {
      type: "password",
      attr: {
        "aria-label": "YouTube Data API key",
        placeholder: "YouTube Data API key",
        autocomplete: "off",
      },
    });
    this.keyInputEl = keyInput;

    const urlActions = urlDetails.createDiv({ cls: "ot-course-actions" });
    const previewUrlBtn = urlActions.createEl("button", {
      cls: "opentube-btn",
      text: "Preview URL",
      attr: { type: "button" },
    });
    previewUrlBtn.addEventListener("click", () => {
      void this.handlePreviewUrl(urlInput.value, keyInput);
    });
    this.previewUrlBtn = previewUrlBtn;

    const cancelBtn = urlActions.createEl("button", {
      cls: "opentube-btn",
      text: "Cancel",
      attr: { type: "button" },
    });
    cancelBtn.addEventListener("click", () => {
      this.handleCancel();
    });
    this.cancelBtn = cancelBtn;

    const localPanel = importBox.createEl("details");
    localPanel.createEl("summary", {text:"Import a local JSON file instead"});
    localPanel.createEl("p", {text:"Choose a yt-dlp playlist export or paste its contents. This option works offline."});
    const file = localPanel.createEl("input", {type:"file", attr:{accept:".json,application/json","aria-label":"Choose playlist JSON"}});
    file.addEventListener("change", () => {
      const selected = file.files?.[0];
      if (!selected || this.saving) return;
      file.value = "";
      this.handleCancel();
      const revision = ++this.inputRevision;
      if (selected.size > 8_000_000) {
        this.setStatus("Choose a file under 8 MB.", true);
        return;
      }
      void selected.text().then(raw => {
        if (this.closed || this.inputRevision !== revision || this.saving) return;
        jsonArea.value = raw;
        this.handlePreviewJson();
      }).catch(() => {
        if (!this.closed && this.inputRevision === revision) this.setStatus("Couldn't read the file.", true);
      });
    });
    const jsonArea = localPanel.createEl("textarea", {
      cls: "opentube-import-textarea",
      attr: {
        rows: "5",
        "aria-label": "Playlist export JSON",
        placeholder: "Paste playlist JSON…",
      },
    });
    jsonArea.value = this.jsonText;
    jsonArea.addEventListener("input", () => {
      this.inputRevision++;
      this.jsonText = jsonArea.value;
      if (this.fetching || this.preview) {
        this.abortFetch();
        this.preview = null;
        this.previewTitle = "";
        this.setStatus("", false);
        this.renderPreview();
        this.syncControls();
      }
    });
    this.jsonAreaEl = jsonArea;

    const jsonActions = localPanel.createDiv({ cls: "ot-course-actions" });
    const previewJsonBtn = jsonActions.createEl("button", {
      cls: "opentube-btn",
      text: "Preview JSON",
      attr: { type: "button" },
    });
    previewJsonBtn.addEventListener("click", () => {
      this.handlePreviewJson();
    });

    this.statusEl = contentEl.createDiv({
      cls: "opentube-modal-status",
      attr: { role: "status" },
    });
    this.previewEl = contentEl.createDiv({ cls: "ot-course-preview" });
    this.coursesEl = contentEl.createDiv({ cls: "ot-courses-saved" });

    if (typeof this.store.subscribe === "function") {
      this.unsubStore = this.store.subscribe(() => {
        if (this.closed) return;
        this.renderSavedCourses();
        if (this.preview) this.renderPreview();
      });
    }

    this.renderStatus();
    this.renderPreview();
    this.renderSavedCourses();
    this.syncControls();
  }

  onClose(): void {
    this.inputRevision++;
    this.closed = true;
    this.abortFetch();
    if (this.keyInputEl) {
      this.keyInputEl.value = "";
    }
    this.unsubStore?.();
    this.unsubStore = null;
    this.contentEl?.empty();
  }

  private isWatched(videoId: string): boolean {
    return this.store.getVideo(videoId)?.watchStatus === "watched";
  }

  private findSavedCourse(id: string): Course | undefined {
    return this.store.listCourses().find((c) => c.id === id);
  }

  private resolveInitialTitle(course: Course): string {
    const existing = this.findSavedCourse(course.id);
    if (course.title === course.id && existing && existing.title !== existing.id) {
      return existing.title;
    }
    return course.title;
  }

  private abortFetch(): void {
    if (this.activeController) {
      this.activeController.abort();
      this.activeController = null;
    }
    this.fetching = false;
  }

  private setStatus(message: string, isError: boolean): void {
    this.statusMessage = message;
    this.statusIsError = isError;
    this.renderStatus();
  }

  private renderStatus(): void {
    if (!this.statusEl) return;
    this.statusEl.setText(this.statusMessage);
    if (this.statusIsError) {
      this.statusEl.addClass("is-error");
    } else {
      this.statusEl.removeClass("is-error");
    }
  }

  private syncControls(): void {
    if (this.jsonAreaEl) this.jsonAreaEl.disabled = this.saving;
    if (this.previewUrlBtn) {
      this.previewUrlBtn.disabled = this.fetching || this.saving;
    }
    if (this.cancelBtn) {
      this.cancelBtn.disabled = this.saving || (!this.fetching && this.preview === null);
    }
  }

  private handlePreviewJson(): void {
    this.inputRevision++;
    if (this.saving) return;
    this.abortFetch();
    const raw = (this.jsonAreaEl ? this.jsonAreaEl.value : this.jsonText).trim();
    if (!raw) {
      this.preview = null;
      this.setStatus("Paste playlist JSON to preview.", true);
      this.renderPreview();
      this.syncControls();
      return;
    }

    try {
      const course = parseCourse(raw);
      this.preview = course;
      this.previewTitle = this.resolveInitialTitle(course);
      this.previewLimit = INITIAL_LESSON_LIMIT;
      this.setStatus("Preview ready. Review the ordered lessons before saving.", false);
    } catch (error) {
      this.preview = null;
      this.setStatus(error instanceof Error ? error.message : String(error), true);
    }

    this.renderPreview();
    this.syncControls();
  }

  private resolveTransport(): Window["fetch"] {
    const view = this.contentEl?.ownerDocument?.defaultView;
    if (view && typeof view.fetch === "function") {
      return view.fetch.bind(view);
    }
    throw new Error("Network transport is unavailable.");
  }

  private async handlePreviewUrl(rawUrl: string, keyInput: HTMLInputElement): Promise<void> {
    if (this.fetching || this.saving) return;
    this.inputRevision++;
    const ephemeralKey = keyInput.value;
    keyInput.value = "";

    const controller = new AbortController();
    this.abortFetch();
    this.activeController = controller;
    const timer = window.setTimeout(() => {
      if (this.activeController !== controller) return;
      this.abortFetch();
      this.setStatus("Playlist import timed out. Try again.", true);
      this.syncControls();
    }, 60000);
    this.fetching = true;
    this.preview = null;
    this.setStatus("Loading playlist preview…", false);
    this.renderPreview();
    this.syncControls();

    try {
      const fetched = ephemeralKey.trim() ? await fetchCourseSource(
        rawUrl.trim(),
        ephemeralKey,
        controller.signal,
        this.resolveTransport(),
        this.store.activity,
      ) : await fetchPublicPlaylist(rawUrl.trim(), controller.signal,
        playlistTransport(controller.signal, this.store.activity));
      if (this.closed || controller.signal.aborted || this.activeController !== controller) {
        return;
      }
      const validated = parseCourse(JSON.stringify(fetched));
      this.preview = validated;
      this.previewTitle = this.resolveInitialTitle(validated);
      this.previewLimit = INITIAL_LESSON_LIMIT;
      this.setStatus("Preview ready. Review the ordered lessons before saving.", false);
    } catch (error) {
      if (this.closed || this.activeController !== controller) {
        return;
      }
      this.preview = null;
      if (controller.signal.aborted) {
        this.setStatus("Import cancelled.", false);
      } else {
        this.setStatus(error instanceof Error ? error.message : String(error), true);
      }
    } finally {
      window.clearTimeout(timer);
      if (this.activeController === controller) {
        this.activeController = null;
        this.fetching = false;
      }
      if (!this.closed) {
        this.renderPreview();
        this.syncControls();
      }
    }
  }

  private handleCancel(): void {
    if (this.fetching) {
      this.abortFetch();
      this.setStatus("Import cancelled.", false);
      this.renderPreview();
      this.syncControls();
      return;
    }
    if (this.preview) {
      this.preview = null;
      this.previewTitle = "";
      this.setStatus("Preview cancelled.", false);
      this.renderPreview();
      this.syncControls();
    }
  }

  private renderPreview(): void {
    if (!this.previewEl) return;
    this.previewEl.empty();
    const preview = this.preview;
    if (!preview) return;

    const existing = this.findSavedCourse(preview.id);
    this.previewEl.createEl("h3", {
      text: existing ? "Reimport preview" : "Course preview",
    });

    const titleInput = this.previewEl.createEl("input", {
      type: "text",
      attr: {
        "aria-label": "Course title",
        placeholder: "Course title",
      },
    });
    titleInput.value = this.previewTitle;
    titleInput.addEventListener("input", () => {
      this.previewTitle = titleInput.value;
    });

    let unavailableCount = 0;
    let repeatCount = 0;
    const seenIds = new Set<string>();
    for (const entry of preview.entries) {
      if (!entry.id) {
        unavailableCount += 1;
      } else if (seenIds.has(entry.id)) {
        repeatCount += 1;
      } else {
        seenIds.add(entry.id);
      }
    }
    const progress = courseProgress(preview, (id) => this.isWatched(id));

    const summaryParts = [
      `${preview.entries.length} total`,
      `${progress.total} playable`,
      `${progress.done} watched`,
    ];
    if (unavailableCount > 0) summaryParts.push(`${unavailableCount} unavailable`);
    if (repeatCount > 0) summaryParts.push(`${repeatCount} repeated`);

    this.previewEl.createEl("p", {
      cls: "ot-course-preview-summary",
      text: summaryParts.join(" · "),
    });

    const listEl = this.previewEl.createEl("ol", { cls: "ot-course-preview-list" });
    const renderedSeen = new Set<string>();
    const visibleEntries = preview.entries.slice(0, this.previewLimit);

    visibleEntries.forEach((entry, index) => {
      const row = listEl.createEl("li", { cls: "ot-course-preview-item" });
      row.createSpan({ text: `${index + 1}. ${entry.title}` });
      if (!entry.id) {
        row.createSpan({ cls: "ot-course-flag", text: " · Unavailable" });
        return;
      }
      if (renderedSeen.has(entry.id)) {
        row.createSpan({ cls: "ot-course-flag", text: " · Repeat" });
      } else {
        renderedSeen.add(entry.id);
      }
      if (this.isWatched(entry.id)) {
        row.createSpan({ cls: "ot-course-flag", text: " · Watched" });
      }
    });

    if (preview.entries.length > this.previewLimit) {
      const moreBtn = this.previewEl.createEl("button", {
        cls: "opentube-btn",
        text: "Show more",
        attr: { type: "button" },
      });
      moreBtn.addEventListener("click", () => {
        this.previewLimit += INITIAL_LESSON_LIMIT;
        this.renderPreview();
      });
    }

    const actions = this.previewEl.createDiv({ cls: "ot-course-actions" });
    const saveBtn = actions.createEl("button", {
      cls: "opentube-btn mod-cta",
      text: existing ? "Reimport course" : "Save course",
      attr: { type: "button" },
    });
    saveBtn.disabled = this.saving || progress.total === 0;
    saveBtn.addEventListener("click", () => {
      void this.confirmSave();
    });

    const discardBtn = actions.createEl("button", {
      cls: "opentube-btn",
      text: "Cancel preview",
      attr: { type: "button" },
    });
    discardBtn.disabled = this.saving;
    discardBtn.addEventListener("click", () => {
      this.preview = null;
      this.previewTitle = "";
      this.setStatus("Preview cancelled.", false);
      this.renderPreview();
      this.syncControls();
    });
  }

  private async confirmSave(): Promise<void> {
    if (!this.preview || this.saving) return;
    this.saving = true;
    this.syncControls();
    this.renderPreview();

    const cleanTitle = sanitizeText(this.previewTitle, 160) || this.preview.title;
    const courseToImport: Course = {
      id: this.preview.id,
      title: cleanTitle,
      entries: this.preview.entries.map((entry) => ({
        id: entry.id,
        title: entry.title,
      })),
    };

    try {
      await this.store.importCourse(courseToImport);
      if (this.closed) return;
      this.selectedCourseId = courseToImport.id;
      this.courseLessonLimit = INITIAL_LESSON_LIMIT;
      this.preview = null;
      this.previewTitle = "";
      this.jsonText = "";
      if (this.jsonAreaEl) {
        this.jsonAreaEl.value = "";
      }
      const message = `Saved course “${courseToImport.title}”.`;
      this.setStatus(message, false);
      new Notice(message);
      this.renderPreview();
      this.renderSavedCourses();
    } catch (error) {
      if (!this.closed) {
        this.setStatus(error instanceof Error ? error.message : String(error), true);
      }
    } finally {
      this.saving = false;
      if (!this.closed) {
        this.renderPreview();
        this.syncControls();
      }
    }
  }

  private renderSavedCourses(): void {
    if (!this.coursesEl) return;
    this.coursesEl.empty();

    this.coursesEl.createEl("h3", { text: "Saved courses" });
    const courses = this.store.listCourses();
    if (courses.length === 0) {
      this.coursesEl.createEl("p", {
        cls: "ot-course-empty",
        text: "No courses imported yet.",
      });
      return;
    }

    if (!this.selectedCourseId || !courses.some((c) => c.id === this.selectedCourseId)) {
      this.selectedCourseId = courses[0].id;
    }

    for (const course of courses) {
      const card = this.coursesEl.createDiv({
        cls: "ot-course-card",
        attr: { "data-course-id": course.id },
      });

      const header = card.createDiv({ cls: "ot-course-header" });
      const isSelected = course.id === this.selectedCourseId;

      const selectBtn = header.createEl("button", {
        cls: "ot-course-title-btn",
        text: course.title,
        attr: {
          type: "button",
          "aria-expanded": String(isSelected),
        },
      });
      selectBtn.addEventListener("click", () => {
        this.selectedCourseId = course.id;
        this.courseLessonLimit = INITIAL_LESSON_LIMIT;
        this.renderSavedCourses();
      });

      const progress = courseProgress(course, (id) => this.isWatched(id));
      const unavailable = course.entries.filter((e) => !e.id).length;
      const metaText =
        unavailable > 0
          ? `${progress.done}/${progress.total} watched · ${unavailable} unavailable`
          : `${progress.done}/${progress.total} watched`;
      header.createSpan({ cls: "ot-course-progress", text: metaText });

      const resumeBtn = header.createEl("button", {
        cls: "opentube-btn mod-cta",
        text: "Resume",
        attr: {
          type: "button",
          "data-course-id": course.id,
        },
      });
      resumeBtn.disabled = progress.next === null;
      resumeBtn.addEventListener("click", () => {
        const latest = courseProgress(course, (id) => this.isWatched(id));
        if (latest.next) {
          this.play(latest.next);
        }
      });

      if (!isSelected) continue;

      const lessonList = card.createEl("ol", { cls: "ot-course-lessons" });
      const visible = course.entries.slice(0, this.courseLessonLimit);

      visible.forEach((entry, index) => {
        const item = lessonList.createEl("li", {
          cls: "ot-course-lesson",
          attr: { "data-lesson-index": String(index) },
        });

        const videoId = entry.id;
        if (!videoId) {
          item.createSpan({ text: `${index + 1}. ${entry.title}` });
          item.createSpan({ cls: "ot-course-flag", text: " · Unavailable" });
          return;
        }

        const checkbox = item.createEl("input", {
          type: "checkbox",
          attr: {
            "aria-label": `Watched: ${entry.title}`,
            "data-video-id": videoId,
          },
        });
        checkbox.checked = this.isWatched(videoId);
        checkbox.addEventListener("change", () => {
          void this.toggleWatched(videoId);
        });

        const playBtn = item.createEl("button", {
          cls: "ot-course-play",
          text: `${index + 1}. ${entry.title}`,
          attr: {
            type: "button",
            "data-video-id": videoId,
          },
        });
        playBtn.addEventListener("click", () => {
          this.play(videoId);
        });
      });

      if (course.entries.length > this.courseLessonLimit) {
        const moreBtn = card.createEl("button", {
          cls: "opentube-btn",
          text: "Show more",
          attr: { type: "button" },
        });
        moreBtn.addEventListener("click", () => {
          this.courseLessonLimit += INITIAL_LESSON_LIMIT;
          this.renderSavedCourses();
        });
      }
    }
  }

  private async toggleWatched(videoId: string): Promise<void> {
    const nextStatus = this.isWatched(videoId) ? "unwatched" : "watched";
    try {
      await this.store.setVideoStatus(videoId, nextStatus);
      if (!this.closed) {
        this.renderSavedCourses();
        if (this.preview) this.renderPreview();
      }
    } catch (error) {
      if (!this.closed) {
        this.setStatus(error instanceof Error ? error.message : String(error), true);
      }
    }
  }
}
