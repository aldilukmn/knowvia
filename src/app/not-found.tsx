import Link from "next/link";
import { siteConfig } from "@/config/site";

export default function RootNotFoundPage() {
  return (
    <main className="mx-auto flex min-h-screen max-w-xl flex-col items-center justify-center px-6 py-16 text-center">
      <p className="text-eyebrow text-primary">{siteConfig.name}</p>
      <h1 className="text-h1 mt-3 text-foreground">404 — Halaman Tidak Ditemukan</h1>
      <p className="text-body-sm mt-2 text-muted-foreground">
        Halaman yang Anda cari tidak tersedia atau telah dipindahkan. / The requested page could not be found.
      </p>
      <div className="mt-6 flex flex-wrap justify-center gap-3">
        <Link
          href="/id"
          className="inline-flex min-h-10 items-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary-hover"
        >
          Beranda (ID)
        </Link>
        <Link
          href="/en"
          className="inline-flex min-h-10 items-center rounded-md border border-border-control bg-surface-elevated px-4 text-sm font-medium text-foreground hover:bg-muted"
        >
          Home (EN)
        </Link>
      </div>
    </main>
  );
}
