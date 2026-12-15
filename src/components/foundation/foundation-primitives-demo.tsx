"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

export function FoundationPrimitivesDemo() {
  const t = useTranslations("foundation");
  const [openAccessOnly, setOpenAccessOnly] = useState(true);
  const [includeNotes, setIncludeNotes] = useState(false);

  return (
    <Tabs defaultValue="controls" className="w-full">
      <TabsList>
        <TabsTrigger value="controls">{t("primitivesTabs.controls")}</TabsTrigger>
        <TabsTrigger value="feedback">{t("primitivesTabs.feedback")}</TabsTrigger>
      </TabsList>

      <TabsContent value="controls" className="space-y-5 pt-2">
        <div className="space-y-2">
          <Label htmlFor="foundation-sample-input">
            {t("sampleInputLabel")}
          </Label>
          <Input
            id="foundation-sample-input"
            placeholder={t("sampleInputPlaceholder")}
          />
        </div>

        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <Switch
              id="foundation-sample-switch"
              checked={openAccessOnly}
              onCheckedChange={setOpenAccessOnly}
            />
            <Label htmlFor="foundation-sample-switch">
              {t("sampleSwitchLabel")}
            </Label>
          </div>

          <div className="flex items-center gap-2.5">
            <Checkbox
              id="foundation-sample-checkbox"
              checked={includeNotes}
              onCheckedChange={(checked) => setIncludeNotes(checked === true)}
            />
            <Label htmlFor="foundation-sample-checkbox">
              {t("sampleCheckboxLabel")}
            </Label>
          </div>
        </div>

        <div className="flex flex-wrap gap-2.5 pt-1">
          <Button type="button" variant="default">
            {t("heroPrimaryCta")}
          </Button>
          <Button type="button" variant="outline">
            {t("depths.detailed")}
          </Button>
          <Button type="button" variant="secondary">
            {t("depths.simple")}
          </Button>
        </div>
      </TabsContent>

      <TabsContent value="feedback" className="space-y-4 pt-2">
        <div className="space-y-2">
          <Skeleton className="h-5 w-48" />
          <Skeleton className="h-4 w-full max-w-md" />
          <Skeleton className="h-4 w-5/6 max-w-sm" />
        </div>
        <p className="text-body-sm text-muted-foreground">{t("statusNote")}</p>
      </TabsContent>
    </Tabs>
  );
}
