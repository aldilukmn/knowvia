export type ScanOutcome =
  | {
      verdict: "CLEAN";
      details: {
        pageCount: number;
        indirectObjectCount: number;
        engine: string;
      };
    }
  | {
      verdict: "REJECTED";
      reasonCode: string;
      details: Record<string, unknown>;
    }
  | {
      verdict: "INDETERMINATE";
      reasonCode: string;
      details?: Record<string, unknown>;
    };

export interface FileScannerInput {
  buffer: Buffer;
  paperId: string;
  paperFileId: string;
}

export interface FileScannerAdapter {
  readonly name: string;
  scan(input: FileScannerInput): Promise<ScanOutcome>;
}

/**
 * Runs one or more `FileScannerAdapter` checks sequentially in strict fail-closed order.
 * Only returns `CLEAN` if every adapter explicitly returns `CLEAN`.
 */
export class CompositeFileScanner implements FileScannerAdapter {
  readonly name = "composite-file-scanner";
  private readonly adapters: readonly FileScannerAdapter[];

  constructor(adapters: readonly FileScannerAdapter[]) {
    if (adapters.length === 0) {
      throw new Error("CompositeFileScanner requires at least one adapter.");
    }
    this.adapters = adapters;
  }

  async scan(input: FileScannerInput): Promise<ScanOutcome> {
    let lastCleanDetails: {
      pageCount: number;
      indirectObjectCount: number;
      engine: string;
    } = {
      pageCount: 0,
      indirectObjectCount: 0,
      engine: this.name,
    };

    for (const adapter of this.adapters) {
      try {
        const outcome = await adapter.scan(input);
        if (outcome.verdict === "REJECTED") {
          return outcome;
        }
        if (outcome.verdict === "INDETERMINATE") {
          return outcome;
        }
        lastCleanDetails = outcome.details;
      } catch (error) {
        return {
          verdict: "INDETERMINATE",
          reasonCode: "SCANNER_UNAVAILABLE",
          details: {
            adapter: adapter.name,
            errorName: error instanceof Error ? error.name : "UnknownError",
          },
        };
      }
    }

    return {
      verdict: "CLEAN",
      details: lastCleanDetails,
    };
  }
}
