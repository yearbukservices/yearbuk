import { useMemo, useState } from "react";
import { useLocation } from "wouter";
import { useMutation, useQuery } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { BookOpen, Users, Plus, Layers3 } from "lucide-react";

type OrganizationMembership = {
  organizationId: string;
  name: string;
  role: string;
  membershipStatus: string;
  approvalStatus: string;
};

type GroupMembership = {
  membershipId: string;
  role: string;
  membershipStatus: string;
  group: {
    id: string;
    name: string;
    groupType: string;
    organizationId: string | null;
    visibility: string;
    approvalStatus: string;
    isOfficial: boolean;
  };
};

type InteractiveYearbook = {
  id: string;
  organizationId: string | null;
  groupId: string | null;
  title: string;
  slug: string;
  description: string | null;
  visibility: string;
  status: string;
  createdAt: string | null;
};

export default function InteractiveYearbooksPage() {
  const { toast } = useToast();
  const [, setLocation] = useLocation();
  const [groupName, setGroupName] = useState("");
  const [groupType, setGroupType] = useState("cohort");
  const [groupDescription, setGroupDescription] = useState("");
  const [groupVisibility, setGroupVisibility] = useState("members");
  const [groupOrganizationId, setGroupOrganizationId] = useState("");
  const [yearbookTitle, setYearbookTitle] = useState("");
  const [yearbookDescription, setYearbookDescription] = useState("");
  const [yearbookTarget, setYearbookTarget] = useState("");

  const { data: organizationData = { organizations: [] }, isLoading: organizationsLoading } =
    useQuery<{ organizations: OrganizationMembership[] }>({ queryKey: ["/api/me/organizations"] });
  const { data: groupData = { groups: [] }, isLoading: groupsLoading } =
    useQuery<{ groups: GroupMembership[] }>({ queryKey: ["/api/me/community-groups"] });
  const { data: discoverData = { groups: [] } } =
    useQuery<{ groups: Array<GroupMembership["group"]> }>({ queryKey: ["/api/community-groups/discover"] });
  const { data: groupRequestData = { requests: [] } } =
    useQuery<{ requests: Array<{ membershipId: string; groupId: string; groupName: string; fullName: string; username: string; profileImage: string | null }> }>({
      queryKey: ["/api/me/community-group-membership-requests"],
    });
  const { data: yearbookData = { yearbooks: [] }, isLoading: yearbooksLoading } =
    useQuery<{ yearbooks: InteractiveYearbook[] }>({ queryKey: ["/api/me/interactive-yearbooks"] });

  const organizations = organizationData.organizations.filter((item) =>
    item.membershipStatus === "active" && item.approvalStatus === "approved"
  );
  const manageableOrganizations = organizations.filter((item) =>
    ["owner", "admin", "yearbook_manager"].includes(item.role)
  );
  const groups = groupData.groups.filter((item) =>
    item.membershipStatus === "active" && item.group.approvalStatus !== "rejected"
  );
  const manageableGroups = groups.filter((item) => ["owner", "admin"].includes(item.role));

  const targets = useMemo(() => [
    ...manageableOrganizations.map((item) => ({
      value: `organization:${item.organizationId}`,
      label: `${item.name} · Organization`,
    })),
    ...manageableGroups.map((item) => ({
      value: `group:${item.group.id}`,
      label: `${item.group.name} · Group`,
    })),
  ], [manageableOrganizations, manageableGroups]);

  const createGroupMutation = useMutation({
    mutationFn: async () => {
      const url = groupOrganizationId
        ? `/api/organizations/${groupOrganizationId}/community-groups`
        : "/api/community-groups";
      const response = await apiRequest("POST", url, {
        name: groupName,
        groupType,
        description: groupDescription,
        visibility: groupVisibility,
      });
      return response.json();
    },
    onSuccess: () => {
      setGroupName("");
      setGroupDescription("");
      setGroupOrganizationId("");
      queryClient.invalidateQueries({ queryKey: ["/api/me/community-groups"] });
      toast({ title: "Group created", description: "Your community group is ready." });
    },
    onError: (error: any) => toast({
      title: "Could not create group",
      description: error?.message || "Please check your details and try again.",
      variant: "destructive",
    }),
  });

  const joinGroupMutation = useMutation({
    mutationFn: async (groupId: string) => {
      const response = await apiRequest("POST", `/api/community-groups/${groupId}/membership-request`, {});
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/community-groups/discover"] });
      queryClient.invalidateQueries({ queryKey: ["/api/me/community-groups"] });
      toast({ title: "Request sent", description: "The group owner or admin can now review your request." });
    },
    onError: (error: any) => toast({
      title: "Could not join group",
      description: error?.message || "Please try again later.",
      variant: "destructive",
    }),
  });

  const groupReviewMutation = useMutation({
    mutationFn: async (input: { groupId: string; membershipId: string; status: "active" | "rejected" }) => {
      const response = await apiRequest(
        "PATCH",
        `/api/community-groups/${input.groupId}/memberships/${input.membershipId}`,
        { status: input.status }
      );
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/me/community-group-membership-requests"] });
      queryClient.invalidateQueries({ queryKey: ["/api/me/community-groups"] });
      toast({ title: "Membership request reviewed", description: "The group membership status has been updated." });
    },
    onError: (error: any) => toast({
      title: "Could not review request",
      description: error?.message || "Please try again.",
      variant: "destructive",
    }),
  });

  const createYearbookMutation = useMutation({
    mutationFn: async () => {
      const [targetType, targetId] = yearbookTarget.split(":");
      const payload: Record<string, string> = {
        title: yearbookTitle,
        description: yearbookDescription,
        visibility: "members",
      };
      if (targetType === "organization") payload.organizationId = targetId;
      else if (targetType === "group") payload.groupId = targetId;
      else throw new Error("Choose an organization or group");
      const response = await apiRequest("POST", "/api/interactive-yearbooks", payload);
      return response.json();
    },
    onSuccess: () => {
      setYearbookTitle("");
      setYearbookDescription("");
      queryClient.invalidateQueries({ queryKey: ["/api/me/interactive-yearbooks"] });
      toast({ title: "Interactive yearbook created", description: "Your yearbook is saved as a draft." });
    },
    onError: (error: any) => toast({
      title: "Could not create yearbook",
      description: error?.message || "Please check your permissions and try again.",
      variant: "destructive",
    }),
  });

  const isLoading = organizationsLoading || groupsLoading || yearbooksLoading;

  return (
    <div className="mx-auto w-full max-w-6xl space-y-8 px-4 py-6 sm:px-6">
      <header className="rounded-2xl border border-white/15 bg-white/10 p-6 text-white shadow-xl">
        <div className="flex items-center gap-3">
          <div className="rounded-xl bg-white/10 p-3"><BookOpen className="h-7 w-7" /></div>
          <div>
            <p className="text-sm font-medium uppercase tracking-wider text-blue-200">Yearbuk communities</p>
            <h1 className="text-2xl font-bold sm:text-3xl">Interactive Yearbooks</h1>
          </div>
        </div>
        <p className="mt-4 max-w-3xl text-sm leading-6 text-blue-100">
          Create a living archive for an organization or cohort. Members can build profiles, share memories and contribute to community events, with organization-led review.
        </p>
      </header>

      <section className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-2xl border border-white/15 bg-slate-950/40 p-5 text-white shadow-lg">
          <div className="mb-4 flex items-center gap-2">
            <Users className="h-5 w-5 text-blue-200" />
            <h2 className="text-lg font-semibold">Create a community group</h2>
          </div>
          <p className="mb-4 text-sm text-slate-300">
            Create an independent group, or create an official cohort or class under an organization you manage.
          </p>
          <form className="space-y-3" onSubmit={(event) => { event.preventDefault(); createGroupMutation.mutate(); }}>
            <input
              value={groupName}
              onChange={(event) => setGroupName(event.target.value)}
              required
              maxLength={120}
              placeholder="Group name"
              className="w-full rounded-lg border border-white/15 bg-white/10 px-3 py-2.5 text-sm text-white placeholder:text-slate-400"
            />
            <select value={groupType} onChange={(event) => setGroupType(event.target.value)} className="w-full rounded-lg border border-white/15 bg-slate-900 px-3 py-2.5 text-sm text-white">
              <option value="cohort">Cohort</option>
              <option value="class">Class</option>
              <option value="batch">Batch</option>
              <option value="stream">Stream</option>
              <option value="platoon">Platoon</option>
              <option value="cds">CDS group</option>
              <option value="ppa">PPA group</option>
              <option value="interest">Interest group</option>
              <option value="community">Community group</option>
            </select>
            <select value={groupOrganizationId} onChange={(event) => setGroupOrganizationId(event.target.value)} className="w-full rounded-lg border border-white/15 bg-slate-900 px-3 py-2.5 text-sm text-white">
              <option value="">Independent community group</option>
              {organizations.filter((item) => ["owner", "admin"].includes(item.role)).map((item) => (
                <option key={item.organizationId} value={item.organizationId}>Official group under {item.name}</option>
              ))}
            </select>
            <select value={groupVisibility} onChange={(event) => setGroupVisibility(event.target.value)} className="w-full rounded-lg border border-white/15 bg-slate-900 px-3 py-2.5 text-sm text-white">
              <option value="public">Public</option>
              <option value="members">Members can request to join</option>
              <option value="private">Private / invitation only</option>
            </select>
            <textarea
              value={groupDescription}
              onChange={(event) => setGroupDescription(event.target.value)}
              rows={3}
              placeholder="What is this group about?"
              className="w-full rounded-lg border border-white/15 bg-white/10 px-3 py-2.5 text-sm text-white placeholder:text-slate-400"
            />
            <Button type="submit" disabled={!groupName.trim() || createGroupMutation.isPending} className="w-full">
              <Plus className="mr-2 h-4 w-4" />{createGroupMutation.isPending ? "Creating…" : "Create group"}
            </Button>
          </form>
        </div>

        <div className="rounded-2xl border border-white/15 bg-slate-950/40 p-5 text-white shadow-lg">
          <div className="mb-4 flex items-center gap-2">
            <BookOpen className="h-5 w-5 text-blue-200" />
            <h2 className="text-lg font-semibold">Create an interactive yearbook</h2>
          </div>
          <p className="mb-4 text-sm text-slate-300">
            Start an interactive yearbook for an organization or one of the groups you manage. It begins as a draft.
          </p>
          <form className="space-y-3" onSubmit={(event) => { event.preventDefault(); createYearbookMutation.mutate(); }}>
            <input
              value={yearbookTitle}
              onChange={(event) => setYearbookTitle(event.target.value)}
              required
              maxLength={160}
              placeholder="Yearbook title"
              className="w-full rounded-lg border border-white/15 bg-white/10 px-3 py-2.5 text-sm text-white placeholder:text-slate-400"
            />
            <select value={yearbookTarget} onChange={(event) => setYearbookTarget(event.target.value)} required className="w-full rounded-lg border border-white/15 bg-slate-900 px-3 py-2.5 text-sm text-white">
              <option value="">Choose organization or group</option>
              {targets.map((target) => <option key={target.value} value={target.value}>{target.label}</option>)}
            </select>
            <select disabled className="w-full rounded-lg border border-white/15 bg-slate-900 px-3 py-2.5 text-sm text-white">
              <option>Members only (default visibility)</option>
            </select>
            <textarea
              value={yearbookDescription}
              onChange={(event) => setYearbookDescription(event.target.value)}
              rows={3}
              placeholder="Describe this yearbook"
              className="w-full rounded-lg border border-white/15 bg-white/10 px-3 py-2.5 text-sm text-white placeholder:text-slate-400"
            />
            <Button type="submit" disabled={!yearbookTitle.trim() || !yearbookTarget || createYearbookMutation.isPending} className="w-full">
              <Plus className="mr-2 h-4 w-4" />{createYearbookMutation.isPending ? "Creating…" : "Create yearbook"}
            </Button>
            {targets.length === 0 && <p className="text-xs text-amber-200">You need to manage an organization or group before creating a yearbook.</p>}
          </form>
        </div>
      </section>

      <section className="rounded-2xl border border-white/15 bg-slate-950/40 p-5 text-white shadow-lg">
        <div className="mb-4 flex items-center gap-2">
          <Users className="h-5 w-5 text-blue-200" />
          <h2 className="text-lg font-semibold">Discover groups</h2>
        </div>
        {discoverData.groups.length === 0 ? (
          <p className="text-sm text-slate-300">There are no public or request-to-join groups available right now.</p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {discoverData.groups.map((group) => (
              <div key={group.id} className="rounded-xl border border-white/10 bg-white/5 p-4">
                <h3 className="font-semibold">{group.name}</h3>
                <p className="mt-1 text-xs capitalize text-blue-200">{group.groupType.replaceAll("_", " ")} · {group.isOfficial ? "Official" : "Community-led"}</p>
                {group.description && <p className="mt-2 line-clamp-3 text-sm text-slate-300">{group.description}</p>}
                <Button
                  size="sm"
                  variant="outline"
                  className="mt-4 w-full"
                  disabled={joinGroupMutation.isPending}
                  onClick={() => joinGroupMutation.mutate(group.id)}
                >
                  Request to join
                </Button>
              </div>
            ))}
          </div>
        )}
      </section>

      {groupRequestData.requests.length > 0 && (
        <section className="rounded-2xl border border-amber-300/20 bg-amber-400/10 p-5 text-white shadow-lg">
          <h2 className="mb-3 text-lg font-semibold">Group membership requests</h2>
          <div className="space-y-3">
            {groupRequestData.requests.map((request) => (
              <div key={request.membershipId} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-black/10 p-3">
                <div>
                  <p className="font-medium">{request.fullName || request.username}</p>
                  <p className="text-xs text-amber-100">Request to join {request.groupName}</p>
                </div>
                <div className="flex gap-2">
                  <Button size="sm" disabled={groupReviewMutation.isPending} onClick={() => groupReviewMutation.mutate({ groupId: request.groupId, membershipId: request.membershipId, status: "active" })}>Approve</Button>
                  <Button size="sm" variant="outline" disabled={groupReviewMutation.isPending} onClick={() => groupReviewMutation.mutate({ groupId: request.groupId, membershipId: request.membershipId, status: "rejected" })}>Reject</Button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="rounded-2xl border border-white/15 bg-slate-950/40 p-5 text-white shadow-lg">
        <div className="mb-4 flex items-center gap-2">
          <Layers3 className="h-5 w-5 text-blue-200" />
          <h2 className="text-lg font-semibold">Your groups</h2>
        </div>
        {isLoading ? <p className="text-sm text-slate-300">Loading your communities…</p> : groups.length === 0 ? (
          <p className="text-sm text-slate-300">You have not joined or created any groups yet.</p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {groups.map((item) => (
              <div key={item.group.id} className="rounded-xl border border-white/10 bg-white/5 p-4">
                <h3 className="font-semibold">{item.group.name}</h3>
                <p className="mt-1 text-xs capitalize text-blue-200">{item.group.groupType.replaceAll("_", " ")} · {item.group.isOfficial ? "Official" : "Community-led"}</p>
                <p className="mt-2 text-xs text-slate-300">Your role: {item.role} · {item.membershipStatus}</p>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="rounded-2xl border border-white/15 bg-slate-950/40 p-5 text-white shadow-lg">
        <div className="mb-4 flex items-center gap-2">
          <BookOpen className="h-5 w-5 text-blue-200" />
          <h2 className="text-lg font-semibold">Your interactive yearbooks</h2>
        </div>
        {isLoading ? <p className="text-sm text-slate-300">Loading yearbooks…</p> : yearbookData.yearbooks.length === 0 ? (
          <p className="text-sm text-slate-300">No interactive yearbooks yet. Create one above to start building a shared archive.</p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {yearbookData.yearbooks.map((yearbook) => (
              <div key={yearbook.id} className="rounded-xl border border-white/10 bg-white/5 p-4">
                <h3 className="font-semibold">{yearbook.title}</h3>
                <p className="mt-1 text-xs text-blue-200">{yearbook.status} · {yearbook.visibility}</p>
                {yearbook.description && <p className="mt-2 line-clamp-3 text-sm text-slate-300">{yearbook.description}</p>}
                <p className="mt-3 text-xs text-slate-400">Slug: {yearbook.slug}</p>
                <Button size="sm" variant="outline" className="mt-4 w-full" onClick={() => setLocation(`/interactive-yearbooks/${yearbook.id}`)}>
                  Open yearbook
                </Button>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
