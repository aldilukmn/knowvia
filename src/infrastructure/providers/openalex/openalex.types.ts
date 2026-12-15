export interface OpenAlexIds {
  openalex?: string | null;
  doi?: string | null;
  pmid?: string | null;
  pmcid?: string | null;
}

export interface OpenAlexSource {
  id?: string | null;
  display_name?: string | null;
  host_organization_name?: string | null;
  type?: string | null;
}

export interface OpenAlexLocation {
  is_oa?: boolean | null;
  landing_page_url?: string | null;
  pdf_url?: string | null;
  license?: string | null;
  source?: OpenAlexSource | null;
}

export interface OpenAlexOpenAccess {
  is_oa?: boolean | null;
  oa_status?: string | null;
  oa_url?: string | null;
}

export interface OpenAlexInstitution {
  id?: string | null;
  display_name?: string | null;
}

export interface OpenAlexAuthorRef {
  id?: string | null;
  display_name?: string | null;
  orcid?: string | null;
}

export interface OpenAlexAuthorship {
  author_position?: string | null;
  is_corresponding?: boolean | null;
  raw_author_name?: string | null;
  author?: OpenAlexAuthorRef | null;
  institutions?: OpenAlexInstitution[] | null;
  raw_affiliation_strings?: string[] | null;
}

export interface OpenAlexBiblio {
  volume?: string | null;
  issue?: string | null;
  first_page?: string | null;
  last_page?: string | null;
}

export interface OpenAlexWork {
  id?: string | null;
  ids?: OpenAlexIds | null;
  doi?: string | null;
  title?: string | null;
  display_name?: string | null;
  abstract_inverted_index?: Record<string, number[]> | null;
  publication_year?: number | null;
  publication_date?: string | null;
  updated_date?: string | null;
  type?: string | null;
  language?: string | null;
  cited_by_count?: number | null;
  biblio?: OpenAlexBiblio | null;
  open_access?: OpenAlexOpenAccess | null;
  primary_location?: OpenAlexLocation | null;
  best_oa_location?: OpenAlexLocation | null;
  authorships?: OpenAlexAuthorship[] | null;
}

export interface OpenAlexSearchMeta {
  count?: number | null;
  page?: number | null;
  per_page?: number | null;
}

export interface OpenAlexSearchResponse {
  meta?: OpenAlexSearchMeta | null;
  results?: unknown;
}
