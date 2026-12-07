import { useLocation } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  ArrowRight,
  BookOpen,
  Camera,
  CheckCircle2,
  Clock3,
  GraduationCap,
  Image as ImageIcon,
  Plus,
  Users,
  Wallet,
} from "lucide-react";
import type { User, School, AlumniRequest, AlumniBadge, Memory } from "@shared/schema";

interface SchoolDashboardHomeProps {
  user: User | null;
}

export default function SchoolDashboardHome({ user }: SchoolDashboardHomeProps) {
  const [, setLocation] = useLocation();

  const { data: school } = useQuery<School>({
    queryKey: ["/api/schools", user?.id],
    enabled: !!user?.id,
    queryFn: async () => {
      if (!user?.id) throw new Error("No user");
      const res = await fetch(`/api/schools/${user.id}`);
      if (!res.ok) throw new Error("Failed to fetch school");
      return res.json();
    },
  });

  const { data: allRequests = [] } = useQuery<AlumniRequest[]>({
    queryKey: ["/api/alumni-requests", school?.id],
    enabled: !!school?.id,
    queryFn: async () => {
      const res = await fetch(`/api/alumni-requests/school/${school!.id}`);
      if (!res.ok) throw new Error("Failed to fetch alumni requests");
      return res.json();
    },
    refetchInterval: 30000,
  });

  const { data: alumniBadges = [] } = useQuery<AlumniBadge[]>({
    queryKey: ["/api/alumni-badges/school", school?.id],
    enabled: !!school?.id,
    queryFn: async () => {
      const res = await fetch(`/api/alumni-badges/school/${school!.id}`);
      if (!res.ok) throw new Error("Failed to fetch alumni badges");
      return res.json();
    },
  });

  const { data: pendingMemories = [] } = useQuery<Memory[]>({
    queryKey: ["/api/memories/pending", school?.id],
    enabled: !!school?.id,
    queryFn: async () => {
      const res = await fetch(`/api/memories/school/${school!.id}/pending`, {
        headers: { Authorization: `Bearer ${user?.id}` },
      });
      if (!res.ok) throw new Error("Failed to fetch pending memories");
      return res.json();
    },
  });

  const { data: allMemories = [] } = useQuery<Memory[]>({
    queryKey: ["/api/schools", school?.id, "memories-all"],
    enabled: !!school?.id,
    queryFn: async () => {
      const res = await fetch(`/api/schools/${school!.id}/memories-all`);
      if (!res.ok) throw new Error("Failed to fetch memories");
      return res.json();
    },
  });

  const { data: yearbooks = [] } = useQuery<any[]>({
    queryKey: ["/api/yearbooks-all", school?.id],
    enabled: !!school?.id,
    queryFn: async () => {
      const res = await fetch(`/api/yearbooks/${school!.id}/all`);
      if (!res.ok) throw new Error("Failed to fetch yearbooks");
      return res.json();
    },
  });

  const pendingRequests = allRequests.filter((request) => request.status === "pending");
  const verifiedAlumni = alumniBadges.filter((badge) => badge.status === "verified");
  const publishedYearbooks = yearbooks.filter((yearbook) => yearbook.isPublished);
  const attentionCount = pendingRequests.length + pendingMemories.length;
  const schoolName = school?.name || user?.fullName || "your school";

  const stats = [
    {
      label: "Published yearbooks",
      value: publishedYearbooks.length,
      detail: `${yearbooks.length} yearbook records in total`,
      icon: BookOpen,
      color: "text-blue-200",
      action: () => setLocation("/yearbooks"),
    },
    {
      label: "Memories",
      value: allMemories.length,
      detail: pendingMemories.length ? `${pendingMemories.length} awaiting review` : "Your school's memory collection",
      icon: ImageIcon,
      color: "text-cyan-200",
      action: () => setLocation("/memories"),
    },
    {
      label: "Verified alumni",
      value: verifiedAlumni.length,
      detail: "Verified alumni profiles",
      icon: GraduationCap,
      color: "text-emerald-200",
      action: () => setLocation("/alumni"),
    },
    {
      label: "Pending requests",
      value: pendingRequests.length,
      detail: "Alumni verification requests",
      icon: Clock3,
      color: "text-amber-200",
      action: () => setLocation("/alumni"),
    },
  ];

  const quickActions = [
    {
      title: "Manage yearbooks",
      description: "Create, edit and publish school yearbooks.",
      icon: BookOpen,
      action: () => setLocation("/yearbooks"),
    },
    {
      title: "Review memories",
      description: "Approve new photos and school moments.",
      icon: Camera,
      action: () => setLocation("/memories"),
      count: pendingMemories.length,
    },
    {
      title: "Manage alumni",
      description: "Review verification requests and alumni badges.",
      icon: Users,
      action: () => setLocation("/alumni"),
      count: pendingRequests.length,
    },
    {
      title: "View school profile",
      description: "See how your school appears to the community.",
      icon: GraduationCap,
      action: () => setLocation("/school-profile"),
    },
  ];

  return (
    <div className="min-h-full space-y-6 p-4 sm:p-6 lg:p-8 text-white">
      <section className="relative overflow-hidden rounded-3xl border border-white/15 bg-gradient-to-br from-blue-500/20 via-white/10 to-cyan-400/10 p-5 shadow-xl shadow-black/10 backdrop-blur-xl sm:p-7">
        <div className="pointer-events-none absolute -right-12 -top-16 h-48 w-48 rounded-full bg-blue-300/10 blur-3xl" />
        <div className="relative flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="max-w-2xl">
            <p className="mb-2 text-sm font-medium text-blue-100/80">SCHOOL DASHBOARD</p>
            <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Welcome back, {schoolName}</h1>
            <p className="mt-2 text-sm leading-relaxed text-blue-100/75 sm:text-base">
              Here's what's happening with your school's memories and yearbooks.
            </p>
          </div>
          <Button
            onClick={() => setLocation("/yearbooks")}
            className="shrink-0 border border-white/20 bg-white/15 text-white shadow-lg backdrop-blur-xl hover:bg-white/25"
          >
            <Plus className="mr-2 h-4 w-4" />
            Manage yearbooks
          </Button>
        </div>
      </section>

      <section>
        <div className="mb-3 flex items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold">School overview</h2>
            <p className="text-sm text-white/55">A snapshot of your school's activity</p>
          </div>
          {attentionCount > 0 && (
            <span className="rounded-full border border-amber-200/20 bg-amber-300/10 px-3 py-1 text-xs font-medium text-amber-100">
              {attentionCount} item{attentionCount === 1 ? "" : "s"} need attention
            </span>
          )}
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {stats.map((stat) => {
            const Icon = stat.icon;
            return (
              <Card
                key={stat.label}
                className="cursor-pointer border-white/15 bg-white/[0.07] text-white shadow-lg shadow-black/5 backdrop-blur-xl transition-colors hover:bg-white/[0.12]"
                onClick={stat.action}
              >
                <CardContent className="p-5">
                  <div className="mb-4 flex items-center justify-between">
                    <p className="text-sm font-medium text-white/65">{stat.label}</p>
                    <Icon className={`h-5 w-5 ${stat.color}`} />
                  </div>
                  <p className="text-3xl font-bold tracking-tight">{stat.value}</p>
                  <p className="mt-1 text-xs text-white/50">{stat.detail}</p>
                </CardContent>
              </Card>
            );
          })}
        </div>
      </section>

      <section>
        <div className="mb-3">
          <h2 className="text-lg font-semibold">Quick actions</h2>
          <p className="text-sm text-white/55">Jump straight to the things you manage most</p>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {quickActions.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.title}
                type="button"
                onClick={item.action}
                className="group flex w-full items-center gap-4 rounded-2xl border border-white/15 bg-white/[0.06] p-4 text-left shadow-lg shadow-black/5 backdrop-blur-xl transition-all hover:border-white/25 hover:bg-white/[0.11]"
              >
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-white/15 bg-white/10 text-blue-100">
                  <Icon className="h-5 w-5" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2 font-semibold text-white">
                    {item.title}
                    {item.count ? (
                      <span className="rounded-full bg-amber-300/15 px-2 py-0.5 text-[11px] font-semibold text-amber-100">{item.count}</span>
                    ) : null}
                  </span>
                  <span className="mt-1 block text-sm leading-relaxed text-white/55">{item.description}</span>
                </span>
                <ArrowRight className="h-4 w-4 shrink-0 text-white/40 transition-transform group-hover:translate-x-1 group-hover:text-white/80" />
              </button>
            );
          })}
        </div>
      </section>

      <section className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        <Card className="border-white/15 bg-white/[0.06] text-white backdrop-blur-xl">
          <CardContent className="flex items-start gap-4 p-5">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-300/10 text-amber-100">
              <Clock3 className="h-5 w-5" />
            </span>
            <div className="min-w-0 flex-1">
              <h3 className="font-semibold">Needs your attention</h3>
              {attentionCount > 0 ? (
                <div className="mt-2 space-y-2 text-sm text-white/65">
                  {pendingMemories.length > 0 && (
                    <button onClick={() => setLocation("/memories")} className="flex w-full items-center justify-between gap-3 text-left hover:text-white">
                      <span>{pendingMemories.length} {pendingMemories.length === 1 ? "memory is" : "memories are"} waiting for review</span>
                      <ArrowRight className="h-4 w-4 shrink-0" />
                    </button>
                  )}
                  {pendingRequests.length > 0 && (
                    <button onClick={() => setLocation("/alumni")} className="flex w-full items-center justify-between gap-3 text-left hover:text-white">
                      <span>{pendingRequests.length} alumni {pendingRequests.length === 1 ? "request is" : "requests are"} waiting for review</span>
                      <ArrowRight className="h-4 w-4 shrink-0" />
                    </button>
                  )}
                </div>
              ) : (
                <p className="mt-2 flex items-center gap-2 text-sm text-white/55">
                  <CheckCircle2 className="h-4 w-4 text-emerald-200" />
                  You're all caught up. Nothing needs your attention right now.
                </p>
              )}
            </div>
          </CardContent>
        </Card>

        <Card className="border-white/15 bg-white/[0.06] text-white backdrop-blur-xl">
          <CardContent className="flex items-start gap-4 p-5">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-300/10 text-blue-100">
              <Wallet className="h-5 w-5" />
            </span>
            <div>
              <h3 className="font-semibold">School account</h3>
              <p className="mt-2 text-sm text-white/55">
                {school?.email || user?.email || "Your school account is connected."}
              </p>
              <button onClick={() => setLocation("/school-settings")} className="mt-3 inline-flex items-center gap-2 text-sm font-medium text-blue-100 hover:text-white">
                Account settings <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          </CardContent>
        </Card>
      </section>
    </div>
  );
}
