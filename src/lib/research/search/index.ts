export {
  findReconciliationCandidatesForExternalItems,
  searchInternalPapers,
  toIdentityCandidateFromInternalRow,
  type InternalPaperSearchDb,
  type InternalPaperSearchResult,
  type InternalSearchPaperRow,
} from "./internal-search.repository";
export {
  reconcileUnifiedSearchResults,
  type ReconcileSearchResultsInput,
  type ReconcileSearchResultsOutput,
} from "./reconciliation";
export {
  searchUnifiedPapers,
  type FederatedSearchDeps,
} from "./federated-search.service";
export {
  SEARCH_OPEN_ACCESS_FILTER,
  SearchIdentityStatusSchema,
  SearchSourceStatusSchema,
  UnifiedPaperSearchQuerySchema,
  UnifiedSearchAuthorSchema,
  UnifiedSearchResultItemSchema,
  parseUnifiedSearchParams,
  type ParsedUnifiedPaperSearchQuery,
  type SearchIdentityStatus,
  type SearchOpenAccessFilter,
  type SearchSourceStatus,
  type UnifiedPaperSearchPagination,
  type UnifiedPaperSearchQueryInput,
  type UnifiedPaperSearchResponse,
  type UnifiedSearchAuthor,
  type UnifiedSearchResultItem,
  type UnifiedSearchSourceDiagnostics,
} from "./search.types";
