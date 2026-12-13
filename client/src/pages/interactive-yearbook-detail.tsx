import { useState } from "react";
import { useParams, useLocation } from "wouter";
import { useMutation, useQuery } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { ArrowLeft, CalendarDays, ImagePlus, ShieldCheck, Users, BookOpen, Search, ChevronDown, ChevronUp } from "lucide-react";

type YearbookContent = {
  yearbook: {
    id: string;
    title: string;
    description: string | null;
    status: string;
    visibility: string;
    coverImageUrl: string | null;
  };
  canContribute: boolean;
  canManage: boolean;
  profiles: Array<any>;
  events: Array<any>;
  memories: Array<any>;
};

type ModerationQueue = {
  profiles: Array<any>;
  events: Array<any>;
  memories: Array<any>;
};

export default function InteractiveYearbookDetailPage() {
  const { yearbookId } = useParams<{ yearbookId: string }>();
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const [headline, setHeadline] = useState("");
  const [bio, setBio] = useState("");
  const [department, setDepartment] = useState("");
  const [programme, setProgramme] = useState("");
  const [className, setClassName] = useState("");
  const [admissionYear, setAdmissionYear] = useState("");
  const [graduationYear, setGraduationYear] = useState("");
  const [achievements, setAchievements] = useState("");
  const [eventTitle, setEventTitle] = useState("");
  const [eventDescription, setEventDescription] = useState("");
  const [eventDate, setEventDate] = useState("");
  const [eventLocation, setEventLocation] = useState("");
  const [memoryTitle, setMemoryTitle] = useState("");
  const [memoryDescription, setMemoryDescription] = useState("");
  const [memoryDate, setMemoryDate] = useState("");
  const [memoryFile, setMemoryFile] = useState<File | null>(null);
  const [memberSearch, setMemberSearch] = useState("");
  const [memorySearch, setMemorySearch] = useState("");
  const [expandedProfileId, setExpandedProfileId] = useState<string | null>(null);

  const { data, isLoading, isError } = useQuery<YearbookContent>({
    queryKey: ["/api/interactive-yearbooks", yearbookId],
    enabled: !!yearbookId,
    refetchInterval: 10 * 60 * 1000,
  });

  const { data: moderationQueue } = useQuery<ModerationQueue>({
    queryKey: ["/api/interactive-yearbooks", yearbookId, "moderation-queue"],
    enabled: !!yearbookId && !!data?.canManage,
    refetchInterval: 10 * 60 * 1000,
  });

  const profileMutation = useMutation({
    mutationFn: async () => {
      const response = await apiRequest("POST", `/api/interactive-yearbooks/${yearbookId}/profile`, {
        headline, bio, department, programme, className,
        admissionYear: admissionYear ? Number(admissionYear) : null,
        graduationYear: graduationYear ? Number(graduationYear) : null,
        achievements: achievements.split(",").map((item) => item.trim()).filter(Boolean),
        visibility: "members",
      });
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/interactive-yearbooks", yearbookId] });
      queryClient.invalidateQueries({ queryKey: ["/api/interactive-yearbooks", yearbookId, "moderation-queue"] });
      toast({ title: "Profile submitted", description: "Your profile is awaiting yearbook review." });
    },
    onError: (error: any) => toast({ title: "Profile not submitted", description: error?.message || "Please try again.", variant: "destructive" }),
  });

  const eventMutation = useMutation({
    mutationFn: async () => {
      const response = await apiRequest("POST", `/api/interactive-yearbooks/${yearbookId}/events`, {
        title: eventTitle,
        description: eventDescription,
        eventDate: eventDate ? new Date(eventDate).toISOString() : null,
        location: eventLocation,
        visibility: "members",
      });
      return response.json();
    },
    onSuccess: () => {
      setEventTitle(""); setEventDescription(""); setEventDate(""); setEventLocation("");
      queryClient.invalidateQueries({ queryKey: ["/api/interactive-yearbooks", yearbookId] });
      queryClient.invalidateQueries({ queryKey: ["/api/interactive-yearbooks", yearbookId, "moderation-queue"] });
      toast({ title: "Event submitted", description: "The event will appear after a yearbook manager approves it." });
    },
    onError: (error: any) => toast({ title: "Event not submitted", description: error?.message || "Please try again.", variant: "destructive" }),
  });

  const memoryMutation = useMutation({
    mutationFn: async () => {
      if (!memoryFile) throw new Error("Choose an image to upload");
      const formData = new FormData();
      formData.append("memoryFile", memoryFile);
      formData.append("title", memoryTitle);
      formData.append("description", memoryDescription);
      if (memoryDate) formData.append("eventDate", new Date(memoryDate).toISOString());

      const storedUser = localStorage.getItem("user");
      const userId = storedUser ? JSON.parse(storedUser)?.id : null;
      const response = await fetch(`/api/interactive-yearbooks/${yearbookId}/memories`, {
        method: "POST",
        headers: userId ? { Authorization: `Bearer ${userId}` } : {},
        body: formData,
        credentials: "include",
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.message || "Memory upload failed");
      return result;
    },
    onSuccess: () => {
      setMemoryTitle(""); setMemoryDescription(""); setMemoryDate(""); setMemoryFile(null);
      queryClient.invalidateQueries({ queryKey: ["/api/interactive-yearbooks", yearbookId] });
      queryClient.invalidateQueries({ queryKey: ["/api/interactive-yearbooks", yearbookId, "moderation-queue"] });
      toast({ title: "Memory uploaded", description: "Your image is saved and awaiting review." });
    },
    onError: (error: any) => toast({ title: "Memory not uploaded", description: error?.message || "Please try again.", variant: "destructive" }),
  });

  const publishMutation = useMutation({
    mutationFn: async (status: "published" | "archived") => {
      const response = await apiRequest("PATCH", `/api/interactive-yearbooks/${yearbookId}/publish`, { status });
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/interactive-yearbooks", yearbookId] });
      queryClient.invalidateQueries({ queryKey: ["/api/me/interactive-yearbooks"] });
      toast({ title: "Yearbook status updated", description: "The publication status has been saved." });
    },
    onError: (error: any) => toast({ title: "Could not update yearbook", description: error?.message || "Please try again.", variant: "destructive" }),
  });

  const reviewMutation = useMutation({
    mutationFn: async (input: { itemType: string; itemId: string; status: "approved" | "rejected" }) => {
      const response = await apiRequest(
        "PATCH",
        `/api/interactive-yearbooks/${yearbookId}/moderation/${input.itemType}/${input.itemId}`,
        { status: input.status }
      );
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/interactive-yearbooks", yearbookId] });
      queryClient.invalidateQueries({ queryKey: ["/api/interactive-yearbooks", yearbookId, "moderation-queue"] });
      toast({ title: "Review saved", description: "The submitted item has been updated." });
    },
    onError: (error: any) => toast({ title: "Review failed", description: error?.message || "Please try again.", variant: "destructive" }),
  });

  if (isLoading) return <main className="flex min-h-screen items-center justify-center bg-gradient-to-br from-[#06152f] via-[#0a1e3d] to-[#07142b] px-4 py-12 text-center text-white" style={{ colorScheme: "dark" }}><div className="rounded-2xl border border-white/10 bg-white/[0.06] px-6 py-5 shadow-2xl backdrop-blur-xl">Loading interactive yearbook…</div></main>;
  if (isError || !data) return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-gradient-to-br from-[#06152f] via-[#0a1e3d] to-[#07142b] px-4 py-12 text-center text-white" style={{ colorScheme: "dark" }}>
      <h1 className="text-xl font-semibold">Yearbook unavailable</h1>
      <p className="mt-2 text-sm text-blue-100">This yearbook may be private, unpublished, or unavailable to your account.</p>
      <Button className="mt-5" onClick={() => setLocation("/interactive-yearbooks")}><ArrowLeft className="mr-2 h-4 w-4" />Back to communities</Button>
    </div>
  );

  const yearbook = data.yearbook;
  const pendingCount = (moderationQueue?.profiles.length || 0) +
    (moderationQueue?.events.length || 0) + (moderationQueue?.memories.length || 0);
  const visibleProfiles = (() => {
    const term = memberSearch.trim().toLowerCase();
    if (!term) return data.profiles;
    return data.profiles.filter((profile: any) => [
      profile.fullName, profile.username, profile.headline, profile.bio,
      profile.department, profile.programme, profile.className,
      profile.admissionYear, profile.graduationYear,
      ...(Array.isArray(profile.achievements) ? profile.achievements : []),
    ].filter(Boolean).join(" ").toLowerCase().includes(term));
  })();
  const visibleMemories = (() => {
    const term = memorySearch.trim().toLowerCase();
    if (!term) return data.memories;
    return data.memories.filter((memory: any) => [
      memory.title, memory.description, memory.authorName, memory.category,
      ...(Array.isArray(memory.tags) ? memory.tags : []),
    ].filter(Boolean).join(" ").toLowerCase().includes(term));
  })();

  return (
    <main className="relative isolate min-h-screen w-full overflow-hidden bg-gradient-to-br from-[#06152f] via-[#0a1e3d] to-[#07142b] px-0 py-6 text-white sm:py-8" style={{ colorScheme: "dark" }}><div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 overflow-hidden"><div className="absolute -left-40 -top-40 h-96 w-96 rounded-full bg-blue-500/10 blur-3xl" /><div className="absolute -bottom-48 -right-40 h-[32rem] w-[32rem] rounded-full bg-cyan-400/[0.07] blur-3xl" /></div><div className="mx-auto w-full max-w-6xl space-y-6 px-4 sm:px-6">
      <Button variant="ghost" className="text-blue-100 hover:bg-white/10 hover:text-white" onClick={() => setLocation("/interactive-yearbooks")}>
        <ArrowLeft className="mr-2 h-4 w-4" />Back to communities
      </Button>

      <header className="overflow-hidden rounded-2xl border border-white/15 bg-slate-950/50 text-white shadow-xl">
        {yearbook.coverImageUrl && <img src={yearbook.coverImageUrl} alt="" className="h-48 w-full object-cover" />}
        <div className="p-6">
          <div className="flex flex-wrap items-center gap-2 text-xs uppercase tracking-wider text-blue-200">
            <BookOpen className="h-4 w-4" /> Interactive Yearbook · {yearbook.status}
          </div>
          <h1 className="mt-2 text-2xl font-bold sm:text-3xl">{yearbook.title}</h1>
          {yearbook.description && <p className="mt-3 max-w-3xl text-sm leading-6 text-slate-300">{yearbook.description}</p>}
          <p className="mt-3 text-xs text-slate-400">Visibility: {yearbook.visibility}</p>
          {data.canManage && (
            <Button
              className="mt-4"
              disabled={publishMutation.isPending}
              onClick={() => publishMutation.mutate(yearbook.status === "published" ? "archived" : "published")}
            >
              {publishMutation.isPending ? "Saving…" : yearbook.status === "published" ? "Archive yearbook" : "Publish yearbook"}
            </Button>
          )}
        </div>
      </header>

      {data.canManage && (
        <section className="rounded-2xl border border-amber-300/20 bg-amber-400/10 p-5 text-white">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-amber-200" />
            <h2 className="font-semibold">Yearbook moderation</h2>
          </div>
          <p className="mt-1 text-sm text-amber-100">{pendingCount} item(s) awaiting review.</p>
          {pendingCount > 0 && (
            <div className="mt-4 space-y-3">
              {(["profiles", "events", "memories"] as const).map((type) =>
                (moderationQueue?.[type] || []).map((item: any) => (
                  <div key={item.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-black/10 p-3">
                    <div className="flex items-center gap-3">
                      {item.mediaUrl && <img src={item.mediaUrl} alt={item.title || "Submitted memory"} className="h-14 w-20 rounded-lg object-cover" />}
                      <div>
                        <p className="text-sm font-medium">{item.title || item.headline || "Member profile"}</p>
                        <p className="text-xs text-slate-300">{type === "profiles" ? "profile" : type === "events" ? "event" : "memory"} · submitted by {item.userId || item.createdBy}</p>
                      </div>
                    </div>
                    <div className="flex gap-2">
                      <Button size="sm" disabled={reviewMutation.isPending} onClick={() => reviewMutation.mutate({ itemType: type === "profiles" ? "profile" : type === "events" ? "event" : "memory", itemId: item.id, status: "approved" })}>Approve</Button>
                      <Button size="sm" variant="outline" disabled={reviewMutation.isPending} onClick={() => reviewMutation.mutate({ itemType: type === "profiles" ? "profile" : type === "events" ? "event" : "memory", itemId: item.id, status: "rejected" })}>Reject</Button>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}
        </section>
      )}

      {data.canContribute ? (
        <section className="grid gap-6 lg:grid-cols-2">
          <div className="rounded-2xl border border-white/15 bg-slate-950/40 p-5 text-white">
            <h2 className="mb-4 flex items-center gap-2 text-lg font-semibold"><Users className="h-5 w-5" />Your member profile</h2>
            <form className="space-y-3" onSubmit={(event) => { event.preventDefault(); profileMutation.mutate(); }}>
              <input value={headline} onChange={(event) => setHeadline(event.target.value)} placeholder="Headline (e.g. Class of 2024)" className="w-full rounded-lg border border-white/15 bg-white/10 px-3 py-2.5 text-sm text-white placeholder:text-slate-400" />
              <textarea value={bio} onChange={(event) => setBio(event.target.value)} rows={3} placeholder="A short introduction or memory" className="w-full rounded-lg border border-white/15 bg-white/10 px-3 py-2.5 text-sm text-white placeholder:text-slate-400" />
              <div className="grid gap-3 sm:grid-cols-2">
                <input value={department} onChange={(event) => setDepartment(event.target.value)} placeholder="Department" className="rounded-lg border border-white/15 bg-white/10 px-3 py-2.5 text-sm text-white placeholder:text-slate-400" />
                <input value={programme} onChange={(event) => setProgramme(event.target.value)} placeholder="Programme" className="rounded-lg border border-white/15 bg-white/10 px-3 py-2.5 text-sm text-white placeholder:text-slate-400" />
                <input value={className} onChange={(event) => setClassName(event.target.value)} placeholder="Class / house / platoon" className="rounded-lg border border-white/15 bg-white/10 px-3 py-2.5 text-sm text-white placeholder:text-slate-400" />
                <input type="number" value={admissionYear} onChange={(event) => setAdmissionYear(event.target.value)} placeholder="Admission year" className="rounded-lg border border-white/15 bg-white/10 px-3 py-2.5 text-sm text-white placeholder:text-slate-400" />
                <input type="number" value={graduationYear} onChange={(event) => setGraduationYear(event.target.value)} placeholder="Graduation / service year" className="rounded-lg border border-white/15 bg-white/10 px-3 py-2.5 text-sm text-white placeholder:text-slate-400 sm:col-span-2" />
              </div>
              <input value={achievements} onChange={(event) => setAchievements(event.target.value)} placeholder="Achievements (separate with commas)" className="w-full rounded-lg border border-white/15 bg-white/10 px-3 py-2.5 text-sm text-white placeholder:text-slate-400" />
              <Button type="submit" disabled={profileMutation.isPending}>{profileMutation.isPending ? "Submitting…" : "Submit profile for review"}</Button>
            </form>
          </div>

          <div className="space-y-6">
            <div className="rounded-2xl border border-white/15 bg-slate-950/40 p-5 text-white">
              <h2 className="mb-4 flex items-center gap-2 text-lg font-semibold"><CalendarDays className="h-5 w-5" />Add a shared event</h2>
              <form className="space-y-3" onSubmit={(event) => { event.preventDefault(); eventMutation.mutate(); }}>
                <input required maxLength={160} value={eventTitle} onChange={(event) => setEventTitle(event.target.value)} placeholder="Event title" className="w-full rounded-lg border border-white/15 bg-white/10 px-3 py-2.5 text-sm text-white placeholder:text-slate-400" />
                <input type="datetime-local" value={eventDate} onChange={(event) => setEventDate(event.target.value)} className="w-full rounded-lg border border-white/15 bg-white/10 px-3 py-2.5 text-sm text-white" />
                <input value={eventLocation} onChange={(event) => setEventLocation(event.target.value)} placeholder="Location" className="w-full rounded-lg border border-white/15 bg-white/10 px-3 py-2.5 text-sm text-white placeholder:text-slate-400" />
                <textarea value={eventDescription} onChange={(event) => setEventDescription(event.target.value)} rows={2} placeholder="Event details" className="w-full rounded-lg border border-white/15 bg-white/10 px-3 py-2.5 text-sm text-white placeholder:text-slate-400" />
                <Button type="submit" disabled={!eventTitle.trim() || eventMutation.isPending}>{eventMutation.isPending ? "Submitting…" : "Submit event"}</Button>
              </form>
            </div>

            <div className="rounded-2xl border border-white/15 bg-slate-950/40 p-5 text-white">
              <h2 className="mb-4 flex items-center gap-2 text-lg font-semibold"><ImagePlus className="h-5 w-5" />Share a memory</h2>
              <form className="space-y-3" onSubmit={(event) => { event.preventDefault(); memoryMutation.mutate(); }}>
                <input required maxLength={160} value={memoryTitle} onChange={(event) => setMemoryTitle(event.target.value)} placeholder="Memory title" className="w-full rounded-lg border border-white/15 bg-white/10 px-3 py-2.5 text-sm text-white placeholder:text-slate-400" />
                <textarea value={memoryDescription} onChange={(event) => setMemoryDescription(event.target.value)} rows={2} placeholder="Tell the story behind the photo" className="w-full rounded-lg border border-white/15 bg-white/10 px-3 py-2.5 text-sm text-white placeholder:text-slate-400" />
                <input type="date" value={memoryDate} onChange={(event) => setMemoryDate(event.target.value)} className="w-full rounded-lg border border-white/15 bg-white/10 px-3 py-2.5 text-sm text-white" />
                <input required type="file" accept="image/*" onChange={(event) => setMemoryFile(event.target.files?.[0] || null)} className="w-full text-sm text-slate-300 file:mr-3 file:rounded-lg file:border-0 file:bg-white/10 file:px-3 file:py-2 file:text-white" />
                <p className="text-xs text-slate-400">Images are stored securely and appear after a yearbook manager approves them.</p>
                <Button type="submit" disabled={!memoryFile || !memoryTitle.trim() || memoryMutation.isPending}>{memoryMutation.isPending ? "Uploading…" : "Upload memory"}</Button>
              </form>
            </div>
          </div>
        </section>
      ) : (
        <div className="rounded-2xl border border-white/15 bg-white/5 p-5 text-sm text-slate-200">
          Join this organization or group to submit a member profile, events and memories.
        </div>
      )}

      <section className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-2xl border border-white/15 bg-slate-950/40 p-5 text-white">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-lg font-semibold">Members ({visibleProfiles.length})</h2>
            <label className="relative block w-full sm:max-w-xs">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input value={memberSearch} onChange={(event) => setMemberSearch(event.target.value)} placeholder="Search members, class or department" aria-label="Search members" className="w-full rounded-lg border border-white/15 bg-white/10 py-2 pl-9 pr-3 text-sm text-white placeholder:text-slate-400" />
            </label>
          </div>
          {visibleProfiles.length === 0 ? <p className="text-sm text-slate-300">{data.profiles.length === 0 ? "No approved member profiles yet." : "No members match that search."}</p> : (
            <div className="grid gap-3 sm:grid-cols-2">
              {visibleProfiles.map((profile: any) => (
                <article key={profile.id} className="rounded-xl border border-white/10 bg-white/5 p-4">
                  <div className="flex items-center gap-3">
                    {profile.profileImage ? <img src={profile.profileImage} alt="" className="h-10 w-10 rounded-full object-cover" /> : <div className="flex h-10 w-10 items-center justify-center rounded-full bg-white/10 text-sm">{(profile.fullName || profile.username || "M").slice(0, 1).toUpperCase()}</div>}
                    <div>
                      <h3 className="font-semibold">{profile.fullName || profile.username || "Community member"}</h3>
                      {profile.headline && <p className="text-xs text-blue-200">{profile.headline}</p>}
                    </div>
                  </div>
                  {profile.bio && <p className="mt-2 text-sm text-slate-300">{profile.bio}</p>}
                  <p className="mt-2 text-xs text-blue-200">{[profile.department, profile.programme, profile.className].filter(Boolean).join(" · ")}</p>
                  {(profile.admissionYear || profile.graduationYear) && <p className="mt-1 text-xs text-slate-400">Timeline: {profile.admissionYear || "—"} – {profile.graduationYear || "Present"}</p>}
                  {profile.achievements?.length > 0 && <p className="mt-2 text-xs text-slate-400">Achievements: {profile.achievements.join(", ")}</p>}
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="mt-3 px-0 text-blue-200 hover:bg-transparent hover:text-white"
                    onClick={() => setExpandedProfileId((current) => current === profile.id ? null : profile.id)}
                  >
                    {expandedProfileId === profile.id ? <><ChevronUp className="mr-1 h-4 w-4" />Hide profile</> : <><ChevronDown className="mr-1 h-4 w-4" />View profile timeline</>}
                  </Button>
                  {expandedProfileId === profile.id && (
                    <div className="mt-3 border-t border-white/10 pt-3">
                      <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-blue-200">Personal memory timeline</p>
                      {data.memories.filter((memory: any) => memory.userId === profile.userId).sort((a: any, b: any) => new Date(b.eventDate || 0).getTime() - new Date(a.eventDate || 0).getTime()).length === 0 ? (
                        <p className="text-xs text-slate-400">No approved memories shared by this member yet.</p>
                      ) : (
                        <div className="grid grid-cols-2 gap-2">
                          {data.memories.filter((memory: any) => memory.userId === profile.userId).sort((a: any, b: any) => new Date(b.eventDate || 0).getTime() - new Date(a.eventDate || 0).getTime()).slice(0, 6).map((memory: any) => (
                            <div key={memory.id} className="overflow-hidden rounded-lg bg-black/20">
                              {memory.mediaUrl && <img src={memory.mediaUrl} alt={memory.title} className="h-24 w-full object-cover" loading="lazy" />}
                              <div className="p-2">
                                <p className="line-clamp-2 text-xs font-medium">{memory.title}</p>
                                {memory.eventDate && <p className="mt-1 text-[10px] text-slate-400">{new Date(memory.eventDate).toLocaleDateString()}</p>}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </article>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-2xl border border-white/15 bg-slate-950/40 p-5 text-white">
          <h2 className="mb-4 text-lg font-semibold">Shared events</h2>
          {data.events.length === 0 ? <p className="text-sm text-slate-300">No approved events yet.</p> : (
            <div className="space-y-3">
              {data.events.map((event: any) => (
                <article key={event.id} className="rounded-xl border border-white/10 bg-white/5 p-4">
                  <h3 className="font-semibold">{event.title}</h3>
                  {event.eventDate && <p className="mt-1 text-xs text-blue-200">{new Date(event.eventDate).toLocaleString()}</p>}
                  {event.location && <p className="mt-1 text-xs text-slate-300">{event.location}</p>}
                  {event.description && <p className="mt-2 text-sm text-slate-300">{event.description}</p>}
                </article>
              ))}
            </div>
          )}
        </div>
      </section>

      <section className="rounded-2xl border border-white/15 bg-slate-950/40 p-5 text-white">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-semibold">Community memories ({visibleMemories.length})</h2>
          <label className="relative block w-full sm:max-w-xs">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input value={memorySearch} onChange={(event) => setMemorySearch(event.target.value)} placeholder="Search memories, people or tags" aria-label="Search community memories" className="w-full rounded-lg border border-white/15 bg-white/10 py-2 pl-9 pr-3 text-sm text-white placeholder:text-slate-400" />
          </label>
        </div>
        {visibleMemories.length === 0 ? <p className="text-sm text-slate-300">{data.memories.length === 0 ? "No approved memories yet." : "No memories match that search."}</p> : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {visibleMemories.map((memory: any) => (
              <article key={memory.id} className="overflow-hidden rounded-xl border border-white/10 bg-white/5">
                <img src={memory.mediaUrl} alt={memory.title} className="h-48 w-full object-cover" loading="lazy" />
                <div className="p-4">
                  <h3 className="font-semibold">{memory.title}</h3>
                  {memory.authorName && <p className="mt-1 text-xs text-blue-200">Shared by {memory.authorName}</p>}
                  {memory.eventDate && <p className="mt-1 text-xs text-blue-200">{new Date(memory.eventDate).toLocaleDateString()}</p>}
                  {memory.description && <p className="mt-2 text-sm text-slate-300">{memory.description}</p>}
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
    </main>
  );
}
