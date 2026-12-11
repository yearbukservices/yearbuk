import { useMemo, useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { queryClient, apiRequest } from "@/lib/queryClient";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { Users, GraduationCap, Clock, CheckCircle, XCircle, Trash2, Loader2 } from "lucide-react";

type Relationship = "student" | "alumni";
type AffiliationRequest = {
  id: string; userId: string; relationshipType: Relationship; initiatedBy: "user" | "organization";
  educationLevel?: string | null; admissionYear?: number | null; graduationYear?: number | null;
  expectedGraduationYear?: number | null; didNotGraduate?: boolean; currentClass?: string | null;
  status: string; createdAt?: string | null; reviewNotes?: string | null;
};
type Affiliation = {
  id: string; userId: string; relationshipType: Relationship; educationLevel?: string | null;
  admissionYear?: number | null; graduationYear?: number | null; expectedGraduationYear?: number | null;
  didNotGraduate?: boolean; currentClass?: string | null; status: string;
};
type Person = { id: string; username: string; fullName: string; email?: string | null; profileImage?: string | null };

export default function SchoolAffiliations({ organizationId, initialSection = "alumni" }: { organizationId?: string; initialSection?: Relationship }) {
  const { toast } = useToast();
  const [section, setSection] = useState<Relationship>(initialSection);
  const auth = () => ({ Authorization: `Bearer ${JSON.parse(localStorage.getItem("user") || "{}").id || ""}` });
  const { data, isLoading } = useQuery<{ requests: Array<{ request: AffiliationRequest; user: Person }> }>({
    queryKey: ["/api/organizations", organizationId, "affiliation-requests"],
    enabled: !!organizationId,
    queryFn: async () => {
      const response = await fetch(`/api/organizations/${organizationId}/affiliation-requests`, { headers: auth() });
      if (!response.ok) throw new Error("Could not load affiliation requests");
      return response.json();
    },
    refetchInterval: 15000,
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
  const remove = useMutation({
    mutationFn: async (id: string) => apiRequest("DELETE", `/api/organizations/${organizationId}/affiliations/${id}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/organizations", organizationId, "affiliations"] });
      toast({ title: "Affiliation removed" });
    },
    onError: (error: Error) => toast({ title: "Could not remove affiliation", description: error.message, variant: "destructive" }),
  });
  const requests = useMemo(() => (data?.requests || []).filter(item =>
    item.request.relationshipType === section && item.request.initiatedBy === "user"
  ), [data, section]);
  const active = useMemo(() => (affiliationData?.affiliations || []).filter(item =>
    item.affiliation.relationshipType === section && item.affiliation.status === "active"
  ), [affiliationData, section]);
  const pendingInvites = useMemo(() => (data?.requests || []).filter(item =>
    item.request.relationshipType === section && item.request.initiatedBy === "organization" && item.request.status === "pending"
  ), [data, section]);

  if (!organizationId) return <Card><CardContent className="p-6 text-sm text-muted-foreground">This school is not yet linked to an organization. Its affiliation workspace will appear after the organization link is configured.</CardContent></Card>;
  return <div className="space-y-5">
    <div className="flex flex-wrap gap-2">
      <Button variant={section === "alumni" ? "default" : "outline"} onClick={() => setSection("alumni")}><GraduationCap className="h-4 w-4 mr-2"/>Alumni</Button>
      <Button variant={section === "student" ? "default" : "outline"} onClick={() => setSection("student")}><Users className="h-4 w-4 mr-2"/>Students</Button>
    </div>
    <div className="grid gap-4 sm:grid-cols-3">
      <Card><CardHeader className="pb-2"><CardTitle className="text-sm">Pending applications</CardTitle></CardHeader><CardContent className="text-2xl font-semibold">{requests.filter(x => x.request.status === "pending").length}</CardContent></Card>
      <Card><CardHeader className="pb-2"><CardTitle className="text-sm">Active {section === "alumni" ? "alumni" : "students"}</CardTitle></CardHeader><CardContent className="text-2xl font-semibold">{active.length}</CardContent></Card>
      <Card><CardHeader className="pb-2"><CardTitle className="text-sm">Pending invitations</CardTitle></CardHeader><CardContent className="text-2xl font-semibold">{pendingInvites.length}</CardContent></Card>
    </div>
    <Card>
      <CardHeader><CardTitle className="flex items-center gap-2"><Clock className="h-5 w-5"/>Applications to review</CardTitle></CardHeader>
      <CardContent className="space-y-3">
        {isLoading ? <div className="flex justify-center p-6"><Loader2 className="animate-spin"/></div> :
          requests.filter(x => x.request.status === "pending").length === 0 ? <p className="text-sm text-muted-foreground">No pending {section} applications.</p> :
          requests.filter(x => x.request.status === "pending").map(({request, user}) => <div key={request.id} className="rounded-lg border p-4 space-y-3">
            <div className="flex flex-wrap justify-between gap-2"><div><p className="font-medium">{user.fullName}</p><p className="text-sm text-muted-foreground">@{user.username}</p></div><Badge>Pending</Badge></div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-sm">
              <div><p className="text-muted-foreground">Level</p><p className="capitalize">{request.educationLevel || "—"}</p></div>
              <div><p className="text-muted-foreground">Admitted</p><p>{request.admissionYear || "—"}</p></div>
              <div><p className="text-muted-foreground">{section === "alumni" ? "Graduated" : "Expected graduation"}</p><p>{section === "alumni" ? (request.didNotGraduate ? "Did not graduate" : request.graduationYear || "—") : request.expectedGraduationYear || "—"}</p></div>
              {section === "student" && <div><p className="text-muted-foreground">Current class</p><p>{request.currentClass || "—"}</p></div>}
            </div>
            <div className="flex gap-2"><Button size="sm" onClick={() => review.mutate({id: request.id, status:"approved"})} disabled={review.isPending}><CheckCircle className="h-4 w-4 mr-1"/>Approve</Button><Button size="sm" variant="outline" onClick={() => review.mutate({id: request.id, status:"rejected"})} disabled={review.isPending}><XCircle className="h-4 w-4 mr-1"/>Reject</Button></div>
          </div>)}
      </CardContent>
    </Card>
    <Card>
      <CardHeader><CardTitle>Current {section === "alumni" ? "alumni" : "students"}</CardTitle></CardHeader>
      <CardContent className="space-y-3">
        {active.length === 0 ? <p className="text-sm text-muted-foreground">No active {section} affiliations yet.</p> : active.map(({affiliation, user}) => <div key={affiliation.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3">
          <div><p className="font-medium">{user.fullName}</p><p className="text-sm text-muted-foreground">@{user.username} · {(affiliation.educationLevel || "level not specified").toUpperCase()} · admitted {affiliation.admissionYear || "—"}</p></div>
          <Button size="sm" variant="outline" onClick={() => remove.mutate(affiliation.id)} disabled={remove.isPending}><Trash2 className="h-4 w-4 mr-1"/>Remove</Button>
        </div>)}
      </CardContent>
    </Card>
  </div>;
}
