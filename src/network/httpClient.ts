import { requestUrl } from "obsidian";
import { validateYouTubeFetchUrl } from "../security/urlValidator";
import { MAX_CONCURRENT_REQUESTS, MIN_CONCURRENT_REQUESTS } from "../types/models";

export interface HttpRequestOptions {
  headers?: Record<string, string>;
  timeoutMs?: number;
}

export interface HttpResponse {
  status: number;
  text: string;
  headers: Record<string, string>;
  url: string;
}

export interface HttpClient {
  get(url: string, options?: HttpRequestOptions): Promise<HttpResponse>;
  setMaxUnderlyingInFlight?(limit: number): void;
}

export type TransportFn = (params: {
  url: string;
  method: "GET";
  headers: Record<string, string>;
  throw: false;
}) => Promise<{ status: number; text?: string; headers?: Record<string, string> }>;

export class HttpNetworkError extends Error {
  readonly status?: number;
  readonly url: string;

  constructor(message: string, url: string, status?: number) {
    super(message);
    this.name = "HttpNetworkError";
    this.url = url;
    this.status = status;
  }
}

/**
 * Obsidian-backed HTTP client using `requestUrl`.
 *
 * Security & bounded-request invariants:
 * - Validates every URL against `validateYouTubeFetchUrl` before issuing a network call.
 * - Because Obsidian's `requestUrl` does not accept an `AbortSignal`, timed-out calls
 *   cannot be forcibly aborted at the OS socket layer; to preserve bounded network usage,
 *   this client tracks underlying in-flight sockets (including timed-out ones until they
 *   settle) and refuses to exceed `maxUnderlyingInFlight` concurrent calls.
 */
export class ObsidianHttpClient implements HttpClient {
  private underlyingInFlight = 0;
  private maxUnderlyingInFlight: number;
  private readonly transport: TransportFn;

  private activity?: import("./activity").Activity;
  constructor(options?: {
    activity?: import("./activity").Activity;
    maxUnderlyingInFlight?: number;
    transport?: TransportFn;
  }) {
    this.activity = options?.activity;
    this.maxUnderlyingInFlight = this.clampInFlightLimit(
      options?.maxUnderlyingInFlight ?? MAX_CONCURRENT_REQUESTS,
    );
    this.transport =
      options?.transport ??
      ((params) => requestUrl(params));
  }

  private clampInFlightLimit(limit: number): number {
    return Math.max(
      MIN_CONCURRENT_REQUESTS,
      Math.min(MAX_CONCURRENT_REQUESTS, Math.floor(limit)),
    );
  }

  setMaxUnderlyingInFlight(limit: number): void {
    this.maxUnderlyingInFlight = this.clampInFlightLimit(limit);
  }

  getMaxUnderlyingInFlight(): number {
    return this.maxUnderlyingInFlight;
  }

  getUnderlyingInFlightCount(): number {
    return this.underlyingInFlight;
  }

  async get(url: string, options?: HttpRequestOptions): Promise<HttpResponse> {
    const validated = validateYouTubeFetchUrl(url);
    const timeoutMs = options?.timeoutMs ?? 15000;

    if (this.underlyingInFlight >= this.maxUnderlyingInFlight) {
      throw new HttpNetworkError(
        `Network saturation guard: ${this.underlyingInFlight} underlying requests still in flight.`,
        validated.toString(),
      );
    }

    const headers: Record<string, string> = {
      Accept: "application/atom+xml, application/xml, text/xml, text/html;q=0.9",
      "Accept-Language": "en-US,en;q=0.9",
    };
    // Only feed cache validators may cross the network boundary.
    if (validated.pathname === "/feeds/videos.xml") {
      for (const name of ["If-None-Match","If-Modified-Since"]) {
        const value = options?.headers?.[name];
        if (value && /^[\x20-\x7e]{1,512}$/.test(value)) headers[name] = value;
      }
    }

    this.underlyingInFlight += 1;
    let settled = false;
    const markSettled = () => {
      if (!settled) {
        settled = true;
        this.underlyingInFlight = Math.max(0, this.underlyingInFlight - 1);
      }
    };

    this.activity?.record(new URL(validated.toString()).pathname === "/feeds/videos.xml" ? "feed" : "lookup");
    const requestPromise = Promise.resolve().then(() => this.transport({
      url: validated.toString(),
      method: "GET",
      headers,
      throw: false,
    })).finally(() => {
      markSettled();
    });

    // Prevent unhandled rejection if a timed-out transport rejects later
    requestPromise.catch(() => {});

    let timerId: ReturnType<typeof setTimeout> | undefined;
    const timeoutPromise = new Promise<never>((_, reject) => {
      timerId = setTimeout(() => {
        reject(
          new HttpNetworkError(
            `Request timed out after ${timeoutMs}ms`,
            validated.toString(),
          ),
        );
      }, timeoutMs);
    });

    try {
      const response = await Promise.race([requestPromise, timeoutPromise]);
      const normalizedHeaders: Record<string, string> = {};
      if (response.headers) {
        for (const [k, v] of Object.entries(response.headers)) {
          normalizedHeaders[k.toLowerCase()] = String(v);
        }
      }

      return {
        status: response.status,
        text: response.text ?? "",
        headers: normalizedHeaders,
        url: validated.toString(),
      };
    } catch (error) {
      if (error instanceof HttpNetworkError) {
        throw error;
      }
      if (error && typeof error === "object" && "status" in error) {
        const status = Number((error as { status: unknown }).status);
        throw new HttpNetworkError(
          `HTTP error ${status} fetching ${validated.hostname}`,
          validated.toString(),
          Number.isFinite(status) ? status : undefined,
        );
      }
      // Transport errors can contain full URLs or request details. Keep them out of saved errors.
      throw new HttpNetworkError("Network failure while contacting YouTube.", validated.toString());
    } finally {
      if (timerId !== undefined) {
        clearTimeout(timerId);
      }
    }
  }
}
