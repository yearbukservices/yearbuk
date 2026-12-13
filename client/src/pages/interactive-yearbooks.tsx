import { useMemo, useState } from "react";
import { useLocation } from "wouter";
import { useMutation, useQuery } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { BookOpen, Plus, School, Layers3 } from "lucide-react";

type ManagedSchool = {
  id: string;
  name: string;
  educationLevels: Array<"primary" | "secondary">;
};

type InteractiveYearbook = {
  id: string;
  schoolId: string | null;
  educationLevel: "primary" | "secondary";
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
  const [schoolId, setSchoolId] = useState("");
  const [educationLevel, setEducationLevel] = useState<"primary" | "secondary">("secondary");
  const [yearbookTitle, setYearbookTitle] = useState("");
  const [yearbookDescription, setYearbookDescription] = useState("");

  const { data: schoolData = { schools: [] }, isLoading: schoolsLoading } =
    useQuery<{ schools: ManagedSchool[] }>({ queryKey: ["/api/me/managed-schools"] });
  const { data: yearbookData = { yearbooks: [] }, isLoading: yearbooksLoading } =
    useQuery<{ yearbooks: InteractiveYearbook[] }>({ queryKey: ["/api/me/interactive-yearbooks"] });

  const schools = schoolData.schools;
  const selectedSchool = schools.find((school) => school.id === schoolId);
  const availableLevels = selectedSchool?.educationLevels || [];
  const schoolNames = useMemo(
    () => new Map(schools.map((school) => [school.id, school.name])),
    [schools]
  );

  const createYearbukMutation = useMutation({
    mutationFn: async () => {
      const response = await apiRequest("POST", "/api/interactive-yearbooks", {
        schoolId,
        educationLevel,
        title: yearbookTitle,
        description: yearbookDescription,
      });
      return response.json();
    },
    onSuccess: () => {
      setYearbookTitle("");
      setYearbookDescription("");
      queryClient.invalidateQueries({ queryKey: ["/api/me/interactive-yearbooks"] });
      toast({
        title: "Yearbuk created",
        description: "Your interactive Yearbuk has been saved as a draft.",
      });
    },
    onError: (error: any) => toast({
      title: "Could not create Yearbuk",
      description: error?.message || "Please check your school access and try again.",
      variant: "destructive",
    }),
  });

  const handleSchoolChange = (nextSchoolId: string) => {
    setSchoolId(nextSchoolId);
    const nextSchool = schools.find((school) => school.id === nextSchoolId);
    const levels = nextSchool?.educationLevels || [];
    setEducationLevel(levels.includes("secondary") ? "secondary" : "primary");
  };

  const isLoading = schoolsLoading || yearbooksLoading;

  return (
    <div className="mx-auto w-full max-w-5xl space-y-6 px-4 py-5 sm:px-5">
      <header className="rounded-2xl border border-white/15 bg-white/10 p-5 text-white shadow-xl">
        <div className="flex items-center gap-3">
          <div className="rounded-xl bg-white/10 p-2.5"><BookOpen className="h-6 w-6" /></div>
          <div>
            <p className="text-xs font-medium uppercase tracking-wider text-blue-200">Digital slide studio</p>
            <h1 className="text-xl font-bold sm:text-2xl">Yearbuks</h1>
          </div>
        </div>
        <p className="mt-3 max-w-3xl text-sm leading-5 text-blue-100">
          Build a digital Yearbuk like a PowerPoint presentation. Every Yearbuk includes permanent front and back covers. Choose a visual style for each new page, then add and arrange your own content.
        </p>
      </header>

      <section className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
        <div className="rounded-2xl border border-white/15 bg-slate-950/40 p-4 text-white shadow-lg">
          <div className="mb-3 flex items-center gap-2">
            <BookOpen className="h-4 w-4 text-blue-200" />
            <h2 className="text-base font-semibold">Create a Yearbuk</h2>
          </div>
          <p className="mb-3 text-xs text-slate-300">
            Choose the organization and education section. Your Yearbuk starts as a blank slide deck.
          </p>
          <form className="space-y-2.5" onSubmit={(event) => { event.preventDefault(); createYearbukMutation.mutate(); }}>
            <input
              value={yearbookTitle}
              onChange={(event) => setYearbookTitle(event.target.value)}
              required
              maxLength={160}
              placeholder="Yearbuk title"
              className="w-full rounded-lg border border-white/15 bg-white/10 px-3 py-2 text-sm text-white placeholder:text-slate-400"
            />
            <select
              value={schoolId}
              onChange={(event) => handleSchoolChange(event.target.value)}
              required
              className="w-full rounded-lg border border-white/15 bg-slate-900 px-3 py-2 text-sm text-white"
            >
              <option value="">Choose your school</option>
              {schools.map((school) => <option key={school.id} value={school.id}>{school.name}</option>)}
            </select>
            <select
              value={educationLevel}
              onChange={(event) => setEducationLevel(event.target.value as "primary" | "secondary")}
              disabled={!selectedSchool || availableLevels.length < 2}
              required
              className="w-full rounded-lg border border-white/15 bg-slate-900 px-3 py-2 text-sm text-white disabled:opacity-70"
            >
              {availableLevels.includes("primary") && <option value="primary">Primary</option>}
              {availableLevels.includes("secondary") && <option value="secondary">Secondary</option>}
            </select>
            <div className="rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-xs text-slate-300">
              Organization-managed · Start with a blank slide deck
            </div>
            <textarea
              value={yearbookDescription}
              onChange={(event) => setYearbookDescription(event.target.value)}
              rows={2}
              placeholder="Add a short description (optional)"
              className="w-full rounded-lg border border-white/15 bg-white/10 px-3 py-2 text-sm text-white placeholder:text-slate-400"
            />
            <Button
              type="submit"
              disabled={!yearbookTitle.trim() || !schoolId || !availableLevels.includes(educationLevel) || createYearbukMutation.isPending}
              className="w-full"
            >
              <Plus className="mr-2 h-4 w-4" />{createYearbukMutation.isPending ? "Creating…" : "Create Yearbuk"}
            </Button>
            {schools.length === 0 && !schoolsLoading && (
              <p className="text-xs text-amber-200">No approved school is linked to your account with yearbook management access.</p>
            )}
          </form>
        </div>

        <div className="rounded-2xl border border-white/15 bg-slate-950/40 p-4 text-white shadow-lg">
          <div className="mb-3 flex items-center gap-2">
            <School className="h-4 w-4 text-blue-200" />
            <h2 className="text-base font-semibold">How Yearbuks work</h2>
          </div>
          <div className="space-y-3 text-sm text-slate-300">
            <p>Yearbuks are digital slide presentations with permanent front and back covers and fully editable page content.</p>
            <p>Choose from four visual page styles whenever you add a page. Each page keeps its chosen style while you add and arrange text, images, shapes and student profiles.</p>
            <p>Add student profile grids, images, memories, captions and written content to individual slides.</p>
          </div>
        </div>
      </section>

      <section className="rounded-2xl border border-white/15 bg-slate-950/40 p-4 text-white shadow-lg">
        <div className="mb-3 flex items-center gap-2">
          <Layers3 className="h-4 w-4 text-blue-200" />
          <h2 className="text-base font-semibold">Your Yearbuks</h2>
        </div>
        {isLoading ? <p className="text-sm text-slate-300">Loading your Yearbuks…</p> : yearbookData.yearbooks.length === 0 ? (
          <p className="text-sm text-slate-300">No Yearbuks yet. Create one above, then add your first slide.</p>
        ) : (
          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {yearbookData.yearbooks.map((yearbook) => (
              <div key={yearbook.id} className="rounded-xl border border-white/10 bg-white/5 p-3">
                <h3 className="font-semibold">{yearbook.title}</h3>
                <p className="mt-1 text-xs text-blue-200">
                  {schoolNames.get(yearbook.schoolId || "") || "School"} · {yearbook.educationLevel === "primary" ? "Primary" : "Secondary"} · {yearbook.status}
                </p>
                {yearbook.description && <p className="mt-2 line-clamp-3 text-xs text-slate-300">{yearbook.description}</p>}
                <p className="mt-2 text-xs text-slate-400"></p>
                <Button size="sm" variant="outline" className="mt-3 w-full" onClick={() => setLocation(`/interactive-yearbooks/${yearbook.id}`)}>
                  Open in Yearbuk Studio
                </Button>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
