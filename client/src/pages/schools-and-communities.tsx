import { useMemo, useState, useEffect } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Search, School, GraduationCap, Users, Loader2, CheckCircle, XCircle, Trash2 } from "lucide-react";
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
type AffiliationInvitation = { invitation: { id: string; status: string; relationshipType: "student" | "alumni"; admissionYear?: number | null; graduationYear?: number | null; expectedGraduationYear?: number | null }; organization: { id: string; name: string; logo?: string | null } };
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
  expectedGraduationYear?: number | null;
  didNotGraduate?: boolean;
};

function readOrganizationsProgress(key?: string): Record<string, any> { if (!key) return {}; try { return JSON.parse(localStorage.getItem(key) || "{}"); } catch { return {}; } }

export default function SchoolsAndCommunitiesPage({ persistenceKey, isActive = true }: { persistenceKey?: string; isActive?: boolean } = {}) {
  const { user } = useAuth();
  const [schoolSearch, setSchoolSearch] = useState(() => readOrganizationsProgress(persistenceKey).schoolSearch || "");
  const [selectedSchool, setSelectedSchool] = useState<SchoolRecord | null>(() => readOrganizationsProgress(persistenceKey).selectedSchool || null);
  const [directoryType, setDirectoryType] = useState<"alumni" | "student">(() => readOrganizationsProgress(persistenceKey).directoryType === "student" ? "student" : "alumni");
  const [alumniSearch, setAlumniSearch] = useState(() => readOrganizationsProgress(persistenceKey).alumniSearch || "");
  const [admissionYearFilter, setAdmissionYearFilter] = useState(() => readOrganizationsProgress(persistenceKey).admissionYearFilter || "");
  const [graduationYearFilter, setGraduationYearFilter] = useState(() => readOrganizationsProgress(persistenceKey).graduationYearFilter || "");
  const [didNotGraduateOnly, setDidNotGraduateOnly] = useState(() => readOrganizationsProgress(persistenceKey).didNotGraduateOnly || false);

  useEffect(() => { if (!persistenceKey) return; try { localStorage.setItem(persistenceKey, JSON.stringify({ schoolSearch, selectedSchool, directoryType, alumniSearch, admissionYearFilter, graduationYearFilter, didNotGraduateOnly })); } catch {} }, [persistenceKey, schoolSearch, selectedSchool, directoryType, alumniSearch, admissionYearFilter, graduationYearFilter, didNotGraduateOnly]);

  const { data: schools = [], isLoading: schoolsLoading } = useQuery<SchoolRecord[]>({
    queryKey: ["/api/schools"],
    enabled: isActive,
  });
  const { data: affiliationData = { affiliations: [] }, isLoading: affiliationsLoading } =
    useQuery<{ affiliations: Affiliation[] }>({
      queryKey: ["/api/me/affiliations"],
      enabled: !!user && isActive,
    });
  const queryClient = useQueryClient();
  const { data: invitationData = { invitations: [] }, isLoading: invitationsLoading } =
    useQuery<{ invitations: AffiliationInvitation[] }>({
      queryKey: ["/api/me/affiliation-invitations"],
      enabled: !!user && isActive,
      queryFn: async () => {
        const response = await fetch("/api/me/affiliation-invitations", { headers: { Authorization: `Bearer ${user?.id || ""}` } });
        if (!response.ok) throw new Error("Could not load school invitations");
        return response.json();
      },
    });
  const respondToInvitation = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: "approved" | "rejected" }) => {
      const response = await fetch(`/api/me/affiliation-invitations/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${user?.id || ""}` },
        body: JSON.stringify({ status }),
      });
      if (!response.ok) { const result = await response.json().catch(() => ({})); throw new Error(result.message || "Could not respond to invitation"); }
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/me/affiliation-invitations"] });
      queryClient.invalidateQueries({ queryKey: ["/api/me/affiliations"] });
    },
  });
  const removeAffiliation = useMutation({
    mutationFn: async (affiliationId: string) => {
      const response = await fetch(`/api/me/affiliations/${affiliationId}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${user?.id || ""}` },
      });
      if (!response.ok) {
        const result = await response.json().catch(() => ({}));
        throw new Error(result.message || "Could not remove this school affiliation");
      }
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/me/affiliations"] });
    },
  });
  const hasCurrentMemberAccess = Array.isArray(affiliationData?.affiliations) &&
    affiliationData.affiliations.some(({ affiliation, organization }) =>
      affiliation?.status === "active" &&
      affiliation?.relationshipType === "student" &&
      organization?.id === selectedSchool?.organizationId
    );
  const { data: directoryData = { members: [] }, isLoading: directoryLoading } =
    useQuery<{ members: AlumniMember[] }>({
      queryKey: ["/api/schools", selectedSchool?.id, "directory", directoryType],
      enabled: isActive && !!selectedSchool && (directoryType !== "student" || hasCurrentMemberAccess),
      queryFn: async () => {
        const response = await fetch(`/api/schools/${selectedSchool!.id}/alumni?type=${directoryType}`, {
          headers: { Authorization: `Bearer ${user?.id || ""}` },
        });
        if (!response.ok) throw new Error(`Could not load this school's ${directoryType === "student" ? "member" : "alumni"} list`);
        return response.json();
      },
    });

  // Normalize API payloads before array operations. Older or malformed responses
  // may return an object/null where this page expects a list.
  const schoolRecords = Array.isArray(schools) ? schools : [];
  const affiliationRecords = Array.isArray(affiliationData?.affiliations)
    ? affiliationData.affiliations
    : [];
  const alumniRecords = Array.isArray(directoryData?.members) ? directoryData.members : [];

  const activeAffiliations = affiliationRecords.filter(
    ({ affiliation }) => affiliation?.status === "active"
  );

  // A persisted Members selection must not survive a membership ending or
  // being revoked. Fall back to Alumni as soon as current access is absent.
  useEffect(() => {
    if (directoryType === "student" && !hasCurrentMemberAccess) {
      setDirectoryType("alumni");
      setAlumniSearch("");
      setAdmissionYearFilter("");
      setGraduationYearFilter("");
      setDidNotGraduateOnly(false);
    }
  }, [directoryType, hasCurrentMemberAccess]);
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
        : (!graduationYearFilter || String((directoryType === "student" ? person.expectedGraduationYear : person.graduationYear) ?? "") === graduationYearFilter);
      return matchesSearch && matchesAdmissionYear && matchesGraduationYear;
    });
  }, [alumniRecords, alumniSearch, admissionYearFilter, graduationYearFilter, didNotGraduateOnly, directoryType]);

  const admissionYears = useMemo(() =>
    [...new Set(alumniRecords.map((person) => person.admissionYear).filter((year): year is number => year != null))]
      .sort((a, b) => b - a),
  [alumniRecords]);
  const graduationYears = useMemo(() =>
    [...new Set(alumniRecords.map((person) => directoryType === "student" ? person.expectedGraduationYear : person.graduationYear).filter((year): year is number => year != null))]
      .sort((a, b) => b - a),
  [alumniRecords, directoryType]);

  const imageUrl = (logo?: string | null) => {
    if (!logo) return null;
    return logo.startsWith("http") || logo.startsWith("/") ? logo : `/${logo}`;
  };

  return (
    <div className="mx-auto w-full max-w-6xl space-y-8 px-4 py-6 sm:px-6">
      <header className="rounded-xl border border-white/15 bg-slate-950/40 p-6 text-white shadow-none">
        <p className="text-sm font-medium uppercase tracking-wider text-blue-200">Your school connections</p>
        <h1 className="mt-1 text-2xl font-bold sm:text-3xl">Schools and Communities</h1>
      </header>

      <section className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 className="text-xl font-semibold text-white">Your school affiliations</h2>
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
              <div key={badge.id} className="flex items-center gap-3 rounded-xl border border-white/15 bg-slate-950/40 p-4 text-white shadow-lg">
                <a href={`/${badge.schoolUsername}`} className="flex min-w-0 flex-1 items-center gap-3 rounded-lg transition hover:opacity-90">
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
                <button
                  type="button"
                  aria-label={`Remove ${badge.schoolName} affiliation`}
                  title="Remove affiliation"
                  disabled={removeAffiliation.isPending}
                  onClick={() => {
                    if (window.confirm(`Remove your affiliation with ${badge.schoolName}?`)) {
                      removeAffiliation.mutate(badge.id);
                    }
                  }}
                  className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-red-400/25 text-red-300 transition hover:border-red-400/50 hover:bg-red-500/15 hover:text-red-200 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="space-y-4 rounded-2xl border border-white/15 bg-slate-950/40 p-5 text-white shadow-lg">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-xl font-semibold">School invitations</h2>
          <span className="rounded-full border border-white/20 px-3 py-1 text-sm">{invitationData.invitations.length} pending</span>
        </div>
        {invitationsLoading ? (
          <div className="flex items-center gap-2 py-4 text-blue-100"><Loader2 className="h-5 w-5 animate-spin" />Loading invitations…</div>
        ) : invitationData.invitations.length === 0 ? (
          <p className="rounded-lg border border-white/10 bg-transparent p-4 text-sm text-blue-100">You have no pending school invitations.</p>
        ) : (
          <div className="space-y-3">
            {invitationData.invitations.map(({ invitation, organization }) => (
              <div key={invitation.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-white/15 bg-transparent p-3">
                <div className="flex min-w-0 items-center gap-3">
                  {imageUrl(organization.logo) ? <img src={imageUrl(organization.logo)!} alt="" className="h-10 w-10 shrink-0 rounded-full border border-white/20 object-cover" /> : <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-white/20 bg-white/10"><School className="h-5 w-5 text-blue-200" /></div>}
                  <div className="min-w-0">
                  <p className="truncate font-medium">{organization.name}</p>
                  <p className="text-sm text-white/60 capitalize">Invited as {invitation.relationshipType}</p>
                  <p className="mt-1 text-xs text-white/60">{invitation.relationshipType === "student" ? `Admission ${invitation.admissionYear || "—"} · Expected graduation ${invitation.expectedGraduationYear || "—"}` : `Admission ${invitation.admissionYear || "—"} · Graduation ${invitation.graduationYear || "—"}`}</p>
                  </div>
                </div>
                {invitation.status === "awaiting_school_approval" ? (
                  <span className="text-sm text-blue-200">Accepted · Awaiting school approval</span>
                ) : (
                  <div className="flex gap-2">
                    <button type="button" onClick={() => respondToInvitation.mutate({ id: invitation.id, status: "approved" })} disabled={respondToInvitation.isPending} className="inline-flex items-center gap-1 rounded-md bg-blue-600 px-3 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"><CheckCircle className="h-4 w-4" />Accept</button>
                    <button type="button" onClick={() => respondToInvitation.mutate({ id: invitation.id, status: "rejected" })} disabled={respondToInvitation.isPending} className="inline-flex items-center gap-1 rounded-md border border-white/20 px-3 py-2 text-sm font-medium text-white hover:bg-white/10 disabled:opacity-50"><XCircle className="h-4 w-4" />Decline</button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="space-y-4 rounded-2xl border border-white/15 bg-slate-950/40 p-5 text-white shadow-lg">
        <div>
          <h2 className="text-xl font-semibold">Find a school's alumni</h2>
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
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-white/10 bg-transparent p-3">
              <div className="flex items-center gap-3">
                {imageUrl(selectedSchool.logo) ? <img src={imageUrl(selectedSchool.logo)!} alt="" className="h-10 w-10 rounded-full object-cover" /> : <School className="h-8 w-8 text-blue-200" />}
                <div><p className="font-semibold">{selectedSchool.name}</p><p className="text-xs text-slate-400">{directoryType === "student" ? "Members directory" : "Alumni directory"}</p></div>
              </div>
              <button type="button" onClick={() => { setSelectedSchool(null); setAlumniSearch(""); setAdmissionYearFilter(""); setGraduationYearFilter(""); setDidNotGraduateOnly(false); }} className="text-sm text-blue-200 underline">Choose another school</button>
            </div>
            <div className="inline-flex rounded-lg border border-white/15 bg-transparent p-1" role="tablist" aria-label="School directory">
              <button type="button" role="tab" aria-selected={directoryType === "alumni"} onClick={() => { setDirectoryType("alumni"); setAlumniSearch(""); setAdmissionYearFilter(""); setGraduationYearFilter(""); setDidNotGraduateOnly(false); }} className={`rounded-md px-4 py-2 text-sm font-medium transition ${directoryType === "alumni" ? "bg-blue-600 text-white" : "text-slate-300 hover:bg-white/10"}`}>Alumni</button>
              {hasCurrentMemberAccess && <button type="button" role="tab" aria-selected={directoryType === "student"} onClick={() => { setDirectoryType("student"); setAlumniSearch(""); setAdmissionYearFilter(""); setGraduationYearFilter(""); setDidNotGraduateOnly(false); }} className={`rounded-md px-4 py-2 text-sm font-medium transition ${directoryType === "student" ? "bg-blue-600 text-white" : "text-slate-300 hover:bg-white/10"}`}>Members</button>}
            </div>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
              <input value={alumniSearch} onChange={(event) => setAlumniSearch(event.target.value)} placeholder={`Search ${directoryType === "student" ? "members" : "alumni"} by name or username…`} className="w-full rounded-lg border border-white/15 bg-white/10 py-2.5 pl-9 pr-3 text-sm text-white placeholder:text-slate-400" />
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
                <span className="text-slate-300">{directoryType === "student" ? "Expected Graduation Year" : "Graduation Year"}</span>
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
            {directoryLoading ? <div className="flex items-center gap-2 py-6 text-slate-300"><Loader2 className="h-5 w-5 animate-spin" />Loading {directoryType === "student" ? "members" : "alumni"}…</div> : matchingAlumni.length === 0 ? (
              <p className="py-5 text-sm text-slate-400">No {directoryType === "student" ? "members" : "alumni"} found for this school{alumniSearch ? " matching your search" : ""}.</p>
            ) : (
              <div className="grid gap-2 sm:grid-cols-2">
                {matchingAlumni.map((person) => (
                  <a key={person.id} href={`/${person.username}`} className="flex items-center gap-3 rounded-lg border border-white/10 bg-transparent p-3 hover:bg-white/10">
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
