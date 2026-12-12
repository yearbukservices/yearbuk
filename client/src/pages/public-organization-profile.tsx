import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/hooks/use-auth";
import { useLocation } from "wouter";
import { ArrowLeft, Globe, MapPin, CalendarDays, Building2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import logoImage from "@assets/logo_background_null.png";

interface OrganizationProfile {
  id: string; slug: string; organizationType: string; name: string;
  description: string | null; website: string | null; country: string;
  state: string | null; city: string; address: string | null;
  yearFounded: number | null; logo: string | null; coverPhoto: string | null;
}
function assetUrl(value: string | null | undefined) {
  if (!value) return "";
  if (value.startsWith("http://") || value.startsWith("https://")) return value;
  return value.startsWith("/") ? value : "/" + value;
}
export default function PublicOrganizationProfile({ organization, memoriesOnly = false }: { organization: OrganizationProfile; memoriesOnly?: boolean }) {
  const [, setLocation] = useLocation();
  const { user } = useAuth();
  const { data: memories = [], isLoading: memoriesLoading } = useQuery<Array<{ id: string; title: string; imageUrl: string | null; year: string | number | null }>>({
    queryKey: ["/api/organizations", organization.id, "memories"],
    enabled: memoriesOnly,
    queryFn: async () => {
      const response = await fetch(`/api/organizations/${organization.id}/memories`, { headers: { Authorization: `Bearer ${user?.id || ""}` } });
      if (!response.ok) throw new Error("Could not load organization memories");
      return response.json();
    },
  });
  const place = [organization.city, organization.state, organization.country].filter(Boolean).join(", ");
  useEffect(() => { document.title = organization.name + " - Yearbuk"; }, [organization.name]);
  if (memoriesOnly) {
    return (
      <main className="min-h-screen bg-slate-950 text-white">
        <header className="sticky top-0 z-30 border-b border-white/10 bg-slate-950/85 backdrop-blur">
          <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4">
            <button onClick={() => setLocation("/search")} className="flex items-center gap-2">
              <img src={logoImage} alt="Yearbuk" className="h-9 w-auto" /><span className="text-lg font-bold">Yearbuk</span>
            </button>
            <Button variant="outline" onClick={() => setLocation("/search")} className="border-white/20 bg-white/5 text-white hover:bg-white/10">Back to Search</Button>
          </div>
        </header>
        <div className="mx-auto max-w-6xl px-4 py-6">
          <p className="text-xs font-semibold uppercase tracking-wider text-blue-300">Organization memories</p>
          <h1 className="mt-1 text-2xl font-bold">{organization.name}</h1>
          {memoriesLoading ? <p className="py-10 text-center text-sm text-slate-300">Loading memories…</p> : memories.length === 0 ? <p className="py-10 text-center text-sm text-slate-300">No public memories have been shared by this organization yet.</p> : (
            <div className="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
              {memories.map(memory => <article key={memory.id} className="overflow-hidden rounded-xl border border-white/10 bg-white/5"><div className="aspect-square bg-black/20">{memory.imageUrl && <img src={memory.imageUrl} alt={memory.title} className="h-full w-full object-cover" />}</div><div className="p-3"><p className="truncate text-sm font-medium">{memory.title}</p>{memory.year && <p className="mt-1 text-xs text-slate-400">{memory.year}</p>}</div></article>)}
            </div>
          )}
        </div>
      </main>
    );
  }
  return (
    <main className="min-h-screen bg-slate-950 text-white">
      <header className="sticky top-0 z-30 border-b border-white/10 bg-slate-950/85 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4">
          <button onClick={() => setLocation("/home")} className="flex items-center gap-2">
            <img src={logoImage} alt="Yearbuk" className="h-9 w-auto" /><span className="text-lg font-bold">Yearbuk</span>
          </button>
          <Button variant="outline" onClick={() => setLocation("/login")} className="border-white/20 bg-white/5 text-white hover:bg-white/10">Login</Button>
        </div>
      </header>
      <div className="mx-auto max-w-6xl px-4 py-8">
        <Button variant="ghost" onClick={() => window.history.length > 1 ? window.history.back() : setLocation("/search")} className="mb-5 text-slate-300 hover:text-white">
          <ArrowLeft className="mr-2 h-4 w-4" />Back
        </Button>
        <section className="overflow-hidden rounded-2xl border border-white/10 bg-white/5 shadow-xl">
          <div className="relative h-44 bg-gradient-to-r from-blue-950 via-indigo-900 to-slate-800 sm:h-64">
            {organization.coverPhoto && <img src={assetUrl(organization.coverPhoto)} alt="" className="h-full w-full object-cover" />}
          </div>
          <div className="px-5 pb-7 sm:px-8">
            <div className="-mt-14 flex flex-col gap-4 sm:-mt-16 sm:flex-row sm:items-end">
              <div className="flex h-28 w-28 shrink-0 items-center justify-center overflow-hidden rounded-2xl border-4 border-slate-950 bg-slate-900 shadow-lg sm:h-32 sm:w-32">
                {organization.logo ? <img src={assetUrl(organization.logo)} alt={organization.name} className="h-full w-full object-cover" /> : <Building2 className="h-12 w-12 text-slate-400" />}
              </div>
              <div className="min-w-0 pb-1">
                <p className="text-xs font-semibold uppercase tracking-[0.18em] text-blue-300">Organization</p>
                <h1 className="mt-1 text-2xl font-bold sm:text-3xl">{organization.name}</h1>
                <p className="mt-1 text-sm capitalize text-slate-300">{organization.organizationType.replace(/_/g, " ")}</p>
              </div>
            </div>
            <div className="mt-7 grid gap-3 text-sm text-slate-300 sm:grid-cols-2">
              {place && <div className="flex items-center gap-2"><MapPin className="h-4 w-4 text-blue-300" />{place}</div>}
              {organization.address && <div className="flex items-center gap-2"><MapPin className="h-4 w-4 text-blue-300" />{organization.address}</div>}
              {organization.website && <a href={organization.website} target="_blank" rel="noreferrer" className="flex items-center gap-2 text-blue-300 hover:text-blue-200"><Globe className="h-4 w-4" />{organization.website}</a>}
              {organization.yearFounded && <div className="flex items-center gap-2"><CalendarDays className="h-4 w-4 text-blue-300" />Established {organization.yearFounded}</div>}
            </div>
          </div>
        </section>
        <Card className="mt-6 border-white/10 bg-white/5 text-white">
          <CardContent className="p-5 sm:p-7">
            <h2 className="text-lg font-semibold">About</h2>
            <p className="mt-3 whitespace-pre-wrap text-sm leading-7 text-slate-300">{organization.description || "This organization has not added a description yet."}</p>
          </CardContent>
        </Card>
      </div>
    </main>
  );
}
