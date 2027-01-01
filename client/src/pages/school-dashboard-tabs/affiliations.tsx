import { useEffect, useMemo, useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { queryClient, apiRequest } from "@/lib/queryClient";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { Users, GraduationCap, Clock, CheckCircle, XCircle, Loader2, School, Trash2 } from "lucide-react";
import { CURRENT_YEAR } from "@shared/constants";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";

type Relationship = "student" | "alumni";
type AffiliationRequest = {
  id: string; userId: string; relationshipType: Relationship; initiatedBy: "user" | "organization";
  admissionYear?: number | null; graduationYear?: number | null;
  expectedGraduationYear?: number | null; didNotGraduate?: boolean; currentClass?: string | null;
  customDetails?: Record<string, unknown>;
  status: string; createdAt?: string | null; reviewNotes?: string | null;
};
type Affiliation = {
  id: string; userId: string; relationshipType: Relationship;
  admissionYear?: number | null; graduationYear?: number | null; expectedGraduationYear?: number | null;
  didNotGraduate?: boolean; currentClass?: string | null; customDetails?: Record<string, unknown>; status: string;
};
type Person = { id: string; username: string; fullName: string; email?: string | null; profileImage?: string | null; userType?: string | null };

export default function SchoolAffiliations({ organizationId, initialSection = "alumni", schoolName, schoolLogo, foundingYear }: { organizationId?: string; initialSection?: Relationship; schoolName?: string; schoolLogo?: string | null; foundingYear?: number | null }) {
  const { toast } = useToast();
  const sectionStorageKey = organizationId ? `yearbuk:organization:${organizationId}:affiliations-section` : null;
  const [section, setSection] = useState<Relationship>(() => {
    if (typeof window === "undefined" || !organizationId) return initialSection;
    const saved = window.localStorage.getItem(`yearbuk:organization:${organizationId}:affiliations-section`);
    return saved === "alumni" || saved === "student" ? saved : initialSection;
  });
  useEffect(() => {
    if (!sectionStorageKey) return;
    const saved = window.localStorage.getItem(sectionStorageKey);
    if (saved === "alumni" || saved === "student") setSection(saved);
  }, [sectionStorageKey]);
  const changeSection = (nextSection: Relationship) => {
    setSection(nextSection);
    if (sectionStorageKey) window.localStorage.setItem(sectionStorageKey, nextSection);
  };
  const [selectedForRemoval, setSelectedForRemoval] = useState<{ affiliation: Affiliation; user: Person } | null>(null);
  const [inviteSearch, setInviteSearch] = useState("");
  const [invitee, setInvitee] = useState<Person | null>(null);
  const [inviteAdmission, setInviteAdmission] = useState("");
  const [inviteGraduation, setInviteGraduation] = useState("");
  const currentYear = CURRENT_YEAR;
  const firstAdmissionYear = Math.min(currentYear, Math.max(1800, Number(foundingYear) || 1800));
  const admissionYearOptions = Array.from({ length: currentYear - firstAdmissionYear + 1 }, (_, index) => firstAdmissionYear + index);
  const graduationYearOptions = inviteAdmission
    ? Array.from(
        { length: Math.max(0, (section === "student" ? currentYear + 40 : currentYear) - (section === "student" ? currentYear : Number(inviteAdmission)) + 1) },
        (_, index) => (section === "student" ? currentYear : Number(inviteAdmission)) + index
      )
    : [];
  const auth = () => ({ Authorization: `Bearer ${JSON.parse(localStorage.getItem("user") || "{}").id || ""}` });
  const { data: inviteResults = [] } = useQuery<Person[]>({
    queryKey: ["/api/organizations", organizationId, "invite-user-search", inviteSearch],
    enabled: inviteSearch.trim().length >= 2 && !invitee,
    queryFn: async () => {
      const response = await fetch(`/api/users/search?q=${encodeURIComponent(inviteSearch)}`);
      if (!response.ok) throw new Error("User search failed");
      return response.json();
    },
  });
  const { data, isLoading } = useQuery<{ requests: Array<{ request: AffiliationRequest; user: Person }> }>({
    queryKey: ["/api/organizations", organizationId, "affiliation-requests"],
    enabled: !!organizationId,
    queryFn: async () => {
      const response = await fetch(`/api/organizations/${organizationId}/affiliation-requests`, { headers: auth() });
      if (!response.ok) throw new Error("Could not load affiliation requests");
      return response.json();
    },
    refetchInterval: 2000,
    refetchOnWindowFocus: true,
  });
  const { data: affiliationData } = useQuery<{ affiliations: Array<{ affiliation: Affiliation; user: Person }> }>({
    queryKey: ["/api/organizations", organizationId, "affiliations"],
    enabled: !!organizationId,
    queryFn: async () => {
      const response = await fetch(`/api/organizations/${organizationId}/affiliations`, { headers: auth() });
      if (!response.ok) throw new Error("Could not load current affiliations");
      return response.json();
    },
  });
  const eligibleInviteResults = useMemo(() => {
    const affiliatedUserIds = new Set(
      (affiliationData?.affiliations || [])
        .filter(item => item.affiliation.status === "active")
        .map(item => item.affiliation.userId)
    );
    const pendingUserIds = new Set(
      (data?.requests || [])
        .filter(item => ["pending", "awaiting_school_approval"].includes(item.request.status))
        .map(item => item.request.userId)
    );
    return inviteResults.filter(person =>
      person.userType !== "school" &&
      !affiliatedUserIds.has(person.id) &&
      !pendingUserIds.has(person.id)
    );
  }, [inviteResults, affiliationData, data]);

  const review = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: "approved" | "rejected" }) =>
      apiRequest("PATCH", `/api/organizations/${organizationId}/affiliation-requests/${id}`, { status }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/organizations", organizationId, "affiliation-requests"] });
      queryClient.invalidateQueries({ queryKey: ["/api/organizations", organizationId, "affiliations"] });
      toast({ title: "Request updated" });
    },
    onError: (error: Error) => toast({ title: "Could not update request", description: error.message, variant: "destructive" }),
  });
  const removeAffiliation = useMutation({
    mutationFn: async ({ affiliationId, retainAsAlumni }: { affiliationId: string; retainAsAlumni: boolean }) => {
      const response = await fetch(`/api/organizations/${organizationId}/affiliations/${affiliationId}`, {
        method: "DELETE",
        headers: { ...auth(), "Content-Type": "application/json" },
        body: JSON.stringify({ retainAsAlumni }),
      });
      if (!response.ok) {
        const result = await response.json().catch(() => ({}));
        throw new Error(result.message || "Could not remove affiliation");
      }
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/organizations", organizationId, "affiliations"] });
      queryClient.invalidateQueries({ queryKey: ["/api/organizations", organizationId, "affiliation-requests"] });
      setSelectedForRemoval(null);
      toast({ title: "Affiliation updated" });
    },
    onError: (error: Error) => toast({ title: "Could not remove affiliation", description: error.message, variant: "destructive" }),
  });
  const invite = useMutation({
    mutationFn: async () => {
      if (!invitee) throw new Error("Select a user first");
      if (!inviteAdmission || !inviteGraduation) throw new Error("Admission year and graduation year are required.");
      return apiRequest("POST", `/api/organizations/${organizationId}/affiliation-invitations`, {
        userId: invitee.id, relationshipType: section,
        admissionYear: Number(inviteAdmission),
        graduationYear: section === "alumni" ? Number(inviteGraduation) : null,
        expectedGraduationYear: section === "student" ? Number(inviteGraduation) : null,
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/organizations", organizationId, "affiliation-requests"] });
      setInvitee(null); setInviteSearch(""); setInviteAdmission(""); setInviteGraduation("");
      toast({ title: "Invitation sent" });
    },
    onError: (error: Error) => toast({ title: "Could not send invitation", description: error.message, variant: "destructive" }),
  });
  const requests = useMemo(() => (data?.requests || []).filter(item =>
    item.request.relationshipType === section && item.request.initiatedBy === "user"
  ), [data, section]);
  const active = useMemo(() => (affiliationData?.affiliations || []).filter(item =>
    item.affiliation.relationshipType === section && item.affiliation.status === "active"
  ), [affiliationData, section]);
  const pendingInvites = useMemo(() => (data?.requests || []).filter(item =>
    item.request.relationshipType === section && item.request.initiatedBy === "organization" &&
    ["pending", "awaiting_school_approval"].includes(item.request.status)
  ), [data, section]);

  if (!organizationId) return <Card className="rounded-xl border border-white/15 bg-slate-950/40 text-white shadow-none"><CardContent className="p-6 text-sm text-white/60">This school is not yet linked to an organization. Its affiliation workspace will appear after the organization link is configured.</CardContent></Card>;
  return <div className="space-y-4">
    <div className="flex flex-wrap gap-2">
      <Button variant={section === "alumni" ? "default" : "outline"} onClick={() => changeSection("alumni")}><GraduationCap className="h-4 w-4 mr-2"/>Alumni</Button>
      <Button variant={section === "student" ? "default" : "outline"} onClick={() => changeSection("student")}><Users className="h-4 w-4 mr-2"/>Members</Button>
    </div>
    <div className="grid gap-2 sm:grid-cols-3">
      <Card className="rounded-xl border border-white/15 bg-slate-950/40 text-white shadow-none"><CardHeader className="p-3 pb-1"><CardTitle className="text-xs sm:text-sm text-white">Pending applications</CardTitle></CardHeader><CardContent className="px-3 pb-3 pt-0 text-lg font-semibold text-white">{requests.filter(x => x.request.status === "pending").length}</CardContent></Card>
      <Card className="rounded-xl border border-white/15 bg-slate-950/40 text-white shadow-none"><CardHeader className="p-3 pb-1"><CardTitle className="text-xs sm:text-sm text-white">Active {section === "alumni" ? "alumni" : "members"}</CardTitle></CardHeader><CardContent className="px-3 pb-3 pt-0 text-lg font-semibold text-white">{active.length}</CardContent></Card>
      <Card className="rounded-xl border border-white/15 bg-slate-950/40 text-white shadow-none"><CardHeader className="p-3 pb-1"><CardTitle className="text-xs sm:text-sm text-white">Pending invitations</CardTitle></CardHeader><CardContent className="px-3 pb-3 pt-0 text-lg font-semibold text-white">{pendingInvites.length}</CardContent></Card>
    </div>
    <Card className="rounded-xl border border-white/15 bg-slate-950/40 text-white shadow-none">
      <CardHeader className="p-3 pb-1"><CardTitle className="text-base text-white">Invite a {section === "alumni" ? "former member" : "member"}</CardTitle></CardHeader>
      <CardContent className="space-y-2 px-3 pb-3 pt-0">
        {invitee ? <div className="flex items-center justify-between rounded-xl border border-white/15 bg-slate-950/40 text-white shadow-none p-3"><div><p className="font-medium">{invitee.fullName}</p><p className="text-sm text-white/60">@{invitee.username}</p></div><Button size="sm" variant="outline" onClick={() => setInvitee(null)} className="border-white/20 bg-transparent text-white hover:bg-transparent hover:text-white">Change</Button></div> : <div className="space-y-1.5"><Input className="h-9 border-white/15 bg-white/[0.05] text-sm text-white placeholder:text-white/40 focus-visible:ring-blue-400" value={inviteSearch} onChange={event => setInviteSearch(event.target.value)} placeholder="Search existing Yearbuk users by name or username"/>{eligibleInviteResults.map(person => <button type="button" key={person.id} onClick={() => {setInvitee(person);setInviteSearch(person.fullName);}} className="block w-full rounded-lg border border-white/15 bg-transparent p-2 text-left text-sm text-white transition hover:bg-white/[0.03]"><span className="font-medium">{person.fullName}</span><span className="ml-2 text-xs text-white/60">@{person.username}</span></button>)}</div>}
        <div className="grid gap-2 sm:grid-cols-3">
          <div className="space-y-1"><Label className="text-xs">Admission year <span className="text-red-500">*</span></Label><select required className="h-9 w-full rounded-md border border-white/15 bg-[#0b1d3a] px-2.5 text-sm text-white" value={inviteAdmission} onChange={event => { setInviteAdmission(event.target.value); setInviteGraduation(""); }}><option value="">Select admission year</option>{admissionYearOptions.map(year => <option key={year} value={year}>{year}</option>)}</select></div>
          <div className="space-y-1"><Label className="text-xs">{section === "alumni" ? "Graduation year" : "Expected graduation"} <span className="text-red-500">*</span></Label><select required disabled={!inviteAdmission} className="h-9 w-full rounded-md border border-white/15 bg-[#0b1d3a] px-2.5 text-sm text-white disabled:cursor-not-allowed disabled:opacity-50" value={inviteGraduation} onChange={event => setInviteGraduation(event.target.value)}><option value="">{inviteAdmission ? "Select graduation year" : "Select admission year first"}</option>{graduationYearOptions.map(year => <option key={year} value={year}>{year}</option>)}</select></div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" className="h-9 px-3 text-xs sm:text-sm" onClick={() => invite.mutate()} disabled={!invitee || !inviteAdmission || !inviteGraduation || invite.isPending}>{invite.isPending && <Loader2 className="h-4 w-4 mr-2 animate-spin"/>}Invite and request acceptance</Button>

        </div>
        <p className="text-[11px] leading-relaxed text-white/60">The person must accept the invitation before the school can approve the affiliation. No one is added to your alumni or member records without their consent.</p>
      </CardContent>
    </Card>
    <Card className="rounded-xl border border-white/15 bg-slate-950/40 text-white shadow-none">
      <CardHeader className="p-4 pb-2"><CardTitle className="flex items-center gap-2 text-lg text-white"><Clock className="h-5 w-5"/>Applications to review</CardTitle></CardHeader>
      <CardContent className="space-y-3 px-4 pb-4 pt-0">
        {isLoading ? <div className="flex justify-center p-6"><Loader2 className="animate-spin"/></div> :
          requests.filter(x => x.request.status === "pending").length === 0 ? <p className="text-sm text-white/60">No pending {section === "alumni" ? "alumni" : "member"} applications.</p> :
          requests.filter(x => x.request.status === "pending").map(({request, user}) => <div key={request.id} className="rounded-xl border border-white/15 bg-slate-950/40 text-white shadow-none p-3 space-y-2">
            <div className="flex flex-wrap justify-between gap-2"><div><p className="font-medium">{user.fullName}</p><p className="text-sm text-white/60">@{user.username}</p></div><Badge>Pending</Badge></div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-sm">
              <div><p className="text-white/60">Admitted</p><p>{request.admissionYear || "—"}</p></div>
              <div><p className="text-white/60">{section === "alumni" ? "Graduated" : "Expected graduation"}</p><p>{section === "alumni" ? (request.didNotGraduate ? "Did not graduate" : request.graduationYear || "—") : request.expectedGraduationYear || "—"}</p></div>
            </div>
            {request.customDetails && Object.entries(request.customDetails).filter(([key, value]) => value !== null && value !== undefined && value !== "" && !(section === "student" && ["alumniName", "alumniNameUnchanged"].includes(key))).length > 0 && <div className="rounded-xl border border-white/15 bg-slate-950/40 text-white shadow-none p-3 text-sm"><p className="mb-1 font-medium">Additional information</p>{Object.entries(request.customDetails).filter(([key, value]) => value !== null && value !== undefined && value !== "" && !(section === "student" && ["alumniName", "alumniNameUnchanged"].includes(key))).map(([key, value]) => <p key={key}><span className="capitalize text-white/60">{key.replace(/([A-Z])/g, " $1")}: </span>{String(value)}</p>)}</div>}
            <div className="flex gap-2"><Button size="sm" onClick={() => review.mutate({id: request.id, status:"approved"})} disabled={review.isPending}><CheckCircle className="h-4 w-4 mr-1"/>Approve</Button><Button size="sm" variant="outline" className="border-white/20 bg-transparent text-white hover:bg-transparent hover:text-white" onClick={() => review.mutate({id: request.id, status:"rejected"})} disabled={review.isPending}><XCircle className="h-4 w-4 mr-1"/>Reject</Button></div>
          </div>)}
      </CardContent>
    </Card>
    <Card className="rounded-xl border border-white/15 bg-slate-950/40 text-white shadow-none">
      <CardHeader className="p-4 pb-2"><CardTitle className="text-lg text-white">School invitations and responses</CardTitle></CardHeader>
      <CardContent className="space-y-2 px-4 pb-4 pt-0">
        {pendingInvites.length === 0 ? <p className="text-sm text-white/60">No outstanding invitations or responses.</p> : pendingInvites.map(({request,user}) => <div key={request.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/15 bg-transparent p-3">
          <div><p className="font-medium">{user.fullName}</p><p className="text-sm text-white/60">@{user.username} · invited as {request.relationshipType === "student" ? "member" : "alumnus"}</p></div>
          {request.status === "awaiting_school_approval" ? <div className="flex flex-wrap items-center gap-2"><Badge>Accepted by user — your approval needed</Badge><Button size="sm" onClick={() => review.mutate({id: request.id, status: "approved"})} disabled={review.isPending}>Approve</Button><Button size="sm" variant="outline" className="border-white/20 bg-transparent text-white hover:bg-transparent hover:text-white" onClick={() => review.mutate({id: request.id, status: "rejected"})} disabled={review.isPending}>Reject</Button></div> : <Badge>Awaiting user response</Badge>}
        </div>)}
      </CardContent>
    </Card>
    <Card className="rounded-xl border border-white/15 bg-slate-950/40 text-white shadow-none">
      <CardHeader className="p-4 pb-2"><CardTitle className="text-lg text-white">Current {section === "alumni" ? "alumni" : "members"}</CardTitle></CardHeader>
      <CardContent className="space-y-3 px-4 pb-4 pt-0">
        {active.length === 0 ? <p className="text-sm text-white/60">No active {section === "student" ? "member" : "alumni"} affiliations yet.</p> : (
          <div className="grid gap-2 sm:grid-cols-2">
            {active.map(({affiliation, user}) => {
              const endYear = affiliation.status === "removed"
                ? (affiliation.graduationYear ?? (affiliation.relationshipType === "student" ? affiliation.expectedGraduationYear : null))
                : affiliation.relationshipType === "student"
                  ? affiliation.expectedGraduationYear
                  : (affiliation.didNotGraduate ? null : affiliation.graduationYear);
              return (
                <div key={affiliation.id} className="flex items-center gap-3 rounded-xl border border-white/15 bg-transparent p-3">
                  {user.profileImage ? (
                    <img
                      src={/^(https?:|data:|blob:)/i.test(user.profileImage) ? user.profileImage : `/public${user.profileImage}`}
                      alt={user.fullName}
                      className="h-10 w-10 shrink-0 rounded-full border border-white/20 object-cover"
                    />
                  ) : (
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-white/20 bg-white/10 text-sm font-semibold text-blue-100">
                      {user.fullName.split(" ").map(part => part[0]).join("").slice(0, 2).toUpperCase()}
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-white">{user.fullName}</p>
                    <p className="mt-0.5 truncate text-xs text-white/60">@{user.username}</p>
                    <p className="mt-0.5 text-xs font-medium text-blue-100">
                      {affiliation.admissionYear ?? ""} – {endYear ?? ""}
                    </p>
                  </div>
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    aria-label={`Remove ${user.fullName} from ${section === "alumni" ? "alumni" : "members"}`}
                    title="Remove affiliation"
                    disabled={removeAffiliation.isPending}
                    onClick={() => setSelectedForRemoval({ affiliation, user })}
                    className="h-9 w-9 shrink-0 text-red-300 hover:bg-red-500/15 hover:text-red-200"
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              );
            })}
          </div>
        )}
      </CardContent>
    </Card>
    <AlertDialog open={!!selectedForRemoval} onOpenChange={(open) => { if (!open && !removeAffiliation.isPending) setSelectedForRemoval(null); }}>
      <AlertDialogContent className="border border-white/15 bg-[#0b1d3a] text-white">
        <AlertDialogHeader>
          <AlertDialogTitle>
            {selectedForRemoval?.affiliation.relationshipType === "student" ? "Remove member?" : "Remove alumnus?"}
          </AlertDialogTitle>
          <AlertDialogDescription className="text-white/70">
            {selectedForRemoval?.affiliation.relationshipType === "student"
              ? `Choose whether to remove ${selectedForRemoval.user.fullName} from the organization entirely or move their record to Alumni.`
              : `Are you sure you want to remove ${selectedForRemoval?.user.fullName} from this organization's Alumni records?`}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={removeAffiliation.isPending} className="border-white/20 bg-transparent text-white hover:bg-white/10 hover:text-white">Cancel</AlertDialogCancel>
          {selectedForRemoval?.affiliation.relationshipType === "student" && (
            <Button
              type="button"
              variant="outline"
              disabled={removeAffiliation.isPending}
              onClick={() => removeAffiliation.mutate({ affiliationId: selectedForRemoval.affiliation.id, retainAsAlumni: true })}
              className="border-blue-300/40 bg-blue-500/10 text-blue-100 hover:bg-blue-500/20 hover:text-white"
            >
              Make Alumni
            </Button>
          )}
          <AlertDialogAction
            disabled={removeAffiliation.isPending}
            onClick={(event) => {
              event.preventDefault();
              if (selectedForRemoval) removeAffiliation.mutate({ affiliationId: selectedForRemoval.affiliation.id, retainAsAlumni: false });
            }}
            className="bg-red-600 text-white hover:bg-red-700"
          >
            {removeAffiliation.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
            Yes
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </div>;
}
