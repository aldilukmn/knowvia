export interface UnpaywallLocation {
  url?: string | null;
  url_for_pdf?: string | null;
  url_for_landing_page?: string | null;
  license?: string | null;
}

export interface UnpaywallAuthor {
  given?: string | null;
  family?: string | null;
  ORCID?: string | null;
  is_corresponding?: boolean | null;
}

export interface UnpaywallWork {
  doi?: string | null;
  title?: string | null;
  year?: number | null;
  published_date?: string | null;
  publisher?: string | null;
  journal_name?: string | null;
  is_oa?: boolean | null;
  oa_status?: string | null;
  best_oa_location?: UnpaywallLocation | null;
  z_authors?: UnpaywallAuthor[] | null;
}
