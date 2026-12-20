// Keep service errors useful outside Obsidian. The UI translates the code.
export const transcriptErrors = {
  trVideo: "Enter a YouTube video link or its 11-character ID.",
  trId: "Invalid video ID.",
  trTime: "Invalid timestamp. Use 1:23 or 1:02:03.",
  trLarge: "Transcript too large. Choose a smaller file.",
  trUtf: "Use a UTF-8 text or subtitle file.",
  trLimit: "Use a transcript with at most 20,000 passages.",
  trLong: "Split long paragraphs into lines under 16,000 characters.",
  trTiming: "Check the subtitle timing lines and blank lines between captions.",
  trRange: "Invalid subtitle time range.",
  trUnreadable: "No readable transcript passages found.",
  trEmpty: "Empty transcript.",
  trPath: "Unknown transcript path.",
  trHeader: "The transcript heading or source link has changed.",
  trRow: "Unexpected transcript row.",
  trLink: "Unknown transcript link.",
  trExists: "A file for this video already exists. Move it outside the transcript folder before importing a replacement.",
  trSelection: "Select words to extract.",
  trOutside: "Choose a note outside the transcript folder.",
  trExisting: "Choose an existing note instead.",
  trDuplicate: "This passage is already in the note.",
  trCitation: "Enter a single citation key.",
} as const;

export class TranscriptError extends Error {
  constructor(readonly code: keyof typeof transcriptErrors) {
    super(transcriptErrors[code]);
  }
}
