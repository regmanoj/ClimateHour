export interface SourceInfo {
  dataset: string;
  version?: string;
  doi?: string;
  url: string;
  licence: string;
  dateAccessed: string;
}

export interface CarbonBudgetSource {
  label: string;
  asOf: string;
  byLikelihoodGt: Record<"50" | "67" | "83", number>;
  note: string;
}

export interface Indicators {
  asOf: string;
  carbonBudgets: Record<string, CarbonBudgetSource>;
  emissionsGtCo2PerYear: {
    fossilAndCement: number;
    landUse: number;
    total: number;
    year: number;
    status: string;
    note: string;
  };
  temperatures: {
    monthly: { label: string; vs1850_1900: number; vs1991_2020?: number; baseline: string };
    last12Months: { label: string; vs1850_1900: number; baseline: string };
    humanInduced: { label: string; value: number; baseline: string; note: string };
    dailyPreliminary: { label: string; value: number; baseline: string; status: string; note: string };
  };
  co2LatestPpm: { value: number; label: string; status: string };
  co2Forecast2026Ppm: { value: number; label: string; status: string };
  co2MonthlySeries: { year: number; month: number | null; ppm: number }[];
  seaLevel: { mmAbove1993: number; label: string; rateMmPerYear: number; rise2025Mm: number; note: string };
  warmingOutlook2100: { currentPoliciesC: number; previousC: number; label: string };
  warmingStripes: {
    series: { year: number; anomC: number }[];
    baseline: string;
    status: string;
  };
  worldEmissionsPerCapita: number | null;
  pipelineAccessedAt: string;
  sources: Record<string, SourceInfo>;
}

export interface Country {
  iso3: string;
  name: string;
  ndgainScore?: number;
  ndgainRank?: number;
  ndgainYear?: number;
  ndgainVulnerability?: number;
  ndgainSensitivity?: number;
  ndgainExposure?: number;
  ndgainReadiness?: number;
  criRank2025?: number;
  criRank1996_2025?: number;
  criEdition?: string;
  emissionsPerCapita?: number;
  emissionsYear?: number;
  population?: number;
  informRisk?: number;
  informHazardExposure?: number;
  note?: string;
  centroidLat: number;
  heatShareByLevel: Record<string, number>;
  rainChangeByLevel: Record<string, number>;
  seaLevelCmByLevel: Record<string, number>;
}

export interface DotsData {
  lat: number[];
  lon: number[];
  c: number[];
  iso: string[];
  mat: number[];
  count: number;
}

export interface Manifest {
  generatedAt: string;
  datasets: { id: string; dataset: string; status: string; accessedAt: string; url?: string; note?: string }[];
  files: Record<string, { sha256: string; bytes: number }>;
  validation: { passed: boolean; retractionChecks: { source: string; doi: string; checked: boolean }[] };
  unmatchedCountries: string[];
  notes: string[];
}
