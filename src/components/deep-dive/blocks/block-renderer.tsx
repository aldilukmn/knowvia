"use client";

import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Info,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { Separator } from "@/components/ui/separator";
import {
  Table,
  TableBody,
  TableCell,
  TableCaption,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  ContentDocumentV1Schema,
  type ContentBlock,
  type ContentDocumentV1,
} from "@/lib/content/content-blocks.schema";
import type {
  PublicReferencedEvidence,
  PublicReferencedPaper,
} from "@/lib/deep-dive/types";
import { cn } from "@/lib/utils";
import { EvidencePopover } from "../evidence-popover";
import { ChartBlock } from "./chart-block";
import { ImageBlock } from "./image-block";
import { MathBlock } from "./math-block";
import { SafeMarkdown } from "./safe-markdown";

interface BlockRendererProps {
  document: ContentDocumentV1 | unknown;
  referencedPapers: Record<string, PublicReferencedPaper>;
  referencedEvidence: Record<string, PublicReferencedEvidence>;
  resolvedImages?: Record<string, string | null>;
}

function CalloutBlockView({
  variant,
  title,
  text,
  defaultLabel,
}: {
  variant: "info" | "warning" | "limitation" | "finding";
  title?: string;
  text: string;
  defaultLabel: string;
}) {
  const styleMap = {
    info: {
      container: "border-info-border border-l-info bg-info-soft",
      iconColor: "text-info",
      Icon: Info,
    },
    warning: {
      container: "border-warning-border border-l-warning bg-warning-soft",
      iconColor: "text-warning",
      Icon: AlertTriangle,
    },
    limitation: {
      container: "border-warning-border border-l-warning bg-warning-soft",
      iconColor: "text-warning",
      Icon: AlertCircle,
    },
    finding: {
      container: "border-published-border border-l-published bg-published-soft",
      iconColor: "text-published",
      Icon: CheckCircle2,
    },
  } as const;

  const { container, iconColor, Icon } = styleMap[variant];

  return (
    <aside
      aria-label={title || defaultLabel}
      className={cn(
        "rounded-lg border border-l-4 p-4 sm:p-5",
        container,
      )}
    >
      <div className="mb-1.5 flex items-center gap-2">
        <Icon className={cn("h-4 w-4 shrink-0", iconColor)} aria-hidden="true" />
        <p className={cn("text-sm font-semibold", iconColor)}>
          {title || defaultLabel}
        </p>
      </div>
      <div className="text-[15px] leading-[1.65] text-foreground">
        <SafeMarkdown
          content={text}
          className="text-[15px] leading-[1.65] text-foreground [&:not(:last-child)]:mb-2"
        />
      </div>
    </aside>
  );
}

export function BlockRenderer({
  document,
  referencedPapers,
  referencedEvidence,
  resolvedImages = {},
}: BlockRendererProps) {
  const t = useTranslations("deepDive.blocks");

  const parsed = ContentDocumentV1Schema.safeParse(document);
  if (!parsed.success) {
    // Preserve graceful tolerance for unknown blocks inside an otherwise structured v1 object
    const maybeBlocks =
      document &&
      typeof document === "object" &&
      "version" in document &&
      (document as { version?: unknown }).version === 1 &&
      "blocks" in document &&
      Array.isArray((document as { blocks?: unknown }).blocks)
        ? ((document as { blocks: unknown[] }).blocks as unknown[])
        : null;

    if (!maybeBlocks) {
      return (
        <div
          role="alert"
          className="rounded-lg border border-warning-border bg-warning-soft p-4 text-sm text-warning"
        >
          {t("invalidDocument")}
        </div>
      );
    }

    return (
      <div className="space-y-4">
        {maybeBlocks.map((rawBlock, index) => {
          const singleParse = ContentDocumentV1Schema.safeParse({
            version: 1,
            blocks: [rawBlock],
          });
          if (!singleParse.success || !singleParse.data.blocks[0]) {
            return (
              <div
                key={`unsupported-${index}`}
                className="rounded-md border border-border bg-muted px-3.5 py-2.5 text-caption text-muted-foreground"
              >
                {t("unsupportedBlock")}
              </div>
            );
          }
          return (
            <SingleBlock
              key={singleParse.data.blocks[0].id}
              block={singleParse.data.blocks[0]}
              referencedPapers={referencedPapers}
              referencedEvidence={referencedEvidence}
              resolvedImages={resolvedImages}
            />
          );
        })}
      </div>
    );
  }

  if (parsed.data.blocks.length === 0) {
    return null;
  }

  return (
    <div className="space-y-4">
      {parsed.data.blocks.map((block) => (
        <SingleBlock
          key={block.id}
          block={block}
          referencedPapers={referencedPapers}
          referencedEvidence={referencedEvidence}
          resolvedImages={resolvedImages}
        />
      ))}
    </div>
  );
}

function SingleBlock({
  block,
  referencedPapers,
  referencedEvidence,
  resolvedImages,
}: {
  block: ContentBlock;
  referencedPapers: Record<string, PublicReferencedPaper>;
  referencedEvidence: Record<string, PublicReferencedEvidence>;
  resolvedImages: Record<string, string | null>;
}) {
  const t = useTranslations("deepDive.blocks");

  switch (block.type) {
    case "heading": {
      if (block.data.level === 2) {
        return (
          <h2
            id={block.id}
            className="text-h2 mt-8 mb-3 scroll-mt-24 text-foreground"
          >
            {block.data.text}
          </h2>
        );
      }
      if (block.data.level === 3) {
        return (
          <h3
            id={block.id}
            className="text-h3 mt-6 mb-2 scroll-mt-24 text-foreground"
          >
            {block.data.text}
          </h3>
        );
      }
      return (
        <h4
          id={block.id}
          className="text-h4 mt-5 mb-2 scroll-mt-24 text-foreground"
        >
          {block.data.text}
        </h4>
      );
    }

    case "paragraph":
      return <SafeMarkdown content={block.data.text} />;

    case "image":
      return (
        <ImageBlock
          storageKey={block.data.storageKey}
          resolvedUrl={resolvedImages[block.data.storageKey] ?? null}
          alt={block.data.alt}
          width={block.data.width}
          height={block.data.height}
          unavailableLabel={t("imageUnavailable")}
        />
      );

    case "image_caption":
      return (
        <p className="text-caption -mt-2 text-muted-foreground">
          <span>{block.data.text}</span>
          {block.data.credit ? (
            <span className="text-fg-tertiary"> · {block.data.credit}</span>
          ) : null}
        </p>
      );

    case "table":
      return (
        <Table>
          {block.data.caption ? (
            <TableCaption>{block.data.caption}</TableCaption>
          ) : null}
          <TableHeader>
            <TableRow>
              {block.data.headers.map((header, idx) => (
                <TableHead key={`${block.id}-h-${idx}`}>{header}</TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {block.data.rows.map((row, rowIdx) => (
              <TableRow key={`${block.id}-r-${rowIdx}`}>
                {row.map((cell, cellIdx) => (
                  <TableCell key={`${block.id}-r-${rowIdx}-c-${cellIdx}`}>
                    {cell}
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      );

    case "chart":
      return (
        <ChartBlock data={block.data} invalidMessage={t("invalidChart")} />
      );

    case "blockquote":
      return (
        <blockquote className="border-l-[3px] border-border-strong pl-4 text-base leading-[1.65] text-muted-foreground">
          <SafeMarkdown
            content={block.data.text}
            className="text-base leading-[1.65] text-muted-foreground [&:not(:last-child)]:mb-2"
          />
          {block.data.attribution ? (
            <footer className="text-caption mt-2 font-medium text-fg-tertiary">
              — {block.data.attribution}
            </footer>
          ) : null}
        </blockquote>
      );

    case "citation":
      return (
        <EvidencePopover
          block={block}
          referencedPapers={referencedPapers}
          referencedEvidence={referencedEvidence}
        />
      );

    case "callout":
      return (
        <CalloutBlockView
          variant={block.data.variant}
          title={block.data.title}
          text={block.data.text}
          defaultLabel={t(`callouts.${block.data.variant}`)}
        />
      );

    case "math":
      return (
        <MathBlock
          latex={block.data.latex}
          displayMode={block.data.displayMode}
        />
      );

    case "list": {
      const ListTag = block.data.style === "ordered" ? "ol" : "ul";
      return (
        <ListTag
          className={cn(
            "space-y-2 pl-6 text-base leading-[1.7] text-foreground md:text-[17px]",
            block.data.style === "ordered" ? "list-decimal" : "list-disc",
          )}
        >
          {block.data.items.map((item, idx) => (
            <li key={`${block.id}-li-${idx}`}>
              <SafeMarkdown content={item} inline={true} />
            </li>
          ))}
        </ListTag>
      );
    }

    case "divider":
      return <Separator className="my-6" />;
  }
}
