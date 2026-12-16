import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { queryClient, apiRequest } from "@/lib/queryClient";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { GraduationCap, Users, Search, Loader2, CheckCircle, XCircle, Trash2 } from "lucide-react";

type SchoolResult = { id: string; organizationId?: string | null; name: string; city?: string; state?: string; country?: string; educationLevels?: Array<"primary" | "secondary"> };
type Invitation = { invitation: { id: string; status: string; relationshipType: "student" | "alumni"; educationLevel?: string | null; admissionYear?: number | null; graduationYear?: number | null; expectedGraduationYear?: number | null; currentClass?: string | null }; organization: { id: string; name: string } };
type Affiliation = { affiliation: { id: string; relationshipType: string; educationLevel?: string | null; admissionYear?: number | null; graduationYear?: number | null; expectedGraduationYear?: number | null; didNotGraduate?: boolean; status: string }; organization: { name: string } };

export default function UserAffiliationCenter() {
  const { toast } = useToast();
  const [search, setSearch] = useState("");
  const [school, setSchool] = useState<SchoolResult | null>(null);
  const [isCurrentStudent, setIsCurrentStudent] = useState(false);
  const [admissionYear, setAdmissionYear] = useState("");
  const [graduationYear, setGraduationYear] = useState("");
  const [didNotGraduate, setDidNotGraduate] = useState(false);
  const [nameUnchanged, setNameUnchanged] = useState(true);
  const [alumniName, setAlumniName] = useState("");
  const [studentNumber, setStudentNumber] = useState("");
  const [additionalDetails, setAdditionalDetails] = useState("");
  const { data: schools = [], isFetching } = useQuery<SchoolResult[]>({
    queryKey: ["/api/schools/search", search],
    enabled: search.trim().length >= 2 && !school,
    queryFn: async () => {
      const response = await fetch(`/api/schools/search?q=${encodeURIComponent(search)}`);
      if (!response.ok) throw new Error("School search failed");
      return response.json();
    },
  });
  const { data: invitationsData } = useQuery<{ invitations: Invitation[] }>({
    queryKey: ["/api/me/affiliation-invitations"],
    queryFn: async () => {
      const user = JSON.parse(localStorage.getItem("user") || "{}");
      const response = await fetch("/api/me/affiliation-invitations", { headers: { Authorization: `Bearer ${user.id || ""}` } });
      if (!response.ok) throw new Error("Could not load invitations");
      return response.json();
    },
  });
  const { data: requestData } = useQuery<{ requests: Array<{ request: { id: string; relationshipType: string; educationLevel?: string | null; admissionYear?: number | null; graduationYear?: number | null; expectedGraduationYear?: number | null; status: string; createdAt?: string | null }; organization: { name: string } }> }>({
    queryKey: ["/api/me/affiliation-requests"],
    queryFn: async () => {
      const user = JSON.parse(localStorage.getItem("user") || "{}");
      const response = await fetch("/api/me/affiliation-requests", { headers: { Authorization: `Bearer ${user.id || ""}` } });
      if (!response.ok) throw new Error("Could not load your affiliation requests");
      return response.json();
    },
  });
  const { data: affiliationData } = useQuery<{ affiliations: Affiliation[] }>({
    queryKey: ["/api/me/affiliations"],
    queryFn: async () => {
      const user = JSON.parse(localStorage.getItem("user") || "{}");
      const response = await fetch("/api/me/affiliations", { headers: { Authorization: `Bearer ${user.id || ""}` } });
      if (!response.ok) throw new Error("Could not load affiliations");
      return response.json();
    },
  });
  const submit = useMutation({
    mutationFn: async () => {
      if (!school?.organizationId) throw new Error("This school is not yet connected to an organization.");
      const relationshipType = isCurrentStudent ? "student" : "alumni";
      const payload: any = {
        relationshipType, admissionYear: Number(admissionYear),
        customDetails: {
          studentRegistrationNumber: studentNumber.trim() || null,
          alumniName: relationshipType === "alumni" ? (nameUnchanged ? JSON.parse(localStorage.getItem("user") || "{}").fullName || "" : alumniName.trim()) : null,
          alumniNameUnchanged: relationshipType === "alumni" ? nameUnchanged : null,
          additionalInformation: additionalDetails.trim() || null,
        },
      };
      if (relationshipType === "alumni") {
        payload.didNotGraduate = didNotGraduate;
        if (!didNotGraduate) payload.graduationYear = Number(graduationYear);
      } else payload.expectedGraduationYear = Number(graduationYear);
      return apiRequest("POST", `/api/organizations/${school.organizationId}/affiliation-requests`, payload);
    },
    onSuccess: () => {
      toast({ title: "Affiliation request submitted", description: "The school will review your request." });
      setSchool(null); setSearch(""); setAdmissionYear(""); setGraduationYear(""); setStudentNumber(""); setAdditionalDetails(""); setDidNotGraduate(false); setAlumniName(""); setNameUnchanged(true); setIsCurrentStudent(false);
    },
    onError: (error: Error) => toast({ title: "Could not submit request", description: error.message, variant: "destructive" }),
  });
  const respond = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: "approved" | "rejected" }) =>
      apiRequest("PATCH", `/api/me/affiliation-invitations/${id}`, { status }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/me/affiliation-invitations"] });
      queryClient.invalidateQueries({ queryKey: ["/api/me/affiliations"] });
      toast({ title: "Invitation response sent" });
    },
    onError: (error: Error) => toast({ title: "Could not respond", description: error.message, variant: "destructive" }),
  });
  const leaveAffiliation = useMutation({
    mutationFn: async (id: string) => apiRequest("DELETE", `/api/me/affiliations/${id}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/me/affiliations"] });
      toast({ title: "School affiliation removed" });
    },
    onError: (error: Error) => toast({ title: "Could not remove affiliation", description: error.message, variant: "destructive" }),
  });
  return <div className="space-y-6">
    <div><h2 className="text-2xl font-bold">School affiliations</h2><p className="text-sm text-muted-foreground">Use one User account to request Student or Alumni affiliation with any school.</p></div>
    <Card><CardHeader><CardTitle className="flex items-center gap-2"><Search className="h-5 w-5"/>Request an affiliation</CardTitle></CardHeader><CardContent className="space-y-4">
      {!school ? <div className="space-y-2"><Label>Find your school</Label><Input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search by school name" className="border border-white/15 bg-slate-950/40 text-white placeholder:text-slate-400 focus-visible:ring-blue-500"/>{isFetching && <p className="text-xs text-muted-foreground">Searching…</p>}
        {schools.map(item=><button key={item.id} type="button" onClick={()=>{setSchool(item);setSearch(item.name);}} className="block w-full rounded-md border p-3 text-left hover:bg-muted"><span className="font-medium">{item.name}</span><span className="ml-2 text-xs text-muted-foreground">{[item.city,item.state,item.country].filter(Boolean).join(", ")}</span></button>)}
      </div> : <div className="rounded-md border p-3 flex justify-between items-center"><div><p className="font-medium">{school.name}</p><p className="text-xs text-muted-foreground">Selected school</p></div><Button variant="outline" size="sm" onClick={()=>setSchool(null)}>Change</Button></div>}
      {school && <>
        {!school.organizationId && <p className="text-sm text-destructive">This school profile is not connected to the organization affiliation system yet.</p>}
        <div className="flex items-start gap-2 rounded-md border p-3"><Checkbox checked={isCurrentStudent} onCheckedChange={value=>setIsCurrentStudent(value === true)}/><Label>Are you currently a student of {school.name}?</Label></div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1"><Label>Year of admission</Label><Input type="number" min="1900" max="2200" value={admissionYear} onChange={e=>setAdmissionYear(e.target.value)} placeholder="e.g. 2018"/></div>
          <div className="space-y-1"><Label>{isCurrentStudent ? "Expected year of graduation" : "Year of graduation"}</Label><Input type="number" min={admissionYear || "1900"} max="2200" value={graduationYear} onChange={e=>setGraduationYear(e.target.value)} disabled={!isCurrentStudent && didNotGraduate} placeholder={isCurrentStudent ? "e.g. 2027" : "e.g. 2024"}/></div>
        </div>
        {!isCurrentStudent && <div className="space-y-3 rounded-md border p-3">
          <div className="flex items-center gap-2"><Checkbox checked={didNotGraduate} onCheckedChange={value=>setDidNotGraduate(value === true)}/><Label>I attended this school but did not graduate.</Label></div>
          <div className="space-y-2"><Label>Name</Label><div className="flex items-center gap-2"><Checkbox checked={nameUnchanged} onCheckedChange={value=>setNameUnchanged(value === true)}/><Label>I have not changed my name since graduation.</Label></div>{nameUnchanged ? <Input value={JSON.parse(localStorage.getItem("user") || "{}").fullName || ""} readOnly/> : <Input value={alumniName} onChange={e=>setAlumniName(e.target.value)} placeholder="Name used while attending this school"/>}</div>
        </div>}
        <div className="space-y-1"><Label>Student Registration / Matriculation Number</Label><Input value={studentNumber} onChange={e=>setStudentNumber(e.target.value)} placeholder="If applicable"/></div>
        <div className="space-y-1"><Label>Additional information</Label><Textarea value={additionalDetails} onChange={event=>setAdditionalDetails(event.target.value)} placeholder="Add any other details that may help the school verify your affiliation." rows={3}/></div>
        <Button onClick={()=>submit.mutate()} disabled={submit.isPending || !school.organizationId || !/^\d{4}$/.test(admissionYear) || (isCurrentStudent ? (!/^\d{4}$/.test(graduationYear) || Number(graduationYear) < Number(admissionYear)) : (!didNotGraduate && (!/^\d{4}$/.test(graduationYear) || Number(graduationYear) < Number(admissionYear)))) || (!isCurrentStudent && nameUnchanged && !JSON.parse(localStorage.getItem("user") || "{}").fullName) || (!isCurrentStudent && !nameUnchanged && !alumniName.trim())}>{submit.isPending && <Loader2 className="h-4 w-4 mr-2 animate-spin"/>}Submit request</Button>
      </>}
    </CardContent></Card>
    <Card><CardHeader><CardTitle>My affiliation requests</CardTitle></CardHeader><CardContent className="space-y-2">
      {(requestData?.requests || []).length === 0 ? <p className="text-sm text-muted-foreground">You have not submitted any school affiliation requests.</p> : requestData!.requests.map(({request,organization})=><div key={request.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3"><div><p className="font-medium">{organization.name}</p><p className="text-sm text-muted-foreground capitalize">{request.relationshipType} · {request.educationLevel || "level not specified"} · admitted {request.admissionYear || "—"}</p></div><span className={`rounded-full px-2 py-1 text-xs capitalize ${request.status === "approved" ? "bg-green-100 text-green-800" : request.status === "rejected" ? "bg-red-100 text-red-800" : "bg-amber-100 text-amber-800"}`}>{request.status}</span></div>)}
    </CardContent></Card>
    <Card><CardHeader><CardTitle>School invitations</CardTitle></CardHeader><CardContent className="space-y-3">
      {(invitationsData?.invitations || []).length === 0 ? <p className="text-sm text-muted-foreground">You have no pending school invitations.</p> : invitationsData!.invitations.map(({invitation,organization})=><div key={invitation.id} className="flex flex-wrap items-center justify-between gap-3 rounded-md border p-3"><div><p className="font-medium">{organization.name}</p><p className="text-sm text-muted-foreground capitalize">{invitation.relationshipType} · {invitation.educationLevel || "level not specified"}</p></div>{invitation.status === "awaiting_school_approval" ? <span className="text-sm text-muted-foreground">You accepted — awaiting school approval</span> : <div className="flex gap-2"><Button size="sm" onClick={()=>respond.mutate({id:invitation.id,status:"approved"})} disabled={respond.isPending}><CheckCircle className="h-4 w-4 mr-1"/>Accept</Button><Button size="sm" variant="outline" onClick={()=>respond.mutate({id:invitation.id,status:"rejected"})} disabled={respond.isPending}><XCircle className="h-4 w-4 mr-1"/>Decline</Button></div>}</div>)}
    </CardContent></Card>
    <Card><CardHeader><CardTitle className="flex items-center gap-2"><GraduationCap className="h-5 w-5"/>My affiliations</CardTitle></CardHeader><CardContent className="space-y-2">
      {(affiliationData?.affiliations || []).length === 0 ? <p className="text-sm text-muted-foreground">Your approved school affiliations will appear here.</p> : affiliationData!.affiliations.map(({affiliation,organization})=><div key={affiliation.id} className="flex flex-wrap items-center justify-between gap-3 rounded-md border p-3"><div><p className="font-medium">{organization.name}</p><p className="text-sm text-muted-foreground capitalize">{affiliation.relationshipType} · {affiliation.educationLevel || "level not specified"} · {affiliation.status === "active" ? "Accepted" : "Removed"}</p><p className="text-xs text-muted-foreground">Admitted {affiliation.admissionYear || "—"} · {affiliation.relationshipType === "alumni" ? (affiliation.graduationYear || (affiliation.didNotGraduate ? "Did not graduate" : "—")) : (affiliation.expectedGraduationYear || "—")}</p></div>{affiliation.status === "active" && <Button size="sm" variant="outline" onClick={()=>leaveAffiliation.mutate(affiliation.id)} disabled={leaveAffiliation.isPending}><Trash2 className="h-4 w-4 mr-1"/>Leave school list</Button>}</div>)}
    </CardContent></Card>
  </div>;
}
