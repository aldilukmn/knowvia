import { ArrowLeft, FileSearch } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { PageContainer, PageSection } from "@/components/layout/container";
import { PublicShell } from "@/components/layout/public-shell";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Link } from "@/i18n/navigation";
import { getHeaderSessionUser } from "@/lib/auth/session";

export default async function DeepDiveNotFoundPage() {
  const [t, sessionUser] = await Promise.all([
    getTranslations("deepDive.notFound"),
    getHeaderSessionUser(),
  ]);

  return (
    <PublicShell user={sessionUser}>
      <PageContainer size="reading">
        <PageSection className="py-14">
          <Card>
            <CardContent className="flex flex-col items-center p-8 text-center">
              <FileSearch
                className="mb-4 h-8 w-8 text-fg-tertiary"
                aria-hidden="true"
              />
              <h1 className="text-h2 text-foreground">{t("title")}</h1>
              <p className="text-body-sm mt-2 max-w-md text-muted-foreground">
                {t("description")}
              </p>
              <Button asChild variant="default" className="mt-6">
                <Link href="/">
                  <ArrowLeft aria-hidden="true" />
                  <span>{t("backToExplore")}</span>
                </Link>
              </Button>
            </CardContent>
          </Card>
        </PageSection>
      </PageContainer>
    </PublicShell>
  );
}
