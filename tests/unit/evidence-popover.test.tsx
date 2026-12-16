// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it } from "vitest";
import { EvidencePopover } from "@/components/deep-dive/evidence-popover";
import type { CitationBlock } from "@/lib/content/content-blocks.schema";
import type {
  PublicReferencedEvidence,
  PublicReferencedPaper,
} from "@/lib/deep-dive/types";

const PAPER_ID = "11111111-1111-4111-8111-111111111111";
const EVIDENCE_ID = "22222222-2222-4222-8222-222222222222";

const messages = {
  deepDive: {
    citation: {
      referenceBadge: "Referensi",
      referenceExplanation: "Catatan editorial",
      verifiedBadge: "Bukti Terverifikasi",
      claimLabel: "Klaim",
      unavailableBadge: "Bukti belum diverifikasi",
      missingEvidenceFallback: "Bukti sumber asli tidak lagi tersedia.",
      unverifiedEvidenceFallback:
        "Kutipan ini sedang menunggu verifikasi ulang editorial.",
      paperUnavailable: "Paper tidak tersedia.",
    },
  },
};

const referencedPapers: Record<string, PublicReferencedPaper> = {
  [PAPER_ID]: {
    id: PAPER_ID,
    title: "Evidence Study",
    doi: "10.1000/test",
    publicationYear: 2026,
    publisher: "Knowvia Press",
    journalName: "Journal of Evidence",
    openAccess: true,
    landingPageUrl: null,
    authors: ["Sari, R."],
  },
};

const citationBlock: CitationBlock = {
  id: "cit-1",
  type: "citation",
  data: {
    kind: "evidence",
    paperId: PAPER_ID,
    evidenceCitationId: EVIDENCE_ID,
    pageNumber: 2,
    quote: "Observed experimental improvement of 24%.",
    label: "Temuan Utama",
  },
};

function renderPopover(evidenceMap: Record<string, PublicReferencedEvidence>) {
  return render(
    <NextIntlClientProvider locale="id" messages={messages}>
      <EvidencePopover
        block={citationBlock}
        referencedPapers={referencedPapers}
        referencedEvidence={evidenceMap}
      />
    </NextIntlClientProvider>,
  );
}

describe("EvidencePopover Verification Lifecycle UI Consistency (Phase 2.4C)", () => {
  it("shows verified badge only when VERIFIED, and hides verified badge when downgraded to PENDING after unanchored/outdated source", () => {
    const verifiedRender = renderPopover({
      [EVIDENCE_ID]: {
        id: EVIDENCE_ID,
        paperId: PAPER_ID,
        pageNumber: 2,
        quote: "Observed experimental improvement of 24%.",
        claim: "Peningkatan eksperimen sebesar 24%.",
        verificationStatus: "VERIFIED",
      },
    });

    expect(screen.getByText(/Bukti Terverifikasi/)).toBeInTheDocument();
    verifiedRender.unmount();

    // After re-chunk mismatch or source file deletion downgrades status to PENDING:
    renderPopover({
      [EVIDENCE_ID]: {
        id: EVIDENCE_ID,
        paperId: PAPER_ID,
        pageNumber: 2,
        quote: "Observed experimental improvement of 24%.",
        claim: "Peningkatan eksperimen sebesar 24%.",
        verificationStatus: "PENDING",
      },
    });

    expect(screen.queryByText(/Bukti Terverifikasi/)).not.toBeInTheDocument();
  });
});
