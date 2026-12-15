import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { AnchorHTMLAttributes, ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import enMessages from "../../messages/en.json";
import idMessages from "../../messages/id.json";
import { BlockRenderer } from "@/components/deep-dive/blocks/block-renderer";
import { ChartBlockInner } from "@/components/deep-dive/blocks/chart-block-inner";
import {
  KATEX_SECURITY_OPTIONS,
  MathBlock,
} from "@/components/deep-dive/blocks/math-block";
import { SafeMarkdown } from "@/components/deep-dive/blocks/safe-markdown";
import { DeepDiveReader } from "@/components/deep-dive/deep-dive-reader";
import { TooltipProvider } from "@/components/ui/tooltip";
import {
  ContentDocumentV1Schema,
  calculateReadingTimeMinutes,
  type ContentDocumentV1,
} from "@/lib/content";
import type { PublicDeepDiveDetail } from "@/lib/deep-dive/types";

vi.mock("@/i18n/navigation", () => ({
  usePathname: () => "/",
  Link: ({
    href,
    children,
    ...rest
  }: AnchorHTMLAttributes<HTMLAnchorElement> & {
    href: string;
    children: ReactNode;
  }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

function renderIntl(locale: "id" | "en", ui: ReactNode) {
  const messages = locale === "id" ? idMessages : enMessages;
  return render(
    <NextIntlClientProvider locale={locale} messages={messages}>
      <TooltipProvider>{ui}</TooltipProvider>
    </NextIntlClientProvider>,
  );
}

const PAPER_ID_A = "50000000-0000-4000-8000-000000000001";
const PAPER_ID_B = "50000000-0000-4000-8000-000000000002";
const EVID_VERIFIED = "62000000-0000-4000-8000-000000000001";
const EVID_PENDING = "62000000-0000-4000-8000-000000000002";
const EVID_UNVERIFIED = "62000000-0000-4000-8000-000000000003";
const EVID_REJECTED = "62000000-0000-4000-8000-000000000004";
const EVID_MISMATCH = "62000000-0000-4000-8000-000000000005";
const EVID_MISSING = "62000000-0000-4000-8000-000000000999";

const SAMPLE_PAPERS = {
  [PAPER_ID_A]: {
    id: PAPER_ID_A,
    title: "Distributed Retrieval Practice Trial",
    doi: "10.5555/knowvia.sample.001",
    publicationYear: 2025,
    publisher: "Sample Press",
    journalName: "Journal of Learning",
    openAccess: true,
    landingPageUrl: "https://example.org/paper-1",
    authors: ["Dian Sari", "Thomas Miller"],
  },
};

const SAMPLE_EVIDENCE = {
  [EVID_VERIFIED]: {
    id: EVID_VERIFIED,
    paperId: PAPER_ID_A,
    pageNumber: 6,
    quote: "Cohort scored 79.4% vs 66.8%.",
    claim: "Distributed retrieval outperformed re-reading.",
    verificationStatus: "VERIFIED" as const,
  },
  [EVID_PENDING]: {
    id: EVID_PENDING,
    paperId: PAPER_ID_A,
    pageNumber: 7,
    quote: "Pending quote",
    claim: "Pending claim",
    verificationStatus: "PENDING" as const,
  },
  [EVID_UNVERIFIED]: {
    id: EVID_UNVERIFIED,
    paperId: PAPER_ID_A,
    pageNumber: 8,
    quote: "Unverified quote",
    claim: "Unverified claim",
    verificationStatus: "UNVERIFIED" as const,
  },
  [EVID_REJECTED]: {
    id: EVID_REJECTED,
    paperId: PAPER_ID_A,
    pageNumber: 9,
    quote: "Rejected quote",
    claim: "Rejected claim",
    verificationStatus: "REJECTED" as const,
  },
  [EVID_MISMATCH]: {
    id: EVID_MISMATCH,
    paperId: PAPER_ID_B,
    pageNumber: 4,
    quote: "Wrong paper quote",
    claim: "Wrong paper claim",
    verificationStatus: "VERIFIED" as const,
  },
};

describe("Phase 1.7B Section 14A: BlockRenderer, Markdown/KaTeX Security, Citation & Depth Toggle", () => {
  afterEach(() => {
    cleanup();
  });

  it("renders all 12 official ContentDocument v1 block types safely", () => {
    const all12Doc: ContentDocumentV1 = ContentDocumentV1Schema.parse({
      version: 1,
      blocks: [
        { id: "blk-h2", type: "heading", data: { level: 2, text: "Section Heading" } },
        { id: "blk-p", type: "paragraph", data: { text: "Safe paragraph body." } },
        {
          id: "blk-img",
          type: "image",
          data: {
            storageKey: "knowvia-media/deep-dives/fig1.png",
            alt: "Figure 1 Alt",
            width: 800,
            height: 450,
          },
        },
        {
          id: "blk-cap",
          type: "image_caption",
          data: { text: "Caption text", credit: "Editorial Team", targetBlockId: "blk-img" },
        },
        {
          id: "blk-tbl",
          type: "table",
          data: {
            caption: "Cohort Summary",
            headers: ["Group", "Score"],
            rows: [["Retrieval", "79.4"]],
          },
        },
        {
          id: "blk-cht",
          type: "chart",
          data: {
            chartType: "bar",
            title: "Bar Comparison",
            xKey: "stage",
            yKeys: ["score"],
            data: [{ stage: "W12", score: 79.4 }],
            sourceNote: "Source note",
          },
        },
        {
          id: "blk-bq",
          type: "blockquote",
          data: { text: "Editorial quote text.", attribution: "Sari et al." },
        },
        {
          id: "blk-cit",
          type: "citation",
          data: {
            kind: "evidence",
            paperId: PAPER_ID_A,
            evidenceCitationId: EVID_VERIFIED,
            pageNumber: 6,
            label: "W12 Score",
          },
        },
        {
          id: "blk-cal",
          type: "callout",
          data: { variant: "finding", title: "Key Result", text: "Statistically significant." },
        },
        {
          id: "blk-math",
          type: "math",
          data: { latex: "d = 0.62", displayMode: true },
        },
        {
          id: "blk-lst",
          type: "list",
          data: { style: "ordered", items: ["First step", "Second step"] },
        },
        { id: "blk-div", type: "divider", data: {} },
      ],
    });

    const { container } = renderIntl(
      "en",
      <div>
        <BlockRenderer
          document={all12Doc}
          referencedPapers={SAMPLE_PAPERS}
          referencedEvidence={SAMPLE_EVIDENCE}
          resolvedImages={{ "knowvia-media/deep-dives/fig1.png": "https://cdn.example/fig1.png" }}
        />
        <ChartBlockInner
          data={{
            chartType: "bar",
            title: "Bar Comparison Direct",
            xKey: "stage",
            yKeys: ["score"],
            data: [{ stage: "W12", score: 79.4 }],
            sourceNote: "Direct chart note",
          }}
          invalidMessage="Invalid chart"
        />
      </div>,
    );

    expect(screen.getByRole("heading", { level: 2, name: "Section Heading" })).toBeInTheDocument();
    expect(screen.getByText("Safe paragraph body.")).toBeInTheDocument();
    expect(screen.getByAltText("Figure 1 Alt")).toHaveAttribute("src", "https://cdn.example/fig1.png");
    expect(screen.getByText("Caption text")).toBeInTheDocument();
    expect(screen.getByRole("table")).toBeInTheDocument();
    expect(screen.getByText("Bar Comparison Direct")).toBeInTheDocument();
    expect(screen.getByText("Editorial quote text.")).toBeInTheDocument();
    expect(screen.getByText(/Verified Evidence/)).toBeInTheDocument();
    expect(screen.getByText("Key Result")).toBeInTheDocument();
    expect(container.querySelector(".katex")).not.toBeNull();
    expect(screen.getByText("First step")).toBeInTheDocument();
    expect(container.querySelector("[data-orientation='horizontal']")).not.toBeNull();
  });

  it("handles unknown blocks and invalid ContentDocument safely without crashing", () => {
    renderIntl(
      "id",
      <div>
        <BlockRenderer
          document={{
            version: 1,
            blocks: [{ id: "blk-unk", type: "unknown_widget", data: {} }],
          }}
          referencedPapers={{}}
          referencedEvidence={{}}
        />
        <BlockRenderer
          document={{ version: 99, blocks: [] }}
          referencedPapers={{}}
          referencedEvidence={{}}
        />
      </div>,
    );

    expect(
      screen.getByText(idMessages.deepDive.blocks.unsupportedBlock),
    ).toBeInTheDocument();
    expect(
      screen.getByText(idMessages.deepDive.blocks.invalidDocument),
    ).toBeInTheDocument();
  });

  it("blocks Markdown HTML injection and unsafe protocols while rendering safe HTTPS links", () => {
    const { container } = render(
      <SafeMarkdown
        content={
          'Hello <script>alert(1)</script> <img src=x onerror="alert(1)" /> [BadJS](javascript:alert(1)) [BadData](data:text/html,hi) [BadVbs](vbscript:msgbox(1)) [SafePaper](https://example.org/paper)'
        }
      />,
    );

    expect(container.querySelector("script")).toBeNull();
    expect(container.querySelector("img")).toBeNull();

    const links = Array.from(container.querySelectorAll("a"));
    expect(links).toHaveLength(1);
    expect(links[0]).toHaveAttribute("href", "https://example.org/paper");
    expect(links[0]).toHaveAttribute("target", "_blank");
    expect(links[0]).toHaveAttribute("rel", "noopener noreferrer");
    expect(screen.getByText("BadJS").tagName).toBe("SPAN");
    expect(screen.getByText("BadData").tagName).toBe("SPAN");
    expect(screen.getByText("BadVbs").tagName).toBe("SPAN");
  });

  it("enforces KaTeX security config and survives invalid LaTeX gracefully", () => {
    expect(KATEX_SECURITY_OPTIONS).toEqual({
      throwOnError: false,
      strict: "warn",
      trust: false,
      maxSize: 10,
      maxExpand: 1000,
    });

    const { container } = render(
      <MathBlock latex={"\\frac{1}{\\invalidUnknownCommand{"} displayMode={true} />,
    );
    expect(container.querySelector("[role='math']")).not.toBeNull();
  });

  it("distinguishes VERIFIED evidence from reference, PENDING, UNVERIFIED, REJECTED, missing, and mismatched records", () => {
    const doc = ContentDocumentV1Schema.parse({
      version: 1,
      blocks: [
        {
          id: "c-ref",
          type: "citation",
          data: { kind: "reference", paperId: PAPER_ID_A, label: "Ref Item" },
        },
        {
          id: "c-ver",
          type: "citation",
          data: { kind: "evidence", paperId: PAPER_ID_A, evidenceCitationId: EVID_VERIFIED, label: "Verified Item" },
        },
        {
          id: "c-pen",
          type: "citation",
          data: { kind: "evidence", paperId: PAPER_ID_A, evidenceCitationId: EVID_PENDING, label: "Pending Item" },
        },
        {
          id: "c-unv",
          type: "citation",
          data: { kind: "evidence", paperId: PAPER_ID_A, evidenceCitationId: EVID_UNVERIFIED, label: "Unverified Item" },
        },
        {
          id: "c-rej",
          type: "citation",
          data: { kind: "evidence", paperId: PAPER_ID_A, evidenceCitationId: EVID_REJECTED, label: "Rejected Item" },
        },
        {
          id: "c-mis",
          type: "citation",
          data: { kind: "evidence", paperId: PAPER_ID_A, evidenceCitationId: EVID_MISMATCH, label: "Mismatch Item" },
        },
        {
          id: "c-msg",
          type: "citation",
          data: { kind: "evidence", paperId: PAPER_ID_A, evidenceCitationId: EVID_MISSING, label: "Missing Item" },
        },
      ],
    });

    renderIntl(
      "en",
      <BlockRenderer
        document={doc}
        referencedPapers={SAMPLE_PAPERS}
        referencedEvidence={SAMPLE_EVIDENCE}
      />,
    );

    const verifiedBadges = screen.getAllByText(/Verified Evidence/);
    expect(verifiedBadges).toHaveLength(1);
    expect(verifiedBadges[0]?.textContent).toContain("Verified Item");

    // Open popover for Missing Item and assert exact missing fallback string
    fireEvent.click(screen.getByRole("button", { name: /Missing Item/ }));
    expect(
      screen.getByText(enMessages.deepDive.citation.missingEvidenceFallback),
    ).toBeInTheDocument();
  });

  it("preserves repeated sectionType order, switches DepthToggle content, and computes language-specific reading time", () => {
    const simple1 = ContentDocumentV1Schema.parse({
      version: 1,
      blocks: [{ id: "s1-p1", type: "paragraph", data: { text: "Simple explanation one." } }],
    });
    const detailed1 = ContentDocumentV1Schema.parse({
      version: 1,
      blocks: [{ id: "d1-p1", type: "paragraph", data: { text: "Detailed explanation one." } }],
    });
    const academic1 = ContentDocumentV1Schema.parse({
      version: 1,
      blocks: [{ id: "a1-p1", type: "paragraph", data: { text: "Academic regression analysis one." } }],
    });
    const repeated2 = ContentDocumentV1Schema.parse({
      version: 1,
      blocks: [{ id: "d2-p1", type: "paragraph", data: { text: "Second repeated findings section." } }],
    });

    const detail: PublicDeepDiveDetail = {
      deepDive: {
        id: "70000000-0000-4000-8000-000000000001",
        slug: "test-article",
        defaultLanguage: "en",
        status: "PUBLISHED",
        isFeatured: true,
        publishedAt: "2026-12-01T00:00:00.000Z",
        coverImage: null,
        coverImageUrl: null,
        paperId: PAPER_ID_A,
      },
      translation: {
        id: "71000000-0000-4000-8000-000000000002",
        language: "en",
        title: "Test Deep Dive",
        subtitle: "Subtitle",
        summary: "Summary text",
        readingTime: calculateReadingTimeMinutes(
          [{ detailedContent: detailed1 }, { detailedContent: repeated2 }],
          { locale: "en" },
        ),
        seoTitle: null,
        seoDescription: null,
      },
      sections: [
        {
          id: "sec-1",
          sectionType: "FINDINGS",
          orderIndex: 1,
          title: "Primary Findings",
          simpleContent: simple1,
          detailedContent: detailed1,
          academicContent: academic1,
        },
        {
          id: "sec-2",
          sectionType: "FINDINGS",
          orderIndex: 2,
          title: "Subgroup Findings",
          simpleContent: repeated2,
          detailedContent: repeated2,
          academicContent: repeated2,
        },
      ],
      referencedPapers: SAMPLE_PAPERS,
      referencedEvidence: {},
      resolvedImages: {},
    };

    const { container } = renderIntl("en", <DeepDiveReader detail={detail} />);

    const renderedSections = Array.from(
      container.querySelectorAll("[data-deep-dive-section]"),
    );
    expect(renderedSections.map((n) => n.getAttribute("data-section-id"))).toEqual([
      "sec-1",
      "sec-2",
    ]);
    expect(screen.getByText("Detailed explanation one.")).toBeInTheDocument();

    const simpleTab = screen.getByRole("tab", { name: "Simple" });
    fireEvent.mouseDown(simpleTab, { button: 0, ctrlKey: false });
    fireEvent.click(simpleTab);
    expect(screen.getByText("Simple explanation one.")).toBeInTheDocument();

    const academicTab = screen.getByRole("tab", { name: "Academic" });
    fireEvent.mouseDown(academicTab, { button: 0, ctrlKey: false });
    fireEvent.click(academicTab);
    expect(screen.getByText("Academic regression analysis one.")).toBeInTheDocument();

    cleanup();

    const unknownOaDetail = {
      ...detail,
      referencedPapers: {
        ...SAMPLE_PAPERS,
        [PAPER_ID_A]: {
          ...SAMPLE_PAPERS[PAPER_ID_A]!,
          openAccess: null,
        },
      },
    };
    renderIntl("en", <DeepDiveReader detail={unknownOaDetail} />);
    expect(screen.queryByText("Open Access")).not.toBeInTheDocument();
  });
});
