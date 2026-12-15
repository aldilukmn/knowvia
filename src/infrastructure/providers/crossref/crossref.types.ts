export interface CrossrefDateParts {
  "date-parts"?: number[][] | null;
}

export interface CrossrefAffiliation {
  name?: string | null;
}

export interface CrossrefAuthor {
  given?: string | null;
  family?: string | null;
  name?: string | null;
  ORCID?: string | null;
  affiliation?: CrossrefAffiliation[] | null;
}

export interface CrossrefLicense {
  URL?: string | null;
}

export interface CrossrefWork {
  DOI?: string | null;
  title?: string[] | null;
  subtitle?: string[] | null;
  abstract?: string | null;
  publisher?: string | null;
  "container-title"?: string[] | null;
  volume?: string | null;
  issue?: string | null;
  page?: string | null;
  type?: string | null;
  language?: string | null;
  "is-referenced-by-count"?: number | null;
  issued?: CrossrefDateParts | null;
  "published-print"?: CrossrefDateParts | null;
  "published-online"?: CrossrefDateParts | null;
  author?: CrossrefAuthor[] | null;
  URL?: string | null;
  license?: CrossrefLicense[] | null;
}

export interface CrossrefWorkEnvelope {
  status?: string | null;
  message?: CrossrefWork | null;
}
