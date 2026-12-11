import { useLocation } from "wouter";
import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { queryClient, apiRequest } from "@/lib/queryClient";
import { Settings, Users, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";

interface SchoolSettingsTabProps {
  user: any;
}

export default function SchoolSettingsTab({ user }: SchoolSettingsTabProps) {
  const [, setLocation] = useLocation();
  const organizationId = user?.activeOrganizationId;
  const [selectedRoles, setSelectedRoles] = useState<Record<string, string>>({});

  const { data: membershipRequests = [], isLoading: requestsLoading } = useQuery<any[]>({
    queryKey: ["/api/organizations", organizationId, "membership-requests"],
    enabled: !!organizationId && ["owner", "admin"].includes(user?.organizationRole),
    queryFn: async () => {
      const response = await fetch(`/api/organizations/${organizationId}/membership-requests`, {
        headers: { Authorization: `Bearer ${user?.id}` },
      });
      if (!response.ok) throw new Error("Could not load membership requests");
      const data = await response.json();
      return data.requests || [];
    },
  });

  const reviewMembership = useMutation({
    mutationFn: async ({ membershipId, status, role }: { membershipId: string; status: "active" | "rejected"; role: string }) => {
      await apiRequest("PATCH", `/api/organizations/${organizationId}/memberships/${membershipId}`, { status, role });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/organizations", organizationId, "membership-requests"] });
      queryClient.invalidateQueries({ queryKey: ["/api/me/organizations"] });
    },
  });

  return (
    <div className="space-y-6 p-6">
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-3xl font-bold text-white">Settings</h1>
      </div>

      <div className="bg-white/10 backdrop-blur-lg border border-white/20 rounded-lg p-6">
        <div className="flex items-center gap-3 mb-4">
          <Settings className="h-6 w-6 text-white" />
          <h2 className="text-xl font-semibold text-white">Organization Account Settings</h2>
        </div>
        <p className="text-white/80 mb-6">
          Manage your organization account settings, security preferences, and contact information.
        </p>
        {user?.userType === "school" && !organizationId ? (
          <Button onClick={() => setLocation("/school-settings")} className="bg-blue-600 hover:bg-blue-700">
            Go to Settings
          </Button>
        ) : (
          <p className="text-sm text-white/70">
            Organization profile and billing controls are being moved into the organization workspace. Existing school account settings remain available to legacy school accounts.
          </p>
        )}
      </div>

      {organizationId && ["owner", "admin"].includes(user?.organizationRole) && (
        <div className="bg-white/10 backdrop-blur-lg border border-white/20 rounded-lg p-6">
          <div className="flex items-center gap-3 mb-4">
            <Users className="h-6 w-6 text-white" />
            <h2 className="text-xl font-semibold text-white">Membership Requests</h2>
          </div>
          <p className="mb-4 text-sm text-white/75">
            Review requests to join {user?.activeOrganizationName || "this organization"}. Owners can also appoint organization administrators.
          </p>
          {requestsLoading ? (
            <div className="flex items-center gap-2 text-white/80"><Loader2 className="h-4 w-4 animate-spin" /> Loading requests…</div>
          ) : membershipRequests.length === 0 ? (
            <p className="text-sm text-white/70">There are no pending membership requests.</p>
          ) : (
            <div className="space-y-3">
              {membershipRequests.map((request) => (
                <div key={request.membershipId} className="rounded-lg border border-white/15 bg-black/10 p-4">
                  <div className="font-medium text-white">{request.fullName || request.username}</div>
                  <div className="text-sm text-white/70">{request.email || request.username}</div>
                  <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center">
                    <select
                      value={selectedRoles[request.membershipId] || "member"}
                      onChange={(event) => setSelectedRoles((current) => ({ ...current, [request.membershipId]: event.target.value }))}
                      className="rounded-md border border-white/20 bg-slate-900 px-3 py-2 text-sm text-white"
                    >
                      <option value="member">Member</option>
                      {user?.organizationRole === "owner" && <option value="admin">Organization Admin</option>}
                      {user?.organizationRole === "owner" && <option value="yearbook_manager">Yearbook Manager</option>}
                    </select>
                    <div className="flex gap-2">
                      <Button
                        size="sm"
                        disabled={reviewMembership.isPending}
                        onClick={() => reviewMembership.mutate({
                          membershipId: request.membershipId,
                          status: "active",
                          role: selectedRoles[request.membershipId] || "member",
                        })}
                      >
                        Approve
                      </Button>
                      <Button
                        size="sm"
                        variant="destructive"
                        disabled={reviewMembership.isPending}
                        onClick={() => reviewMembership.mutate({ membershipId: request.membershipId, status: "rejected", role: "member" })}
                      >
                        Reject
                      </Button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
