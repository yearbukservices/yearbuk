import { useMemo, useState, useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { Search, School, GraduationCap, Users, Loader2 } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";

type SchoolRecord = {
  id: string;
  organizationId?: string | null;
  name: string;
  username: string;
  logo?: string | null;
  city?: string;
  state?: string | null;
  educationLevels?: Array<"primary" | "secondary">;
};
type Affiliation = {
  affiliation: {
    id: string;
    organizationId: string;
    relationshipType: "student" | "alumni";
    educationLevel?: string | null;
    admissionYear?: number | null;
    graduationYear?: number | null;
    expectedGraduationYear?: number | null;
    didNotGraduate?: boolean;
    status: string;
  };
  organization: { id: string; name: string; slug: string };
};
type AlumniMember = {
  id: string;
  username: string;
  fullName: string;
  profileImage?: string | null;
  educationLevel?: string | null;
  admissionYear?: number | null;
  graduationYear?: number | null;
};

function readOrganizationsProgress(key?: string): Record<string, any> { if (!key) return {}; try { return JSON.parse(sessionStorage.getItem(key) || "{}"); } catch { return {}; } }

export default function SchoolsAndCommunitiesPage({ persistenceKey }: { persistenceKey?: string } = {}) {
  const { user } = useAuth();
  const [schoolSearch, setSchoolSearch] = useState(() => readOrganizationsProgress(persistenceKey).schoolSearch || "");
  const [selectedSchool, setSelectedSchool] = useState<SchoolRecord | null>(() => readOrganizationsProgress(persistenceKey).selectedSchool || null);
  const [alumniSearch, setAlumniSearch] = useState(() => readOrganizationsProgress(persistenceKey).alumniSearch || "");
  const [admissionYearFilter, setAdmissionYearFilter] = useState(() => readOrganizationsProgress(persistenceKey).admissionYearFilter || "");
  const [graduationYearFilter, setGraduationYearFilter] = useState(() => readOrganizationsProgress(persistenceKey).graduationYearFilter || "");
  const [didNotGraduateOnly, setDidNotGraduateOnly] = useState(() => readOrganizationsProgress(persistenceKey).didNotGraduateOnly || false);

  useEffect(() => { if (!persistenceKey) return; try { sessionStorage.setItem(persistenceKey, JSON.stringify({ schoolSearch, selectedSchool, alumniSearch, admissionYearFilter, graduationYearFilter, didNotGraduateOnly })); } catch {} }, [persistenceKey, schoolSearch, selectedSchool, alumniSearch, admissionYearFilter, graduationYearFilter, didNotGraduateOnly]);

  const { data: schools = [], isLoading: schoolsLoading } = useQuery<SchoolRecord[]>({
    queryKey: ["/api/schools"],
  });
  const { data: affiliationData = { affiliations: [] }, isLoading: affiliationsLoading } =
    useQuery<{ affiliations: Affiliation[] }>({
      queryKey: ["/api/me/affiliations"],
      enabled: !!user,
    });
  const { data: alumniData = { alumni: [] }, isLoading: alumniLoading } =
    useQuery<{ alumni: AlumniMember[] }>({
      queryKey: ["/api/schools", selectedSchool?.id, "alumni"],
      enabled: !!selectedSchool,
      queryFn: async () => {
        const response = await fetch(`/api/schools/${selectedSchool!.id}/alumni`, {
          headers: { Authorization: `Bearer ${user?.id || ""}` },
        });
        if (!response.ok) throw new Error("Could not load this school's alumni list");
        return response.json();
      },
    });

  // Normalize API payloads before array operations. Older or malformed responses
  // may return an object/null where this page expects a list.
  const schoolRecords = Array.isArray(schools) ? schools : [];
  const affiliationRecords = Array.isArray(affiliationData?.affiliations)
    ? affiliationData.affiliations
    : [];
  const alumniRecords = Array.isArray(alumniData?.alumni) ? alumniData.alumni : [];

  const activeAffiliations = affiliationRecords.filter(
    ({ affiliation }) => affiliation?.status === "active"
  );
  const affiliationBadges = activeAffiliations.map(({ affiliation, organization }) => {
    const school = schoolRecords.find((item) =>
      item.organizationId === organization.id || item.name.toLowerCase() === organization.name.toLowerCase()
    );
    const isStudent = affiliation.relationshipType === "student";
    const endYear = isStudent
      ? affiliation.expectedGraduationYear
      : (affiliation.didNotGraduate ? null : affiliation.graduationYear);
    return {
      id: affiliation.id,
      schoolName: school?.name || organization.name,
      schoolLogo: school?.logo || null,
      schoolUsername: school?.username || organization.slug,
      educationLevel: affiliation.educationLevel === "primary" ? "Primary" : "Secondary",
      relationship: isStudent ? "Current student" : "Alumnus",
      years: `${affiliation.admissionYear ?? ""} – ${endYear ?? ""}`,
    };
  });

  // Alumni search is limited to schools where this user has an active,
  // school-approved affiliation. "active" is the accepted/verified state.
  const affiliatedOrganizationIds = new Set(
    activeAffiliations.map(({ affiliation }) => affiliation.organizationId)
  );
  const affiliatedSchools = schoolRecords.filter((school) =>
    Boolean(school.organizationId && affiliatedOrganizationIds.has(school.organizationId)) ||
    activeAffiliations.some(({ organization }) =>
      organization.name.trim().toLowerCase() === school.name.trim().toLowerCase()
    )
  );

  const matchingSchools = useMemo(() => {
    const q = schoolSearch.trim().toLowerCase();
    if (!q) return affiliatedSchools.slice(0, 12);
    return affiliatedSchools.filter((school) =>
      school.name.toLowerCase().includes(q) ||
      school.username.toLowerCase().includes(q) ||
      [school.city, school.state].some((value) => value?.toLowerCase().includes(q))
    ).slice(0, 20);
  }, [affiliatedSchools, schoolSearch]);

  const matchingAlumni = useMemo(() => {
    const q = alumniSearch.trim().toLowerCase();
    return alumniRecords.filter((person) => {
      const matchesSearch = !q ||
        person.fullName.toLowerCase().includes(q) ||
        person.username.toLowerCase().includes(q);
      const matchesAdmissionYear = !admissionYearFilter ||
        String(person.admissionYear ?? "") === admissionYearFilter;
      const matchesGraduationYear = didNotGraduateOnly
        ? person.graduationYear == null
        : (!graduationYearFilter || String(person.graduationYear ?? "") === graduationYearFilter);
      return matchesSearch && matchesAdmissionYear && matchesGraduationYear;
    });
  }, [alumniRecords, alumniSearch, admissionYearFilter, graduationYearFilter, didNotGraduateOnly]);

  const admissionYears = useMemo(() =>
    [...new Set(alumniRecords.map((person) => person.admissionYear).filter((year): year is number => year != null))]
      .sort((a, b) => b - a),
  [alumniData.alumni]);
  const graduationYears = useMemo(() =>
    [...new Set(alumniRecords.map((person) => person.graduationYear).filter((year): year is number => year != null))]
      .sort((a, b) => b - a),
  [alumniData.alumni]);

  const imageUrl = (logo?: string | null) => {
    if (!logo) return null;
    return logo.startsWith("http") || logo.startsWith("/") ? logo : `/${logo}`;
  };

  return (
    <div className="mx-auto w-full max-w-6xl space-y-8 px-4 py-6 sm:px-6">
      <header className="rounded-xl border border-white/15 bg-slate-950/40 p-6 text-white shadow-none">
        <p className="text-sm font-medium uppercase tracking-wider text-blue-200">Your school connections</p>
        <h1 className="mt-1 text-2xl font-bold sm:text-3xl">Schools and Communities</h1>
        <p className="mt-3 max-w-3xl text-sm leading-6 text-blue-100">
          View your school affiliations and discover alumni from schools you know.
        </p>
      </header>

      <section className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 className="text-xl font-semibold text-white">Your school affiliations</h2>
            <p className="text-sm text-blue-100">Each school and education level appears as its own badge.</p>
          </div>
          <span className="rounded-full border border-white/20 bg-white/10 px-3 py-1 text-sm text-white">
            {activeAffiliations.length} {activeAffiliations.length === 1 ? "affiliation" : "affiliations"}
          </span>
        </div>
        {affiliationsLoading || schoolsLoading ? (
          <div className="flex items-center gap-2 py-8 text-blue-100"><Loader2 className="h-5 w-5 animate-spin" />Loading your affiliations…</div>
        ) : affiliationBadges.length === 0 ? (
          <div className="rounded-xl border border-white/15 bg-slate-950/35 p-6 text-sm text-blue-100">
            You don't have any approved school affiliations yet.
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            {affiliationBadges.map((badge) => (
              <a key={badge.id} href={`/${badge.schoolUsername}`} className="flex items-center gap-3 rounded-xl border border-white/15 bg-slate-950/40 p-4 text-white shadow-lg transition hover:bg-white/10">
                {imageUrl(badge.schoolLogo) ? (
                  <img src={imageUrl(badge.schoolLogo)!} alt="" className="h-12 w-12 shrink-0 rounded-full border border-white/20 object-cover" />
                ) : (
                  <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-white/20 bg-white/10"><School className="h-6 w-6 text-blue-200" /></div>
                )}
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold">{badge.schoolName}</p>
                  <p className="text-xs text-blue-200">{badge.educationLevel} · {badge.relationship}</p>
                  <p className="mt-1 text-sm">{badge.years}</p>
                </div>
              </a>
            ))}
          </div>
        )}
      </section>

      <section className="space-y-4 rounded-2xl border border-white/15 bg-slate-950/40 p-5 text-white shadow-lg">
        <div>
          <h2 className="text-xl font-semibold">Find a school's alumni</h2>
          <p className="mt-1 text-sm text-slate-300">Search for a school, then search its approved alumni list by name or username.</p>
        </div>
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
          <input value={schoolSearch} onChange={(event) => setSchoolSearch(event.target.value)} placeholder="Search schools by name or location…" className="w-full rounded-lg border border-white/15 bg-white/10 py-2.5 pl-9 pr-3 text-sm text-white placeholder:text-slate-400" />
        </div>
        {!selectedSchool && (
          <div className="grid gap-2 sm:grid-cols-2">
            {matchingSchools.map((school) => (
              <button key={school.id} type="button" onClick={() => { setSelectedSchool(school); setAlumniSearch(""); setAdmissionYearFilter(""); setGraduationYearFilter(""); setDidNotGraduateOnly(false); }} className="flex items-center gap-3 rounded-xl border border-white/15 bg-slate-950/40 p-4 text-left text-white shadow-lg transition hover:bg-white/10">
                {imageUrl(school.logo) ? <img src={imageUrl(school.logo)!} alt="" className="h-12 w-12 shrink-0 rounded-full border border-white/20 object-cover" /> : <School className="h-8 w-8 text-blue-200" />}
                <span className="min-w-0"><span className="block truncate text-sm font-medium">{school.name}</span><span className="block truncate text-xs text-blue-200">{[school.city, school.state].filter(Boolean).join(", ")}</span></span>
              </button>
            ))}
            {!schoolsLoading && matchingSchools.length === 0 && <p className="text-sm text-slate-400">No approved schools match that search.</p>}
          </div>
        )}
        {selectedSchool && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-white/10 bg-white/5 p-3">
              <div className="flex items-center gap-3">
                {imageUrl(selectedSchool.logo) ? <img src={imageUrl(selectedSchool.logo)!} alt="" className="h-10 w-10 rounded-full object-cover" /> : <School className="h-8 w-8 text-blue-200" />}
                <div><p className="font-semibold">{selectedSchool.name}</p><p className="text-xs text-slate-400">Alumni directory</p></div>
              </div>
              <button type="button" onClick={() => { setSelectedSchool(null); setAlumniSearch(""); setAdmissionYearFilter(""); setGraduationYearFilter(""); setDidNotGraduateOnly(false); }} className="text-sm text-blue-200 underline">Choose another school</button>
            </div>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
              <input value={alumniSearch} onChange={(event) => setAlumniSearch(event.target.value)} placeholder="Search alumni by name or username…" className="w-full rounded-lg border border-white/15 bg-white/10 py-2.5 pl-9 pr-3 text-sm text-white placeholder:text-slate-400" />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="space-y-1 text-sm">
                <span className="text-slate-300">Admission Year</span>
                <select value={admissionYearFilter} onChange={(event) => setAdmissionYearFilter(event.target.value)} className="w-full rounded-lg border border-white/15 bg-slate-900 px-3 py-2.5 text-white">
                  <option value="">All admission years</option>
                  {admissionYears.map((year) => <option key={year} value={String(year)}>{year}</option>)}
                </select>
              </label>
              <label className="space-y-1 text-sm">
                <span className="text-slate-300">Graduation Year</span>
                <select value={graduationYearFilter} onChange={(event) => setGraduationYearFilter(event.target.value)} disabled={didNotGraduateOnly} className="w-full rounded-lg border border-white/15 bg-slate-900 px-3 py-2.5 text-white disabled:cursor-not-allowed disabled:opacity-50">
                  <option value="">All graduation years</option>
                  {graduationYears.map((year) => <option key={year} value={String(year)}>{year}</option>)}
                </select>
              </label>
              <label className="flex items-center gap-2 text-sm text-slate-200 sm:col-span-2">
                <input type="checkbox" checked={didNotGraduateOnly} onChange={(event) => { setDidNotGraduateOnly(event.target.checked); if (event.target.checked) setGraduationYearFilter(""); }} className="h-4 w-4 rounded border-white/30 bg-slate-900 text-blue-500 focus:ring-blue-500" />
                Did not graduate
              </label>
            </div>
            {alumniLoading ? <div className="flex items-center gap-2 py-6 text-slate-300"><Loader2 className="h-5 w-5 animate-spin" />Loading alumni…</div> : matchingAlumni.length === 0 ? (
              <p className="py-5 text-sm text-slate-400">No alumni found for this school{alumniSearch ? " matching your search" : ""}.</p>
            ) : (
              <div className="grid gap-2 sm:grid-cols-2">
                {matchingAlumni.map((person) => (
                  <a key={person.id} href={`/${person.username}`} className="flex items-center gap-3 rounded-lg border border-white/10 bg-white/5 p-3 hover:bg-white/10">
                    {person.profileImage ? <img src={person.profileImage} alt="" className="h-10 w-10 rounded-full object-cover" /> : <div className="flex h-10 w-10 items-center justify-center rounded-full bg-white/10"><Users className="h-5 w-5 text-blue-200" /></div>}
                    <span className="min-w-0"><span className="block truncate text-sm font-medium">{person.fullName}</span><span className="block truncate text-xs text-slate-400">@{person.username}</span></span>
                    <GraduationCap className="ml-auto h-4 w-4 shrink-0 text-blue-200" />
                  </a>
                ))}
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
