import { enforcePublicReadRateLimit } from "@/lib/api/rate-limit";
import { apiSuccess } from "@/lib/api/response";
import { withApiHandler } from "@/lib/api/with-api-handler";
import {
  parseUnifiedSearchParams,
  searchUnifiedPapers,
} from "@/lib/research/search";

export const dynamic = "force-dynamic";

export const GET = withApiHandler(async (req, { requestId }) => {
  await enforcePublicReadRateLimit(req, "papers:search", 60);

  const searchParamsObj: Record<string, string | undefined> = {};
  req.nextUrl.searchParams.forEach((value, key) => {
    searchParamsObj[key] = value;
  });

  const parsedQuery = parseUnifiedSearchParams(searchParamsObj);
  const result = await searchUnifiedPapers(parsedQuery);

  return apiSuccess(result, {
    requestId,
    status: 200,
    headers: {
      "Cache-Control": "no-store",
    },
  });
});
